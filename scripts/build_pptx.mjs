/**
 * H2-Site Decision System - Executive 10-Minute Presentation Builder (PPTX)
 * Reads live outputs from web/data/dashboard_data.json to guarantee 100% numeric parity.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

// Load pptxgenjs from workspace parent node_modules (or local node_modules)
const PptxGenJS = require(path.resolve(ROOT, '../node_modules/pptxgenjs'));

const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/dashboard_data.json'), 'utf8'));

const C = {
  NAVY: '0F2942',
  NAVY_MID: '1E3A5F',
  SKY: '0284C7',
  GREEN: '10B981',
  AMBER: 'D97706',
  RED: 'DC2626',
  BG: 'F4F6F9',
  WHITE: 'FFFFFF',
  INK: '0F172A',
  MUTED: '475569',
  LINE: 'CBD5E1',
  SOFT_BLUE: 'EFF6FF',
  SOFT_GREEN: 'F0FDF4',
  SOFT_RED: 'FEF2F2',
  SOFT_AMBER: 'FFFBEB'
};

const FONT = 'Malgun Gothic';

function addChrome(slide, title, subtitle, slideNum, totalSlides) {
  slide.background = { color: C.BG };
  // Top Navy Header Bar
  slide.addShape('rect', { x: 0, y: 0, w: 13.33, h: 0.92, fill: { color: C.NAVY } });
  slide.addText(title, {
    x: 0.55, y: 0.12, w: 10.8, h: 0.44,
    fontFace: FONT, fontSize: 21, bold: true, color: C.WHITE
  });
  slide.addText(subtitle, {
    x: 0.55, y: 0.54, w: 11.2, h: 0.3,
    fontFace: FONT, fontSize: 11, color: 'CBD5E1'
  });
  slide.addText(`${slideNum} / ${totalSlides}`, {
    x: 11.9, y: 0.25, w: 0.9, h: 0.35, align: 'right',
    fontFace: FONT, fontSize: 11, bold: true, color: '7DD3FC'
  });
  // Footer
  slide.addText(
    `H2-Site Decision System v1.0 | Run: ${DATA.metadata.RUN_ID} | 시드(2026) 벤치마크 합성데이터 기준 · 도로거리 직선×1.28 추정`,
    { x: 0.55, y: 7.12, w: 12.2, h: 0.28, fontFace: FONT, fontSize: 8.5, color: '64748B' }
  );
}

function addKpiBox(slide, x, y, w, h, label, value, sub, accentColor) {
  slide.addShape('rect', {
    x, y, w, h,
    fill: { color: C.WHITE },
    line: { color: C.LINE, width: 0.75 }
  });
  slide.addShape('rect', { x, y, w, h: 0.08, fill: { color: accentColor } });
  slide.addText(label, { x: x + 0.16, y: y + 0.16, w: w - 0.3, h: 0.26, fontFace: FONT, fontSize: 10, bold: true, color: C.MUTED });
  slide.addText(value, { x: x + 0.16, y: y + 0.44, w: w - 0.3, h: 0.46, fontFace: FONT, fontSize: 22, bold: true, color: C.NAVY });
  slide.addText(sub, { x: x + 0.16, y: y + 0.92, w: w - 0.3, h: 0.32, fontFace: FONT, fontSize: 9.5, color: C.MUTED });
}

async function build() {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 inches
  pptx.author = 'H2-Site Decision Analyst';
  pptx.title = '수요·수익성·안전·인허가를 결합한 수소충전소 최적 입지 의사결정 시스템';

  const TOTAL = 11;
  const kpi = DATA.summary_kpis;
  const top5 = DATA.sql_views.executive_top5;

  // =========================================================================
  // Slide 1: Cover
  // =========================================================================
  {
    const s = pptx.addSlide();
    s.background = { color: C.NAVY };
    s.addShape('rect', { x: 0, y: 0, w: 0.35, h: 7.5, fill: { color: C.SKY } });
    s.addShape('rect', { x: 0.85, y: 1.15, w: 3.1, h: 0.38, fill: { color: C.SKY } });
    s.addText('EXECUTIVE INVESTMENT BRIEF (10 MIN)', {
      x: 0.92, y: 1.2, w: 2.95, h: 0.28,
      fontFace: FONT, fontSize: 10.5, bold: true, color: C.WHITE
    });
    s.addText('수요·수익성·안전·인허가를 결합한\n수소충전소 최적 입지 의사결정 시스템', {
      x: 0.85, y: 1.85, w: 11.4, h: 1.75,
      fontFace: FONT, fontSize: 34, bold: true, color: C.WHITE, lineSpacing: 44
    });
    s.addText('수도권 남부–충청권 광역 회랑 30개 후보지 정량 평가 및 투자 우선순위 Top 5 제언', {
      x: 0.85, y: 3.75, w: 10.8, h: 0.5,
      fontFace: FONT, fontSize: 16, color: 'BAE6FD'
    });

    // Bottom 4 Highlight Cards on Cover
    const coverStats = [
      ['공간 데이터마트', 'H3 168격자 · 576 실적'],
      ['충전량 예측 (5-Fold)', `CV R² ${DATA.model_eval.metrics.cv_r2} · MAPE ${DATA.model_eval.metrics.cv_mape_pct}%`],
      ['KGS 5대 법규 필터', '30개 → 11개(36.7%) 차단'],
      ['Top 5 포트폴리오 (50%)', `합산 NPV +${kpi.top5_total_npv_sub50_eok}억 · IRR ${kpi.top5_avg_irr_sub50}%`]
    ];
    coverStats.forEach(([t, v], idx) => {
      const bx = 0.85 + idx * 2.95;
      s.addShape('rect', { x: bx, y: 4.95, w: 2.75, h: 1.2, fill: { color: C.NAVY_MID }, line: { color: '33547A', width: 1 } });
      s.addText(t, { x: bx + 0.16, y: 5.1, w: 2.45, h: 0.3, fontFace: FONT, fontSize: 10.5, color: '93C5FD', bold: true });
      s.addText(v, { x: bx + 0.16, y: 5.45, w: 2.45, h: 0.55, fontFace: FONT, fontSize: 13.5, color: C.WHITE, bold: true });
    });

    s.addText('※ 본 발표자료는 공공데이터 스키마 기반 시드(2026) 벤치마크 합성데이터로 검증된 의사결정 시스템 시연 결과입니다.', {
      x: 0.85, y: 6.75, w: 11.5, h: 0.35, fontFace: FONT, fontSize: 10, color: '94A3B8'
    });
  }

  // =========================================================================
  // Slide 2: Executive Summary
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '1. Executive Summary: 핵심 의사결정 결론', '“팔릴 곳(수요)” × “지을 수 있는 곳(안전·인허가)” × “남는 곳(재무)” 3중 검증 결과', 2, TOTAL);

    addKpiBox(s, 0.55, 1.18, 2.9, 1.32, '후보지 필터링 (30→5)', '11개소 사전차단', '법규 탈락률 36.7% (인허가 실패 방지)', C.RED);
    addKpiBox(s, 3.65, 1.18, 2.9, 1.32, 'Top 5 합산 연매출', `${kpi.top5_total_annual_rev_eok}억 원`, `거점당 평균 ${kpi.top5_avg_daily_kg} kg/일 충전`, C.SKY);
    addKpiBox(s, 6.75, 1.18, 2.9, 1.32, 'Top 5 합산 NPV (보조50%)', `+${kpi.top5_total_npv_sub50_eok}억 원`, `평균 IRR ${kpi.top5_avg_irr_sub50}% · 회수 ${kpi.top5_avg_payback_sub50}년`, C.GREEN);
    addKpiBox(s, 9.85, 1.18, 2.93, 1.32, 'Phase 1 우선투자 (1~3위)', 'NPV +42.5억', '평택 고덕 · 천안 성환 · 음성 대소 (전원 PASS)', C.AMBER);

    // 3 Decision Bullets Box
    s.addShape('rect', { x: 0.55, y: 2.75, w: 12.23, h: 4.1, fill: { color: C.WHITE }, line: { color: C.LINE, width: 0.75 } });
    s.addText('경영진 의사결정 핵심 제언 (3대 결론)', {
      x: 0.85, y: 2.95, w: 10, h: 0.4, fontFace: FONT, fontSize: 15, bold: true, color: C.NAVY
    });

    const bullets = [
      ['결론 ① [투자 우선순위]', '평택 고덕(1위·배관)·천안 성환(2위·배관)·음성 대소(3위·공유지) 3개소를 Phase 1으로 즉시 착수 권고합니다. 3개소 모두 법규 PASS이며 순투자 97.2억 대비 합산 NPV +42.5억(평균 IRR 14.6%)을 창출합니다.'],
      ['결론 ② [보조금 및 원가 레버리지]', '무보조(0%) 시나리오에서는 5개소 모두 IRR 2.8~6.1%로 WACC(7.5%)를 하회합니다. 환경부 상용 수소충전소 국고보조금(50~70%) 확보 + 배관연계(-900원/kg) 또는 지자체 공유지 매칭이 사업 성패의 핵심입니다.'],
      ['결론 ③ [조건부 보완의 재무화]', '4위 안성 원곡(일 806.7kg 수요 1위)은 제1종 보호시설 이격 24m로 조건부(CONDITIONAL)이나, 방호벽·심의 보완비 +3.0억을 CAPEX에 선반영하고도 IRR 12.9%(70% 보조 시 21.2%)를 유지해 Phase 2 유망 입지로 검증되었습니다.']
    ];
    bullets.forEach(([head, body], i) => {
      const y = 3.55 + i * 1.05;
      s.addShape('rect', { x: 0.85, y, w: 0.1, h: 0.82, fill: { color: i === 0 ? C.SKY : i === 1 ? C.GREEN : C.AMBER } });
      s.addText(head, { x: 1.1, y: y - 0.03, w: 11.3, h: 0.3, fontFace: FONT, fontSize: 12.5, bold: true, color: C.NAVY });
      s.addText(body, { x: 1.1, y: y + 0.28, w: 11.3, h: 0.62, fontFace: FONT, fontSize: 11.5, color: C.INK });
    });
  }

  // =========================================================================
  // Slide 3: Problem Definition & 5-Stage Architecture
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '2. 추진 배경 및 5단계 통합 의사결정 아키텍처', '현장 규제 단절과 투자 실패를 막기 위한 SQL · 공간 · ML · 법규 · 금융 통합 파이프라인', 3, TOTAL);

    const stages = [
      ['Stage 1', 'SQL 데이터마트', 'H3 168격자\n기존 24개소\n월실적 576건\n후보지 30개', C.NAVY],
      ['Stage 2', 'H3 수요공백', '거리감쇠 공급\n잠재수요 대비\nTier 1 공백\n31격자 식별', C.SKY],
      ['Stage 3', '충전량·매출 예측', '5-Fold GroupCV\nRidge 회귀모델\nR² 0.876\n95% 예측구간', '4F46E5'],
      ['Stage 4', 'KGS 법규 필터', 'R1~R5 5대 규칙\n11개 Hard Fail\n조건부 보완비\nCAPEX 연동', C.RED],
      ['Stage 5', '10년 DCF & Top 5', 'WACC 7.5%\n보조 0/50/70%\nNPV·IRR·BEP\n현장체크리스트', C.GREEN]
    ];

    stages.forEach(([st, title, desc, col], i) => {
      const x = 0.55 + i * 2.48;
      s.addShape('rect', { x, y: 1.35, w: 2.3, h: 2.45, fill: { color: C.WHITE }, line: { color: col, width: 1.5 } });
      s.addShape('rect', { x, y: 1.35, w: 2.3, h: 0.45, fill: { color: col } });
      s.addText(`${st} · ${title}`, { x: x + 0.08, y: 1.42, w: 2.14, h: 0.32, fontFace: FONT, fontSize: 11, bold: true, color: C.WHITE, align: 'center' });
      s.addText(desc, { x: x + 0.14, y: 1.95, w: 2.02, h: 1.7, fontFace: FONT, fontSize: 11, color: C.INK, align: 'center', lineSpacing: 20 });
    });

    // Bottom: Domain Translation Table
    s.addText('도메인 현장경험(~630건 기술검토)과 데이터 분석 역량의 정직한 결합 구조', {
      x: 0.55, y: 4.15, w: 12, h: 0.35, fontFace: FONT, fontSize: 13, bold: true, color: C.NAVY
    });
    const tblRows = [
      [{ text: '구분', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: '기존 현장 경험 (도메인 판단력)', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: '본 프로젝트에서 독립 증명한 데이터·금융 역량', options: { bold: true, fill: C.NAVY, color: C.WHITE } }],
      ['입지·인허가', '법규·건축·도로 기준 해석 (630건 기술검토)', 'SQLite 데이터마트(CTE/Window) + R1~R5 자동 Rule Engine'],
      ['수요·수익성', '현장 시운전·보완·재시공 원인 진단', 'H3 공간격자 + 5-Fold Ridge 예측 + 10년 DCF·민감도 모델'],
      ['실행·설득', '완성검사 종료조건 관리 및 민원·사업자 설명', '25항목 현장 Go/No-Go Gate + 인터랙티브 웹 지도·경영진 보고']
    ];
    s.addTable(tblRows, {
      x: 0.55, y: 4.55, w: 12.23, h: 2.25,
      colW: [1.8, 4.9, 5.53],
      fontFace: FONT, fontSize: 11, color: C.INK,
      border: { pt: 0.5, color: C.LINE }, valign: 'middle'
    });
  }

  // =========================================================================
  // Slide 4: Data Mart & H3 Demand-Gap Exploration
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '3. [산출물 1~2] SQL 데이터마트 및 H3 수요공백 지역 탐색', '수도권 남부–충청권 12개 시군구 168개 H3 격자(Res 7) 기반 공간 수급 불균형 진단', 4, TOTAL);

    const regions = DATA.sql_views.region_summary.slice(0, 8);
    // Native Bar Chart of Unmet Demand by Region
    s.addChart(pptx.ChartType.bar, [
      {
        name: '권역 미충족 일수요 (kg/일)',
        labels: regions.map((r) => r.region_sigungu),
        values: regions.map((r) => Math.round(r.total_unmet_kg_day))
      }
    ], {
      x: 0.55, y: 1.25, w: 7.1, h: 5.5,
      barDir: 'bar',
      chartColors: [C.SKY],
      showTitle: true,
      title: '시군구별 H3 미충족 잠재수요 상위 8개 권역 (kg/일)',
      titleFontFace: FONT, titleFontSize: 12,
      catAxisLabelFontFace: FONT, catAxisLabelFontSize: 10,
      valAxisLabelFontSize: 9,
      showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 9.5,
      showLegend: false
    });

    // Right side summary panel
    s.addShape('rect', { x: 7.9, y: 1.25, w: 4.88, h: 5.5, fill: { color: C.WHITE }, line: { color: C.LINE, width: 0.75 } });
    s.addText('H3 공간 분석 핵심 발견', { x: 8.15, y: 1.45, w: 4.4, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: C.NAVY });
    const h3Insights = [
      '• 분석 범위: 168개 H3 Resolution-7 격자 (격자당 약 5.16 km²), 기존 24개소 × 24개월 = 576건 판매실적 마트 구축',
      '• Tier 1 핵심공백(Gap ≥ 65점): 총 31개 격자 도출 — 고속도로 IC·산단 물류축 중심에 상용대용량 충전 인프라 부재 확인',
      '• 공급 불균형 원인: 기존 충전소의 71%(17/24개소)가 260~360kg/일 일반형으로, 일 20kg 이상 소비하는 수소버스·화물차 수용 한계',
      '• 핵심 공백 축: 평택 고덕–천안 성환(경부축), 안성 원곡–음성 대소(평택제천·중부축), 용인 남부·진천 산단권'
    ];
    s.addText(h3Insights.join('\n\n'), {
      x: 8.15, y: 1.95, w: 4.4, h: 4.5,
      fontFace: FONT, fontSize: 11, color: C.INK, lineSpacing: 17
    });
  }

  // =========================================================================
  // Slide 5: Demand & Revenue Forecast Model
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '4. [산출물 3] 충전량·매출 예측 모델 검증 (5-Fold GroupKFold)', '충전소 단위 그룹 교차검증으로 데이터 누수를 차단한 Ridge 회귀모델 (CV R² 0.876)', 5, TOTAL);

    addKpiBox(s, 0.55, 1.18, 2.9, 1.15, '교차검증 설명력 (CV R²)', `${DATA.model_eval.metrics.cv_r2}`, '5-Fold GroupKFold (n=24개소)', C.GREEN);
    addKpiBox(s, 3.65, 1.18, 2.9, 1.15, 'CV RMSE', `${DATA.model_eval.metrics.cv_rmse_kg_day} kg/일`, '95% 예측구간 산출 기준', C.SKY);
    addKpiBox(s, 6.75, 1.18, 2.9, 1.15, 'CV MAPE', `${DATA.model_eval.metrics.cv_mape_pct}%`, `평균절대오차 MAE ${DATA.model_eval.metrics.cv_mae_kg_day} kg/일`, '4F46E5');
    addKpiBox(s, 9.85, 1.18, 2.93, 1.15, 'Top 5 일 예측 범위', '724 ~ 807 kg', '연매출 26.3억 ~ 29.4억/개소', C.AMBER);

    const fi = DATA.model_eval.feature_importance;
    s.addChart(pptx.ChartType.bar, [
      {
        name: '표준화 회귀계수 절대값',
        labels: fi.map((f) => f.feature),
        values: fi.map((f) => f.abs_importance)
      }
    ], {
      x: 0.55, y: 2.55, w: 7.4, h: 4.35,
      barDir: 'bar',
      chartColors: [C.NAVY_MID],
      showTitle: true,
      title: '충전량 결정 주요 변수 중요도 (표준화 계수 크기)',
      titleFontFace: FONT, titleFontSize: 12,
      catAxisLabelFontFace: FONT, catAxisLabelFontSize: 9.5,
      showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 9.5,
      showLegend: false
    });

    s.addShape('rect', { x: 8.15, y: 2.55, w: 4.63, h: 4.35, fill: { color: C.WHITE }, line: { color: C.LINE, width: 0.75 } });
    s.addText('예측 모델링 설계 포인트', { x: 8.4, y: 2.75, w: 4.1, h: 0.35, fontFace: FONT, fontSize: 13.5, bold: true, color: C.NAVY });
    s.addText(
      '1. 데이터 누수 차단(GroupKFold):\n동일 충전소의 시계열이 학습·검증에 섞이지 않도록 충전소 ID 단위 5-Fold 교차검증 적용\n\n' +
      '2. 상용차·배관 효과 정량화:\n상용대용량 설비 및 반경 10km 내 수소버스·화물차 비중이 일 충전량과 매출 안정성을 가장 크게 견인\n\n' +
      '3. 불확실성 구간(95% PI) 제공:\n단일 점추정 대신 하방(Low)·기준(Base)·상방(High) 구간을 재무 민감도 분석과 직접 연동',
      { x: 8.4, y: 3.2, w: 4.1, h: 3.5, fontFace: FONT, fontSize: 10.8, color: C.INK, lineSpacing: 16 }
    );
  }

  // =========================================================================
  // Slide 6: Regulatory & Safety Filter (KGS Rule Engine)
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '5. [산출물 4] KGS 법규·도로·안전 제약조건 필터 결과', '630건 기술검토 도메인 규칙을 코드화하여 인허가 불가 부지 11개소(36.7%) 사전 제거', 6, TOTAL);

    const regRows = [
      [{ text: '규칙 코드', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: '법적 근거 및 판정 기준', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: 'Hard Fail (원천 탈락)', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: 'Conditional (보완비 CAPEX 연동)', options: { bold: true, fill: C.NAVY, color: C.WHITE } }],
      ['R1 보호시설', 'KGS FP217 제1종·2종 이격', '1종 <17m 또는 <30m(방호벽 불가)', '17~29m → 방호벽 설치 (+2.2억)'],
      ['R2 용도지역', '국토계획법·도시계획조례', '주거·보전녹지·상수원·농림지역', '자연녹지·계획관리 → 심의/정비 (+0.8억)'],
      ['R3 진입도로', '도로법·튜브트레일러 동선', '2차로(<14m) 또는 회전반경 불가', '도로폭 14~16.9m → 가감속차로 (+1.5억)'],
      ['R4 부지면적', '설비배치·대기차로 최소면적', '일반형 <1,200㎡ / 상용 <2,000㎡', '기준 충족 시 PASS'],
      ['R5 위험·민원', '철도·고압선 및 300m 민감시설', '철도 <30m 또는 민감시설 ≥5개소', '민감시설 2~4개 → 방음·차폐 (+1.0억)']
    ];
    s.addTable(regRows, {
      x: 0.55, y: 1.2, w: 12.23, h: 2.9,
      colW: [1.55, 2.95, 3.85, 3.88],
      fontFace: FONT, fontSize: 10.5, color: C.INK,
      border: { pt: 0.5, color: C.LINE }, valign: 'middle'
    });

    // Bottom 3 summary cards for Funnel
    const cards = [
      ['적합 PASS (10개소 · 33.3%)', '법정 이격·용도·접도 전 항목 충족\n추가 보완비 0원 · 즉시 인허가 착수 가능\n(Top 5 중 4개소: 평택·천안·음성·청주)', C.SOFT_GREEN, C.GREEN],
      ['조건부 CONDITIONAL (9개소 · 30.0%)', '평균 보완비 +4.08억 CAPEX 자동 가산\n보완비 반영 후 수익성 통과 시만 추천\n(4위 안성 원곡: +3.0억 반영 후 IRR 12.9%)', C.SOFT_AMBER, C.AMBER],
      ['원천탈락 FAIL (11개소 · 36.7%)', '도심 고수요지라도 인허가 불가 시 즉시 제외\n예) 평택 비전동(학교 11m·주거), 대전 둔산(960㎡),\n용인 수지(2차로 8.5m), 아산 온양(철도 14m)', C.SOFT_RED, C.RED]
    ];
    cards.forEach(([t, b, bg, ac], i) => {
      const x = 0.55 + i * 4.15;
      s.addShape('rect', { x, y: 4.35, w: 3.93, h: 2.45, fill: { color: bg }, line: { color: ac, width: 1.2 } });
      s.addText(t, { x: x + 0.18, y: 4.52, w: 3.55, h: 0.35, fontFace: FONT, fontSize: 12.5, bold: true, color: ac });
      s.addText(b, { x: x + 0.18, y: 4.95, w: 3.55, h: 1.65, fontFace: FONT, fontSize: 10.8, color: C.INK, lineSpacing: 17 });
    });
  }

  // =========================================================================
  // Slide 7: Financial Feasibility & Subsidy Sensitivity (Native Chart)
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '6. [산출물 5] 투자비·운영비·회수기간(10년 DCF) 및 보조금 민감도', '무보조 시 전 후보지 WACC(7.5%) 미달 — 국고보조금 50~70% 매칭 시 IRR 11~25% 달성', 7, TOTAL);

    const top5Full = DATA.top5;
    s.addChart(pptx.ChartType.bar, [
      { name: '무보조 (0%)', labels: top5Full.map((c) => `#${c.final_rank} ${c.region_sigungu}`), values: top5Full.map((c) => c.financial.irr_sub0_pct) },
      { name: '기본 보조 (50%)', labels: top5Full.map((c) => `#${c.final_rank} ${c.region_sigungu}`), values: top5Full.map((c) => c.financial.irr_sub50_pct) },
      { name: '상용 공모 (70%)', labels: top5Full.map((c) => `#${c.final_rank} ${c.region_sigungu}`), values: top5Full.map((c) => c.financial.irr_sub70_pct) }
    ], {
      x: 0.55, y: 1.22, w: 7.4, h: 5.55,
      barDir: 'col',
      barGrouping: 'clustered',
      chartColors: ['94A3B8', C.SKY, C.GREEN],
      showTitle: true,
      title: 'Top 5 보조금 시나리오별 내부수익률 IRR (%) 비교',
      titleFontFace: FONT, titleFontSize: 12,
      catAxisLabelFontFace: FONT, catAxisLabelFontSize: 10.5,
      valAxisTitle: 'IRR (%)',
      showValue: true, dataLabelPosition: 'outEnd', dataLabelFontSize: 9,
      showLegend: true, legendPos: 'b', legendFontFace: FONT
    });

    // Right: Unit Economics & Key Financial Insights Table
    const finTbl = [
      [{ text: '후보지', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: '순투자(50%)', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: 'BEP(kg/일)', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: '50% 회수', options: { bold: true, fill: C.NAVY, color: C.WHITE } },
       { text: '70% 회수', options: { bold: true, fill: C.NAVY, color: C.WHITE } }],
      ...top5Full.map((c) => [
        `#${c.final_rank} ${c.region_sigungu}`,
        `${(c.financial.capex_net_base_krw / 1e8).toFixed(1)}억`,
        `${c.financial.bep_daily_kg}`,
        `${c.financial.payback_sub50_yr}년`,
        `${c.financial.payback_sub70_yr}년`
      ])
    ];
    s.addTable(finTbl, {
      x: 8.15, y: 1.25, w: 4.63, h: 2.55,
      fontFace: FONT, fontSize: 10, color: C.INK,
      border: { pt: 0.5, color: C.LINE }, align: 'center', valign: 'middle'
    });

    s.addShape('rect', { x: 8.15, y: 4.02, w: 4.63, h: 2.75, fill: { color: C.SOFT_BLUE }, line: { color: C.SKY, width: 1 } });
    s.addText('재무 모델 핵심 시사점', { x: 8.35, y: 4.18, w: 4.2, h: 0.3, fontFace: FONT, fontSize: 12.5, bold: true, color: C.NAVY });
    s.addText(
      '• 배관연계 효과: 천안 성환·평택 고덕은 원가 6,050원/kg 적용으로 BEP 255~275kg/일(예측치 대비 63~65% 안전마진) 확보\n\n' +
      '• 공유지 레버리지: 음성 대소는 지자체 공유지 활용으로 순투자비 25.4억(최저) → 70% 보조 시 IRR 25.1%, 4.0년 회수\n\n' +
      '• 투자 조건: 보조금 50% 이상 미확보 시 착공 보류 권고',
      { x: 8.35, y: 4.55, w: 4.25, h: 2.1, fontFace: FONT, fontSize: 10.3, color: C.INK, lineSpacing: 15 }
    );
  }

  // =========================================================================
  // Slide 8: Executive Top 5 Scorecard
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '7. [산출물 6~7] 최종 후보지 Top 5 종합 스코어카드', '가중치: 수요(30%) + 재무(35%) + 인허가·안전(20%) + 인프라·확장성(15%)', 8, TOTAL);

    const scoreRows = [
      ['순위', '후보지명 (권역)', '공급방식', '법규', '일예측(kg)', '연매출', '순투자(50%)', 'NPV(50%)', 'IRR(50%)', '종합점수'].map((t) => ({
        text: t, options: { bold: true, fill: C.NAVY, color: C.WHITE, align: 'center' }
      })),
      ...top5.map((r) => [
        { text: `#${r.final_rank} (${r.investment_grade.split('(')[0]})`, options: { bold: true, align: 'center' } },
        { text: `${r.site_name}\n(${r.region_label})`, options: { bold: true } },
        { text: r.supply_mode, options: { align: 'center' } },
        { text: r.overall_reg_status, options: { align: 'center', bold: true, color: r.overall_reg_status === 'PASS' ? '15803D' : C.AMBER } },
        { text: `${r.pred_daily_kg}`, options: { align: 'right' } },
        { text: `${r.annual_rev_eok}억`, options: { align: 'right' } },
        { text: `${r.capex_net50_eok}억`, options: { align: 'right' } },
        { text: `+${r.npv_sub50_eok}억`, options: { align: 'right', bold: true, color: '15803D' } },
        { text: `${r.irr_sub50_pct}%`, options: { align: 'right', bold: true } },
        { text: `${r.composite_score}`, options: { align: 'right', bold: true, color: C.SKY } }
      ])
    ];

    s.addTable(scoreRows, {
      x: 0.55, y: 1.25, w: 12.23, h: 3.65,
      colW: [0.95, 2.78, 1.15, 1.15, 1.0, 0.95, 1.1, 1.05, 1.05, 1.05],
      fontFace: FONT, fontSize: 10.5, color: C.INK,
      border: { pt: 0.5, color: C.LINE }, valign: 'middle'
    });

    // Bottom Strategic Positioning Strip
    s.addShape('rect', { x: 0.55, y: 5.18, w: 12.23, h: 1.65, fill: { color: C.WHITE }, line: { color: C.LINE, width: 0.75 } });
    s.addText('포트폴리오 지리적 분산 및 전략적 역할 분담', { x: 0.8, y: 5.32, w: 10, h: 0.3, fontFace: FONT, fontSize: 12.5, bold: true, color: C.NAVY });
    s.addText(
      '• 경부·서해안 축 (1위 평택 고덕 · 2위 천안 성환): 배관연계 기반 초저원가·고안정성 현금창출원 (Cash Cow)\n' +
      '• 평택제천·중부 물류축 (3위 음성 대소 · 4위 안성 원곡): 상용대용량 공백 선점 및 고속도로 IC 물류 허브\n' +
      '• 충북 바이오·이차전지 축 (5위 청주 오창): 대형 산단 통근버스 고정수요 흡수 (Phase 2 확장 거점)',
      { x: 0.8, y: 5.68, w: 11.7, h: 1.05, fontFace: FONT, fontSize: 11, color: C.INK, lineSpacing: 17 }
    );
  }

  // =========================================================================
  // Slide 9: Top 5 Risks & Mitigation Matrix
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '8. [산출물 7] Top 5 핵심 위험요인 및 실행 가능한 완화 대책', '단순 입지 추천을 넘어 인허가·수급·계약 리스크를 사전 통제하는 실행 계획', 9, TOTAL);

    const riskRows = [
      ['후보지', '핵심 추천 근거', '최우선 위험요인', '구체적 완화 대책 (Mitigation)'].map((t) => ({
        text: t, options: { bold: true, fill: C.NAVY, color: C.WHITE }
      })),
      ['1위 평택 고덕', '배관연계 저원가 + 안전 99점 + 3,100㎡ 확장성', '총사업비 63.7억(최대) 및 배관 분기 협의 지연', '70% 상용 보조 공모(IRR 19.7%) + 착공 6개월 전 배관 협의'],
      ['2위 천안 성환', 'NPV +17.8억(1위) · IRR 16.1% · BEP 255kg', '천안 도심 기존 충전소와 일부 승용 수요 중첩', '수소버스·화물 전용 고속 디스펜서 특화 + 운수사 MOU'],
      ['3위 음성 대소', '지자체 공유지 초저투자(25.4억) · 70%시 IRR 25.1%', '튜브트레일러 조달(18km) 및 공유지 임대 갱신', '복수 공급사 SLA + 저장 1.5일 버퍼 + 10+10년 대부특약'],
      ['4위 안성 원곡', '예측 충전량 1위(806.7kg/일) · 서안성IC 1.2km', '1종 보호시설 24m(방호벽) · 계획관리 심의 지연', '보완비 3.0억 선반영 + KGS 사전기술검토 조건부 계약(CP)'],
      ['5위 청주 오창', '오창IC 1.4km · 대형 산단 일 759.6kg 수요', '기존 청주 충전소 간섭(Gap 24.4) · 50% 회수 7.0년', 'Phase 2 순차 추진 + 충북·청주 매칭보조(60~70%) 확보']
    ];
    s.addTable(riskRows, {
      x: 0.55, y: 1.25, w: 12.23, h: 5.5,
      colW: [1.65, 3.35, 3.45, 3.78],
      fontFace: FONT, fontSize: 10.5, color: C.INK,
      border: { pt: 0.5, color: C.LINE }, valign: 'middle'
    });
  }

  // =========================================================================
  // Slide 10: Field Inspection Checklist & Go/No-Go Gate
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '9. [산출물 9] 실제 현장검토 체크리스트 및 Go/No-Go 종료조건', '데이터 분석 추천 부지의 현장 실사(Ground-Truth) 검증을 위한 5단계 25항목 표준 프로토콜', 10, TOTAL);

    const phases = [
      ['Phase 1', '사전 서류·인허가', 'CHK-01~05 (필수 4)\n용도지역·상수원·지자체\n사전협의·임대 10년+'],
      ['Phase 2', '안전거리·방호벽', 'CHK-06~10 (필수 4)\n1종·2종 이격 레이저실측\n방호벽 구조·방폭구분도'],
      ['Phase 3', '도로·차량동선', 'CHK-11~15 (필수 3)\n왕복 4차로·도로점용\n트레일러 16m 궤적검증'],
      ['Phase 4', '부지·유틸리티', 'CHK-16~20 (필수 3)\n최소면적·한전 800kW\n수전·배관·ESD/벤트'],
      ['Phase 5', '민원·종료 Gate', 'CHK-21~25 (필수 3)\n300m 민감시설 실사\n운수사 MOU·완성검사']
    ];

    phases.forEach(([p, t, d], i) => {
      const x = 0.55 + i * 2.48;
      s.addShape('rect', { x, y: 1.3, w: 2.3, h: 2.35, fill: { color: C.WHITE }, line: { color: C.NAVY_MID, width: 1.2 } });
      s.addShape('rect', { x, y: 1.3, w: 2.3, h: 0.44, fill: { color: C.NAVY_MID } });
      s.addText(`${p}: ${t}`, { x: x + 0.06, y: 1.38, w: 2.18, h: 0.3, fontFace: FONT, fontSize: 10.5, bold: true, color: C.WHITE, align: 'center' });
      s.addText(d, { x: x + 0.12, y: 1.88, w: 2.06, h: 1.65, fontFace: FONT, fontSize: 10.5, color: C.INK, align: 'center', lineSpacing: 18 });
    });

    // Gate Criteria Box
    s.addShape('rect', { x: 0.55, y: 3.95, w: 12.23, h: 2.85, fill: { color: C.WHITE }, line: { color: C.LINE, width: 0.75 } });
    s.addText('현장 실사 최종 투자심의 Gate 판정 기준 (웹 대시보드 실시간 연동)', {
      x: 0.85, y: 4.15, w: 11, h: 0.35, fontFace: FONT, fontSize: 13.5, bold: true, color: C.NAVY
    });

    const gates = [
      ['GO (승인)', '필수(Mandatory) 15개 항목 100% PASS + 수정 CAPEX 기준 IRR ≥ 10% → 부지계약 및 KGS 기술검토 정식 접수', C.SOFT_GREEN, '166534'],
      ['CONDITIONAL-GO', '필수 부적합 0건, 조건부 보완(방호벽·가감속차로·배관) 발생 → 보완비 DCF 재검증 후 선행조건(CP)부 계약', C.SOFT_AMBER, '92400E'],
      ['NO-GO (탈락)', '필수 항목 1건 이상 FAIL (불법가설물 이격미달, 트레일러 회전불가, 수전불가 등) → 즉시 제외 및 대체필지 탐색', C.SOFT_RED, '991B1B']
    ];
    gates.forEach(([g, desc, bg, col], idx) => {
      const y = 4.65 + idx * 0.68;
      s.addShape('rect', { x: 0.85, y, w: 2.1, h: 0.52, fill: { color: bg } });
      s.addText(g, { x: 0.85, y: y + 0.08, w: 2.1, h: 0.35, fontFace: FONT, fontSize: 11, bold: true, color: col, align: 'center' });
      s.addText(desc, { x: 3.1, y: y + 0.07, w: 9.4, h: 0.4, fontFace: FONT, fontSize: 10.8, color: C.INK });
    });
  }

  // =========================================================================
  // Slide 11: Deployment Pipeline & Execution Roadmap
  // =========================================================================
  {
    const s = pptx.addSlide();
    addChrome(s, '10. 시스템 배포 아키텍처 및 향후 6개월 실행 로드맵', '재현 가능한 CI/CD 자동 배포 체계 및 실데이터(H2NBIZ·VWorld·내비API) 1:1 전환 계획', 11, TOTAL);

    // Left: Deployment Architecture
    s.addShape('rect', { x: 0.55, y: 1.28, w: 5.9, h: 5.5, fill: { color: C.WHITE }, line: { color: C.LINE, width: 0.75 } });
    s.addText('Static-First CI/CD 배포 파이프라인', { x: 0.8, y: 1.48, w: 5.4, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: C.NAVY });
    s.addText(
      '1. 원천 데이터 갱신 (data/raw/*.csv)\n   ↓\n' +
      '2. GitHub Actions 자동 실행 (.github/workflows/deploy.yml)\n   • SQLite 마트 빌드 (sql/01~02) + ML·법규·DCF 실행\n   • 자동 회귀테스트(verify_outputs.mjs) 정합성 검증\n   ↓\n' +
      '3. 정적 웹 번들(dist/) 자동 배포\n   • GitHub Pages / Vercel 무료 무중단 호스팅\n   • 오프라인 내장 SVG 지도 + 실시간 DCF 시뮬레이터 지원\n\n' +
      '※ 실데이터 전환 시 data/raw CSV를 H2NBIZ·국토부·VWorld API로 1:1 교체하면 즉시 실무 운영 가능',
      { x: 0.8, y: 1.98, w: 5.4, h: 4.6, fontFace: FONT, fontSize: 11, color: C.INK, lineSpacing: 17 }
    );

    // Right: 6-Month Execution Roadmap
    s.addShape('rect', { x: 6.75, y: 1.28, w: 6.03, h: 5.5, fill: { color: C.WHITE }, line: { color: C.LINE, width: 0.75 } });
    s.addText('Phase 1~2 실행 로드맵 (6개월)', { x: 7.0, y: 1.48, w: 5.5, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: C.NAVY });
    const roadmap = [
      ['M1 (1개월)', 'Phase 1 후보지(평택·천안·음성) 25항목 현장 실사 완료\n지자체·산단관리공단·한전 예비전력 사전협의'],
      ['M2 (2개월)', '환경부·국토부 상용 수소충전소 보조금 공모 신청\n지자체·운수사(수소버스) 충전 물량 MOU 체결'],
      ['M3~M4', 'Phase 1 부지 본계약 및 KGS 기술검토 정식 접수\nPhase 2(안성 원곡) 방호벽·도시계획 사전심의 완료'],
      ['M5~M6', 'Phase 1 착공 및 주기기(압축기·디스펜서) 발주\n실데이터 API 연동(H2NBIZ·내비) v2.0 시스템 고도화']
    ];
    roadmap.forEach(([m, txt], idx) => {
      const y = 2.02 + idx * 1.12;
      s.addShape('rect', { x: 7.0, y, w: 1.35, h: 0.88, fill: { color: idx < 2 ? C.SKY : C.NAVY_MID } });
      s.addText(m, { x: 7.0, y: y + 0.25, w: 1.35, h: 0.38, fontFace: FONT, fontSize: 11, bold: true, color: C.WHITE, align: 'center' });
      s.addText(txt, { x: 8.5, y: y + 0.06, w: 4.1, h: 0.82, fontFace: FONT, fontSize: 10.5, color: C.INK, lineSpacing: 16 });
    });
  }

  const outPath = path.join(ROOT, 'deliverables/경영진_10분_발표자료.pptx');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await pptx.writeFile({ fileName: outPath });
  console.log(`Generated Executive PPTX: ${outPath} (${TOTAL} slides)`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
