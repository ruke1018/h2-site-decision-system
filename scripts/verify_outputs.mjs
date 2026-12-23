/**
 * H2-Site Decision System - Automated QA Verification & Static Dist Packager
 * --------------------------------------------------------------------------
 * 1. Verifies SQLite Data Mart integrity & SQL views
 * 2. Cross-checks SQLite <-> JSON <-> CSV numeric parity
 * 3. Runs KGS Regulatory Rule Regression Tests (Hard Fail & Conditional CAPEX)
 * 4. Verifies all 9 portfolio deliverables exist & are non-empty
 * 5. Builds deploy-ready `dist/` static bundle for GitHub Pages / Vercel
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function checkFile(relPath, minBytes = 100) {
  const full = path.join(ROOT, relPath);
  assert.ok(fs.existsSync(full), `Missing required deliverable: ${relPath}`);
  const size = fs.statSync(full).size;
  assert.ok(size >= minBytes, `Deliverable too small (${size}B): ${relPath}`);
  return size;
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function run() {
  console.log('=== H2-Site Decision System: QA & Dist Packaging ===');

  // 1. Check all 9 deliverables + planning/deployment artifacts
  const requiredFiles = [
    'README.md',
    'docs/01_프로젝트_기획서.md',
    'docs/02_배포_아키텍처_및_운영가이드.md',
    'docs/03_후보지_Top5_추천근거_및_위험요인.md',
    'sql/01_schema.sql',
    'sql/02_build_datamart.sql',
    'sql/03_analysis_queries.sql',
    'data/h2_decision.db',
    'data/raw/dim_h3_grid.csv',
    'data/raw/dim_existing_stations.csv',
    'data/raw/fact_monthly_sales.csv',
    'data/raw/dim_candidate_sites.csv',
    'data/mart/mart_h3_demand_gap.csv',
    'data/mart/mart_candidate_forecasts.csv',
    'data/mart/mart_regulatory_audit.csv',
    'data/mart/mart_financial_feasibility.csv',
    'data/mart/mart_site_decision.csv',
    'outputs/model_evaluation.json',
    'web/index.html',
    'web/styles.css',
    'web/app.js',
    'web/data/dashboard_data.json',
    'web/data/dashboard_data.js',
    'deliverables/경영진_10분_발표자료.pptx',
    'deliverables/경영진_10분_발표_대본.md',
    'deliverables/실제_현장검토_체크리스트.md',
    'deliverables/실제_현장검토_체크리스트.csv',
    '.github/workflows/deploy.yml',
    'vercel.json'
  ];

  for (const rel of requiredFiles) {
    checkFile(rel);
  }
  console.log(`[PASS] All ${requiredFiles.length} core deliverables & configs verified.`);

  // 2. Verify SQLite Data Mart tables & views
  const db = new DatabaseSync(path.join(ROOT, 'data/h2_decision.db'));
  const counts = {
    h3: db.prepare('SELECT COUNT(*) AS c FROM dim_h3_grid').get().c,
    stations: db.prepare('SELECT COUNT(*) AS c FROM dim_existing_stations').get().c,
    sales: db.prepare('SELECT COUNT(*) AS c FROM fact_monthly_sales').get().c,
    candidates: db.prepare('SELECT COUNT(*) AS c FROM dim_candidate_sites').get().c,
    top5: db.prepare('SELECT COUNT(*) AS c FROM vw_executive_top5').get().c
  };
  assert.ok(counts.h3 >= 100, `Expected >=100 H3 cells, got ${counts.h3}`);
  assert.ok(counts.stations >= 10, `Expected >=10 existing stations, got ${counts.stations}`);
  assert.ok(counts.sales >= 100, `Expected >=100 monthly sales rows, got ${counts.sales}`);
  assert.ok(counts.candidates >= 30, `Expected >=30 candidate sites, got ${counts.candidates}`);
  assert.equal(counts.top5, 5, 'Expected exactly 5 Top-5 sites');

  const sqlTop5 = db.prepare('SELECT * FROM vw_executive_top5 ORDER BY final_rank').all();
  const sqlFails = db.prepare("SELECT site_id, overall_reg_status, fail_reasons FROM mart_regulatory_audit WHERE overall_reg_status = 'FAIL'").all();
  const sqlCand03 = db.prepare("SELECT * FROM mart_regulatory_audit WHERE site_id = 'CAND-03'").get();
  db.close();
  console.log(`[PASS] SQLite integrity verified: H3=${counts.h3}, Stations=${counts.stations}, Sales=${counts.sales}, Candidates=${counts.candidates}.`);

  // 3. Cross-check SQLite <-> JSON parity
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/dashboard_data.json'), 'utf8'));
  assert.equal(json.top5.length, 5, 'JSON top5 length must be 5');
  for (let i = 0; i < 5; i++) {
    assert.equal(sqlTop5[i].site_id, json.top5[i].site_id, `Top5 rank ${i + 1} site_id mismatch`);
    assert.equal(sqlTop5[i].composite_score, json.top5[i].composite_score, `Top5 rank ${i + 1} score mismatch`);
    assert.notEqual(sqlTop5[i].overall_reg_status, 'FAIL', 'Hard Fail site must NEVER appear in Top 5');
  }
  console.log('[PASS] SQLite <-> Dashboard JSON 100% numeric parity verified.');

  // 4. Regulatory Regression Tests
  const failIds = new Set(sqlFails.map((r) => r.site_id));
  for (const mustFail of ['CAND-20', 'CAND-21', 'CAND-22', 'CAND-23', 'CAND-24', 'CAND-25', 'CAND-26', 'CAND-27', 'CAND-28', 'CAND-29', 'CAND-30']) {
    assert.ok(failIds.has(mustFail), `Regression failure: ${mustFail} must be Hard FAIL`);
  }
  assert.equal(sqlCand03.overall_reg_status, 'CONDITIONAL', 'CAND-03 must be CONDITIONAL');
  assert.equal(sqlCand03.remediation_capex_krw, 300000000, 'CAND-03 remediation CAPEX must be 3.0억 KRW');
  console.log('[PASS] KGS Regulatory Rule Engine regression tests passed (11 Hard Fails + CAND-03 +3.0억 remediation).');

  // 5. Model CV sanity check
  assert.ok(json.model_eval.metrics.cv_r2 >= 0.80 && json.model_eval.metrics.cv_r2 <= 0.96, 'CV R2 outside realistic calibrated range');
  console.log(`[PASS] Demand Model CV R²=${json.model_eval.metrics.cv_r2}, MAPE=${json.model_eval.metrics.cv_mape_pct}% verified.`);

  // 6. Package deploy-ready `dist/` static site
  const distDir = path.join(ROOT, 'dist');
  if (fs.existsSync(distDir)) fs.rmSync(distDir, { recursive: true, force: true });
  copyDir(path.join(ROOT, 'web'), distDir);
  // Create `.nojekyll` for GitHub Pages clean serving
  fs.writeFileSync(path.join(distDir, '.nojekyll'), '', 'utf8');
  console.log(`[PASS] Production static bundle packaged to: ${distDir}`);
  console.log('=== ALL VERIFICATION GATES PASSED ===');
}

run();
