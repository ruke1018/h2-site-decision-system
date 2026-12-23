/**
 * H2-Site Decision System - End-to-End Deterministic Analytical Pipeline
 * ----------------------------------------------------------------------
 * Executes:
 *   1. Deterministic synthetic/benchmark raw dataset generation (SEED = 2026)
 *   2. SQLite Data Mart build via sql/01_schema.sql & sql/02_build_datamart.sql
 *   3. H3 Resolution-7 Hexagonal Spatial Demand-Gap Analysis
 *   4. Ridge Regression Demand & Revenue Forecasting with 5-Fold GroupKFold CV
 *   5. KGS / Building / Road / Safety Regulatory Rule Engine (Hard Fail / Conditional / Pass)
 *   6. 10-Year DCF Financial Model (CAPEX, OPEX, Subsidy 0/50/70%, NPV, IRR, Payback, BEP, Sensitivity)
 *   7. Composite Scoring, Top 5 Ranking, CSV/JSON/SQLite/Web-Bundle Export
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// ============================================================================
// 0. Configuration & Deterministic PRNG (Mulberry32)
// ============================================================================
const CONFIG = {
  RUN_ID: 'H2DS-2026-V1-001',
  EXECUTED_AT: '2026-12-22T09:00:00+09:00',
  SEED: 2026,
  DATA_VERSION: 'BENCHMARK-SYNTH-2026.12',
  MODEL_VERSION: 'RIDGE-GKF5-v1.0',
  DETOUR_FACTOR: 1.28,          // 직선거리 -> 추정 도로거리 우회계수
  WACC: 0.075,                  // 할인율 7.5%
  HORIZON_YEARS: 10,            // 투자분석 기간 10년
  BASE_SUBSIDY_RATE: 0.50,      // 기본 국고보조금 50% (0% / 50% / 70% 시나리오 비교)
  SELLING_PRICE_GENERAL: 10200, // 일반형 판매단가 (원/kg, 국내 평균 기준)
  SELLING_PRICE_COMMERCIAL: 10400, // 상용대용량 판매단가 (원/kg, 상용·고압충전 기준)
  H2_COST_TUBE: 6950,           // 튜브트레일러 수소 매입원가 (원/kg)
  H2_COST_PIPE: 6050,           // 배관연계 수소 매입원가 (원/kg)
  VAR_POWER_COST: 320,          // 압축·냉각 전력 및 소모품 변동비 (원/kg)
  RIDGE_LAMBDA: 1.2,            // L2 정규화 강도
  DISCLAIMER:
    '본 데이터셋은 국내 공공데이터(H2NBIZ·국토부·VWorld·KGS 기준) 스키마와 공표 벤치마크 파라미터를 반영해 시드(2026) 기반으로 생성한 포트폴리오 시연용 합성 데이터이며, 도로 이동거리는 직선거리×1.28 추정치입니다.'
};

function createRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createNormalRng(rng) {
  return function randn(mean = 0, std = 1) {
    let u = 0;
    let v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return mean + std * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  };
}

const rng = createRng(CONFIG.SEED);
const randn = createNormalRng(rng);

// ============================================================================
// Utility Functions
// ============================================================================
function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function round(val, digits = 2) {
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371.0;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function estRoadKm(lat1, lng1, lat2, lng2) {
  return haversineKm(lat1, lng1, lat2, lng2) * CONFIG.DETOUR_FACTOR;
}

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function writeCsv(filePath, rows) {
  if (!rows || rows.length === 0) return;
  ensureDir(path.dirname(filePath));
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(','));
  }
  fs.writeFileSync(filePath, '\uFEFF' + lines.join('\n'), 'utf8');
}

function parseCsvText(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const rows = [];
  let cur = '';
  let inQuotes = false;
  let row = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cur);
        cur = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && clean[i + 1] === '\n') i++;
        row.push(cur);
        if (row.some((cell) => cell !== '')) rows.push(row);
        row = [];
        cur = '';
      } else {
        cur += ch;
      }
    }
  }
  row.push(cur);
  if (row.some((cell) => cell !== '')) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] !== undefined ? cols[idx] : '';
    });
    return obj;
  });
}

function readCsvTyped(filePath, numFields, intFields = []) {
  const raw = parseCsvText(fs.readFileSync(filePath, 'utf8'));
  const numSet = new Set(numFields);
  const intSet = new Set(intFields);
  return raw.map((r) => {
    const out = { ...r };
    for (const k of Object.keys(out)) {
      if (intSet.has(k)) out[k] = parseInt(out[k], 10);
      else if (numSet.has(k)) out[k] = parseFloat(out[k]);
    }
    return out;
  });
}

function computeRawFingerprint(rawPaths) {
  const hash = crypto.createHash('sha256');
  for (const p of rawPaths) {
    hash.update(path.basename(p));
    hash.update(fs.readFileSync(p));
  }
  return hash.digest('hex').slice(0, 12);
}

// ============================================================================
// 1. Corridor Hub Definitions & H3-Compatible Resolution-7 Hex Grid Generation
// ============================================================================
const HUBS = [
  { sido: '경기도', sigungu: '평택시', corridor: '경부·서해안 물류축', lat: 36.992, lng: 127.112, fcevP: 195, fcevB: 16, aadt: 68000, ind: 88, com: 78, land: 1380000, pop: 1850 },
  { sido: '경기도', sigungu: '용인시', corridor: '수도권 남부 반도체축', lat: 37.234, lng: 127.201, fcevP: 185, fcevB: 13, aadt: 64000, ind: 84, com: 76, land: 1520000, pop: 2100 },
  { sido: '경기도', sigungu: '안성시', corridor: '평택제천 물류회랑', lat: 37.008, lng: 127.279, fcevP: 118, fcevB: 12, aadt: 54000, ind: 74, com: 58, land: 790000, pop: 760 },
  { sido: '충남', sigungu: '천안시', corridor: '경부 중부핵심축', lat: 36.815, lng: 127.114, fcevP: 175, fcevB: 15, aadt: 72000, ind: 82, com: 84, land: 1180000, pop: 1920 },
  { sido: '충남', sigungu: '아산시', corridor: '서부 첨단제조축', lat: 36.789, lng: 127.002, fcevP: 165, fcevB: 12, aadt: 49000, ind: 86, com: 68, land: 910000, pop: 1240 },
  { sido: '세종', sigungu: '세종시', corridor: '행복도시 BRT축', lat: 36.480, lng: 127.289, fcevP: 148, fcevB: 18, aadt: 46000, ind: 54, com: 80, land: 1290000, pop: 1680 },
  { sido: '대전', sigungu: '대전시', corridor: '대덕·광역 거점축', lat: 36.350, lng: 127.385, fcevP: 190, fcevB: 16, aadt: 66000, ind: 76, com: 88, land: 1450000, pop: 2850 },
  { sido: '충북', sigungu: '청주시', corridor: '오창·오송 바이오축', lat: 36.642, lng: 127.489, fcevP: 182, fcevB: 17, aadt: 63000, ind: 85, com: 82, land: 1060000, pop: 1790 },
  { sido: '충북', sigungu: '진천군', corridor: '중부 산단물류축', lat: 36.855, lng: 127.435, fcevP: 96, fcevB: 11, aadt: 47000, ind: 81, com: 52, land: 620000, pop: 540 },
  { sido: '충북', sigungu: '음성군', corridor: '중부·수소안전 클러스터', lat: 36.940, lng: 127.690, fcevP: 92, fcevB: 12, aadt: 44000, ind: 83, com: 50, land: 540000, pop: 490 },
  { sido: '충북', sigungu: '충주시', corridor: '중부내륙 기업도시축', lat: 36.991, lng: 127.926, fcevP: 108, fcevB: 10, aadt: 41000, ind: 72, com: 62, land: 590000, pop: 620 },
  { sido: '충북', sigungu: '제천시', corridor: '충북동북 내륙관문', lat: 37.132, lng: 128.191, fcevP: 78, fcevB: 8, aadt: 34000, ind: 64, com: 54, land: 460000, pop: 480 }
];

// Pointy-top hexagonal lattice (Res-7 scale: ~2.1km center spacing -> ~5.16 km2 effective coverage)
const HEX_RADIUS_KM = 1.45;
const KM_PER_DEG_LAT = 111.0;

function hexVertices(lat, lng, radiusKm = HEX_RADIUS_KM) {
  const kmPerDegLng = 111.0 * Math.cos((lat * Math.PI) / 180);
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    const dLat = (radiusKm * Math.sin(angle)) / KM_PER_DEG_LAT;
    const dLng = (radiusKm * Math.cos(angle)) / kmPerDegLng;
    pts.push([round(lat + dLat, 5), round(lng + dLng, 5)]);
  }
  return pts;
}

function generateH3Grid() {
  // Generate 14 hexagonal cells per hub (center + ring 1 [6] + selective ring 2 [7]) -> 168 cells total
  const axialOffsets = [
    [0, 0],
    [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1],
    [2, 0], [1, 1], [-1, 2], [-2, 1], [-2, 0], [-1, -1], [1, -2]
  ];

  const cells = [];
  let seq = 1;
  for (let hIdx = 0; hIdx < HUBS.length; hIdx++) {
    const hub = HUBS[hIdx];
    const kmPerDegLng = 111.0 * Math.cos((hub.lat * Math.PI) / 180);
    for (let oIdx = 0; oIdx < axialOffsets.length; oIdx++) {
      const [q, r] = axialOffsets[oIdx];
      const dxKm = HEX_RADIUS_KM * Math.sqrt(3) * (q + r / 2);
      const dyKm = HEX_RADIUS_KM * 1.5 * r;
      const lat = round(hub.lat + dyKm / KM_PER_DEG_LAT, 5);
      const lng = round(hub.lng + dxKm / kmPerDegLng, 5);
      const ringDist = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      const decay = ringDist === 0 ? 1.0 : ringDist === 1 ? 0.78 : 0.56;

      // Uber H3 Resolution-7 format style deterministic hex ID (starts with 8730...)
      const hexCode = (0x8730e1000000000n + BigInt(hIdx * 256 + oIdx * 16 + seq)).toString(16);
      const h3Index = hexCode;
      seq++;

      const noise = (s) => clamp(1 + randn(0, s), 0.65, 1.42);
      const fcevP = Math.max(8, Math.round(hub.fcevP * decay * noise(0.16)));
      const fcevB = Math.max(1, Math.round(hub.fcevB * (ringDist === 0 ? 1.0 : ringDist === 1 ? 0.85 : 0.68) * noise(0.18)));
      const aadt = Math.max(8500, Math.round(hub.aadt * (0.72 + 0.28 * decay) * noise(0.14)));
      const indIdx = round(clamp(hub.ind * (ringDist === 1 ? 1.04 : decay) * noise(0.12), 18, 98), 1);
      const comIdx = round(clamp(hub.com * decay * noise(0.14), 15, 97), 1);
      const landPrice = Math.round((hub.land * (0.65 + 0.35 * decay) * noise(0.12)) / 10000) * 10000;
      const popDensity = round(Math.max(95, hub.pop * decay * noise(0.18)), 1);

      cells.push({
        h3_index: h3Index,
        region_sido: hub.sido,
        region_sigungu: hub.sigungu,
        corridor_zone: hub.corridor,
        center_lat: lat,
        center_lng: lng,
        hex_vertices_json: JSON.stringify(hexVertices(lat, lng)),
        fcev_passenger_cnt: fcevP,
        fcev_bus_truck_cnt: fcevB,
        aadt_traffic: aadt,
        industrial_idx: indIdx,
        commercial_idx: comIdx,
        land_price_krw_sqm: landPrice,
        population_density: popDensity
      });
    }
  }
  return cells;
}

function findNearestH3(lat, lng, h3Grid) {
  let best = h3Grid[0];
  let bestD = Infinity;
  for (const cell of h3Grid) {
    const d = haversineKm(lat, lng, cell.center_lat, cell.center_lng);
    if (d < bestD) {
      bestD = d;
      best = cell;
    }
  }
  return best.h3_index;
}

// ============================================================================
// 2. Existing 24 Benchmark Stations & 24-Month Sales Fact Table (576 rows)
// ============================================================================
function generateExistingStations(h3Grid) {
  const rawStations = [
    // 평택 (3)
    { id: 'ST-01', name: '평택 팽성 수소충전소', sido: '경기도', sigungu: '평택시', lat: 36.968, lng: 127.062, type: '일반형', supply: '튜브트레일러', cap: 350, disp: 2, yr: 2021 },
    { id: 'ST-02', name: '평택항 상용 수소교통기지', sido: '경기도', sigungu: '평택시', lat: 36.961, lng: 126.865, type: '상용대용량', supply: '배관연계', cap: 1100, disp: 4, yr: 2023 },
    { id: 'ST-03', name: '평택 송탄 도심충전소', sido: '경기도', sigungu: '평택시', lat: 37.074, lng: 127.065, type: '일반형', supply: '튜브트레일러', cap: 320, disp: 2, yr: 2022 },
    // 용인 (2)
    { id: 'ST-04', name: '용인 기흥 복합충전소', sido: '경기도', sigungu: '용인시', lat: 37.274, lng: 127.115, type: '일반형', supply: '튜브트레일러', cap: 360, disp: 2, yr: 2021 },
    { id: 'ST-05', name: '용인 에버랜드 외곽충전소', sido: '경기도', sigungu: '용인시', lat: 37.288, lng: 127.224, type: '일반형', supply: '튜브트레일러', cap: 300, disp: 1, yr: 2022 },
    // 안성 (1 - 고속도로 휴게소 1개소뿐, 일반 도심·물류 공백!)
    { id: 'ST-06', name: '안성 경부하행 휴게소충전소', sido: '경기도', sigungu: '안성시', lat: 37.062, lng: 127.168, type: '일반형', supply: '튜브트레일러', cap: 280, disp: 1, yr: 2020 },
    // 천안 (3)
    { id: 'ST-07', name: '천안 시청권 수소충전소', sido: '충남', sigungu: '천안시', lat: 36.814, lng: 127.105, type: '일반형', supply: '튜브트레일러', cap: 350, disp: 2, yr: 2021 },
    { id: 'ST-08', name: '천안 입장 경부휴게소', sido: '충남', sigungu: '천안시', lat: 36.912, lng: 127.185, type: '일반형', supply: '튜브트레일러', cap: 300, disp: 1, yr: 2020 },
    { id: 'ST-09', name: '천안 풍세 산단충전소', sido: '충남', sigungu: '천안시', lat: 36.731, lng: 127.129, type: '상용대용량', supply: '튜브트레일러', cap: 850, disp: 3, yr: 2024 },
    // 아산 (2)
    { id: 'ST-10', name: '아산 초사 도심충전소', sido: '충남', sigungu: '아산시', lat: 36.759, lng: 127.018, type: '일반형', supply: '튜브트레일러', cap: 340, disp: 2, yr: 2021 },
    { id: 'ST-11', name: '아산 인주 산업충전소', sido: '충남', sigungu: '아산시', lat: 36.872, lng: 126.916, type: '상용대용량', supply: '배관연계', cap: 950, disp: 3, yr: 2023 },
    // 세종 (2)
    { id: 'ST-12', name: '세종 어진 정부청사충전소', sido: '세종', sigungu: '세종시', lat: 36.504, lng: 127.265, type: '일반형', supply: '튜브트레일러', cap: 340, disp: 2, yr: 2020 },
    { id: 'ST-13', name: '세종 대평 버스차고지충전소', sido: '세종', sigungu: '세종시', lat: 36.471, lng: 127.278, type: '상용대용량', supply: '튜브트레일러', cap: 900, disp: 3, yr: 2023 },
    // 대전 (4)
    { id: 'ST-14', name: '대전 학하 도심충전소', sido: '대전', sigungu: '대전시', lat: 36.332, lng: 127.309, type: '일반형', supply: '튜브트레일러', cap: 360, disp: 2, yr: 2020 },
    { id: 'ST-15', name: '대전 신대 상용충전소', sido: '대전', sigungu: '대전시', lat: 36.395, lng: 127.428, type: '상용대용량', supply: '튜브트레일러', cap: 950, disp: 3, yr: 2022 },
    { id: 'ST-16', name: '대전 낭월 남부충전소', sido: '대전', sigungu: '대전시', lat: 36.283, lng: 127.462, type: '일반형', supply: '튜브트레일러', cap: 320, disp: 2, yr: 2022 },
    { id: 'ST-17', name: '대전 자운대 서북충전소', sido: '대전', sigungu: '대전시', lat: 36.387, lng: 127.351, type: '일반형', supply: '튜브트레일러', cap: 340, disp: 2, yr: 2023 },
    // 청주 (3)
    { id: 'ST-18', name: '청주 내수 북부충전소', sido: '충북', sigungu: '청주시', lat: 36.717, lng: 127.542, type: '일반형', supply: '튜브트레일러', cap: 340, disp: 2, yr: 2020 },
    { id: 'ST-19', name: '청주 도원 서부충전소', sido: '충북', sigungu: '청주시', lat: 36.609, lng: 127.421, type: '일반형', supply: '튜브트레일러', cap: 350, disp: 2, yr: 2021 },
    { id: 'ST-20', name: '청주 가로수길 복합충전소', sido: '충북', sigungu: '청주시', lat: 36.631, lng: 127.434, type: '상용대용량', supply: '튜브트레일러', cap: 880, disp: 3, yr: 2023 },
    // 진천 (1)
    { id: 'ST-21', name: '진천 덕산 소형충전소', sido: '충북', sigungu: '진천군', lat: 36.901, lng: 127.529, type: '일반형', supply: '튜브트레일러', cap: 260, disp: 1, yr: 2022 },
    // 음성 (1)
    { id: 'ST-22', name: '음성 생극 외곽충전소', sido: '충북', sigungu: '음성군', lat: 37.024, lng: 127.638, type: '일반형', supply: '튜브트레일러', cap: 280, disp: 1, yr: 2021 },
    // 충주 (1)
    { id: 'ST-23', name: '충주 연수 도심충전소', sido: '충북', sigungu: '충주시', lat: 36.993, lng: 127.943, type: '상용대용량', supply: '배관연계', cap: 820, disp: 3, yr: 2022 },
    // 제천 (1)
    { id: 'ST-24', name: '제천 봉양 서부충전소', sido: '충북', sigungu: '제천시', lat: 37.131, lng: 128.117, type: '일반형', supply: '튜브트레일러', cap: 260, disp: 1, yr: 2023 }
  ];

  return rawStations.map((s) => ({
    station_id: s.id,
    station_name: s.name,
    region_sido: s.sido,
    region_sigungu: s.sigungu,
    lat: s.lat,
    lng: s.lng,
    h3_index: findNearestH3(s.lat, s.lng, h3Grid),
    station_type: s.type,
    supply_mode: s.supply,
    daily_capacity_kg: s.cap,
    dispenser_cnt: s.disp,
    open_year: s.yr,
    selling_price_krw_kg: s.type === '상용대용량' ? CONFIG.SELLING_PRICE_COMMERCIAL : CONFIG.SELLING_PRICE_GENERAL,
    h2_cost_krw_kg: s.supply === '배관연계' ? CONFIG.H2_COST_PIPE : CONFIG.H2_COST_TUBE
  }));
}

function computeSpatialFeaturesAt(lat, lng, h3Grid, existingStations, excludeStationId = null) {
  let fcev10km = 0;
  let bus10km = 0;
  let aadtWeightedSum = 0;
  let weightSum = 0;
  let indWeightedSum = 0;

  for (const cell of h3Grid) {
    const roadKm = estRoadKm(lat, lng, cell.center_lat, cell.center_lng);
    if (roadKm <= 12.0) {
      const w = Math.exp(-roadKm / 6.5);
      fcev10km += cell.fcev_passenger_cnt * w;
      bus10km += cell.fcev_bus_truck_cnt * w;
      aadtWeightedSum += cell.aadt_traffic * w;
      indWeightedSum += cell.industrial_idx * w;
      weightSum += w;
    }
  }
  if (weightSum === 0) {
    // fallback to nearest cell
    const nearest = h3Grid.reduce((acc, c) => {
      const d = estRoadKm(lat, lng, c.center_lat, c.center_lng);
      return d < acc.d ? { d, c } : acc;
    }, { d: Infinity, c: h3Grid[0] }).c;
    fcev10km = nearest.fcev_passenger_cnt;
    bus10km = nearest.fcev_bus_truck_cnt;
    aadtWeightedSum = nearest.aadt_traffic;
    indWeightedSum = nearest.industrial_idx;
    weightSum = 1;
  }

  let nearestCompKm = 40.0;
  let competitorGravity = 0;
  for (const st of existingStations) {
    if (st.station_id === excludeStationId) continue;
    const d = estRoadKm(lat, lng, st.lat, st.lng);
    if (d < nearestCompKm) nearestCompKm = d;
    competitorGravity += Math.exp(-d / 8.0);
  }

  return {
    fcev_10km_cnt: Math.round(fcev10km),
    bus_truck_10km_cnt: Math.round(bus10km),
    aadt_local: Math.round(aadtWeightedSum / weightSum),
    industrial_local: round(indWeightedSum / weightSum, 1),
    nearest_comp_km: round(nearestCompKm, 2),
    competitor_gravity: round(competitorGravity, 3)
  };
}

function generateMonthlySales(stations, h3Grid) {
  const months = [];
  for (let y = 2024; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      if ((y === 2024 && m < 11) || (y === 2026 && m > 10)) continue;
      months.push(`${y}-${String(m).padStart(2, '0')}`);
    }
  }
  // 24 months: 2024-11 .. 2026-10
  const seasonalFactor = {
    1: 0.94, 2: 0.92, 3: 0.99, 4: 1.03, 5: 1.06, 6: 1.04,
    7: 1.01, 8: 1.02, 9: 1.04, 10: 1.05, 11: 0.97, 12: 0.93
  };

  const rows = [];
  for (const st of stations) {
    const feat = computeSpatialFeaturesAt(st.lat, st.lng, h3Grid, stations, st.station_id);
    const isCommercial = st.station_type === '상용대용량' ? 1 : 0;
    const isPipe = st.supply_mode === '배관연계' ? 1 : 0;

    // Ground-truth structural demand generator (with realistic noise)
    const baseDailyKg =
      35 +
      0.19 * feat.fcev_10km_cnt +
      5.2 * feat.bus_truck_10km_cnt +
      0.0014 * feat.aadt_local +
      0.75 * feat.industrial_local +
      3.1 * Math.min(feat.nearest_comp_km, 25) -
      14.0 * feat.competitor_gravity +
      340.0 * isCommercial +
      45.0 * isPipe;

    months.forEach((ym, idx) => {
      const mNum = Number(ym.split('-')[1]);
      // Steady 13.5% annualized fleet growth over 24 months
      const trend = 0.89 + (idx / 23) * 0.22;
      const seas = seasonalFactor[mNum];
      const rawDaily = baseDailyKg * trend * seas + randn(0, 14.5);
      const dailyAvgKg = round(clamp(rawDaily, 85, st.daily_capacity_kg * 0.96), 1);
      const opDays = mNum === 2 ? 27 : 29 + (idx % 2 === 0 ? 1 : 0);
      const dispensedKg = round(dailyAvgKg * opDays, 1);
      const revenueKrw = Math.round(dispensedKg * st.selling_price_krw_kg);
      const busShare = round(
        clamp((isCommercial ? 54 : 18) + (feat.bus_truck_10km_cnt * 0.28) + randn(0, 3.2), 8, 78),
        1
      );
      const downtimeHr = round(Math.max(1.5, (isPipe ? 4.5 : 8.5) + (dailyAvgKg / st.daily_capacity_kg) * 9 + randn(0, 2.8)), 1);
      const utilPct = round((dailyAvgKg / st.daily_capacity_kg) * 100, 1);

      rows.push({
        sale_ym: ym,
        station_id: st.station_id,
        dispensed_kg: dispensedKg,
        daily_avg_kg: dailyAvgKg,
        revenue_krw: revenueKrw,
        bus_share_pct: busShare,
        operating_days: opDays,
        downtime_hours: downtimeHr,
        utilization_pct: utilPct
      });
    });
  }
  return rows;
}

// ============================================================================
// 3. 30 Realistic Candidate Sites Across the Corridor
// ============================================================================
function generateCandidateSites(h3Grid) {
  const candidates = [
    // --- Strong & Strategic Candidates (Pass / Conditional) ---
    {
      id: 'CAND-01', name: '평택 고덕 물류복합 거점', sido: '경기도', sigungu: '평택시',
      addr: '경기도 평택시 고덕면 물류단지 진입대로변', lat: 37.044, lng: 127.041,
      type: '상용대용량', supply: '배관연계', zoning: '일반공업지역', area: 3100,
      lanes: 6, width: 25.0, turnOk: 1, d1: 58, d2: 42, dRail: 65, barrier: 1, minwon: 0,
      icKm: 2.1, hubKm: 4.5, landPrice: 1240000, owner: '산단지원부지',
      notes: '고덕산단 배후 수소배관 인접, 상용버스·화물차 대량 충전 최적화 부지'
    },
    {
      id: 'CAND-02', name: '청주 오창 테크노폴리스IC 거점', sido: '충북', sigungu: '청주시',
      addr: '충북 청주시 청원구 오창읍 중부고속도로 오창IC 인접', lat: 36.716, lng: 127.432,
      type: '상용대용량', supply: '튜브트레일러', zoning: '준공업지역', area: 2850,
      lanes: 6, width: 22.0, turnOk: 1, d1: 46, d2: 34, dRail: 80, barrier: 1, minwon: 1,
      icKm: 1.4, hubKm: 14.0, landPrice: 840000, owner: '산단지원부지',
      notes: '오창·오송 바이오·이차전지 통근 및 중부고속도로 물류 교차 핵심지'
    },
    {
      id: 'CAND-03', name: '안성 원곡 물류허브IC 부지', sido: '경기도', sigungu: '안성시',
      addr: '경기도 안성시 원곡면 서안성IC 물류단지 진입부', lat: 37.048, lng: 127.169,
      type: '상용대용량', supply: '튜브트레일러', zoning: '계획관리지역', area: 2600,
      lanes: 4, width: 18.0, turnOk: 1, d1: 24, d2: 19, dRail: 72, barrier: 1, minwon: 1,
      icKm: 1.2, hubKm: 16.5, landPrice: 720000, owner: '민간장기임차',
      notes: '평택제천·경부 연결 물류 공백지. 제1종 보호시설 24m로 방호벽 설치 시 법규 충족'
    },
    {
      id: 'CAND-04', name: '천안 성환 북부물류 회랑', sido: '충남', sigungu: '천안시',
      addr: '충남 천안시 서북구 성환읍 국도1호선 산업도로변', lat: 36.912, lng: 127.129,
      type: '상용대용량', supply: '배관연계', zoning: '일반공업지역', area: 2700,
      lanes: 6, width: 24.0, turnOk: 1, d1: 52, d2: 38, dRail: 58, barrier: 1, minwon: 1,
      icKm: 2.8, hubKm: 11.2, landPrice: 890000, owner: '산단지원부지',
      notes: '평택–천안 광역 통근·물류 병목 해소, 국도1호선·국가산단 배후 수요 우수'
    },
    {
      id: 'CAND-05', name: '음성 대소 중부물류 거점', sido: '충북', sigungu: '음성군',
      addr: '충북 음성군 대소면 대소IC 산업유통단지 내', lat: 36.968, lng: 127.498,
      type: '상용대용량', supply: '튜브트레일러', zoning: '일반공업지역', area: 2900,
      lanes: 4, width: 20.0, turnOk: 1, d1: 64, d2: 45, dRail: 90, barrier: 1, minwon: 0,
      icKm: 1.6, hubKm: 18.0, landPrice: 510000, owner: '지자체공유지',
      notes: '진천·음성 광역산단 및 충북혁신도시 공백 해소, 지자체 공유지로 토지비 부담 최소화'
    },
    {
      id: 'CAND-06', name: '용인 남사 반도체클러스터 진입부', sido: '경기도', sigungu: '용인시',
      addr: '경기도 용인시 처인구 남사읍 지방도 321호선변', lat: 37.148, lng: 127.162,
      type: '상용대용량', supply: '튜브트레일러', zoning: '자연녹지지역', area: 2500,
      lanes: 4, width: 17.5, turnOk: 1, d1: 22, d2: 18, dRail: 68, barrier: 1, minwon: 2,
      icKm: 2.6, hubKm: 19.5, landPrice: 1180000, owner: '민간매입',
      notes: '용인 남부 수요공백 우수하나 토지비 높음 및 방호벽·가감속차로 보완 필요'
    },
    {
      id: 'CAND-07', name: '세종 북부 조치원 광역환승지', sido: '세종', sigungu: '세종시',
      addr: '세종특별자치시 조치원읍 국도1호선 복합환승 인접', lat: 36.592, lng: 127.295,
      type: '상용대용량', supply: '튜브트레일러', zoning: '준공업지역', area: 2450,
      lanes: 6, width: 22.0, turnOk: 1, d1: 35, d2: 26, dRail: 44, barrier: 1, minwon: 2,
      icKm: 4.2, hubKm: 22.0, landPrice: 960000, owner: '지자체공유지',
      notes: '세종–청주–천안 광역 BRT 버스 연계 강점, 철도 인접 구간 안전검토 주의'
    },
    {
      id: 'CAND-08', name: '진천 신척·산수산단 중앙거점', sido: '충북', sigungu: '진천군',
      addr: '충북 진천군 덕산읍 신척산업단지 지원시설용지', lat: 36.879, lng: 127.465,
      type: '일반형', supply: '튜브트레일러', zoning: '일반공업지역', area: 1850,
      lanes: 4, width: 18.0, turnOk: 1, d1: 48, d2: 33, dRail: 85, barrier: 1, minwon: 0,
      icKm: 3.1, hubKm: 17.0, landPrice: 550000, owner: '산단지원부지',
      notes: '산단 출퇴근 승용·통근버스 수요 안정, 저비용 구축 가능'
    },
    {
      id: 'CAND-09', name: '대전 유성 북부 대덕특구 외곽', sido: '대전', sigungu: '대전시',
      addr: '대전시 유성구 관평동 북대전IC 외곽 산업도로변', lat: 36.425, lng: 127.386,
      type: '상용대용량', supply: '튜브트레일러', zoning: '준공업지역', area: 2350,
      lanes: 6, width: 24.0, turnOk: 1, d1: 21, d2: 17, dRail: 76, barrier: 1, minwon: 3,
      icKm: 1.5, hubKm: 21.0, landPrice: 1390000, owner: '민간매입',
      notes: '수요 매우 높으나 토지매입비 부담 및 주거단지 근접 민원 관리·방호벽 필수'
    },
    {
      id: 'CAND-10', name: '아산 탕정 디스플레이 배후부지', sido: '충남', sigungu: '아산시',
      addr: '충남 아산시 탕정면 산업단지 남측 간선도로', lat: 36.798, lng: 127.065,
      type: '일반형', supply: '배관연계', zoning: '일반공업지역', area: 1720,
      lanes: 4, width: 19.0, turnOk: 1, d1: 41, d2: 29, dRail: 62, barrier: 1, minwon: 1,
      icKm: 3.8, hubKm: 8.5, landPrice: 920000, owner: '산단지원부지',
      notes: '배관연계 원가절감 유리하나 천안·아산 기존 충전소와 일부 상권 중첩'
    },
    {
      id: 'CAND-11', name: '청주 오송 생명과학단지 진입부', sido: '충북', sigungu: '청주시',
      addr: '충북 청주시 흥덕구 오송읍 오송2산단 진입대로', lat: 36.628, lng: 127.326,
      type: '상용대용량', supply: '튜브트레일러', zoning: '준공업지역', area: 2550,
      lanes: 6, width: 23.0, turnOk: 1, d1: 38, d2: 28, dRail: 55, barrier: 1, minwon: 1,
      icKm: 3.4, hubKm: 19.0, landPrice: 980000, owner: '산단지원부지',
      notes: '오송역·생명과학단지·세종 연계 광역수요 양호'
    },
    {
      id: 'CAND-12', name: '충주 서충주신도시 기업도시IC', sido: '충북', sigungu: '충주시',
      addr: '충북 충주시 주덕읍 서충주IC 산업단지 외곽', lat: 36.968, lng: 127.786,
      type: '일반형', supply: '배관연계', zoning: '일반공업지역', area: 1950,
      lanes: 4, width: 18.0, turnOk: 1, d1: 55, d2: 39, dRail: 88, barrier: 1, minwon: 0,
      icKm: 1.9, hubKm: 9.2, landPrice: 520000, owner: '지자체공유지',
      notes: '충주 바이오가스 수소생산 연계 가능, 중부내륙 물류 보강 거점'
    },
    {
      id: 'CAND-13', name: '제천 제3산업단지 관문부지', sido: '충북', sigungu: '제천시',
      addr: '충북 제천시 봉양읍 제천IC·제3산단 진입부', lat: 37.149, lng: 128.152,
      type: '일반형', supply: '튜브트레일러', zoning: '일반공업지역', area: 1900,
      lanes: 4, width: 17.0, turnOk: 1, d1: 61, d2: 44, dRail: 92, barrier: 1, minwon: 0,
      icKm: 2.0, hubKm: 34.0, landPrice: 430000, owner: '지자체공유지',
      notes: '충북 동북부 충전 공백 해소, 단 초기 수요 규모와 튜브트레일러 운송거리 한계 존재'
    },
    {
      id: 'CAND-14', name: '평택 안중 서부역세권 외곽', sido: '경기도', sigungu: '평택시',
      addr: '경기도 평택시 안중읍 국도38호선 외곽', lat: 36.996, lng: 126.935,
      type: '일반형', supply: '튜브트레일러', zoning: '자연녹지지역', area: 1680,
      lanes: 4, width: 16.0, turnOk: 1, d1: 23, d2: 18, dRail: 60, barrier: 1, minwon: 1,
      icKm: 4.6, hubKm: 12.0, landPrice: 960000, owner: '민간장기임차',
      notes: '서해선 안중역 배후, 방호벽 조건부 통과 대상'
    },
    {
      id: 'CAND-15', name: '용인 양지 물류터미널 배후', sido: '경기도', sigungu: '용인시',
      addr: '경기도 용인시 처인구 양지면 영동고속도로 양지IC 인접', lat: 37.232, lng: 127.289,
      type: '상용대용량', supply: '튜브트레일러', zoning: '계획관리지역', area: 2400,
      lanes: 4, width: 16.5, turnOk: 1, d1: 26, d2: 20, dRail: 70, barrier: 1, minwon: 1,
      icKm: 1.8, hubKm: 25.0, landPrice: 1090000, owner: '민간장기임차',
      notes: '물류차량 유동 우수, 진출입 가감속차로 보완 및 방호벽 반영 필요'
    },
    {
      id: 'CAND-16', name: '천안 목천 동부국도 거점', sido: '충남', sigungu: '천안시',
      addr: '충남 천안시 동남구 목천읍 국도21호선변', lat: 36.774, lng: 127.224,
      type: '일반형', supply: '튜브트레일러', zoning: '자연녹지지역', area: 1600,
      lanes: 4, width: 15.5, turnOk: 1, d1: 27, d2: 21, dRail: 78, barrier: 1, minwon: 2,
      icKm: 2.4, hubKm: 20.5, landPrice: 780000, owner: '민간매입',
      notes: '독립기념관·동부권 보완 입지, 방호벽 조건부 및 일반형 수요 규모 보통'
    },
    {
      id: 'CAND-17', name: '음성 금왕 산업단지 북측', sido: '충북', sigungu: '음성군',
      addr: '충북 음성군 금왕읍 금왕테크노밸리 진입부', lat: 36.996, lng: 127.586,
      type: '일반형', supply: '튜브트레일러', zoning: '일반공업지역', area: 1760,
      lanes: 4, width: 18.0, turnOk: 1, d1: 52, d2: 36, dRail: 84, barrier: 1, minwon: 0,
      icKm: 3.5, hubKm: 22.0, landPrice: 490000, owner: '산단지원부지',
      notes: '인허가·토지비 우수하나 대소IC 거점 대비 광역 교통량 열위'
    },
    {
      id: 'CAND-18', name: '대전 동구 판암IC 외곽부지', sido: '대전', sigungu: '대전시',
      addr: '대전시 동구 삼정동 통영대전고속도로 판암IC 인근', lat: 36.318, lng: 127.466,
      type: '일반형', supply: '튜브트레일러', zoning: '자연녹지지역', area: 1520,
      lanes: 4, width: 16.0, turnOk: 1, d1: 19, d2: 15, dRail: 64, barrier: 1, minwon: 3,
      icKm: 1.7, hubKm: 27.0, landPrice: 1120000, owner: '민간매입',
      notes: '방호벽 및 민원차폐 보완 필요, 낭월 기존 충전소와 4.5km 근접 간섭'
    },
    {
      id: 'CAND-19', name: '안성 공도 도심외곽 복합지', sido: '경기도', sigungu: '안성시',
      addr: '경기도 안성시 공도읍 국도38호선변', lat: 37.001, lng: 127.175,
      type: '일반형', supply: '튜브트레일러', zoning: '계획관리지역', area: 1580,
      lanes: 4, width: 15.5, turnOk: 1, d1: 20, d2: 16, dRail: 71, barrier: 1, minwon: 3,
      icKm: 2.9, hubKm: 15.0, landPrice: 910000, owner: '민간매입',
      notes: '아파트 밀집지 인접으로 민원대응비 및 방호벽 보완 필요'
    },

    // --- Realistic Hard-Fail Disqualified Sites (11 sites: Proving KGS Rule Engine!) ---
    {
      id: 'CAND-20', name: '평택 비전동 도심 주거인접지', sido: '경기도', sigungu: '평택시',
      addr: '경기도 평택시 비전동 택지지구 인접 필지', lat: 37.002, lng: 127.106,
      type: '일반형', supply: '튜브트레일러', zoning: '제2종일반주거지역', area: 1450,
      lanes: 4, width: 16.0, turnOk: 1, d1: 11, d2: 9, dRail: 75, barrier: 0, minwon: 6,
      icKm: 5.2, hubKm: 9.0, landPrice: 1950000, owner: '민간매입',
      notes: '수요는 높으나 주거지역 행위제한 + 초등학교 11m 이격 미달(방호벽 불가)'
    },
    {
      id: 'CAND-21', name: '용인 수지 도심 이면부지', sido: '경기도', sigungu: '용인시',
      addr: '경기도 용인시 수지구 이면도로변 나대지', lat: 37.312, lng: 127.098,
      type: '일반형', supply: '튜브트레일러', zoning: '자연녹지지역', area: 1320,
      lanes: 2, width: 8.5, turnOk: 0, d1: 28, d2: 22, dRail: 80, barrier: 1, minwon: 4,
      icKm: 4.1, hubKm: 28.0, landPrice: 1840000, owner: '민간매입',
      notes: '왕복 2차로(폭 8.5m)로 대형 튜브트레일러 진입·회전반경 확보 불가'
    },
    {
      id: 'CAND-22', name: '천안 불당 상업지구 협소필지', sido: '충남', sigungu: '천안시',
      addr: '충남 천안시 서북구 불당동 상업지 인접', lat: 36.811, lng: 127.108,
      type: '일반형', supply: '튜브트레일러', zoning: '일반상업지역', area: 890,
      lanes: 4, width: 18.0, turnOk: 0, d1: 14, d2: 12, dRail: 82, barrier: 0, minwon: 5,
      icKm: 4.8, hubKm: 15.0, landPrice: 2250000, owner: '민간매입',
      notes: '부지면적 890m2(최소 1,200m2 미달) 및 제1종 보호시설 14m·방호벽 불가'
    },
    {
      id: 'CAND-23', name: '청주 가경 터미널 인근지', sido: '충북', sigungu: '청주시',
      addr: '충북 청주시 흥덕구 가경동 주거복합 인접', lat: 36.625, lng: 127.436,
      type: '상용대용량', supply: '튜브트레일러', zoning: '제3종일반주거지역', area: 2100,
      lanes: 6, width: 22.0, turnOk: 1, d1: 13, d2: 10, dRail: 66, barrier: 0, minwon: 7,
      icKm: 2.3, hubKm: 18.0, landPrice: 1720000, owner: '민간매입',
      notes: '주거지역 용도부적합 + 반경 300m 대단지 아파트·학교 7개소 초고민원'
    },
    {
      id: 'CAND-24', name: '대전 둔산 도심주차장 전환지', sido: '대전', sigungu: '대전시',
      addr: '대전시 서구 둔산동 도심 공영주차장 일부', lat: 36.352, lng: 127.381,
      type: '일반형', supply: '튜브트레일러', zoning: '중심상업지역', area: 960,
      lanes: 6, width: 25.0, turnOk: 0, d1: 12, d2: 10, dRail: 70, barrier: 0, minwon: 6,
      icKm: 5.5, hubKm: 24.0, landPrice: 2650000, owner: '지자체공유지',
      notes: '부지면적 960m2 미달 + 인접 업무·의료시설 12m 이격 미달(방호벽 불가)'
    },
    {
      id: 'CAND-25', name: '세종 금강수변 보전녹지 부지', sido: '세종', sigungu: '세종시',
      addr: '세종특별자치시 금남면 금강 수변 인접 필지', lat: 36.462, lng: 127.272,
      type: '일반형', supply: '튜브트레일러', zoning: '보전녹지지역', area: 1900,
      lanes: 4, width: 16.0, turnOk: 1, d1: 48, d2: 35, dRail: 90, barrier: 1, minwon: 0,
      icKm: 3.9, hubKm: 23.0, landPrice: 680000, owner: '지자체공유지',
      notes: '보전녹지·수변구역 개발행위 허가 원천 불가'
    },
    {
      id: 'CAND-26', name: '아산 온양온천 역세권 철도변', sido: '충남', sigungu: '아산시',
      addr: '충남 아산시 온천동 장항선 철도 인접 필지', lat: 36.781, lng: 127.003,
      type: '일반형', supply: '튜브트레일러', zoning: '준공업지역', area: 1480,
      lanes: 4, width: 15.0, turnOk: 1, d1: 31, d2: 24, dRail: 14, barrier: 1, minwon: 3,
      icKm: 6.1, hubKm: 13.5, landPrice: 1080000, owner: '민간매입',
      notes: '철도·고압전차선 이격거리 14m(최소 30m 기준 미달)로 안전 필터 탈락'
    },
    {
      id: 'CAND-27', name: '안성 미양 농촌 이면도로 부지', sido: '경기도', sigungu: '안성시',
      addr: '경기도 안성시 미양면 농어촌도로 2차로변', lat: 36.972, lng: 127.248,
      type: '상용대용량', supply: '튜브트레일러', zoning: '농림지역', area: 2400,
      lanes: 2, width: 7.5, turnOk: 0, d1: 65, d2: 50, dRail: 95, barrier: 1, minwon: 0,
      icKm: 6.4, hubKm: 19.0, landPrice: 420000, owner: '민간매입',
      notes: '농림지역(농지전용 제약) + 2차로 폭 7.5m 상용차량/트레일러 진입 불가'
    },
    {
      id: 'CAND-28', name: '진천 초평 상수원 인접부지', sido: '충북', sigungu: '진천군',
      addr: '충북 진천군 초평면 저수지 상류 인접', lat: 36.814, lng: 127.515,
      type: '일반형', supply: '튜브트레일러', zoning: '상수원보호구역', area: 2100,
      lanes: 4, width: 16.0, turnOk: 1, d1: 58, d2: 45, dRail: 88, barrier: 1, minwon: 0,
      icKm: 5.0, hubKm: 24.0, landPrice: 380000, owner: '민간매입',
      notes: '상수원보호구역 입지 원천 금지'
    },
    {
      id: 'CAND-29', name: '충주 호암 신도시 학교인접지', sido: '충북', sigungu: '충주시',
      addr: '충북 충주시 호암동 택지지구 도로변', lat: 36.958, lng: 127.934,
      type: '일반형', supply: '튜브트레일러', zoning: '제1종일반주거지역', area: 1400,
      lanes: 4, width: 16.0, turnOk: 1, d1: 15, d2: 12, dRail: 80, barrier: 0, minwon: 5,
      icKm: 4.5, hubKm: 11.0, landPrice: 980000, owner: '민간매입',
      notes: '주거지역 용도제한 + 학교 보호시설 15m 미달(방호벽 미확보)'
    },
    {
      id: 'CAND-30', name: '제천 시내 구도심 협소부지', sido: '충북', sigungu: '제천시',
      addr: '충북 제천시 중앙로 구도심 이면도로변', lat: 37.138, lng: 128.211,
      type: '일반형', supply: '튜브트레일러', zoning: '일반상업지역', area: 840,
      lanes: 2, width: 9.0, turnOk: 0, d1: 16, d2: 11, dRail: 60, barrier: 0, minwon: 4,
      icKm: 5.8, hubKm: 36.0, landPrice: 890000, owner: '민간매입',
      notes: '부지 840m2 협소 + 2차로 진입불가 + 보호시설 이격 미달 복합 탈락'
    }
  ];

  return candidates.map((c) => ({
    site_id: c.id,
    site_name: c.name,
    region_sido: c.sido,
    region_sigungu: c.sigungu,
    address_summary: c.addr,
    lat: c.lat,
    lng: c.lng,
    h3_index: findNearestH3(c.lat, c.lng, h3Grid),
    proposed_type: c.type,
    supply_mode: c.supply,
    zoning_type: c.zoning,
    land_area_sqm: c.area,
    road_lanes: c.lanes,
    road_width_m: c.width,
    turning_radius_ok: c.turnOk,
    dist_protected_1st_m: c.d1,
    dist_protected_2nd_m: c.d2,
    dist_railway_hazard_m: c.dRail,
    can_install_barrier: c.barrier,
    nearby_school_apt_cnt: c.minwon,
    dist_ic_km: c.icKm,
    dist_h2_hub_km: c.hubKm,
    land_price_krw_sqm: c.landPrice,
    land_ownership: c.owner,
    parcel_notes: c.notes
  }));
}

// ============================================================================
// 4. [Deliverable 2] H3 Spatial Demand-Gap Analysis
// ============================================================================
function computeH3DemandGap(h3Grid, existingStations) {
  const rawResults = h3Grid.map((cell) => {
    // Daily potential demand (kg/day):
    // Passenger FCEV ~0.62 kg/day avg, H2 Bus/Truck ~17.5 kg/day, Highway AADT & Industrial capture
    const demandPotential =
      cell.fcev_passenger_cnt * 0.62 +
      cell.fcev_bus_truck_cnt * 17.5 +
      (cell.aadt_traffic / 1000) * 1.45 +
      cell.industrial_idx * 0.68;

    let gravitySupply = 0;
    let nearestKm = 99.0;
    for (const st of existingStations) {
      const roadKm = estRoadKm(cell.center_lat, cell.center_lng, st.lat, st.lng);
      if (roadKm < nearestKm) nearestKm = roadKm;
      // Gravity decay over 9.5km effective catchment; general stations have lower commercial serving weight
      const effCap = st.station_type === '상용대용량' ? st.daily_capacity_kg * 0.22 : st.daily_capacity_kg * 0.16;
      gravitySupply += effCap * Math.exp(-roadKm / 9.5);
    }

    const unmetDemand = Math.max(0, demandPotential - gravitySupply);
    // Distance penalty boosts underserved high-demand corridors
    const rawGap = unmetDemand * (1 + Math.min(nearestKm, 25) / 24);

    return {
      h3_index: cell.h3_index,
      region_sido: cell.region_sido,
      region_sigungu: cell.region_sigungu,
      demand_potential_kg: round(demandPotential, 1),
      gravity_supply_kg: round(gravitySupply, 1),
      nearest_station_km: round(nearestKm, 2),
      unmet_demand_kg: round(unmetDemand, 1),
      _rawGap: rawGap
    };
  });

  const minRaw = Math.min(...rawResults.map((r) => r._rawGap));
  const maxRaw = Math.max(...rawResults.map((r) => r._rawGap));

  return rawResults.map((r) => {
    const gapScore = round(
      maxRaw === minRaw ? 50 : ((r._rawGap - minRaw) / (maxRaw - minRaw)) * 100,
      1
    );
    const gapTier =
      gapScore >= 65 ? 'Tier 1 핵심공백' : gapScore >= 38 ? 'Tier 2 보완필요' : 'Tier 3 균형';
    return {
      h3_index: r.h3_index,
      region_sido: r.region_sido,
      region_sigungu: r.region_sigungu,
      demand_potential_kg: r.demand_potential_kg,
      gravity_supply_kg: r.gravity_supply_kg,
      nearest_station_km: r.nearest_station_km,
      unmet_demand_kg: r.unmet_demand_kg,
      gap_score: gapScore,
      gap_tier: gapTier
    };
  });
}

// ============================================================================
// 5. [Deliverable 3] Ridge Regression Demand & Revenue Model (5-Fold Group CV)
// ============================================================================
function solveLinearSystem(A, b) {
  // Gaussian elimination with partial pivoting
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
    }
    [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    const pivot = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function fitRidge(X, y, lambda) {
  const n = X.length;
  const p = X[0].length;
  // Standardize features (keep intercept unpenalized)
  const means = Array(p).fill(0);
  const stds = Array(p).fill(1);
  for (let j = 0; j < p; j++) {
    means[j] = X.reduce((s, row) => s + row[j], 0) / n;
    const variance = X.reduce((s, row) => s + (row[j] - means[j]) ** 2, 0) / n;
    stds[j] = Math.sqrt(variance) || 1;
  }
  const Xs = X.map((row) => [1, ...row.map((v, j) => (v - means[j]) / stds[j])]);
  const d = p + 1;
  const XtX = Array.from({ length: d }, () => Array(d).fill(0));
  const Xty = Array(d).fill(0);

  for (let i = 0; i < n; i++) {
    for (let a = 0; a < d; a++) {
      Xty[a] += Xs[i][a] * y[i];
      for (let b = 0; b < d; b++) {
        XtX[a][b] += Xs[i][a] * Xs[i][b];
      }
    }
  }
  for (let j = 1; j < d; j++) XtX[j][j] += lambda;
  const beta = solveLinearSystem(XtX, Xty);

  function predict(xRow) {
    let pred = beta[0];
    for (let j = 0; j < p; j++) {
      pred += beta[j + 1] * ((xRow[j] - means[j]) / stds[j]);
    }
    return pred;
  }
  return { beta, means, stds, predict };
}

function runDemandForecastModel(existingStations, monthlySales, candidateSites, h3Grid) {
  const featureNames = [
    '반경10km 승용수소차',
    '반경10km 수소버스·트럭',
    '주변 일평균 교통량(AADT)',
    '산단·물류 밀집지수',
    '최근접 경쟁충전소 거리(km)',
    '경쟁 중력지수',
    '상용대용량 여부',
    '배관연계 여부'
  ];

  // Aggregate L12M average daily kg per existing station as cross-sectional target
  const l12mByStation = new Map();
  for (const row of monthlySales) {
    if (row.sale_ym < '2025-11') continue;
    if (!l12mByStation.has(row.station_id)) l12mByStation.set(row.station_id, []);
    l12mByStation.get(row.station_id).push(row.daily_avg_kg);
  }

  const stationDataset = existingStations.map((st, idx) => {
    const f = computeSpatialFeaturesAt(st.lat, st.lng, h3Grid, existingStations, st.station_id);
    const vals = l12mByStation.get(st.station_id);
    const avgDailyKg = vals.reduce((a, b) => a + b, 0) / vals.length;
    return {
      station_id: st.station_id,
      station_name: st.station_name,
      fold: idx % 5,
      x: [
        f.fcev_10km_cnt,
        f.bus_truck_10km_cnt,
        f.aadt_local,
        f.industrial_local,
        Math.min(f.nearest_comp_km, 25),
        f.competitor_gravity,
        st.station_type === '상용대용량' ? 1 : 0,
        st.supply_mode === '배관연계' ? 1 : 0
      ],
      y: round(avgDailyKg, 1)
    };
  });

  // 5-Fold GroupKFold CV (grouped by station)
  const oofPreds = [];
  const oofActuals = [];
  const scatterPoints = [];
  for (let fold = 0; fold < 5; fold++) {
    const train = stationDataset.filter((d) => d.fold !== fold);
    const val = stationDataset.filter((d) => d.fold === fold);
    const model = fitRidge(train.map((d) => d.x), train.map((d) => d.y), CONFIG.RIDGE_LAMBDA);
    for (const v of val) {
      const pred = round(Math.max(60, model.predict(v.x)), 1);
      oofPreds.push(pred);
      oofActuals.push(v.y);
      scatterPoints.push({
        station_id: v.station_id,
        station_name: v.station_name,
        actual_daily_kg: v.y,
        pred_daily_kg: pred,
        error_kg: round(pred - v.y, 1)
      });
    }
  }

  const meanY = oofActuals.reduce((a, b) => a + b, 0) / oofActuals.length;
  const ssRes = oofActuals.reduce((s, y, i) => s + (y - oofPreds[i]) ** 2, 0);
  const ssTot = oofActuals.reduce((s, y) => s + (y - meanY) ** 2, 0);
  const cvR2 = round(1 - ssRes / ssTot, 3);
  const cvRmse = round(Math.sqrt(ssRes / oofActuals.length), 1);
  const cvMae = round(
    oofActuals.reduce((s, y, i) => s + Math.abs(y - oofPreds[i]), 0) / oofActuals.length,
    1
  );
  const cvMape = round(
    (oofActuals.reduce((s, y, i) => s + Math.abs((y - oofPreds[i]) / y), 0) / oofActuals.length) * 100,
    1
  );

  // Fit final model on all 24 existing stations
  const finalModel = fitRidge(
    stationDataset.map((d) => d.x),
    stationDataset.map((d) => d.y),
    CONFIG.RIDGE_LAMBDA
  );

  const featureImportance = featureNames.map((name, i) => ({
    feature: name,
    standardized_coef: round(finalModel.beta[i + 1], 2),
    abs_importance: round(Math.abs(finalModel.beta[i + 1]), 2)
  })).sort((a, b) => b.abs_importance - a.abs_importance);

  // Predict for all 30 candidate sites
  const forecasts = candidateSites.map((c) => {
    const f = computeSpatialFeaturesAt(c.lat, c.lng, h3Grid, existingStations, null);
    const isCommercial = c.proposed_type === '상용대용량' ? 1 : 0;
    const isPipe = c.supply_mode === '배관연계' ? 1 : 0;
    const xVec = [
      f.fcev_10km_cnt,
      f.bus_truck_10km_cnt,
      f.aadt_local,
      f.industrial_local,
      Math.min(f.nearest_comp_km, 25),
      f.competitor_gravity,
      isCommercial,
      isPipe
    ];

    const cap = isCommercial ? 1050 : 380;
    // Slight IC accessibility lift for highway-adjacent parcels (within 2.5km of IC)
    const icBonus = c.dist_ic_km <= 2.5 ? (2.5 - c.dist_ic_km) * 22 : 0;
    const rawPred = finalModel.predict(xVec) + icBonus;
    const predBase = round(clamp(rawPred, 110, cap * 0.88), 1);
    const piHalf = round(1.96 * cvRmse * 0.72, 1);
    const predLow = round(Math.max(70, predBase - piHalf), 1);
    const predHigh = round(Math.min(cap * 0.96, predBase + piHalf), 1);

    const operatingDaysYr = 350; // 정기점검·보수 15일 제외
    const predAnnualKg = round(predBase * operatingDaysYr, 1);
    const unitPrice = isCommercial ? CONFIG.SELLING_PRICE_COMMERCIAL : CONFIG.SELLING_PRICE_GENERAL;
    const predAnnualRev = Math.round(predAnnualKg * unitPrice);
    const capUtilPct = round((predBase / cap) * 100, 1);

    return {
      site_id: c.site_id,
      fcev_10km_cnt: f.fcev_10km_cnt,
      bus_truck_10km_cnt: f.bus_truck_10km_cnt,
      aadt_local: f.aadt_local,
      nearest_comp_km: f.nearest_comp_km,
      pred_daily_kg_low: predLow,
      pred_daily_kg_base: predBase,
      pred_daily_kg_high: predHigh,
      pred_annual_kg_base: predAnnualKg,
      pred_annual_rev_krw: predAnnualRev,
      capacity_util_pct: capUtilPct,
      model_version: CONFIG.MODEL_VERSION
    };
  });

  const modelEval = {
    model_version: CONFIG.MODEL_VERSION,
    algorithm: 'Ridge Regression (L2 Regularized OLS)',
    ridge_lambda: CONFIG.RIDGE_LAMBDA,
    cv_strategy: '5-Fold GroupKFold (by Station ID, n=24 stations / 576 station-months)',
    metrics: {
      cv_r2: cvR2,
      cv_rmse_kg_day: cvRmse,
      cv_mae_kg_day: cvMae,
      cv_mape_pct: cvMape
    },
    feature_importance: featureImportance,
    oof_scatter: scatterPoints
  };

  return { forecasts, modelEval };
}

// ============================================================================
// 6. [Deliverable 4] KGS / Building / Road / Safety Regulatory Rule Engine
// ============================================================================
function evaluateRegulatoryFilter(candidateSites) {
  const ALLOWED_ZONING = new Set(['일반공업지역', '준공업지역', '자연녹지지역', '계획관리지역', '유통상업지역', '일반상업지역']);
  const FORBIDDEN_ZONING = new Set(['제1종일반주거지역', '제2종일반주거지역', '제3종일반주거지역', '보전녹지지역', '상수원보호구역', '농림지역']);

  return candidateSites.map((c) => {
    const failReasons = [];
    const remedies = [];
    let remediationCapex = 0;

    // R1: 제1종·제2종 보호시설 이격거리 (고압가스안전관리법 시행규칙 별표 기준 반영)
    // 기본 안전거리 >= 30m(1종) & >= 20m(2종). 17~29m 구간은 철근콘크리트 방호벽 설치 시 조건부 완화 가능.
    let r1 = 'PASS';
    if (c.dist_protected_1st_m < 17 || (c.dist_protected_1st_m < 30 && c.can_install_barrier === 0)) {
      r1 = 'FAIL';
      failReasons.push(`R1_보호시설이격미달(1종 ${c.dist_protected_1st_m}m, 방호벽 ${c.can_install_barrier ? '가능' : '불가'})`);
    } else if (c.dist_protected_1st_m < 30 || c.dist_protected_2nd_m < 20) {
      r1 = 'CONDITIONAL';
      remedies.push('철근콘크리트 방호벽(높이 2m↑·두께 12cm↑) 설치(+2.2억)');
      remediationCapex += 220000000;
    }

    // R2: 용도지역 행위제한 (국토계획법 및 지자체 도시계획조례)
    let r2 = 'PASS';
    if (FORBIDDEN_ZONING.has(c.zoning_type) || !ALLOWED_ZONING.has(c.zoning_type)) {
      r2 = 'FAIL';
      failReasons.push(`R2_용도지역부적합(${c.zoning_type})`);
    } else if (c.zoning_type === '자연녹지지역' || c.zoning_type === '계획관리지역') {
      r2 = 'CONDITIONAL';
      remedies.push('개발행위허가·도시계획위원회 심의 및 진입부 정비(+0.8억)');
      remediationCapex += 80000000;
    }

    // R3: 접도 도로 폭원 및 튜브트레일러(전장 16m) 회전반경 (도로법·현장기술검토 기준)
    let r3 = 'PASS';
    if (c.road_lanes < 4 || c.road_width_m < 14.0 || c.turning_radius_ok === 0) {
      r3 = 'FAIL';
      failReasons.push(`R3_진입도로부적합(${c.road_lanes}차로/${c.road_width_m}m, 회전반경 ${c.turning_radius_ok ? 'OK' : '불가'})`);
    } else if (c.road_width_m < 17.0) {
      r3 = 'CONDITIONAL';
      remedies.push('가감속차로 확장 및 진·출입 동선 분리(+1.5억)');
      remediationCapex += 150000000;
    }

    // R4: 최소 부지면적 (일반형 1,200m2 / 상용대용량 2,000m2)
    const minArea = c.proposed_type === '상용대용량' ? 2000 : 1200;
    let r4 = 'PASS';
    if (c.land_area_sqm < minArea) {
      r4 = 'FAIL';
      failReasons.push(`R4_부지면적미달(${c.land_area_sqm}㎡ < 최소 ${minArea}㎡)`);
    }

    // R5: 철도·고압선·화기 이격(>=30m) 및 주민 민원 리스크(반경 300m 학교/대단지 수)
    let r5 = 'PASS';
    if (c.dist_railway_hazard_m < 30 || c.nearby_school_apt_cnt >= 5) {
      r5 = 'FAIL';
      if (c.dist_railway_hazard_m < 30) {
        failReasons.push(`R5_철도·위험설비이격미달(${c.dist_railway_hazard_m}m < 30m)`);
      }
      if (c.nearby_school_apt_cnt >= 5) {
        failReasons.push(`R5_초고민원위험(반경300m 민감시설 ${c.nearby_school_apt_cnt}개소)`);
      }
    } else if (c.nearby_school_apt_cnt >= 2) {
      r5 = 'CONDITIONAL';
      remedies.push('저소음 압축기 패키징·방음차폐벽 및 주민설명회(+1.0억)');
      remediationCapex += 100000000;
    }

    const statuses = [r1, r2, r3, r4, r5];
    let overall = 'PASS';
    if (statuses.includes('FAIL')) overall = 'FAIL';
    else if (statuses.includes('CONDITIONAL')) overall = 'CONDITIONAL';

    // Regulatory & Safety Ease Score (0~100)
    let regScore = 0;
    if (overall !== 'FAIL') {
      const base = overall === 'PASS' ? 92 : 76;
      const condPenalty = statuses.filter((s) => s === 'CONDITIONAL').length * 4.5;
      const distBonus = Math.min((c.dist_protected_1st_m - 20) * 0.28, 10);
      const minwonPenalty = c.nearby_school_apt_cnt * 4.5;
      regScore = round(clamp(base - condPenalty + distBonus - minwonPenalty, 45, 99), 1);
    }

    return {
      site_id: c.site_id,
      r1_protected_status: r1,
      r2_zoning_status: r2,
      r3_road_status: r3,
      r4_area_status: r4,
      r5_hazard_minwon_status: r5,
      overall_reg_status: overall,
      fail_reasons: failReasons.length ? failReasons.join(' | ') : '-',
      conditional_remedies: remedies.length ? remedies.join(' | ') : '-',
      remediation_capex_krw: remediationCapex,
      regulatory_score: regScore
    };
  });
}

// ============================================================================
// 7. [Deliverable 5] 10-Year DCF Financial Model (CAPEX, OPEX, NPV, IRR, Payback)
// ============================================================================
function computeNpv(rate, cashFlows) {
  return cashFlows.reduce((acc, cf, t) => acc + cf / (1 + rate) ** t, 0);
}

function computeIrr(cashFlows) {
  // Check sign change
  if (cashFlows[0] >= 0) return 99.9;
  const maxCf = Math.max(...cashFlows.slice(1));
  if (maxCf <= 0) return -30.0;
  let lo = -0.35;
  let hi = 1.20;
  const npvLo = computeNpv(lo, cashFlows);
  const npvHi = computeNpv(hi, cashFlows);
  if (npvLo * npvHi > 0) {
    return npvLo < 0 ? -30.0 : 99.9;
  }
  for (let iter = 0; iter < 80; iter++) {
    const mid = (lo + hi) / 2;
    const val = computeNpv(mid, cashFlows);
    if (Math.abs(val) < 1000) return round(mid * 100, 1);
    if (val > 0) lo = mid;
    else hi = mid;
  }
  return round(((lo + hi) / 2) * 100, 1);
}

function computePayback(initialOutflow, annualFcfList) {
  if (initialOutflow <= 0) return 0.5;
  let cum = 0;
  for (let i = 0; i < annualFcfList.length; i++) {
    const cf = annualFcfList[i];
    if (cf <= 0) return 15.0; // > 10yr cap
    if (cum + cf >= initialOutflow) {
      const frac = (initialOutflow - cum) / cf;
      return round(i + frac, 1);
    }
    cum += cf;
  }
  return 15.0; // 미회수(>10년)
}

function runFinancialScenario({
  capexLand,
  capexEquipCivil,
  capexRemediation,
  subsidyRate,
  annualKg,
  unitPrice,
  h2UnitCost,
  fixedOpex,
  landLeaseAnnual,
  demandGrowthYr = 0.035,
  residualEquipRatio = 0.12
}) {
  // 국고보조금은 통상 설비·토목비(부지 매입비 제외) 기준 최대 한도 적용
  const eligibleSubsidyBase = capexEquipCivil;
  const subsidyCap = capexEquipCivil >= 4500000000 ? 4200000000 : 2100000000;
  const subsidyAmt = Math.round(Math.min(eligibleSubsidyBase * subsidyRate, subsidyCap));
  const netInitialCapex = Math.round(capexLand + capexEquipCivil + capexRemediation - subsidyAmt);

  const cashFlows = [-netInitialCapex];
  const annualFcfs = [];
  const taxRate = 0.19;
  const annualDepr = Math.round((capexEquipCivil + capexRemediation - subsidyAmt) / CONFIG.HORIZON_YEARS);

  for (let yr = 1; yr <= CONFIG.HORIZON_YEARS; yr++) {
    // Realistic ramp-up: Year 1 at 88%, Year 2 at 96%, Year 3+ grows steadily with cap at 1.25x
    const ramp = yr === 1 ? 0.88 : yr === 2 ? 0.96 : Math.min(1.26, 1.0 + (yr - 2) * demandGrowthYr);
    const kg = annualKg * ramp;
    const rev = kg * unitPrice;
    const cogs = kg * h2UnitCost;
    // Electricity & variable consumables
    const varPower = kg * CONFIG.VAR_POWER_COST;
    const ebitda = rev - cogs - varPower - fixedOpex - landLeaseAnnual;
    const ebit = ebitda - annualDepr;
    const tax = ebit > 0 ? ebit * taxRate : 0;
    let fcf = ebitda - tax;
    if (yr === CONFIG.HORIZON_YEARS) {
      // Terminal value: land recovery (90% conservative) + residual equipment
      fcf += capexLand * 0.90 + capexEquipCivil * residualEquipRatio;
    }
    cashFlows.push(Math.round(fcf));
    annualFcfs.push(Math.round(fcf));
  }

  const npv = Math.round(computeNpv(CONFIG.WACC, cashFlows));
  const irr = computeIrr(cashFlows);
  const payback = computePayback(netInitialCapex, annualFcfs);
  return { subsidyAmt, netInitialCapex, npv, irr, payback, cashFlows };
}

function evaluateFinancials(candidateSites, forecastMap, regMap) {
  const detailsBySite = {};
  const rows = candidateSites.map((c) => {
    const fc = forecastMap.get(c.site_id);
    const reg = regMap.get(c.site_id);
    const isCommercial = c.proposed_type === '상용대용량';
    const isPipe = c.supply_mode === '배관연계';

    // Land cost depends on ownership mode
    let capexLand = 0;
    let landLeaseAnnual = 0;
    const marketLandValue = Math.round(c.land_area_sqm * c.land_price_krw_sqm * 1.05);
    if (c.land_ownership === '지자체공유지') {
      capexLand = Math.round(marketLandValue * 0.08); // 공유재산 사용허가 보증금·부지정리
      landLeaseAnnual = Math.round(marketLandValue * 0.012);
    } else if (c.land_ownership === '산단지원부지') {
      capexLand = Math.round(marketLandValue * 0.32); // 산단 지원시설 장기임대·조성원가 분납
      landLeaseAnnual = Math.round(marketLandValue * 0.018);
    } else if (c.land_ownership === '민간장기임차') {
      capexLand = Math.round(marketLandValue * 0.12); // 임대보증금
      landLeaseAnnual = Math.round(marketLandValue * 0.036);
    } else {
      capexLand = marketLandValue; // 민간매입 100%
    }

    const capexEquip = isCommercial
      ? (isPipe ? 4400000000 : 4150000000)
      : (isPipe ? 2550000000 : 2350000000);
    const capexCivilPermit = isCommercial ? 680000000 : 450000000;
    const capexRemediation = reg.remediation_capex_krw;
    const capexTotalGross = capexLand + capexEquip + capexCivilPermit + capexRemediation;

    const unitPrice = isCommercial ? CONFIG.SELLING_PRICE_COMMERCIAL : CONFIG.SELLING_PRICE_GENERAL;
    // Tube-trailer distance adds marginal logistics surcharge (~12 KRW/kg per km beyond 15km)
    const hubSurcharge = isPipe ? 0 : Math.round(Math.max(0, c.dist_h2_hub_km - 15) * 12);
    const h2UnitCost = (isPipe ? CONFIG.H2_COST_PIPE : CONFIG.H2_COST_TUBE) + hubSurcharge;

    // Annual Fixed OPEX: labor (안전관리책임자+충전원) + KGS 법정검사·유지보수 + 보험/일반관리
    const fixedOpex = (isCommercial ? 315000000 : 215000000) + landLeaseAnnual;
    const annualRev = fc.pred_annual_rev_krw;
    const annualH2Cogs = Math.round(fc.pred_annual_kg_base * (h2UnitCost + CONFIG.VAR_POWER_COST));
    const annualEbitda = annualRev - annualH2Cogs - fixedOpex;

    // Contribution margin per kg = sellingPrice - (h2Cost + power/var)
    const contribMarginKg = unitPrice - (h2UnitCost + CONFIG.VAR_POWER_COST);
    const bepDailyKg = round(fixedOpex / (contribMarginKg * 350), 1);

    const sc0 = runFinancialScenario({
      capexLand,
      capexEquipCivil: capexEquip + capexCivilPermit,
      capexRemediation,
      subsidyRate: 0.0,
      annualKg: fc.pred_annual_kg_base,
      unitPrice,
      h2UnitCost,
      fixedOpex: fixedOpex - landLeaseAnnual,
      landLeaseAnnual
    });
    const sc50 = runFinancialScenario({
      capexLand,
      capexEquipCivil: capexEquip + capexCivilPermit,
      capexRemediation,
      subsidyRate: 0.50,
      annualKg: fc.pred_annual_kg_base,
      unitPrice,
      h2UnitCost,
      fixedOpex: fixedOpex - landLeaseAnnual,
      landLeaseAnnual
    });
    const sc70 = runFinancialScenario({
      capexLand,
      capexEquipCivil: capexEquip + capexCivilPermit,
      capexRemediation,
      subsidyRate: 0.70,
      annualKg: fc.pred_annual_kg_base,
      unitPrice,
      h2UnitCost,
      fixedOpex: fixedOpex - landLeaseAnnual,
      landLeaseAnnual
    });

    // Sensitivity matrix for Base Subsidy 50% (Demand -20%, 0%, +20% x Subsidy 0%, 50%, 70%)
    const sensitivity = [-0.2, 0.0, 0.2].map((dDelta) => ({
      demand_delta_pct: Math.round(dDelta * 100),
      sub0_irr: runFinancialScenario({
        capexLand, capexEquipCivil: capexEquip + capexCivilPermit, capexRemediation,
        subsidyRate: 0.0, annualKg: fc.pred_annual_kg_base * (1 + dDelta),
        unitPrice, h2UnitCost, fixedOpex: fixedOpex - landLeaseAnnual, landLeaseAnnual
      }).irr,
      sub50_irr: runFinancialScenario({
        capexLand, capexEquipCivil: capexEquip + capexCivilPermit, capexRemediation,
        subsidyRate: 0.50, annualKg: fc.pred_annual_kg_base * (1 + dDelta),
        unitPrice, h2UnitCost, fixedOpex: fixedOpex - landLeaseAnnual, landLeaseAnnual
      }).irr,
      sub70_irr: runFinancialScenario({
        capexLand, capexEquipCivil: capexEquip + capexCivilPermit, capexRemediation,
        subsidyRate: 0.70, annualKg: fc.pred_annual_kg_base * (1 + dDelta),
        unitPrice, h2UnitCost, fixedOpex: fixedOpex - landLeaseAnnual, landLeaseAnnual
      }).irr
    }));

    // Financial Score (0~100) based on Base 50% Subsidy IRR, NPV, and Payback
    const irrScore = clamp(((sc50.irr - 0) / 28) * 100, 0, 100);
    const npvScore = clamp(((sc50.npv / 1e8 + 10) / 45) * 100, 0, 100);
    const pbScore = clamp(((11 - sc50.payback) / 8.5) * 100, 0, 100);
    const finScore = round(irrScore * 0.45 + npvScore * 0.30 + pbScore * 0.25, 1);

    detailsBySite[c.site_id] = {
      unit_price: unitPrice,
      h2_unit_cost: h2UnitCost,
      land_lease_annual: landLeaseAnnual,
      cashflows_sub50: sc50.cashFlows,
      sensitivity
    };

    return {
      site_id: c.site_id,
      capex_land_krw: capexLand,
      capex_equipment_krw: capexEquip,
      capex_civil_permit_krw: capexCivilPermit,
      capex_remediation_krw: capexRemediation,
      capex_total_gross_krw: capexTotalGross,
      subsidy_50_krw: sc50.subsidyAmt,
      capex_net_base_krw: sc50.netInitialCapex,
      annual_rev_krw: annualRev,
      annual_h2_cogs_krw: annualH2Cogs,
      annual_fixed_opex_krw: fixedOpex,
      annual_ebitda_krw: annualEbitda,
      bep_daily_kg: bepDailyKg,
      npv_sub0_krw: sc0.npv,
      irr_sub0_pct: sc0.irr,
      payback_sub0_yr: sc0.payback,
      npv_sub50_krw: sc50.npv,
      irr_sub50_pct: sc50.irr,
      payback_sub50_yr: sc50.payback,
      npv_sub70_krw: sc70.npv,
      irr_sub70_pct: sc70.irr,
      payback_sub70_yr: sc70.payback,
      financial_score: finScore
    };
  });

  return { financialRows: rows, financialDetails: detailsBySite };
}

// ============================================================================
// 8. Composite Scoring & Final Top 5 Decision Mart
// ============================================================================
function buildDecisionMart(candidateSites, h3GapMap, forecastMap, regMap, finMap) {
  const maxDailyPred = Math.max(...[...forecastMap.values()].map((f) => f.pred_daily_kg_base));
  const minDailyPred = Math.min(...[...forecastMap.values()].map((f) => f.pred_daily_kg_base));

  const scored = candidateSites.map((c) => {
    const gap = h3GapMap.get(c.h3_index);
    const fc = forecastMap.get(c.site_id);
    const reg = regMap.get(c.site_id);
    const fin = finMap.get(c.site_id);

    const predNorm = ((fc.pred_daily_kg_base - minDailyPred) / (maxDailyPred - minDailyPred)) * 100;
    const demandScore = round(gap.gap_score * 0.45 + predNorm * 0.55, 1);

    // Infra & Scalability Score (IC proximity + Road capacity + Land area + Supply mode)
    const icPart = clamp(((6.5 - c.dist_ic_km) / 5.5) * 100, 15, 100);
    const areaPart = clamp(((c.land_area_sqm - 1000) / 2100) * 100, 10, 100);
    const supplyPart = c.supply_mode === '배관연계' ? 96 : clamp(82 - c.dist_h2_hub_km * 1.1, 35, 80);
    const infraScore = round(icPart * 0.35 + areaPart * 0.30 + supplyPart * 0.35, 1);

    const composite =
      reg.overall_reg_status === 'FAIL'
        ? 0
        : round(
            demandScore * 0.30 +
            fin.financial_score * 0.35 +
            reg.regulatory_score * 0.20 +
            infraScore * 0.15,
            1
          );

    // Build authentic, site-specific strength / risk / mitigation
    let keyStrength = '';
    if (c.supply_mode === '배관연계') {
      keyStrength = `배관연계 저원가 수소공급 + 일 ${fc.pred_daily_kg_base}kg 대량수요 기반 높은 수익성(IRR ${fin.irr_sub50_pct}%)`;
    } else if (c.land_ownership === '지자체공유지') {
      keyStrength = `지자체 공유지 활용 초저토지비 + H3 수요공백(${gap.gap_score}점) 선점 효과`;
    } else if (c.dist_ic_km <= 2.0) {
      keyStrength = `고속도로 IC ${c.dist_ic_km}km 직결 광역물류 거점 + H3 수요공백(${gap.gap_score}점) 해소`;
    } else {
      keyStrength = `산단·상용 통근 배후 안정수요(일 ${fc.pred_daily_kg_base}kg) 및 용도지역 적합`;
    }

    let primaryRisk = '';
    let mitigation = '';
    if (reg.overall_reg_status === 'FAIL') {
      primaryRisk = reg.fail_reasons;
      mitigation = '법정 제약 위반(Hard Fail)으로 후보지 제외 권고 — 인접 공업·녹지 대체 필지 재탐색';
    } else if (reg.overall_reg_status === 'CONDITIONAL') {
      primaryRisk = `조건부 인허가 리스크(${reg.conditional_remedies})`;
      mitigation = `보완 CAPEX ${(reg.remediation_capex_krw / 1e8).toFixed(1)}억 선반영 + 착공 전 KGS 기술검토·지자체 사전협의 병행`;
    } else if (c.supply_mode === '튜브트레일러') {
      primaryRisk = `튜브트레일러 조달 의존(출하센터 ${c.dist_h2_hub_km}km) 및 동절기 수급 변동성`;
      mitigation = '복수 수소공급사 장기계약(SLAs) + 고압저장용기 1.5일분 버퍼 확보 및 추후 배관전환 설계';
    } else {
      primaryRisk = '상용차(수소버스·화물) 초기 보급 지연 시 1~2년차 가동률 하방 리스크';
      mitigation = '지자체·운수사 사전 충전 MOU(최소물량 보장) + 국고보조금 50~70% 매칭 확보';
    }

    return {
      site_id: c.site_id,
      final_rank: null,
      is_top5: 0,
      overall_reg_status: reg.overall_reg_status,
      demand_score: demandScore,
      financial_score: fin.financial_score,
      regulatory_score: reg.regulatory_score,
      infra_score: infraScore,
      composite_score: composite,
      investment_grade: 'F(부적합탈락)',
      key_strength: keyStrength,
      primary_risk: primaryRisk,
      mitigation_plan: mitigation
    };
  });

  // Rank eligible sites (overall_reg_status != FAIL)
  const eligible = scored
    .filter((s) => s.overall_reg_status !== 'FAIL')
    .sort((a, b) => b.composite_score - a.composite_score);

  eligible.forEach((item, idx) => {
    item.final_rank = idx + 1;
    item.is_top5 = idx < 5 ? 1 : 0;
    if (idx < 3) item.investment_grade = 'S(최우선투자)';
    else if (idx < 5) item.investment_grade = 'A(우선추천)';
    else if (idx < 10) item.investment_grade = 'B(조건부검토)';
    else item.investment_grade = 'C(보류)';
  });

  return scored.sort((a, b) => {
    if (a.final_rank === null && b.final_rank === null) return a.site_id.localeCompare(b.site_id);
    if (a.final_rank === null) return 1;
    if (b.final_rank === null) return -1;
    return a.final_rank - b.final_rank;
  });
}

// ============================================================================
// 9. Field Inspection Checklist Definition (Deliverable 9 Data)
// ============================================================================
const FIELD_CHECKLIST = [
  // Phase 1: 사전 서류 및 인허가·용도지역
  { id: 'CHK-01', phase: '1. 사전 서류·인허가', item: '토지이용계획확인원상 용도지역(공업·준공업·자연녹지·계획관리) 적합 여부', gate: 'Mandatory', kgsRef: '국토계획법 / 지자체 조례', evidence: '토지이용계획확인원' },
  { id: 'CHK-02', phase: '1. 사전 서류·인허가', item: '상수원보호구역·문화재보존영향검토구역·군사시설보호구역 중첩 여부', gate: 'Mandatory', kgsRef: '수도법 / 문화재보호법', evidence: '토지이음(eum.go.kr) 조회서' },
  { id: 'CHK-03', phase: '1. 사전 서류·인허가', item: '지자체 고압가스 제조허가(수소충전소) 가능 여부 및 사전협의 완료', gate: 'Mandatory', kgsRef: '고압가스안전관리법 제4조', evidence: '지자체 사전협의 회신 공문' },
  { id: 'CHK-04', phase: '1. 사전 서류·인허가', item: '부지 소유권·임대차(최소 10년+갱신옵션)·지상권 설정 가능성 확인', gate: 'Mandatory', kgsRef: '사업타당성·PF 약정', evidence: '등기부등본 / 임대확약서' },
  { id: 'CHK-05', phase: '1. 사전 서류·인허가', item: '국고보조금(환경부·국토부)·지자체 매칭보조금 공모 자격 충족 여부', gate: 'Advisory', kgsRef: '수소충전소 설치 민간자본보조 지침', evidence: '보조금 공모 체크시트' },

  // Phase 2: 법정 안전거리 및 방호벽 (KGS 기술검토 핵심)
  { id: 'CHK-06', phase: '2. 안전거리·방호벽', item: '제1종 보호시설(학교·병원·주택 등)과 저장·처리설비 간 법정 이격거리(≥17~30m) 실측', gate: 'Mandatory', kgsRef: 'KGS FP217 (수소충전소 시설기준)', evidence: '실측 도면·레이저 거리측정 사진' },
  { id: 'CHK-07', phase: '2. 안전거리·방호벽', item: '제2종 보호시설 및 사업소 경계선과의 안전거리 확보 여부', gate: 'Mandatory', kgsRef: '고압가스법 시행규칙 별표4', evidence: '배치도(CAD) 이격 표기' },
  { id: 'CHK-08', phase: '2. 안전거리·방호벽', item: '안전거리 완화 필요 시 철근콘크리트 방호벽(높이 2m↑, 두께 12cm↑) 설치 공간 및 기초 지반 확보', gate: 'Conditional', kgsRef: 'KGS FP217 방호벽 기준', evidence: '구조검토서 / 방호벽 배치안' },
  { id: 'CHK-09', phase: '2. 안전거리·방호벽', item: '화기 취급시설(8m↑), 철도·고압송전선·변전소 이격거리 충족 여부', gate: 'Mandatory', kgsRef: 'KGS FP217 / 전기사업법', evidence: '주변 위험시설 현황도' },
  { id: 'CHK-10', phase: '2. 안전거리·방호벽', item: '방폭지역(Zone 1/2) 구분도 내 비방폭 전기설비·배수구·맨홀 간섭 여부', gate: 'Mandatory', kgsRef: 'KGS GC101 가스시설 방폭기준', evidence: '방폭구분도 사전검토' },

  // Phase 3: 도로·접근성·대형차량 동선
  { id: 'CHK-11', phase: '3. 도로·차량동선', item: '접도 도로 왕복 4차로(폭 15m↑) 확보 및 도로점용허가(진출입로) 가능 여부', gate: 'Mandatory', kgsRef: '도로법 제61조 / 도로연결규칙', evidence: '도로점용 사전협의 도면' },
  { id: 'CHK-12', phase: '3. 도로·차량동선', item: '수소 튜브트레일러(전장 16m, 총중량 40톤) 진입·회전반경(≥12m)·후진 최소화 동선 검증', gate: 'Mandatory', kgsRef: '현장 기술검토 실무기준', evidence: '차량 궤적도(AutoTURN)' },
  { id: 'CHK-13', phase: '3. 도로·차량동선', item: '상용 수소버스·화물차 충전 시 대기차로(최소 3~4대) 확보 및 본선 정체 미유발 검증', gate: 'Conditional', kgsRef: '교통영향 검토', evidence: '대기동선 시뮬레이션 도면' },
  { id: 'CHK-14', phase: '3. 도로·차량동선', item: '교차로·횡단보도·버스정류장으로부터 진·출입구 이격거리 확보', gate: 'Mandatory', kgsRef: '도로와 다른 시설의 연결에 관한 규칙', evidence: '현장 실사 사진 및 실측치' },
  { id: 'CHK-15', phase: '3. 도로·차량동선', item: '야간·동절기 결빙 대비 진입 경사도(6% 이하 권장) 및 배수구배 확인', gate: 'Advisory', kgsRef: '현장 시공·운영 기준', evidence: '지형 측량(레벨) 자료' },

  // Phase 4: 부지·유틸리티·설비배치
  { id: 'CHK-16', phase: '4. 부지·유틸리티', item: '최소 부지면적(일반형 1,200㎡↑ / 상용 2,000㎡↑) 및 장래 디스펜서 증설 여유부지 확인', gate: 'Mandatory', kgsRef: '설비배치·확장성 기준', evidence: '지적도 및 마스터플랜' },
  { id: 'CHK-17', phase: '4. 부지·유틸리티', item: '수전 용량(일반형 300kW↑ / 상용 800kW↑) 인입 가능성 및 한전 선로 증설비 확인', gate: 'Mandatory', kgsRef: '한전 전기공급약관', evidence: '한전 예비전력 조회 결과' },
  { id: 'CHK-18', phase: '4. 부지·유틸리티', item: '수소배관 연계 가능 시 배관 인입 지점·압력·분기공사비 및 인허가 일정 확인', gate: 'Conditional', kgsRef: '도시가스/수소배관 협의', evidence: '배관망 도면·공급사 견적' },
  { id: 'CHK-19', phase: '4. 부지·유틸리티', item: '지반조사(연약지반·성토 여부) 및 압축기 진동·소음(65dB 이하) 저감 대책', gate: 'Conditional', kgsRef: '소음·진동관리법', evidence: '간이 지반조사 / 소음예측' },
  { id: 'CHK-20', phase: '4. 부지·유틸리티', item: '긴급차단장치(ESD)·화염/가스감지기·벤트스택 이격(지붕·인접건물) 배치 적정성', gate: 'Mandatory', kgsRef: 'KGS FP217 안전설비 기준', evidence: 'P&ID 및 안전설비 배치도' },

  // Phase 5: 민원·사업성 현장검증·종료조건(Gate)
  { id: 'CHK-21', phase: '5. 민원·현장검증·종료', item: '반경 300m 내 초·중·고, 어린이집, 대단지 아파트 현황 및 주민수용성 리스크 실사', gate: 'Mandatory', kgsRef: '민원관리·ESG 실무', evidence: '반경 300m 시설 실사표' },
  { id: 'CHK-22', phase: '5. 민원·현장검증·종료', item: '지자체·인근 운수사(수소버스)·물류사 대상 실제 충전수요 및 MOU 의향 인터뷰', gate: 'Advisory', kgsRef: '데이터 모델 현장검증', evidence: '수요처 미팅록 / LOI' },
  { id: 'CHK-23', phase: '5. 민원·현장검증·종료', item: '인근 경쟁 충전소 대기시간·고장빈도·판매단가 현장 모니터링(모델 가정 대조)', gate: 'Advisory', kgsRef: '상권 현장 실사', evidence: '경쟁지 현장조사표' },
  { id: 'CHK-24', phase: '5. 민원·현장검증·종료', item: 'KGS 기술검토 → 중간검사 → 시운전 → 완성검사 단계별 보완·일정 크리티컬패스 수립', gate: 'Mandatory', kgsRef: '고압가스법 완성검사 기준', evidence: '인허가·검사 마일스톤 표' },
  { id: 'CHK-25', phase: '5. 민원·현장검증·종료', item: '최종 투자심의 Go/No-Go 승인: 필수항목(Mandatory) 100% 충족 + 수정 CAPEX 기준 IRR≥10% 확인', gate: 'Mandatory', kgsRef: '투자심의 종료조건(Gate)', evidence: '최종 현장검토 승인서' }
];

// ============================================================================
// 10. Main Execution & Persistence (CSV + SQLite + JSON + Web JS Bundle)
// ============================================================================
function main() {
  const args = new Set(process.argv.slice(2));
  const forceRegenerate = args.has('--regenerate-seed');
  const rawFiles = {
    h3: path.join(ROOT, 'data/raw/dim_h3_grid.csv'),
    stations: path.join(ROOT, 'data/raw/dim_existing_stations.csv'),
    sales: path.join(ROOT, 'data/raw/fact_monthly_sales.csv'),
    candidates: path.join(ROOT, 'data/raw/dim_candidate_sites.csv')
  };
  const allRawExist = Object.values(rawFiles).every((p) => fs.existsSync(p));
  const useExistingRaw = !forceRegenerate && allRawExist;

  console.log(`=== H2-Site Decision System Pipeline Start (mode=${useExistingRaw ? 'EXISTING_RAW_CSV' : 'REGENERATE_SEED'}) ===`);

  let h3Grid, existingStations, monthlySales, candidateSites;
  if (useExistingRaw) {
    h3Grid = readCsvTyped(
      rawFiles.h3,
      ['center_lat', 'center_lng', 'industrial_idx', 'commercial_idx', 'population_density'],
      ['fcev_passenger_cnt', 'fcev_bus_truck_cnt', 'aadt_traffic', 'land_price_krw_sqm']
    );
    existingStations = readCsvTyped(
      rawFiles.stations,
      ['lat', 'lng', 'daily_capacity_kg'],
      ['dispenser_cnt', 'open_year', 'selling_price_krw_kg', 'h2_cost_krw_kg']
    ).map((st) => ({
      ...st,
      h3_index: st.h3_index && st.h3_index !== 'AUTO' ? st.h3_index : findNearestH3(st.lat, st.lng, h3Grid)
    }));
    monthlySales = readCsvTyped(
      rawFiles.sales,
      ['dispensed_kg', 'daily_avg_kg', 'bus_share_pct', 'downtime_hours', 'utilization_pct'],
      ['revenue_krw', 'operating_days']
    );
    candidateSites = readCsvTyped(
      rawFiles.candidates,
      ['lat', 'lng', 'road_width_m', 'dist_protected_1st_m', 'dist_protected_2nd_m', 'dist_railway_hazard_m', 'dist_ic_km', 'dist_h2_hub_km'],
      ['land_area_sqm', 'road_lanes', 'turning_radius_ok', 'can_install_barrier', 'nearby_school_apt_cnt', 'land_price_krw_sqm']
    ).map((c) => ({
      ...c,
      h3_index: c.h3_index && c.h3_index !== 'AUTO' ? c.h3_index : findNearestH3(c.lat, c.lng, h3Grid)
    }));
  } else {
    h3Grid = generateH3Grid();
    existingStations = generateExistingStations(h3Grid);
    monthlySales = generateMonthlySales(existingStations, h3Grid);
    candidateSites = generateCandidateSites(h3Grid);
  }

  const h3DemandGap = computeH3DemandGap(h3Grid, existingStations);
  const { forecasts, modelEval } = runDemandForecastModel(existingStations, monthlySales, candidateSites, h3Grid);
  const regAudit = evaluateRegulatoryFilter(candidateSites);

  const h3GapMap = new Map(h3DemandGap.map((r) => [r.h3_index, r]));
  const forecastMap = new Map(forecasts.map((r) => [r.site_id, r]));
  const regMap = new Map(regAudit.map((r) => [r.site_id, r]));

  const { financialRows, financialDetails } = evaluateFinancials(candidateSites, forecastMap, regMap);
  const finMap = new Map(financialRows.map((r) => [r.site_id, r]));
  const decisionMart = buildDecisionMart(candidateSites, h3GapMap, forecastMap, regMap, finMap);

  // 1) Write Raw (only when regenerating or normalizing AUTO h3_index) & Mart CSVs
  writeCsv(rawFiles.h3, h3Grid);
  writeCsv(rawFiles.stations, existingStations);
  writeCsv(rawFiles.sales, monthlySales);
  writeCsv(rawFiles.candidates, candidateSites);

  const dataFingerprint = computeRawFingerprint([rawFiles.h3, rawFiles.stations, rawFiles.sales, rawFiles.candidates]);
  const runMeta = {
    ...CONFIG,
    EXECUTED_AT: useExistingRaw ? new Date().toISOString() : CONFIG.EXECUTED_AT,
    DATA_FINGERPRINT: dataFingerprint,
    INPUT_MODE: useExistingRaw ? 'EXISTING_RAW_CSV' : 'REGENERATE_SEED'
  };

  writeCsv(path.join(ROOT, 'data/mart/mart_h3_demand_gap.csv'), h3DemandGap);
  writeCsv(path.join(ROOT, 'data/mart/mart_candidate_forecasts.csv'), forecasts);
  writeCsv(path.join(ROOT, 'data/mart/mart_regulatory_audit.csv'), regAudit);
  writeCsv(path.join(ROOT, 'data/mart/mart_financial_feasibility.csv'), financialRows);
  writeCsv(path.join(ROOT, 'data/mart/mart_site_decision.csv'), decisionMart);
  writeCsv(path.join(ROOT, 'deliverables/실제_현장검토_체크리스트.csv'), FIELD_CHECKLIST);

  // 2) Build SQLite Data Mart using sql/01_schema.sql & sql/02_build_datamart.sql
  const dbPath = path.join(ROOT, 'data/h2_decision.db');
  ensureDir(path.dirname(dbPath));
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  const db = new DatabaseSync(dbPath);

  const schemaSql = fs.readFileSync(path.join(ROOT, 'sql/01_schema.sql'), 'utf8');
  db.exec(schemaSql);

  function bulkInsert(tableName, rows) {
    if (!rows.length) return;
    const cols = Object.keys(rows[0]);
    const placeholders = cols.map(() => '?').join(', ');
    const stmt = db.prepare(`INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${placeholders})`);
    db.exec('BEGIN TRANSACTION');
    try {
      for (const r of rows) {
        stmt.run(...cols.map((c) => r[c]));
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  bulkInsert('meta_pipeline_runs', [{
    run_id: `${runMeta.RUN_ID}-${runMeta.DATA_FINGERPRINT.slice(0, 6)}`,
    executed_at: runMeta.EXECUTED_AT,
    seed: runMeta.SEED,
    data_version: `${runMeta.DATA_VERSION} (${runMeta.DATA_FINGERPRINT})`,
    model_version: runMeta.MODEL_VERSION,
    detour_factor: runMeta.DETOUR_FACTOR,
    wacc_rate: runMeta.WACC,
    base_subsidy_rate: runMeta.BASE_SUBSIDY_RATE,
    data_disclaimer: runMeta.DISCLAIMER
  }]);
  bulkInsert('dim_h3_grid', h3Grid);
  bulkInsert('dim_existing_stations', existingStations);
  bulkInsert('fact_monthly_sales', monthlySales);
  bulkInsert('dim_candidate_sites', candidateSites);
  bulkInsert('mart_h3_demand_gap', h3DemandGap);
  bulkInsert('mart_candidate_forecasts', forecasts);
  bulkInsert('mart_regulatory_audit', regAudit);
  bulkInsert('mart_financial_feasibility', financialRows);
  bulkInsert('mart_site_decision', decisionMart);

  const viewsSql = fs.readFileSync(path.join(ROOT, 'sql/02_build_datamart.sql'), 'utf8');
  db.exec(viewsSql);

  // Query SQL views to verify & include directly in dashboard output
  const sqlStationKpi = db.prepare('SELECT * FROM vw_station_12m_kpi ORDER BY volume_rank').all();
  const sqlRegionSummary = db.prepare('SELECT * FROM vw_region_supply_demand_summary').all();
  const sqlRegFunnel = db.prepare('SELECT * FROM vw_regulatory_funnel').all();
  const sqlTop5 = db.prepare('SELECT * FROM vw_executive_top5').all();
  db.close();

  // 3) Save Model Evaluation JSON
  ensureDir(path.join(ROOT, 'outputs'));
  fs.writeFileSync(
    path.join(ROOT, 'outputs/model_evaluation.json'),
    JSON.stringify(modelEval, null, 2),
    'utf8'
  );

  // 4) Build Unified Dashboard Payload (JSON + Offline JS bundle)
  const h3GridCombined = h3Grid.map((cell) => {
    const gap = h3GapMap.get(cell.h3_index);
    return {
      ...cell,
      hex_vertices: JSON.parse(cell.hex_vertices_json),
      ...gap
    };
  });

  const candidatesCombined = decisionMart.map((d) => {
    const c = candidateSites.find((x) => x.site_id === d.site_id);
    const fc = forecastMap.get(d.site_id);
    const reg = regMap.get(d.site_id);
    const fin = finMap.get(d.site_id);
    const gap = h3GapMap.get(c.h3_index);
    const finExtra = financialDetails[d.site_id];
    return {
      ...c,
      ...d,
      h3_gap_score: gap.gap_score,
      h3_gap_tier: gap.gap_tier,
      h3_unmet_kg: gap.unmet_demand_kg,
      forecast: fc,
      regulatory: reg,
      financial: { ...fin, ...finExtra }
    };
  });

  const summaryKpis = {
    h3_cell_count: h3Grid.length,
    tier1_gap_cell_count: h3DemandGap.filter((g) => g.gap_tier === 'Tier 1 핵심공백').length,
    existing_station_count: existingStations.length,
    sales_fact_rows: monthlySales.length,
    candidate_total: candidateSites.length,
    reg_pass_count: regAudit.filter((r) => r.overall_reg_status === 'PASS').length,
    reg_conditional_count: regAudit.filter((r) => r.overall_reg_status === 'CONDITIONAL').length,
    reg_fail_count: regAudit.filter((r) => r.overall_reg_status === 'FAIL').length,
    top5_avg_daily_kg: round(sqlTop5.reduce((s, r) => s + r.pred_daily_kg, 0) / 5, 1),
    top5_total_annual_rev_eok: round(sqlTop5.reduce((s, r) => s + r.annual_rev_eok, 0), 1),
    top5_avg_irr_sub50: round(sqlTop5.reduce((s, r) => s + r.irr_sub50_pct, 0) / 5, 1),
    top5_avg_payback_sub50: round(sqlTop5.reduce((s, r) => s + r.payback_sub50_yr, 0) / 5, 1),
    top5_total_npv_sub50_eok: round(sqlTop5.reduce((s, r) => s + r.npv_sub50_eok, 0), 1)
  };

  const dashboardPayload = {
    metadata: runMeta,
    summary_kpis: summaryKpis,
    model_eval: modelEval,
    sql_views: {
      station_12m_kpi: sqlStationKpi,
      region_summary: sqlRegionSummary,
      regulatory_funnel: sqlRegFunnel,
      executive_top5: sqlTop5
    },
    h3_grid: h3GridCombined.map(({ hex_vertices_json, ...rest }) => rest),
    existing_stations: existingStations.map((st) => ({
      ...st,
      kpi: sqlStationKpi.find((k) => k.station_id === st.station_id)
    })),
    candidates: candidatesCombined,
    top5: candidatesCombined.filter((c) => c.is_top5 === 1),
    field_checklist: FIELD_CHECKLIST
  };

  ensureDir(path.join(ROOT, 'web/data'));
  fs.writeFileSync(
    path.join(ROOT, 'web/data/dashboard_data.json'),
    JSON.stringify(dashboardPayload, null, 2),
    'utf8'
  );
  // JS bundle allows opening web/index.html directly via file:// without CORS errors!
  fs.writeFileSync(
    path.join(ROOT, 'web/data/dashboard_data.js'),
    `window.H2_DASHBOARD_DATA = ${JSON.stringify(dashboardPayload)};\n`,
    'utf8'
  );

  // Print Executive Console Summary
  console.log('\n[Summary KPIs]', JSON.stringify(summaryKpis, null, 2));
  console.log('\n[Model CV Metrics]', JSON.stringify(modelEval.metrics, null, 2));
  console.log('\n[Regulatory Funnel]');
  console.table(sqlRegFunnel);
  console.log('\n[Executive Top 5 Sites]');
  console.table(
    sqlTop5.map((r) => ({
      Rank: r.final_rank,
      ID: r.site_id,
      Name: r.site_name,
      Type: r.proposed_type,
      Supply: r.supply_mode,
      Reg: r.overall_reg_status,
      Gap: r.h3_gap_score,
      DailyKg: r.pred_daily_kg,
      RevEok: r.annual_rev_eok,
      NetCapexEok: r.capex_net50_eok,
      NPV50Eok: r.npv_sub50_eok,
      IRR50: r.irr_sub50_pct + '%',
      PB50: r.payback_sub50_yr + 'yr',
      Score: r.composite_score
    }))
  );
  console.log('\n=== Pipeline Completed Successfully ===');
}

main();
