/**
 * H2-Site Decision System - Autonomous Data-Ingestion & Re-Analysis Agent
 * -----------------------------------------------------------------------
 * Modes:
 *   node scripts/auto_agent.mjs --once          # Ingest incoming updates -> detect hash diff -> re-analyze -> report
 *   node scripts/auto_agent.mjs --once --force  # Force full re-analysis even if hash unchanged
 *   node scripts/auto_agent.mjs --watch         # Continuous daemon watcher (Docker / Local always-on agent)
 *
 * Capabilities:
 *   1. External Remote Feed Sync (optional: set H2_REMOTE_FEED_URL env var to pull live JSON patches)
 *   2. Drop-in File Ingestion (`data/incoming/*.json` or `*.csv`) with strict schema & Korea-bounds validation
 *   3. Bad-file Quarantine (`data/quarantine/`) so corrupted data never breaks production dashboards
 *   4. SHA-256 Change Detection (`outputs/agent_state.json`) across `data/raw/*`, `sql/*`, `scripts/run_pipeline.mjs`
 *   5. Full Autonomous Execution: `run_pipeline.mjs` -> `verify_outputs.mjs` -> `build_v2.mjs` -> (optional) `build_pptx.mjs`
 *   6. Before/After Executive Diff Report (`outputs/latest_change_report.md` & `outputs/agent_run_log.json`)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const PATHS = {
  rawDir: path.join(ROOT, 'data/raw'),
  incomingDir: path.join(ROOT, 'data/incoming'),
  processedDir: path.join(ROOT, 'data/processed'),
  quarantineDir: path.join(ROOT, 'data/quarantine'),
  outputsDir: path.join(ROOT, 'outputs'),
  stateFile: path.join(ROOT, 'outputs/agent_state.json'),
  logFile: path.join(ROOT, 'outputs/agent_run_log.json'),
  reportFile: path.join(ROOT, 'outputs/latest_change_report.md'),
  dashboardJson: path.join(ROOT, 'web/data/dashboard_data.json')
};

const REQUIRED_CANDIDATE_FIELDS = [
  'site_id', 'site_name', 'region_sido', 'region_sigungu', 'address_summary',
  'lat', 'lng', 'proposed_type', 'supply_mode', 'zoning_type', 'land_area_sqm',
  'road_lanes', 'road_width_m', 'turning_radius_ok', 'dist_protected_1st_m',
  'dist_protected_2nd_m', 'dist_railway_hazard_m', 'can_install_barrier',
  'nearby_school_apt_cnt', 'dist_ic_km', 'dist_h2_hub_km', 'land_price_krw_sqm',
  'land_ownership', 'parcel_notes'
];

function ensureDirs() {
  Object.values(PATHS)
    .filter((p) => !path.extname(p))
    .forEach((d) => fs.mkdirSync(d, { recursive: true }));
}

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseCsvText(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const rows = [];
  let cur = '', inQ = false, row = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQ) {
      if (ch === '"' && clean[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && clean[i + 1] === '\n') i++;
        row.push(cur);
        if (row.some((c) => c !== '')) rows.push(row);
        row = []; cur = '';
      } else cur += ch;
    }
  }
  row.push(cur);
  if (row.some((c) => c !== '')) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cols) => {
    const o = {};
    headers.forEach((h, i) => { o[h] = cols[i] !== undefined ? cols[i] : ''; });
    return o;
  });
}

function writeCsv(filePath, rows) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(',')];
  for (const r of rows) lines.push(headers.map((h) => csvEscape(r[h])).join(','));
  fs.writeFileSync(filePath, '\uFEFF' + lines.join('\n'), 'utf8');
}

function computeWorkspaceHash() {
  const hash = crypto.createHash('sha256');
  const watchTargets = [
    path.join(ROOT, 'data/raw/dim_h3_grid.csv'),
    path.join(ROOT, 'data/raw/dim_existing_stations.csv'),
    path.join(ROOT, 'data/raw/fact_monthly_sales.csv'),
    path.join(ROOT, 'data/raw/dim_candidate_sites.csv'),
    path.join(ROOT, 'sql/01_schema.sql'),
    path.join(ROOT, 'sql/02_build_datamart.sql'),
    path.join(ROOT, 'scripts/run_pipeline.mjs')
  ];
  for (const f of watchTargets) {
    if (fs.existsSync(f)) {
      hash.update(path.relative(ROOT, f));
      hash.update(fs.readFileSync(f));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

function validateCandidateRecord(rec) {
  for (const f of REQUIRED_CANDIDATE_FIELDS) {
    if (rec[f] === undefined || rec[f] === null || rec[f] === '') {
      return `Missing required field: ${f}`;
    }
  }
  const lat = Number(rec.lat);
  const lng = Number(rec.lng);
  if (!Number.isFinite(lat) || lat < 33.0 || lat > 39.0) return `Invalid Korea latitude: ${rec.lat}`;
  if (!Number.isFinite(lng) || lng < 124.0 || lng > 132.0) return `Invalid Korea longitude: ${rec.lng}`;
  if (!['일반형', '상용대용량'].includes(rec.proposed_type)) return `Invalid proposed_type: ${rec.proposed_type}`;
  if (!['튜브트레일러', '배관연계'].includes(rec.supply_mode)) return `Invalid supply_mode: ${rec.supply_mode}`;
  return null;
}

function applyCandidateUpsert(records) {
  const candPath = path.join(PATHS.rawDir, 'dim_candidate_sites.csv');
  const existing = parseCsvText(fs.readFileSync(candPath, 'utf8'));
  const byId = new Map(existing.map((r) => [r.site_id, r]));
  let added = 0, updated = 0;

  for (const rec of records) {
    const normalized = {
      site_id: String(rec.site_id).trim(),
      site_name: String(rec.site_name).trim(),
      region_sido: String(rec.region_sido).trim(),
      region_sigungu: String(rec.region_sigungu).trim(),
      address_summary: String(rec.address_summary).trim(),
      lat: Number(rec.lat),
      lng: Number(rec.lng),
      h3_index: rec.h3_index || 'AUTO',
      proposed_type: rec.proposed_type,
      supply_mode: rec.supply_mode,
      zoning_type: rec.zoning_type,
      land_area_sqm: Number(rec.land_area_sqm),
      road_lanes: Number(rec.road_lanes),
      road_width_m: Number(rec.road_width_m),
      turning_radius_ok: Number(rec.turning_radius_ok),
      dist_protected_1st_m: Number(rec.dist_protected_1st_m),
      dist_protected_2nd_m: Number(rec.dist_protected_2nd_m),
      dist_railway_hazard_m: Number(rec.dist_railway_hazard_m),
      can_install_barrier: Number(rec.can_install_barrier),
      nearby_school_apt_cnt: Number(rec.nearby_school_apt_cnt),
      dist_ic_km: Number(rec.dist_ic_km),
      dist_h2_hub_km: Number(rec.dist_h2_hub_km),
      land_price_krw_sqm: Number(rec.land_price_krw_sqm),
      land_ownership: rec.land_ownership,
      parcel_notes: String(rec.parcel_notes)
    };
    if (byId.has(normalized.site_id)) updated++;
    else added++;
    byId.set(normalized.site_id, normalized);
  }
  writeCsv(candPath, [...byId.values()]);
  return { added, updated };
}

function applyH3DemandPatch(patches) {
  const h3Path = path.join(PATHS.rawDir, 'dim_h3_grid.csv');
  const existing = parseCsvText(fs.readFileSync(h3Path, 'utf8'));
  let updated = 0;
  for (const p of patches) {
    const matches = existing.filter(
      (c) => (p.h3_index && c.h3_index === p.h3_index) || (p.region_sigungu && c.region_sigungu === p.region_sigungu)
    );
    for (const cell of matches) {
      if (p.fcev_passenger_mult) cell.fcev_passenger_cnt = Math.round(Number(cell.fcev_passenger_cnt) * Number(p.fcev_passenger_mult));
      if (p.fcev_bus_truck_add) cell.fcev_bus_truck_cnt = Math.max(0, Number(cell.fcev_bus_truck_cnt) + Number(p.fcev_bus_truck_add));
      if (p.aadt_mult) cell.aadt_traffic = Math.round(Number(cell.aadt_traffic) * Number(p.aadt_mult));
      if (p.land_price_mult) cell.land_price_krw_sqm = Math.round((Number(cell.land_price_krw_sqm) * Number(p.land_price_mult)) / 10000) * 10000;
      updated++;
    }
  }
  writeCsv(h3Path, existing);
  return { updated_cells: updated };
}

async function syncRemoteFeedIfConfigured() {
  const feedUrl = (process.env.H2_REMOTE_FEED_URL || '').trim();
  if (!feedUrl) return null;
  console.log(`[Agent] Fetching remote data feed: ${feedUrl}`);
  try {
    const res = await fetch(feedUrl, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(PATHS.incomingDir, `remote_feed_${stamp}.json`);
    fs.writeFileSync(target, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`[Agent] Saved remote feed snapshot -> ${path.basename(target)}`);
    return target;
  } catch (err) {
    console.warn(`[Agent] Remote feed fetch skipped (${err.message}). Continuing with local data.`);
    return null;
  }
}

function ingestIncomingFiles() {
  const summary = { processed: [], quarantined: [] };
  if (!fs.existsSync(PATHS.incomingDir)) return summary;

  const files = fs.readdirSync(PATHS.incomingDir)
    .filter((f) => (f.endsWith('.json') || f.endsWith('.csv')) && !f.endsWith('.example'))
    .sort();

  for (const fname of files) {
    const full = path.join(PATHS.incomingDir, fname);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    try {
      let detail = {};
      if (fname.endsWith('.json')) {
        const doc = JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, ''));
        const candidates = Array.isArray(doc.candidates) ? doc.candidates : (doc.site_id ? [doc] : []);
        for (const rec of candidates) {
          const err = validateCandidateRecord(rec);
          if (err) throw new Error(`${rec.site_id || 'unknown'}: ${err}`);
        }
        if (candidates.length) {
          detail.candidates = applyCandidateUpsert(candidates);
        }
        if (Array.isArray(doc.h3_patches) && doc.h3_patches.length) {
          detail.h3 = applyH3DemandPatch(doc.h3_patches);
        }
        if (!candidates.length && (!doc.h3_patches || !doc.h3_patches.length)) {
          throw new Error('JSON contains neither "candidates" nor "h3_patches"');
        }
      } else if (fname.endsWith('.csv')) {
        const rows = parseCsvText(fs.readFileSync(full, 'utf8'));
        if (!rows.length) throw new Error('Empty CSV file');
        for (const rec of rows) {
          const err = validateCandidateRecord(rec);
          if (err) throw new Error(`${rec.site_id || 'row'}: ${err}`);
        }
        detail.candidates = applyCandidateUpsert(rows);
      }

      const dest = path.join(PATHS.processedDir, `${stamp}_${fname}`);
      fs.renameSync(full, dest);
      summary.processed.push({ file: fname, archived_to: path.relative(ROOT, dest), detail });
      console.log(`[Agent][INGEST OK] ${fname} -> ${JSON.stringify(detail)}`);
    } catch (err) {
      const qDest = path.join(PATHS.quarantineDir, `${stamp}_${fname}`);
      fs.renameSync(full, qDest);
      summary.quarantined.push({ file: fname, reason: err.message, quarantined_to: path.relative(ROOT, qDest) });
      console.error(`[Agent][QUARANTINED] ${fname}: ${err.message}`);
    }
  }
  return summary;
}

function readPreviousSnapshot() {
  if (!fs.existsSync(PATHS.dashboardJson)) return null;
  try {
    const d = JSON.parse(fs.readFileSync(PATHS.dashboardJson, 'utf8'));
    return {
      fingerprint: d.metadata.DATA_FINGERPRINT || 'legacy',
      summary_kpis: d.summary_kpis,
      model_metrics: d.model_eval.metrics,
      top5: d.sql_views.executive_top5.map((r) => ({
        rank: r.final_rank,
        site_id: r.site_id,
        site_name: r.site_name,
        composite_score: r.composite_score,
        npv_sub50_eok: r.npv_sub50_eok,
        irr_sub50_pct: r.irr_sub50_pct,
        pred_daily_kg: r.pred_daily_kg
      }))
    };
  } catch {
    return null;
  }
}

function runNodeScript(relScript, extraArgs = []) {
  execFileSync(process.execPath, [path.join(ROOT, relScript), ...extraArgs], {
    cwd: ROOT,
    stdio: 'inherit'
  });
}

function buildChangeReport({ executedAt, triggerReason, prevSnap, nextSnap, ingestSummary, hashBefore, hashAfter }) {
  const lines = [
    '# 자율 분석 에이전트 실행 리포트 (Autonomous Change & Re-Analysis Report)',
    '',
    `- **실행 시각**: \`${executedAt}\``,
    `- **트리거 사유**: \`${triggerReason}\``,
    `- **데이터 해시(SHA-256)**: \`${hashBefore || 'none'}\` → \`${hashAfter}\``,
    `- **신규 유입 처리**: 성공 \`${ingestSummary.processed.length}건\` / 격리(오류) \`${ingestSummary.quarantined.length}건\``,
    '',
    '## 1. 주요 KPI 변화 (Before vs After)',
    '| 지표 | 이전 값 | 갱신 값 | 변화량 |',
    '|---|---:|---:|---:|'
  ];

  const kpiRows = [
    ['전체 후보지 수', prevSnap?.summary_kpis?.candidate_total, nextSnap.summary_kpis.candidate_total, '개소'],
    ['Tier 1 핵심공백 격자', prevSnap?.summary_kpis?.tier1_gap_cell_count, nextSnap.summary_kpis.tier1_gap_cell_count, '격자'],
    ['예측 모델 CV R²', prevSnap?.model_metrics?.cv_r2, nextSnap.model_metrics.cv_r2, ''],
    ['Top 5 합산 연매출', prevSnap?.summary_kpis?.top5_total_annual_rev_eok, nextSnap.summary_kpis.top5_total_annual_rev_eok, '억'],
    ['Top 5 합산 NPV (50%)', prevSnap?.summary_kpis?.top5_total_npv_sub50_eok, nextSnap.summary_kpis.top5_total_npv_sub50_eok, '억'],
    ['Top 5 평균 IRR (50%)', prevSnap?.summary_kpis?.top5_avg_irr_sub50, nextSnap.summary_kpis.top5_avg_irr_sub50, '%']
  ];

  for (const [label, oldV, newV, unit] of kpiRows) {
    const delta = oldV !== undefined && oldV !== null ? Number((newV - oldV).toFixed(3)) : 0;
    const dStr = oldV === undefined ? '초기 기준' : (delta === 0 ? '변동 없음' : `${delta > 0 ? '+' : ''}${delta}${unit}`);
    lines.push(`| ${label} | ${oldV ?? '-'}${oldV !== undefined ? unit : ''} | **${newV}${unit}** | ${dStr} |`);
  }

  lines.push('', '## 2. 최종 추천 후보지 Top 5 변동 추적', '| 순위 | 후보지명 (ID) | 이전 순위 | 예측(kg/일) | NPV(50%) | IRR(50%) | 종합점수 |', '|---:|---|---:|---:|---:|---:|---:|');
  const prevRankMap = new Map((prevSnap?.top5 || []).map((r) => [r.site_id, r.rank]));
  for (const r of nextSnap.top5) {
    const oldRank = prevRankMap.get(r.site_id);
    const rankLabel = !prevSnap ? '기준' : (oldRank === undefined ? 'NEW 진입!' : (oldRank === r.rank ? `유지 (#${oldRank})` : `#${oldRank} → #${r.rank}`));
    lines.push(`| **#${r.rank}** | **${r.site_name}** (\`${r.site_id}\`) | ${rankLabel} | ${r.pred_daily_kg} | +${r.npv_sub50_eok}억 | ${r.irr_sub50_pct}% | **${r.composite_score}** |`);
  }

  if (ingestSummary.processed.length) {
    lines.push('', '## 3. 자동 반영된 유입 파일');
    for (const p of ingestSummary.processed) {
      lines.push(`- \`${p.file}\`: ${JSON.stringify(p.detail)}`);
    }
  }
  if (ingestSummary.quarantined.length) {
    lines.push('', '## 4. 스키마 검증 실패 격리 파일 (Quarantine)');
    for (const q of ingestSummary.quarantined) {
      lines.push(`- \`${q.file}\` → 사유: ${q.reason}`);
    }
  }
  return lines.join('\n') + '\n';
}

async function runCycle({ force = false, regenerateSeed = false, triggerReason = 'scheduled_or_manual' } = {}) {
  ensureDirs();
  const executedAt = new Date().toISOString();

  await syncRemoteFeedIfConfigured();
  const ingestSummary = ingestIncomingFiles();

  let prevState = null;
  if (fs.existsSync(PATHS.stateFile)) {
    try { prevState = JSON.parse(fs.readFileSync(PATHS.stateFile, 'utf8')); } catch {}
  }

  const hashBefore = prevState?.workspace_hash || null;
  const currentHash = computeWorkspaceHash();
  const hasChanges = force || regenerateSeed || ingestSummary.processed.length > 0 || currentHash !== hashBefore;

  if (!hasChanges) {
    console.log(`[Agent] No data/rule changes detected (hash=${currentHash}). Skipping re-analysis.`);
    return { ran: false, hash: currentHash };
  }

  const prevSnap = readPreviousSnapshot();
  console.log(`[Agent] Change detected (${hashBefore || 'init'} -> ${currentHash}). Running autonomous re-analysis pipeline...`);

  // 1. Run core analytical pipeline
  runNodeScript('scripts/run_pipeline.mjs', regenerateSeed ? ['--regenerate-seed'] : []);
  // 2. Run QA, SQLite parity, KGS regression tests & package v1 dist/
  runNodeScript('scripts/verify_outputs.mjs');
  // 3. Build v2 Naver Maps dual-engine dist_v2/
  runNodeScript('scripts/build_v2.mjs');
  // 4. Rebuild PPTX automatically if pptxgenjs is available
  try {
    const pptxModulePath = path.resolve(ROOT, '../node_modules/pptxgenjs');
    const localPptxPath = path.resolve(ROOT, 'node_modules/pptxgenjs');
    if (fs.existsSync(pptxModulePath) || fs.existsSync(localPptxPath)) {
      runNodeScript('scripts/build_pptx.mjs');
    }
  } catch (err) {
    console.warn(`[Agent] PPTX rebuild skipped (${err.message})`);
  }

  const hashAfter = computeWorkspaceHash();
  const nextSnap = readPreviousSnapshot();

  const reportMd = buildChangeReport({
    executedAt,
    triggerReason: ingestSummary.processed.length ? 'incoming_data_ingested' : triggerReason,
    prevSnap,
    nextSnap,
    ingestSummary,
    hashBefore,
    hashAfter
  });
  fs.writeFileSync(PATHS.reportFile, reportMd, 'utf8');

  const newState = {
    last_executed_at: executedAt,
    workspace_hash: hashAfter,
    trigger_reason: ingestSummary.processed.length ? 'incoming_data_ingested' : triggerReason,
    candidate_total: nextSnap.summary_kpis.candidate_total,
    top5_ids: nextSnap.top5.map((t) => t.site_id),
    last_ingest: ingestSummary
  };
  fs.writeFileSync(PATHS.stateFile, JSON.stringify(newState, null, 2), 'utf8');

  let logs = [];
  if (fs.existsSync(PATHS.logFile)) {
    try { logs = JSON.parse(fs.readFileSync(PATHS.logFile, 'utf8')); } catch {}
  }
  logs.unshift({
    executed_at: executedAt,
    trigger_reason: newState.trigger_reason,
    hash_before: hashBefore,
    hash_after: hashAfter,
    ingested_count: ingestSummary.processed.length,
    quarantined_count: ingestSummary.quarantined.length,
    top5: nextSnap.top5
  });
  fs.writeFileSync(PATHS.logFile, JSON.stringify(logs.slice(0, 30), null, 2), 'utf8');

  console.log(`[Agent] Autonomous re-analysis complete! Report saved to: ${path.relative(ROOT, PATHS.reportFile)}`);
  return { ran: true, hash: hashAfter, reportMd };
}

async function startWatchMode() {
  const intervalSec = Math.max(5, Number(process.env.AGENT_POLL_SECONDS || 10));
  console.log(`[Agent] Starting continuous watch daemon (poll every ${intervalSec}s)...`);
  console.log(`[Agent] Watching: data/raw/ & data/incoming/`);
  await runCycle({ force: false, triggerReason: 'watch_startup' });

  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runCycle({ force: false, triggerReason: 'watch_poll_detected_change' });
    } catch (err) {
      console.error(`[Agent] Cycle error (protected, keeping watcher alive): ${err.message}`);
    } finally {
      running = false;
    }
  }, intervalSec * 1000);
}

const cliArgs = new Set(process.argv.slice(2));
if (cliArgs.has('--watch')) {
  startWatchMode();
} else {
  runCycle({
    force: cliArgs.has('--force'),
    regenerateSeed: cliArgs.has('--regenerate-seed'),
    triggerReason: cliArgs.has('--force') ? 'manual_force' : 'cli_once'
  }).catch((err) => {
    console.error('[Agent] Fatal error:', err);
    process.exit(1);
  });
}
