/* H2-Site Decision System v2.0 - Dual-Engine App (Naver Maps API v3 + Built-in Vector GIS) */
(function () {
  const DATA = window.H2_DASHBOARD_DATA;
  if (!DATA) {
    document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif;">데이터 번들(data/dashboard_data.js)을 불러오지 못했습니다. <code>node scripts/build_v2.mjs</code>를 먼저 실행하세요.</div>';
    return;
  }

  const fmtNum = (v, d = 1) => Number(v).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtInt = (v) => Math.round(Number(v)).toLocaleString('ko-KR');
  const fmtEok = (krw, d = 2) => `${fmtNum(krw / 1e8, d)}억`;

  const regBadge = (st) => {
    if (st === 'PASS') return '<span class="badge badge-pass">PASS</span>';
    if (st === 'CONDITIONAL') return '<span class="badge badge-cond">CONDITIONAL</span>';
    return '<span class="badge badge-fail">FAIL</span>';
  };

  function getGapColor(score) {
    if (score >= 65) return '#dc2626';
    if (score >= 38) return '#f59e0b';
    return '#94a3b8';
  }

  function naverExternalLinksHtml(c) {
    const naverCoordUrl = `https://map.naver.com/?lng=${c.lng}&lat=${c.lat}&title=${encodeURIComponent(c.site_name)}`;
    const naverSearchUrl = `https://map.naver.com/p/search/${encodeURIComponent(c.address_summary)}`;
    return `
      <div class="ext-link-bar">
        <a class="ext-link-btn naver-ext" href="${naverCoordUrl}" target="_blank" rel="noopener">N 네이버 지도 좌표열기 ↗</a>
        <a class="ext-link-btn" href="${naverSearchUrl}" target="_blank" rel="noopener">주소 검색 ↗</a>
        <a class="ext-link-btn" href="https://www.eum.go.kr/" target="_blank" rel="noopener">토지이음(지적·용도) ↗</a>
      </div>
    `;
  }

  // =========================================================================
  // 0. Header Meta & Disclaimer
  // =========================================================================
  function renderHeader() {
    const m = DATA.metadata;
    const updatedShort = (m.EXECUTED_AT || '').replace('T', ' ').slice(0, 16);
    const dataHash = m.DATA_FINGERPRINT || 'seed2026';
    document.getElementById('meta-pills').innerHTML = `
      <span class="meta-pill">Version <strong>v2.1 (Auto-Agent)</strong></span>
      <span class="meta-pill">Data Hash <strong>${dataHash}</strong></span>
      <span class="meta-pill">Updated <strong>${updatedShort}</strong></span>
      <span class="meta-pill">WACC <strong>${(m.WACC * 100).toFixed(1)}%</strong></span>
    `;
    document.getElementById('disclaimer-banner').innerHTML = `
      <div><strong>데이터·추정 고지:</strong> ${m.DISCLAIMER}</div>
      <span class="badge badge-naver">Auto-Agent · Dual GIS (Vector + Naver v3)</span>
    `;
    const originEl = document.getElementById('guide-origin-url');
    if (originEl && window.location.protocol.startsWith('http')) {
      originEl.textContent = window.location.origin;
    }
  }

  // =========================================================================
  // 1. Tab Navigation
  // =========================================================================
  let mapInitialized = false;

  function switchTab(tabName) {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-panel').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `tab-${tabName}`);
    });
    if (tabName === 'map') {
      if (!mapInitialized) {
        initMap();
      } else if (NAVER_STATE.active && NAVER_STATE.map && window.naver && window.naver.maps) {
        setTimeout(() => {
          window.naver.maps.Event.trigger(NAVER_STATE.map, 'resize');
        }, 120);
      }
    }
  }

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // =========================================================================
  // 2. Tab 1: Executive Overview
  // =========================================================================
  function renderOverview() {
    const k = DATA.summary_kpis;
    const ev = DATA.model_eval.metrics;
    document.getElementById('overview-kpis').innerHTML = `
      <div class="kpi-card navy">
        <div class="kpi-label">H3 공간 격자 / Tier 1 핵심공백</div>
        <div class="kpi-value">${k.h3_cell_count} / <span style="color:#dc2626">${k.tier1_gap_cell_count}</span></div>
        <div class="kpi-sub">수도권 남부–충청권 12개 시군구 (Res 7)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">법규 필터 통과 / 원천 탈락</div>
        <div class="kpi-value">${k.reg_pass_count + k.reg_conditional_count} / <span style="color:#ef4444">${k.reg_fail_count}</span></div>
        <div class="kpi-sub">적합 ${k.reg_pass_count} · 조건부 ${k.reg_conditional_count} · 탈락 ${k.reg_fail_count} (총 30개)</div>
      </div>
      <div class="kpi-card purple">
        <div class="kpi-label">수요 예측 정확도 (5-Fold CV)</div>
        <div class="kpi-value">R² ${ev.cv_r2}</div>
        <div class="kpi-sub">RMSE ${ev.cv_rmse_kg_day} kg/일 · MAPE ${ev.cv_mape_pct}%</div>
      </div>
      <div class="kpi-card green">
        <div class="kpi-label">Top 5 합산 연매출 / 일평균</div>
        <div class="kpi-value">${fmtNum(k.top5_total_annual_rev_eok, 1)}억</div>
        <div class="kpi-sub">거점당 평균 ${fmtNum(k.top5_avg_daily_kg, 1)} kg/일 충전</div>
      </div>
      <div class="kpi-card warn">
        <div class="kpi-label">Top 5 합산 NPV / 평균 IRR (50%)</div>
        <div class="kpi-value">+${fmtNum(k.top5_total_npv_sub50_eok, 1)}억</div>
        <div class="kpi-sub">평균 IRR ${k.top5_avg_irr_sub50}% · 회수 ${k.top5_avg_payback_sub50}년</div>
      </div>
    `;

    const funnelSteps = [
      { label: '1. 전체 검토 후보지', cnt: 30, color: '#0f2942', note: '12개 시군구 30개 필지' },
      { label: '2. 법규·안전 통과 (PASS + 조건부)', cnt: 19, color: '#0284c7', note: 'Hard Fail 11개소(36.7%) 차단' },
      { label: '3. 보조금 50% 기준 NPV > 0 & IRR ≥ 10%', cnt: DATA.candidates.filter((c) => c.overall_reg_status !== 'FAIL' && c.financial.irr_sub50_pct >= 10).length, color: '#10b981', note: 'WACC 7.5% + 안전마진 충족' },
      { label: '4. 최종 경영진 추천 Top 5', cnt: 5, color: '#f59e0b', note: '종합점수 상위 5개 (S 3 · A 2)' }
    ];
    let fSvg = '<svg class="svg-chart" viewBox="0 0 560 220">';
    funnelSteps.forEach((st, idx) => {
      const y = 14 + idx * 50;
      const maxW = 330;
      const w = Math.max(44, (st.cnt / 30) * maxW);
      fSvg += `
        <text x="8" y="${y + 15}" font-size="12" font-weight="700" fill="#0f172a">${st.label}</text>
        <rect x="8" y="${y + 21}" width="${maxW}" height="18" rx="6" fill="#eef2f6"></rect>
        <rect x="8" y="${y + 21}" width="${w}" height="18" rx="6" fill="${st.color}"></rect>
        <text x="${14 + w}" y="${y + 34}" font-size="12" font-weight="800" fill="${st.color}">${st.cnt}개소</text>
        <text x="395" y="${y + 34}" font-size="11.5" fill="#475569">${st.note}</text>
      `;
    });
    fSvg += '</svg>';
    document.getElementById('chart-funnel').innerHTML = fSvg;

    const regions = DATA.sql_views.region_summary.slice(0, 8);
    const maxUnmet = Math.max(...regions.map((r) => r.total_unmet_kg_day));
    let rSvg = '<svg class="svg-chart" viewBox="0 0 560 220">';
    regions.forEach((r, i) => {
      const y = 10 + i * 26;
      const w = (r.total_unmet_kg_day / maxUnmet) * 290;
      const color = r.tier1_gap_cells >= 4 ? '#dc2626' : r.tier1_gap_cells >= 2 ? '#f59e0b' : '#0284c7';
      rSvg += `
        <text x="8" y="${y + 14}" font-size="11.5" font-weight="600" fill="#0f172a">${r.region_sigungu}</text>
        <rect x="78" y="${y + 3}" width="${w}" height="15" rx="4" fill="${color}" opacity="0.88"></rect>
        <text x="${84 + w}" y="${y + 14}" font-size="11" font-weight="700" fill="#0f172a">${fmtInt(r.total_unmet_kg_day)} kg/일</text>
        <text x="450" y="${y + 14}" font-size="10.5" fill="#64748b">기존 ${r.existing_station_cnt}개 · T1 ${r.tier1_gap_cells}격자</text>
      `;
    });
    rSvg += '</svg>';
    document.getElementById('chart-region-gap').innerHTML = rSvg;

    const rows = DATA.sql_views.executive_top5;
    document.getElementById('table-top5-summary').innerHTML = `
      <thead>
        <tr>
          <th>순위</th><th>후보지명</th><th>유형 / 공급</th><th>법규</th>
          <th class="num">일 예측(kg)</th><th class="num">연매출</th>
          <th class="num">순투자(50%)</th><th class="num">NPV(50%)</th>
          <th class="num">IRR(50%)</th><th class="num">회수(년)</th>
          <th class="num">종합점수</th><th>액션</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td><strong>#${r.final_rank}</strong> <span class="badge badge-navy">${r.investment_grade.split('(')[0]}</span></td>
            <td><strong>${r.site_name}</strong><br/><span style="font-size:11.5px;color:#64748b;">${r.region_label} · ${r.zoning_type}</span></td>
            <td>${r.proposed_type}<br/><span style="font-size:11.5px;color:#0284c7;">${r.supply_mode}</span></td>
            <td>${regBadge(r.overall_reg_status)}</td>
            <td class="num"><strong>${fmtNum(r.pred_daily_kg, 1)}</strong></td>
            <td class="num">${fmtNum(r.annual_rev_eok, 2)}억</td>
            <td class="num">${fmtNum(r.capex_net50_eok, 2)}억</td>
            <td class="num" style="color:#15803d;font-weight:700;">+${fmtNum(r.npv_sub50_eok, 2)}억</td>
            <td class="num"><strong>${fmtNum(r.irr_sub50_pct, 1)}%</strong></td>
            <td class="num">${fmtNum(r.payback_sub50_yr, 1)}년</td>
            <td class="num"><strong style="color:#0f2942;">${fmtNum(r.composite_score, 1)}</strong></td>
            <td>
              <button class="btn btn-sm" onclick="window.__focusSiteOnMap('${r.site_id}')">지도</button>
              <button class="btn btn-sm" onclick="window.__openFinanceFor('${r.site_id}')">DCF</button>
            </td>
          </tr>
        `).join('')}
      </tbody>
    `;
  }

  // =========================================================================
  // 3. Tab 2: Dual-Engine GIS (Built-in Vector GIS + Naver Maps API v3)
  // =========================================================================
  const GIS = {
    W: 900,
    H: 580,
    minLat: 36.22,
    maxLat: 37.38,
    minLng: 126.74,
    maxLng: 128.34,
    zoom: 1.0,
    panX: 0,
    panY: 0,
    selectedSiteId: DATA.top5[0].site_id,
    popupHtml: null
  };

  const NAVER_STATE = {
    active: false,
    loadedKey: null,
    map: null,
    cadastralLayer: null,
    infoWindow: null,
    overlays: {
      h3: [],
      existing: [],
      fail: [],
      other: [],
      top5: [],
      safetyRings: []
    }
  };

  const STORAGE_KEY_NCP = 'h2_v2_naver_ncp_key_id';

  function renderSelectedMapDetail(siteId) {
    const c = DATA.candidates.find((x) => x.site_id === siteId) || DATA.top5[0];
    GIS.selectedSiteId = c.site_id;
    document.querySelectorAll('.site-list-item').forEach((el) => {
      el.classList.toggle('selected', el.dataset.siteId === c.site_id);
    });
    document.getElementById('map-selected-detail').innerHTML = `
      <div style="font-size:14.5px;font-weight:800;color:#0f2942;margin-bottom:4px;">
        ${c.final_rank ? `#${c.final_rank} ` : ''}${c.site_name}
      </div>
      <div style="font-size:12px;color:#64748b;margin-bottom:10px;">${c.address_summary} (${c.land_ownership})</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12.5px;margin-bottom:10px;">
        <div>• 용도/면적: <strong>${c.zoning_type} / ${fmtInt(c.land_area_sqm)}㎡</strong></div>
        <div>• 도로/IC: <strong>${c.road_lanes}차로(${c.road_width_m}m) / IC ${c.dist_ic_km}km</strong></div>
        <div>• 1종 이격: <strong>${c.dist_protected_1st_m}m</strong> (${regBadge(c.overall_reg_status)})</div>
        <div>• 일 예측: <strong>${c.forecast.pred_daily_kg_base} kg/일</strong> (BEP ${c.financial.bep_daily_kg})</div>
        <div>• 순투자(50%): <strong>${fmtEok(c.financial.capex_net_base_krw)}</strong></div>
        <div>• NPV/IRR(50%): <strong style="color:#15803d;">+${fmtEok(c.financial.npv_sub50_krw)} / ${c.financial.irr_sub50_pct}%</strong></div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;font-size:12px;">
        <div><strong>핵심 강점:</strong> ${c.key_strength}</div>
        <div style="margin-top:4px;"><strong>주요 리스크:</strong> ${c.primary_risk}</div>
        <div style="margin-top:4px;"><strong>완화 전략:</strong> ${c.mitigation_plan}</div>
      </div>
      ${naverExternalLinksHtml(c)}
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-sm btn-primary" onclick="window.__openFinanceFor('${c.site_id}')">금융 시뮬레이터</button>
        <button class="btn btn-sm" onclick="window.__openChecklistFor('${c.site_id}')">현장 체크리스트</button>
      </div>
    `;
  }

  function renderMapSidebar() {
    document.getElementById('map-top5-list').innerHTML = DATA.top5.map((c) => `
      <div class="site-list-item" data-site-id="${c.site_id}" onclick="window.__focusSiteOnMap('${c.site_id}')">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>#${c.final_rank} ${c.site_name}</strong>
          ${regBadge(c.overall_reg_status)}
        </div>
        <div style="font-size:12px;color:#475569;margin-top:3px;">
          ${c.region_sido} ${c.region_sigungu} · ${c.supply_mode} · 일 <strong>${c.forecast.pred_daily_kg_base}kg</strong> · IRR <strong>${c.financial.irr_sub50_pct}%</strong>
        </div>
      </div>
    `).join('');
    renderSelectedMapDetail(GIS.selectedSiteId);
  }

  // --- Engine A: Built-in Zero-Dependency Vector GIS ---
  function gisProj(lat, lng) {
    const padX = 36, padY = 30;
    const x = ((lng - GIS.minLng) / (GIS.maxLng - GIS.minLng)) * (GIS.W - padX * 2) + padX;
    const y = GIS.H - (((lat - GIS.minLat) / (GIS.maxLat - GIS.minLat)) * (GIS.H - padY * 2) + padY);
    return [x, y];
  }

  function gisPointsStr(coords) {
    return coords.map(([lt, lg]) => {
      const [x, y] = gisProj(lt, lg);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  }

  const WEST_SEA_COAST = [
    [37.42, 126.68], [37.18, 126.76], [37.06, 126.82], [36.98, 126.88],
    [36.93, 126.94], [36.91, 126.86], [36.86, 126.78], [36.74, 126.74], [36.20, 126.68]
  ];

  const EXPRESSWAYS = [
    { code: '1', name: '경부고속도로', color: '#e11d48', pts: [[37.36, 127.10], [37.23, 127.11], [37.07, 127.14], [36.96, 127.16], [36.82, 127.16], [36.68, 127.35], [36.49, 127.42], [36.35, 127.44], [36.24, 127.49]], labelAt: [36.86, 127.16] },
    { code: '35', name: '중부고속도로', color: '#ea580c', pts: [[37.35, 127.40], [37.18, 127.43], [36.97, 127.49], [36.86, 127.45], [36.72, 127.43], [36.63, 127.41], [36.44, 127.43]], labelAt: [36.81, 127.44] },
    { code: '40', name: '평택제천고속도로', color: '#d97706', pts: [[36.98, 126.94], [37.02, 127.12], [37.04, 127.27], [36.99, 127.49], [37.01, 127.72], [37.05, 127.94], [37.14, 128.18]], labelAt: [37.03, 127.64] },
    { code: '45', name: '중부내륙고속도로', color: '#0284c7', pts: [[37.34, 127.68], [37.18, 127.76], [36.99, 127.82], [36.82, 127.94], [36.62, 128.05]], labelAt: [37.12, 127.79] },
    { code: '15', name: '서해안고속도로', color: '#2563eb', pts: [[37.32, 126.86], [37.12, 126.86], [36.96, 126.86], [36.84, 126.82], [36.65, 126.78]], labelAt: [37.10, 126.86] }
  ];

  const CITY_LABELS = [
    { name: '용인시', lat: 37.265, lng: 127.205 }, { name: '평택시', lat: 36.995, lng: 127.065 },
    { name: '안성시', lat: 37.015, lng: 127.295 }, { name: '천안시', lat: 36.815, lng: 127.145 },
    { name: '아산시', lat: 36.775, lng: 126.975 }, { name: '세종시', lat: 36.495, lng: 127.265 },
    { name: '대전시', lat: 36.345, lng: 127.385 }, { name: '청주시', lat: 36.645, lng: 127.515 },
    { name: '진천군', lat: 36.855, lng: 127.415 }, { name: '음성군', lat: 36.945, lng: 127.695 },
    { name: '충주시', lat: 36.995, lng: 127.945 }, { name: '제천시', lat: 37.145, lng: 128.205 }
  ];

  const PROVINCE_WATERMARKS = [
    { name: '경기도 남부', lat: 37.18, lng: 127.02 },
    { name: '충청남도', lat: 36.63, lng: 126.95 },
    { name: '충청북도', lat: 36.80, lng: 127.86 },
    { name: '서해 (아산만)', lat: 36.99, lng: 126.80, sea: true }
  ];

  function updateGisTransform() {
    const vp = document.getElementById('gis-viewport');
    if (vp) vp.setAttribute('transform', `translate(${GIS.panX.toFixed(1)}, ${GIS.panY.toFixed(1)}) scale(${GIS.zoom.toFixed(3)})`);
    const hud = document.getElementById('gis-hud');
    if (hud) {
      const kmBar = Math.round(20 / GIS.zoom);
      hud.innerHTML = `벡터 GIS · 배율 <strong>${GIS.zoom.toFixed(1)}×</strong> · 축척 약 ${kmBar}km · 드래그 이동 / 휠 확대·축소`;
    }
  }

  function clampGisPan() {
    const maxOffsetX = GIS.W * (GIS.zoom - 1) + 120;
    const maxOffsetY = GIS.H * (GIS.zoom - 1) + 100;
    GIS.panX = Math.max(-maxOffsetX, Math.min(120, GIS.panX));
    GIS.panY = Math.max(-maxOffsetY, Math.min(100, GIS.panY));
  }

  function zoomGisAt(factor, centerX = GIS.W / 2, centerY = GIS.H / 2) {
    const nextZoom = Math.max(1.0, Math.min(4.2, GIS.zoom * factor));
    const ratio = nextZoom / GIS.zoom;
    GIS.panX = centerX - (centerX - GIS.panX) * ratio;
    GIS.panY = centerY - (centerY - GIS.panY) * ratio;
    GIS.zoom = nextZoom;
    if (GIS.zoom <= 1.01) { GIS.zoom = 1.0; GIS.panX = 0; GIS.panY = 0; }
    else clampGisPan();
    updateGisTransform();
  }

  function showMapPopup(html, borderColor = '#0284c7') {
    GIS.popupHtml = { html, borderColor };
    const box = document.getElementById('gis-popup-slot');
    if (!box) return;
    box.innerHTML = `<div class="map-popup-card" style="border-left-color:${borderColor};"><button class="map-popup-close" onclick="window.__closeMapPopup()">×</button>${html}</div>`;
  }

  window.__closeMapPopup = () => {
    GIS.popupHtml = null;
    const box = document.getElementById('gis-popup-slot');
    if (box) box.innerHTML = '';
  };

  window.__clickH3Cell = (h3Idx) => {
    const cell = DATA.h3_grid.find((g) => g.h3_index === h3Idx);
    if (!cell) return;
    const col = getGapColor(cell.gap_score);
    showMapPopup(`
      <div style="font-weight:800;color:#0f2942;margin-bottom:4px;">${cell.region_sido} ${cell.region_sigungu} H3 격자</div>
      <div style="font-size:11px;color:#64748b;margin-bottom:6px;">Index: <code>${cell.h3_index}</code></div>
      <div>• 수요공백: <strong style="color:${col};">${cell.gap_score}점 (${cell.gap_tier})</strong></div>
      <div>• 잠재 / 미충족: <strong>${cell.demand_potential_kg} / ${cell.unmet_demand_kg} kg/일</strong></div>
      <div>• 최근접 기존충전소(추정): <strong>${cell.nearest_station_km} km</strong></div>
    `, col);
  };

  window.__clickExistingStation = (stId) => {
    const st = DATA.existing_stations.find((s) => s.station_id === stId);
    if (!st) return;
    showMapPopup(`
      <div style="font-weight:800;color:#166534;margin-bottom:4px;">[기존] ${st.station_name}</div>
      <div style="font-size:11.5px;color:#64748b;margin-bottom:6px;">${st.station_type} · ${st.supply_mode}</div>
      <div>• 최근 12M 일평균: <strong>${st.kpi.l12m_daily_kg} kg/일</strong> (가동률 ${st.kpi.l12m_util_pct}%)</div>
      <div>• 최근 12M 매출: <strong>${st.kpi.l12m_rev_eok}억</strong></div>
    `, '#10b981');
  };

  window.__clickCandidatePin = (siteId) => {
    const c = DATA.candidates.find((x) => x.site_id === siteId);
    if (!c) return;
    renderSelectedMapDetail(siteId);
    renderVectorGisMap(false);
    const isFail = c.overall_reg_status === 'FAIL';
    const col = isFail ? '#ef4444' : c.is_top5 ? '#0284c7' : '#6366f1';
    const html = isFail
      ? `<div style="font-weight:800;color:#991b1b;margin-bottom:4px;">[탈락 FAIL] ${c.site_name}</div><div style="color:#dc2626;">${c.regulatory.fail_reasons}</div>${naverExternalLinksHtml(c)}`
      : `<div style="font-weight:800;color:#0f2942;margin-bottom:4px;">#${c.final_rank} ${c.site_name} ${regBadge(c.overall_reg_status)}</div><div>• 일 예측: <strong>${c.forecast.pred_daily_kg_base} kg/일</strong> · 연 ${fmtEok(c.forecast.pred_annual_rev_krw)}</div><div>• NPV/IRR(50%): <strong style="color:#15803d;">+${fmtEok(c.financial.npv_sub50_krw)} / ${c.financial.irr_sub50_pct}%</strong></div>${naverExternalLinksHtml(c)}`;
    showMapPopup(html, col);
  };

  function renderVectorGisMap(resetView = false) {
    NAVER_STATE.active = false;
    document.getElementById('naver-only-controls').style.display = 'none';
    if (resetView) { GIS.zoom = 1.0; GIS.panX = 0; GIS.panY = 0; }

    const container = document.getElementById('map-container');
    document.getElementById('map-mode-note').textContent =
      '자체 내장 한국 광역 벡터 GIS 지도 (외부 의존 0 · 위 입력창에 NCP Client ID 입력 시 네이버 실지도 활성화)';

    const showH3 = document.getElementById('lyr-h3').checked;
    const showHw = document.getElementById('lyr-highways').checked;
    const showEx = document.getElementById('lyr-existing').checked;
    const showFail = document.getElementById('lyr-fail').checked;
    const showOther = document.getElementById('lyr-other').checked;
    const showTop5 = document.getElementById('lyr-top5').checked;

    let inner = `<rect x="-300" y="-300" width="${GIS.W + 600}" height="${GIS.H + 600}" fill="#f1f5f9"/>`;
    for (let lt = 36.2; lt <= 37.4; lt += 0.2) {
      const [, y] = gisProj(lt, GIS.minLng);
      inner += `<line x1="0" y1="${y.toFixed(1)}" x2="${GIS.W}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="0.9" stroke-dasharray="4 4"/>`;
    }
    for (let lg = 126.8; lg <= 128.3; lg += 0.3) {
      const [x] = gisProj(GIS.minLat, lg);
      inner += `<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${GIS.H}" stroke="#e2e8f0" stroke-width="0.9" stroke-dasharray="4 4"/>`;
    }
    inner += `<polygon points="${gisPointsStr(WEST_SEA_COAST)}" fill="#dbeafe" stroke="#93c5fd" stroke-width="1.5"/>`;

    PROVINCE_WATERMARKS.forEach((p) => {
      const [x, y] = gisProj(p.lat, p.lng);
      inner += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="${p.sea ? 11 : 15}" font-weight="800" fill="${p.sea ? '#60a5fa' : '#cbd5e1'}" letter-spacing="2">${p.name}</text>`;
    });

    if (showH3) {
      DATA.h3_grid.forEach((cell) => {
        const fill = getGapColor(cell.gap_score);
        const op = cell.gap_score >= 65 ? 0.42 : cell.gap_score >= 38 ? 0.28 : 0.16;
        inner += `<polygon points="${gisPointsStr(cell.hex_vertices)}" fill="${fill}" fill-opacity="${op}" stroke="${fill}" stroke-width="0.85" style="cursor:pointer" onclick="window.__clickH3Cell('${cell.h3_index}')"></polygon>`;
      });
    }

    if (showHw) {
      EXPRESSWAYS.forEach((hw) => {
        const pts = gisPointsStr(hw.pts);
        inner += `<polyline points="${pts}" fill="none" stroke="#ffffff" stroke-width="4.2" stroke-linecap="round" opacity="0.85"/>`;
        inner += `<polyline points="${pts}" fill="none" stroke="${hw.color}" stroke-width="2.1" stroke-linecap="round" opacity="0.72"/>`;
        const [lx, ly] = gisProj(hw.labelAt[0], hw.labelAt[1]);
        inner += `<rect x="${(lx - 11).toFixed(1)}" y="${(ly - 8).toFixed(1)}" width="22" height="15" rx="4" fill="${hw.color}" stroke="#fff" stroke-width="1"/><text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="800" fill="#fff">${hw.code}</text>`;
      });
    }

    CITY_LABELS.forEach((ct) => {
      const [x, y] = gisProj(ct.lat, ct.lng);
      inner += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155" stroke="#ffffff" stroke-width="3" paint-order="stroke">${ct.name}</text>`;
    });

    if (showEx) {
      DATA.existing_stations.forEach((st) => {
        const [x, y] = gisProj(st.lat, st.lng);
        inner += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.8" fill="#10b981" stroke="#ffffff" stroke-width="1.6" style="cursor:pointer" onclick="window.__clickExistingStation('${st.station_id}')"></circle>`;
      });
    }

    if (showFail) {
      DATA.candidates.filter((c) => c.overall_reg_status === 'FAIL').forEach((c) => {
        const [x, y] = gisProj(c.lat, c.lng);
        inner += `<g style="cursor:pointer" onclick="window.__clickCandidatePin('${c.site_id}')"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6" fill="#ef4444" stroke="#ffffff" stroke-width="1.5"/><text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="800" fill="#fff">×</text></g>`;
      });
    }

    if (showOther) {
      DATA.candidates.filter((c) => c.overall_reg_status !== 'FAIL' && !c.is_top5).forEach((c) => {
        const [x, y] = gisProj(c.lat, c.lng);
        inner += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.8" fill="#6366f1" stroke="#ffffff" stroke-width="1.5" style="cursor:pointer" onclick="window.__clickCandidatePin('${c.site_id}')"></circle>`;
      });
    }

    const LABEL_OFFSETS = {
      'CAND-01': [-116, -24], 'CAND-04': [-116, 12], 'CAND-05': [16, -12], 'CAND-03': [16, -24], 'CAND-02': [16, 8]
    };
    if (showTop5) {
      DATA.top5.forEach((c) => {
        const [x, y] = gisProj(c.lat, c.lng);
        const isSel = GIS.selectedSiteId === c.site_id;
        const [ox, oy] = LABEL_OFFSETS[c.site_id] || [16, -10];
        const shortName = c.site_name.split(' ').slice(0, 2).join(' ');
        inner += `
          <g style="cursor:pointer" onclick="window.__clickCandidatePin('${c.site_id}')">
            ${isSel ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="20" fill="#0284c7" fill-opacity="0.22" stroke="#0284c7" stroke-width="1.5" stroke-dasharray="3 2"/>` : ''}
            <line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + (ox > 0 ? ox : ox + 98)).toFixed(1)}" y2="${(y + oy + 9).toFixed(1)}" stroke="#0f2942" stroke-width="1" opacity="0.55"/>
            <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12.5" fill="${isSel ? '#0f2942' : '#0284c7'}" stroke="#ffffff" stroke-width="2.5"/>
            <text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="800" fill="#ffffff">${c.final_rank}</text>
            <rect x="${(x + ox).toFixed(1)}" y="${(y + oy).toFixed(1)}" width="102" height="19" rx="5" fill="${isSel ? '#0284c7' : '#0f2942'}" opacity="0.93"/>
            <text x="${(x + ox + 6).toFixed(1)}" y="${(y + oy + 13).toFixed(1)}" font-size="10.2" font-weight="700" fill="#ffffff">#${c.final_rank} ${shortName}</text>
          </g>
        `;
      });
    }

    container.innerHTML = `
      <svg id="gis-svg" class="gis-map-svg" viewBox="0 0 ${GIS.W} ${GIS.H}" preserveAspectRatio="xMidYMid meet">
        <g id="gis-viewport" transform="translate(${GIS.panX.toFixed(1)}, ${GIS.panY.toFixed(1)}) scale(${GIS.zoom.toFixed(3)})">${inner}</g>
      </svg>
      <div id="gis-popup-slot"></div>
      <div id="gis-hud" class="map-hud-bottom"></div>
    `;
    if (GIS.popupHtml) showMapPopup(GIS.popupHtml.html, GIS.popupHtml.borderColor);
    updateGisTransform();

    const svgEl = document.getElementById('gis-svg');
    let dragging = false, startX = 0, startY = 0, origPanX = 0, origPanY = 0;
    svgEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('g[onclick], circle[onclick], polygon[onclick]')) return;
      dragging = true; startX = e.clientX; startY = e.clientY; origPanX = GIS.panX; origPanY = GIS.panY;
      svgEl.classList.add('dragging'); svgEl.setPointerCapture(e.pointerId);
    });
    svgEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = svgEl.getBoundingClientRect();
      GIS.panX = origPanX + (e.clientX - startX) * (GIS.W / rect.width);
      GIS.panY = origPanY + (e.clientY - startY) * (GIS.H / rect.height);
      clampGisPan(); updateGisTransform();
    });
    const endDrag = () => { dragging = false; svgEl.classList.remove('dragging'); };
    svgEl.addEventListener('pointerup', endDrag);
    svgEl.addEventListener('pointercancel', endDrag);
    svgEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = svgEl.getBoundingClientRect();
      zoomGisAt(e.deltaY < 0 ? 1.18 : 0.85, ((e.clientX - rect.left) / rect.width) * GIS.W, ((e.clientY - rect.top) / rect.height) * GIS.H);
    }, { passive: false });
  }

  // --- Engine B: Live Naver Maps JS API v3 (Normal/Hybrid/Terrain + Cadastral + 30m/300m Safety Circles) ---
  function setNaverStatus(msg, isError = false, isConnected = false) {
    const el = document.getElementById('naver-status-text');
    if (!el) return;
    el.innerHTML = msg;
    el.style.color = isError ? '#dc2626' : isConnected ? '#065f46' : '#475569';
    el.style.fontWeight = isError || isConnected ? '700' : '400';
  }

  function clearNaverOverlays() {
    Object.values(NAVER_STATE.overlays).forEach((arr) => {
      arr.forEach((ov) => ov.setMap(null));
      arr.length = 0;
    });
    if (NAVER_STATE.infoWindow) NAVER_STATE.infoWindow.close();
  }

  function drawNaverSafetyRings(site) {
    NAVER_STATE.overlays.safetyRings.forEach((c) => c.setMap(null));
    NAVER_STATE.overlays.safetyRings.length = 0;
    if (!NAVER_STATE.map || !site || !document.getElementById('lyr-safety-rings').checked) return;
    const nm = window.naver.maps;
    const center = new nm.LatLng(site.lat, site.lng);
    // 30m 제1종 보호시설 기준 안전거리 원 (빨강)
    const c30 = new nm.Circle({
      map: NAVER_STATE.map,
      center,
      radius: 30,
      strokeColor: '#dc2626',
      strokeOpacity: 0.95,
      strokeWeight: 2.5,
      fillColor: '#ef4444',
      fillOpacity: 0.18
    });
    // 300m 주민 민원 민감 반경 원 (주황 점선)
    const c300 = new nm.Circle({
      map: NAVER_STATE.map,
      center,
      radius: 300,
      strokeColor: '#f59e0b',
      strokeOpacity: 0.9,
      strokeWeight: 2,
      strokeStyle: 'shortdash',
      fillColor: '#fbbf24',
      fillOpacity: 0.08
    });
    NAVER_STATE.overlays.safetyRings.push(c30, c300);
  }

  function syncNaverLayerVisibility() {
    if (!NAVER_STATE.active || !NAVER_STATE.map) return;
    const target = NAVER_STATE.map;
    const toggle = (list, checked) => list.forEach((ov) => ov.setMap(checked ? target : null));
    toggle(NAVER_STATE.overlays.h3, document.getElementById('lyr-h3').checked);
    toggle(NAVER_STATE.overlays.existing, document.getElementById('lyr-existing').checked);
    toggle(NAVER_STATE.overlays.fail, document.getElementById('lyr-fail').checked);
    toggle(NAVER_STATE.overlays.other, document.getElementById('lyr-other').checked);
    toggle(NAVER_STATE.overlays.top5, document.getElementById('lyr-top5').checked);
    if (NAVER_STATE.cadastralLayer) {
      NAVER_STATE.cadastralLayer.setMap(document.getElementById('lyr-cadastral').checked ? target : null);
    }
    const selSite = DATA.candidates.find((x) => x.site_id === GIS.selectedSiteId) || DATA.top5[0];
    drawNaverSafetyRings(selSite);
  }

  function buildNaverMap() {
    const nm = window.naver && window.naver.maps;
    if (!nm) return;
    const container = document.getElementById('map-container');
    container.innerHTML = '';

    NAVER_STATE.active = true;
    NAVER_STATE.map = new nm.Map(container, {
      center: new nm.LatLng(36.85, 127.38),
      zoom: 9,
      minZoom: 7,
      zoomControl: true,
      zoomControlOptions: { position: nm.Position.TOP_LEFT },
      scaleControl: true,
      mapDataControl: true
    });
    NAVER_STATE.cadastralLayer = new nm.CadastralLayer();
    NAVER_STATE.infoWindow = new nm.InfoWindow({
      borderWidth: 1,
      borderColor: '#cbd5e1',
      backgroundColor: '#ffffff',
      anchorSize: new nm.Size(10, 10)
    });

    clearNaverOverlays();

    // 1) H3 Hexagons
    DATA.h3_grid.forEach((cell) => {
      const col = getGapColor(cell.gap_score);
      const poly = new nm.Polygon({
        map: NAVER_STATE.map,
        paths: [cell.hex_vertices.map(([lt, lg]) => new nm.LatLng(lt, lg))],
        fillColor: col,
        fillOpacity: cell.gap_score >= 65 ? 0.34 : 0.18,
        strokeColor: col,
        strokeOpacity: 0.75,
        strokeWeight: 1,
        clickable: true
      });
      nm.Event.addListener(poly, 'click', (e) => {
        NAVER_STATE.infoWindow.setContent(`
          <div style="padding:10px 12px;font-size:12px;line-height:1.5;max-width:250px;">
            <strong>${cell.region_sido} ${cell.region_sigungu} H3</strong><br/>
            수요공백: <strong style="color:${col};">${cell.gap_score}점 (${cell.gap_tier})</strong><br/>
            잠재 / 미충족: ${cell.demand_potential_kg} / ${cell.unmet_demand_kg} kg/일<br/>
            최근접 기존(추정): ${cell.nearest_station_km} km
          </div>
        `);
        NAVER_STATE.infoWindow.open(NAVER_STATE.map, e.coord);
      });
      NAVER_STATE.overlays.h3.push(poly);
    });

    // 2) Existing Stations (24)
    DATA.existing_stations.forEach((st) => {
      const mk = new nm.Marker({
        map: NAVER_STATE.map,
        position: new nm.LatLng(st.lat, st.lng),
        icon: {
          content: '<div style="width:12px;height:12px;border-radius:50%;background:#10b981;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>',
          anchor: new nm.Point(6, 6)
        }
      });
      nm.Event.addListener(mk, 'click', () => {
        NAVER_STATE.infoWindow.setContent(`
          <div style="padding:10px 12px;font-size:12px;line-height:1.5;">
            <strong style="color:#166534;">[기존] ${st.station_name}</strong><br/>
            ${st.station_type} · ${st.supply_mode}<br/>
            최근12M 일평균: <strong>${st.kpi.l12m_daily_kg} kg/일</strong> (${st.kpi.l12m_util_pct}%)
          </div>
        `);
        NAVER_STATE.infoWindow.open(NAVER_STATE.map, mk);
      });
      NAVER_STATE.overlays.existing.push(mk);
    });

    // 3) Hard Fail (11)
    DATA.candidates.filter((c) => c.overall_reg_status === 'FAIL').forEach((c) => {
      const mk = new nm.Marker({
        map: NAVER_STATE.map,
        position: new nm.LatLng(c.lat, c.lng),
        icon: {
          content: '<div style="width:15px;height:15px;border-radius:50%;background:#ef4444;color:#fff;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;border:1.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);">×</div>',
          anchor: new nm.Point(7, 7)
        }
      });
      nm.Event.addListener(mk, 'click', () => {
        renderSelectedMapDetail(c.site_id);
        drawNaverSafetyRings(c);
        NAVER_STATE.infoWindow.setContent(`
          <div style="padding:10px 12px;font-size:12px;max-width:270px;line-height:1.5;">
            <strong style="color:#991b1b;">[탈락 FAIL] ${c.site_name}</strong><br/>
            <span style="color:#dc2626;">${c.regulatory.fail_reasons}</span>
          </div>
        `);
        NAVER_STATE.infoWindow.open(NAVER_STATE.map, mk);
      });
      NAVER_STATE.overlays.fail.push(mk);
    });

    // 4) Other Eligible (14)
    DATA.candidates.filter((c) => c.overall_reg_status !== 'FAIL' && !c.is_top5).forEach((c) => {
      const mk = new nm.Marker({
        map: NAVER_STATE.map,
        position: new nm.LatLng(c.lat, c.lng),
        icon: {
          content: '<div style="width:13px;height:13px;border-radius:50%;background:#6366f1;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.35);"></div>',
          anchor: new nm.Point(6, 6)
        }
      });
      nm.Event.addListener(mk, 'click', () => {
        renderSelectedMapDetail(c.site_id);
        drawNaverSafetyRings(c);
        NAVER_STATE.infoWindow.setContent(`<div style="padding:10px 12px;font-size:12px;"><strong>#${c.final_rank} ${c.site_name}</strong><br/>일 ${c.forecast.pred_daily_kg_base}kg · IRR ${c.financial.irr_sub50_pct}%</div>`);
        NAVER_STATE.infoWindow.open(NAVER_STATE.map, mk);
      });
      NAVER_STATE.overlays.other.push(mk);
    });

    // 5) Top 5 Pins
    DATA.top5.forEach((c) => {
      const shortName = c.site_name.split(' ').slice(0, 2).join(' ');
      const mk = new nm.Marker({
        map: NAVER_STATE.map,
        position: new nm.LatLng(c.lat, c.lng),
        zIndex: 200 + (6 - c.final_rank),
        icon: {
          content: `
            <div style="display:flex;align-items:center;gap:4px;transform:translate(-14px,-14px);">
              <div style="width:28px;height:28px;border-radius:50%;background:#0284c7;color:#fff;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 3px 10px rgba(2,132,199,0.55);">${c.final_rank}</div>
              <div style="background:#0f2942;color:#fff;padding:2px 7px;border-radius:5px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.28);">#${c.final_rank} ${shortName}</div>
            </div>
          `,
          anchor: new nm.Point(0, 0)
        }
      });
      nm.Event.addListener(mk, 'click', () => {
        renderSelectedMapDetail(c.site_id);
        drawNaverSafetyRings(c);
        NAVER_STATE.infoWindow.setContent(`
          <div style="padding:10px 12px;font-size:12px;line-height:1.55;max-width:270px;">
            <strong style="color:#0f2942;">#${c.final_rank} ${c.site_name}</strong> (${c.overall_reg_status})<br/>
            일 예측: <strong>${c.forecast.pred_daily_kg_base} kg/일</strong> (연 ${fmtEok(c.forecast.pred_annual_rev_krw)})<br/>
            NPV(50%): <strong style="color:#15803d;">+${fmtEok(c.financial.npv_sub50_krw)}</strong> · IRR <strong>${c.financial.irr_sub50_pct}%</strong><br/>
            1종 보호시설 이격: <strong>${c.dist_protected_1st_m}m</strong> (빨간원=30m, 주황원=300m)
          </div>
        `);
        NAVER_STATE.infoWindow.open(NAVER_STATE.map, mk);
      });
      NAVER_STATE.overlays.top5.push(mk);
    });

    document.getElementById('naver-only-controls').style.display = 'flex';
    document.getElementById('map-mode-note').textContent =
      '네이버 지도 API v3 실시간 연동 중 (위성·지적편집도·30m/300m 안전반경 원 활성화)';
    setNaverStatus('연동 완료: 네이버 지도 API v3 활성화됨 (필지정밀 Z16 · 지적편집도 사용 가능)', false, true);
    syncNaverLayerVisibility();
  }

  function connectNaverMap(rawKey) {
    const key = (rawKey || '').trim();
    if (!key) {
      setNaverStatus('NCP Client ID(ncpKeyId)를 입력해 주세요. 키가 없으면 내장 벡터지도가 계속 작동합니다.', true, false);
      return;
    }
    if (window.location.protocol === 'file:') {
      setNaverStatus('file:// 직접 열기에서는 네이버 지도 API 인증이 차단됩니다. 실행하기_v2_네이버지도.bat (http://127.0.0.1:4174)로 실행해 주세요.', true, false);
      return;
    }

    try { localStorage.setItem(STORAGE_KEY_NCP, key); } catch {}
    setNaverStatus('네이버 지도 API v3 스크립트 로딩 및 인증 확인 중...', false, false);

    // Global Naver Auth Failure Handler -> graceful fallback!
    window.navermap_authFailure = () => {
      setNaverStatus(
        `네이버 지도 인증 실패 — NCP 콘솔 Web 서비스 URL에 <code>${window.location.origin}</code> 등록 및 Client ID를 확인하세요. (안전하게 내장 벡터지도로 복귀함)`,
        true,
        false
      );
      renderVectorGisMap(false);
    };

    // If same key already loaded
    if (NAVER_STATE.loadedKey === key && window.naver && window.naver.maps) {
      buildNaverMap();
      return;
    }

    const oldScript = document.getElementById('naver-maps-sdk-script');
    if (oldScript) oldScript.remove();

    const script = document.createElement('script');
    script.id = 'naver-maps-sdk-script';
    script.type = 'text/javascript';
    script.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(key)}`;
    script.onload = () => {
      if (window.naver && window.naver.maps) {
        NAVER_STATE.loadedKey = key;
        buildNaverMap();
      } else {
        setNaverStatus('네이버 지도 객체를 초기화하지 못했습니다. 내장 벡터지도로 표시합니다.', true, false);
        renderVectorGisMap(false);
      }
    };
    script.onerror = () => {
      setNaverStatus('네이버 지도 서버에 접속할 수 없습니다(오프라인/방화벽). 내장 벡터지도로 안전하게 표시합니다.', true, false);
      renderVectorGisMap(false);
    };
    document.head.appendChild(script);
  }

  function initMap() {
    mapInitialized = true;
    renderMapSidebar();
    renderVectorGisMap(true);

    // Check key sources: URL ?ncpKeyId=... -> naver_config.js -> localStorage
    const urlParams = new URLSearchParams(window.location.search);
    const cfgKey = (window.H2_V2_CONFIG && window.H2_V2_CONFIG.NAVER_NCP_KEY_ID) || '';
    let savedKey = '';
    try { savedKey = localStorage.getItem(STORAGE_KEY_NCP) || ''; } catch {}
    const initialKey = (urlParams.get('ncpKeyId') || cfgKey || savedKey || '').trim();
    const keyInput = document.getElementById('input-ncp-key');
    if (initialKey) {
      keyInput.value = initialKey;
      if (window.location.protocol.startsWith('http')) {
        connectNaverMap(initialKey);
      }
    }

    document.getElementById('btn-connect-naver').addEventListener('click', () => connectNaverMap(keyInput.value));
    document.getElementById('btn-use-vector').addEventListener('click', () => {
      setNaverStatus('현재: 자체 내장 벡터 GIS 모드 (언제든 [네이버 지도 연결]로 전환 가능)', false, false);
      renderVectorGisMap(false);
    });
    document.getElementById('btn-toggle-guide').addEventListener('click', () => {
      const box = document.getElementById('naver-guide-box');
      box.style.display = box.style.display === 'none' ? 'block' : 'none';
    });

    ['lyr-h3', 'lyr-highways', 'lyr-existing', 'lyr-fail', 'lyr-other', 'lyr-top5'].forEach((id) => {
      document.getElementById(id).addEventListener('change', () => {
        if (NAVER_STATE.active) syncNaverLayerVisibility();
        else renderVectorGisMap(false);
      });
    });

    document.getElementById('lyr-cadastral').addEventListener('change', syncNaverLayerVisibility);
    document.getElementById('lyr-safety-rings').addEventListener('change', syncNaverLayerVisibility);

    document.getElementById('naver-map-type').addEventListener('change', (e) => {
      if (!NAVER_STATE.active || !NAVER_STATE.map || !window.naver) return;
      const nm = window.naver.maps;
      NAVER_STATE.map.setMapTypeId(nm.MapTypeId[e.target.value] || nm.MapTypeId.NORMAL);
    });

    document.getElementById('btn-parcel-zoom').addEventListener('click', () => {
      if (!NAVER_STATE.active || !NAVER_STATE.map || !window.naver) return;
      const c = DATA.candidates.find((x) => x.site_id === GIS.selectedSiteId) || DATA.top5[0];
      const nm = window.naver.maps;
      document.getElementById('lyr-cadastral').checked = true;
      document.getElementById('lyr-safety-rings').checked = true;
      document.getElementById('naver-map-type').value = 'HYBRID';
      NAVER_STATE.map.setMapTypeId(nm.MapTypeId.HYBRID);
      NAVER_STATE.map.morph(new nm.LatLng(c.lat, c.lng), 16);
      syncNaverLayerVisibility();
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      if (NAVER_STATE.active && NAVER_STATE.map) NAVER_STATE.map.setZoom(NAVER_STATE.map.getZoom() + 1);
      else zoomGisAt(1.3);
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      if (NAVER_STATE.active && NAVER_STATE.map) NAVER_STATE.map.setZoom(NAVER_STATE.map.getZoom() - 1);
      else zoomGisAt(0.77);
    });
    document.getElementById('btn-reset-map').addEventListener('click', () => {
      if (NAVER_STATE.active && NAVER_STATE.map && window.naver) {
        NAVER_STATE.map.morph(new window.naver.maps.LatLng(36.85, 127.38), 9);
        if (NAVER_STATE.infoWindow) NAVER_STATE.infoWindow.close();
      } else {
        window.__closeMapPopup();
        renderVectorGisMap(true);
      }
    });
  }

  window.__focusSiteOnMap = (siteId) => {
    switchTab('map');
    const c = DATA.candidates.find((x) => x.site_id === siteId);
    if (!c) return;
    renderSelectedMapDetail(siteId);
    if (NAVER_STATE.active && NAVER_STATE.map && window.naver) {
      NAVER_STATE.map.morph(new window.naver.maps.LatLng(c.lat, c.lng), 13);
      drawNaverSafetyRings(c);
    } else {
      const [x, y] = gisProj(c.lat, c.lng);
      GIS.zoom = 2.0;
      GIS.panX = GIS.W / 2 - x * GIS.zoom;
      GIS.panY = GIS.H / 2 - y * GIS.zoom;
      clampGisPan();
      renderVectorGisMap(false);
      window.__clickCandidatePin(siteId);
    }
  };

  // =========================================================================
  // 4. Tab 3: Demand Model & Regulatory Audit
  // =========================================================================
  function renderModelAndReg() {
    const m = DATA.model_eval.metrics;
    document.getElementById('model-kpis').innerHTML = `
      <div class="kpi-card navy"><div class="kpi-label">알고리즘</div><div class="kpi-value" style="font-size:19px;">Ridge (L2)</div><div class="kpi-sub">5-Fold GroupKFold (누수 차단)</div></div>
      <div class="kpi-card green"><div class="kpi-label">교차검증 설명력 (CV R²)</div><div class="kpi-value">${m.cv_r2}</div><div class="kpi-sub">기존 24개소 × 24개월 패널</div></div>
      <div class="kpi-card"><div class="kpi-label">CV RMSE</div><div class="kpi-value">${m.cv_rmse_kg_day} kg/일</div><div class="kpi-sub">95% 예측구간 산출 기준</div></div>
      <div class="kpi-card purple"><div class="kpi-label">CV MAE / MAPE</div><div class="kpi-value">${m.cv_mape_pct}%</div><div class="kpi-sub">평균절대오차 ${m.cv_mae_kg_day} kg/일</div></div>
      <div class="kpi-card warn"><div class="kpi-label">법규 탈락률 (Hard Fail)</div><div class="kpi-value">36.7%</div><div class="kpi-sub">30개 중 11개소 사전 차단</div></div>
    `;

    const fi = DATA.model_eval.feature_importance;
    const maxAbs = Math.max(...fi.map((x) => x.abs_importance));
    let fiSvg = '<svg class="svg-chart" viewBox="0 0 540 240">';
    fi.forEach((item, i) => {
      const y = 12 + i * 28;
      const w = (item.abs_importance / maxAbs) * 260;
      const col = item.standardized_coef >= 0 ? '#0284c7' : '#ef4444';
      fiSvg += `<text x="8" y="${y + 14}" font-size="11.5" font-weight="600" fill="#0f172a">${item.feature}</text><rect x="175" y="${y + 3}" width="${w}" height="16" rx="4" fill="${col}" opacity="0.88"></rect><text x="${182 + w}" y="${y + 15}" font-size="11.5" font-weight="700" fill="${col}">${item.standardized_coef > 0 ? '+' : ''}${item.standardized_coef}</text>`;
    });
    fiSvg += '</svg>';
    document.getElementById('chart-feat-imp').innerHTML = fiSvg;

    const pts = DATA.model_eval.oof_scatter;
    const maxVal = 1050, padL = 48, padB = 34, padT = 16, padR = 20, W = 540, H = 240;
    const sx = (v) => padL + (v / maxVal) * (W - padL - padR);
    const sy = (v) => H - padB - (v / maxVal) * (H - padT - padB);
    let scSvg = `<svg class="svg-chart" viewBox="0 0 ${W} ${H}">`;
    [0, 250, 500, 750, 1000].forEach((tk) => {
      scSvg += `<line x1="${padL}" y1="${sy(tk)}" x2="${W - padR}" y2="${sy(tk)}" stroke="#e2e8f0"/><text x="${padL - 8}" y="${sy(tk) + 4}" text-anchor="end" font-size="10" fill="#64748b">${tk}</text><text x="${sx(tk)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="#64748b">${tk}</text>`;
    });
    scSvg += `<line x1="${sx(0)}" y1="${sy(0)}" x2="${sx(1000)}" y2="${sy(1000)}" stroke="#94a3b8" stroke-dasharray="5 4" stroke-width="1.5"/>`;
    pts.forEach((p) => {
      scSvg += `<circle cx="${sx(p.actual_daily_kg)}" cy="${sy(p.pred_daily_kg)}" r="5" fill="#0284c7" fill-opacity="0.82" stroke="#fff" stroke-width="1.2"><title>${p.station_name} | 실제 ${p.actual_daily_kg} / 예측 ${p.pred_daily_kg}</title></circle>`;
    });
    scSvg += '</svg>';
    document.getElementById('chart-oof-scatter').innerHTML = scSvg;

    function renderRegTable(filter) {
      const list = filter === 'ALL' ? DATA.candidates : DATA.candidates.filter((c) => c.overall_reg_status === filter);
      document.getElementById('table-reg-audit').innerHTML = `
        <thead><tr><th>ID / 후보지명</th><th>권역</th><th>판정</th><th>R1 보호</th><th>R2 용도</th><th>R3 도로</th><th>R4 면적</th><th>R5 위험/민원</th><th class="num">보완비</th><th>탈락 사유 / 조건부 보완안</th></tr></thead>
        <tbody>
          ${list.map((c) => {
            const r = c.regulatory;
            const detail = r.overall_reg_status === 'FAIL'
              ? `<span style="color:#dc2626;">${r.fail_reasons}</span>`
              : (r.conditional_remedies !== '-' ? `<span style="color:#b45309;">${r.conditional_remedies}</span>` : '<span style="color:#15803d;">전 항목 적정 (보완 불필요)</span>');
            return `<tr><td><strong>${c.site_id}</strong> ${c.site_name}</td><td>${c.region_sigungu}</td><td>${regBadge(r.overall_reg_status)}</td><td>${regBadge(r.r1_protected_status)}</td><td>${regBadge(r.r2_zoning_status)}</td><td>${regBadge(r.r3_road_status)}</td><td>${regBadge(r.r4_area_status)}</td><td>${regBadge(r.r5_hazard_minwon_status)}</td><td class="num">${r.remediation_capex_krw > 0 ? fmtEok(r.remediation_capex_krw, 1) : '-'}</td><td style="font-size:12px;">${detail}</td></tr>`;
          }).join('')}
        </tbody>
      `;
    }
    renderRegTable('ALL');
    document.querySelectorAll('#reg-filter-chips button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#reg-filter-chips button').forEach((b) => b.classList.remove('active-chip'));
        btn.classList.add('active-chip');
        renderRegTable(btn.dataset.filter);
      });
    });
  }

  // =========================================================================
  // 5. Tab 4: Live 10Y DCF Financial Simulator
  // =========================================================================
  function calcLiveDcf(site, subsidyRate, demandDeltaPct, priceDelta, costDelta) {
    const f = site.financial;
    const wacc = DATA.metadata.WACC;
    const capexEquipCivil = f.capex_equipment_krw + f.capex_civil_permit_krw;
    const subsidyCap = capexEquipCivil >= 4500000000 ? 4200000000 : 2100000000;
    const subsidyAmt = Math.round(Math.min(capexEquipCivil * subsidyRate, subsidyCap));
    const netCapex = Math.round(f.capex_land_krw + capexEquipCivil + f.capex_remediation_krw - subsidyAmt);
    const annualKg = site.forecast.pred_annual_kg_base * (1 + demandDeltaPct / 100);
    const unitPrice = f.unit_price + priceDelta;
    const h2Cost = f.h2_unit_cost + costDelta;
    const varPower = DATA.metadata.VAR_POWER_COST;
    const fixedOpexExLease = f.annual_fixed_opex_krw - f.land_lease_annual;
    const annualDepr = (capexEquipCivil + f.capex_remediation_krw - subsidyAmt) / 10;

    const cashflows = [-netCapex];
    const annualFcfs = [];
    for (let yr = 1; yr <= 10; yr++) {
      const ramp = yr === 1 ? 0.88 : yr === 2 ? 0.96 : Math.min(1.26, 1.0 + (yr - 2) * 0.035);
      const kg = annualKg * ramp;
      const ebitda = kg * (unitPrice - h2Cost - varPower) - fixedOpexExLease - f.land_lease_annual;
      const ebit = ebitda - annualDepr;
      const tax = ebit > 0 ? ebit * 0.19 : 0;
      let fcf = ebitda - tax;
      if (yr === 10) fcf += f.capex_land_krw * 0.9 + capexEquipCivil * 0.12;
      cashflows.push(Math.round(fcf));
      annualFcfs.push(Math.round(fcf));
    }

    const npv = cashflows.reduce((acc, cf, t) => acc + cf / (1 + wacc) ** t, 0);
    let irr = -30.0;
    if (netCapex <= 0) irr = 99.9;
    else if (Math.max(...annualFcfs) > 0) {
      let lo = -0.35, hi = 1.2;
      const fNpv = (r) => cashflows.reduce((acc, cf, t) => acc + cf / (1 + r) ** t, 0);
      if (fNpv(lo) * fNpv(hi) <= 0) {
        for (let i = 0; i < 60; i++) {
          const mid = (lo + hi) / 2;
          if (fNpv(mid) > 0) lo = mid; else hi = mid;
        }
        irr = Math.round(((lo + hi) / 2) * 1000) / 10;
      } else irr = fNpv(lo) < 0 ? -30.0 : 99.9;
    }

    let cum = 0, payback = 15.0;
    for (let i = 0; i < annualFcfs.length; i++) {
      if (annualFcfs[i] <= 0) break;
      if (cum + annualFcfs[i] >= netCapex) {
        payback = Math.round((i + (netCapex - cum) / annualFcfs[i]) * 10) / 10;
        break;
      }
      cum += annualFcfs[i];
    }

    const marginKg = Math.max(100, unitPrice - h2Cost - varPower);
    const bepDaily = Math.round((f.annual_fixed_opex_krw / (marginKg * 350)) * 10) / 10;
    const baseEbitda = annualKg * (unitPrice - h2Cost - varPower) - f.annual_fixed_opex_krw;
    return { subsidyAmt, netCapex, npv, irr, payback, bepDaily, baseEbitda, cashflows };
  }

  function initFinanceSimulator() {
    const eligible = DATA.candidates.filter((c) => c.overall_reg_status !== 'FAIL');
    const sel = document.getElementById('sim-site-select');
    sel.innerHTML = eligible.map((c) => `<option value="${c.site_id}">#${c.final_rank} ${c.site_name} (${c.supply_mode})</option>`).join('');

    const slSub = document.getElementById('sl-subsidy');
    const slDem = document.getElementById('sl-demand');
    const slPrice = document.getElementById('sl-price');
    const slCost = document.getElementById('sl-cost');

    function updateSim() {
      const site = eligible.find((c) => c.site_id === sel.value) || eligible[0];
      const subPct = Number(slSub.value), demPct = Number(slDem.value), pDelta = Number(slPrice.value), cDelta = Number(slCost.value);
      document.getElementById('val-subsidy').textContent = `${subPct}%`;
      document.getElementById('val-demand').textContent = `${demPct >= 0 ? '+' : ''}${demPct}%`;
      document.getElementById('val-price').textContent = `${pDelta >= 0 ? '+' : ''}${fmtInt(pDelta)}원`;
      document.getElementById('val-cost').textContent = `${cDelta >= 0 ? '+' : ''}${fmtInt(cDelta)}원`;

      const res = calcLiveDcf(site, subPct / 100, demPct, pDelta, cDelta);
      const npvColor = res.npv >= 0 ? '#15803d' : '#dc2626';
      const irrColor = res.irr >= 10 ? '#15803d' : res.irr >= 7.5 ? '#b45309' : '#dc2626';

      document.getElementById('sim-kpis').innerHTML = `
        <div class="kpi-card navy"><div class="kpi-label">순투자비 (보조금 ${fmtEok(res.subsidyAmt, 1)} 차감)</div><div class="kpi-value">${fmtEok(res.netCapex, 2)}</div><div class="kpi-sub">총사업비 ${fmtEok(site.financial.capex_total_gross_krw, 2)}</div></div>
        <div class="kpi-card"><div class="kpi-label">기준 연 EBITDA</div><div class="kpi-value">${fmtEok(res.baseEbitda, 2)}</div><div class="kpi-sub">예측 ${fmtNum(site.forecast.pred_daily_kg_base * (1 + demPct / 100), 1)} kg/일</div></div>
        <div class="kpi-card green"><div class="kpi-label">10년 순현재가치 (NPV)</div><div class="kpi-value" style="color:${npvColor};">${res.npv >= 0 ? '+' : ''}${fmtEok(res.npv, 2)}</div><div class="kpi-sub">할인율 WACC 7.5%</div></div>
        <div class="kpi-card purple"><div class="kpi-label">내부수익률 (IRR)</div><div class="kpi-value" style="color:${irrColor};">${fmtNum(res.irr, 1)}%</div><div class="kpi-sub">투자 가이드라인 ≥ 10%</div></div>
        <div class="kpi-card warn"><div class="kpi-label">단순 회수기간 / BEP</div><div class="kpi-value">${res.payback >= 15 ? '>10년' : `${res.payback}년`}</div><div class="kpi-sub">손익분기 ${res.bepDaily} kg/일</div></div>
      `;

      const cfsEok = res.cashflows.map((v) => v / 1e8);
      const cumEok = [];
      cfsEok.reduce((acc, v, i) => { const n = acc + v; cumEok[i] = n; return n; }, 0);
      const minV = Math.min(...cfsEok, ...cumEok, -10), maxV = Math.max(...cfsEok, ...cumEok, 15);
      const W = 540, H = 250, pL = 44, pR = 16, pT = 18, pB = 30;
      const yPos = (val) => pT + ((maxV - val) / (maxV - minV)) * (H - pT - pB);
      const y0 = yPos(0), stepX = (W - pL - pR) / 11;

      let cfSvg = `<svg class="svg-chart" viewBox="0 0 ${W} ${H}"><line x1="${pL}" y1="${y0}" x2="${W - pR}" y2="${y0}" stroke="#64748b" stroke-width="1.2"/>`;
      let linePts = [];
      cfsEok.forEach((v, t) => {
        const x = pL + t * stepX + 8, bw = stepX * 0.56;
        const barH = Math.abs(yPos(v) - y0), barY = v >= 0 ? yPos(v) : y0;
        cfSvg += `<rect x="${x}" y="${barY}" width="${bw}" height="${Math.max(2, barH)}" rx="3" fill="${t === 0 ? '#ef4444' : '#0284c7'}" opacity="0.82"></rect><text x="${x + bw / 2}" y="${H - 10}" text-anchor="middle" font-size="10" fill="#475569">Y${t}</text>`;
        linePts.push(`${x + bw / 2},${yPos(cumEok[t])}`);
      });
      cfSvg += `<polyline fill="none" stroke="#10b981" stroke-width="2.5" points="${linePts.join(' ')}" /></svg>`;
      document.getElementById('chart-cashflow').innerHTML = cfSvg;

      const f = site.financial;
      document.getElementById('sim-capex-breakdown').innerHTML = `
        <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px;">
          <span class="badge badge-navy">부지/보증금 ${fmtEok(f.capex_land_krw, 1)}</span>
          <span class="badge badge-info">설비 ${fmtEok(f.capex_equipment_krw, 1)}</span>
          <span class="badge badge-navy">토목·인허가 ${fmtEok(f.capex_civil_permit_krw, 1)}</span>
          <span class="badge badge-cond">법규 보완비 ${fmtEok(f.capex_remediation_krw, 1)}</span>
        </div>
      `;

      const sensRows = [-20, 0, 20].map((dPct) => {
        const r0 = calcLiveDcf(site, 0, dPct, pDelta, cDelta).irr;
        const r50 = calcLiveDcf(site, 0.5, dPct, pDelta, cDelta).irr;
        const r70 = calcLiveDcf(site, 0.7, dPct, pDelta, cDelta).irr;
        const cs = (v) => v >= 15 ? 'background:#dcfce7;color:#166534;font-weight:700;' : v >= 10 ? 'background:#fef3c7;color:#92400e;font-weight:700;' : 'background:#fee2e2;color:#991b1b;';
        return `<tr><td><strong>수요 ${dPct >= 0 ? '+' : ''}${dPct}%</strong></td><td class="num" style="${cs(r0)}">${fmtNum(r0, 1)}%</td><td class="num" style="${cs(r50)}">${fmtNum(r50, 1)}%</td><td class="num" style="${cs(r70)}">${fmtNum(r70, 1)}%</td></tr>`;
      }).join('');
      document.getElementById('table-sensitivity').innerHTML = `<thead><tr><th>수요 시나리오</th><th class="num">무보조 (0%)</th><th class="num">기본 (50%)</th><th class="num">상용공모 (70%)</th></tr></thead><tbody>${sensRows}</tbody>`;
    }

    [sel, slSub, slDem, slPrice, slCost].forEach((el) => el.addEventListener('input', () => {
      document.querySelectorAll('#tab-finance [data-preset]').forEach((b) => b.classList.toggle('btn-primary', Number(b.dataset.preset) === Number(slSub.value)));
      updateSim();
    }));
    document.querySelectorAll('#tab-finance [data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#tab-finance [data-preset]').forEach((b) => b.classList.remove('btn-primary'));
        btn.classList.add('btn-primary');
        slSub.value = btn.dataset.preset; slDem.value = 0; slPrice.value = 0; slCost.value = 0;
        updateSim();
      });
    });
    updateSim();

    document.getElementById('table-finance-compare').innerHTML = `
      <thead><tr><th>순위 / 후보지</th><th class="num">총CAPEX</th><th class="num">BEP</th><th class="num">무보조 NPV</th><th class="num">무보조 IRR</th><th class="num">50% NPV</th><th class="num">50% IRR</th><th class="num">50% 회수</th><th class="num">70% NPV</th><th class="num">70% IRR</th><th class="num">70% 회수</th></tr></thead>
      <tbody>
        ${DATA.top5.map((c) => {
          const f = c.financial;
          return `<tr><td><strong>#${c.final_rank} ${c.site_name}</strong></td><td class="num">${fmtEok(f.capex_total_gross_krw, 1)}</td><td class="num">${f.bep_daily_kg}</td><td class="num" style="color:#dc2626;">${fmtEok(f.npv_sub0_krw, 1)}</td><td class="num">${f.irr_sub0_pct}%</td><td class="num" style="color:#15803d;font-weight:700;">+${fmtEok(f.npv_sub50_krw, 1)}</td><td class="num"><strong>${f.irr_sub50_pct}%</strong></td><td class="num">${f.payback_sub50_yr}년</td><td class="num" style="color:#15803d;font-weight:700;">+${fmtEok(f.npv_sub70_krw, 1)}</td><td class="num"><strong style="color:#0284c7;">${f.irr_sub70_pct}%</strong></td><td class="num">${f.payback_sub70_yr}년</td></tr>`;
        }).join('')}
      </tbody>
    `;
    window.__openFinanceFor = (siteId) => { switchTab('finance'); sel.value = siteId; updateSim(); };
  }

  // =========================================================================
  // 6. Tab 5: Top 5 Memo & Risk Matrix (with Direct Naver Map Links)
  // =========================================================================
  function renderMemoCards() {
    document.getElementById('memo-cards-container').innerHTML = DATA.top5.map((c) => {
      const f = c.financial;
      const bars = [
        { label: '수요·상권 (30%)', val: c.demand_score, col: '#0284c7' },
        { label: '재무·수익 (35%)', val: c.financial_score, col: '#10b981' },
        { label: '인허가·안전 (20%)', val: c.regulatory_score, col: '#6366f1' },
        { label: '인프라·확장 (15%)', val: c.infra_score, col: '#f59e0b' }
      ];
      return `
        <div class="memo-card rank-${c.final_rank}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;">
            <div>
              <div style="font-size:17px;font-weight:800;color:#0f2942;">#${c.final_rank} ${c.site_name} <span class="badge badge-navy">${c.investment_grade}</span> ${regBadge(c.overall_reg_status)}</div>
              <div style="font-size:12.5px;color:#64748b;margin-top:2px;">${c.address_summary} · ${c.zoning_type} · ${fmtInt(c.land_area_sqm)}㎡ · ${c.supply_mode} · ${c.land_ownership}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:22px;font-weight:800;color:#0284c7;">${c.composite_score} <span style="font-size:12px;color:#64748b;">/ 100점</span></div>
              <div style="font-size:12px;color:#15803d;font-weight:700;">NPV +${fmtEok(f.npv_sub50_krw, 1)} · IRR ${f.irr_sub50_pct}% (70%: ${f.irr_sub70_pct}%)</div>
            </div>
          </div>
          <div class="score-4grid">
            ${bars.map((b) => `<div><div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;margin-bottom:4px;"><span>${b.label}</span><span>${b.val}</span></div><div class="bar-track"><div class="bar-fill" style="width:${b.val}%;background:${b.col};"></div></div></div>`).join('')}
          </div>
          <div class="memo-3grid">
            <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:10px;font-size:12.5px;"><div style="font-weight:700;color:#166534;margin-bottom:4px;">핵심 추천 근거</div>${c.key_strength}</div>
            <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:10px;font-size:12.5px;"><div style="font-weight:700;color:#991b1b;margin-bottom:4px;">주요 위험요인</div>${c.primary_risk}</div>
            <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px;font-size:12.5px;"><div style="font-weight:700;color:#1e40af;margin-bottom:4px;">현장·재무 완화 대책</div>${c.mitigation_plan}</div>
          </div>
          ${naverExternalLinksHtml(c)}
        </div>
      `;
    }).join('');
  }

  // =========================================================================
  // 7. Tab 6: Field Inspection Checklist
  // =========================================================================
  function initChecklist() {
    const sel = document.getElementById('chk-site-select');
    sel.innerHTML = DATA.top5.map((c) => `<option value="${c.site_id}">#${c.final_rank} ${c.site_name} (${c.overall_reg_status})</option>`).join('');
    const STORAGE_KEY = 'h2_site_field_checklist_v2';
    const loadState = () => { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { return {}; } };
    const saveState = (st) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(st)); } catch {} };

    function renderChecklistTable() {
      const siteId = sel.value;
      const siteState = loadState()[siteId] || {};
      let mandPass = 0, mandCond = 0, mandTotal = 0, mandFail = 0, condCnt = 0, reviewed = 0;

      const rowsHtml = DATA.field_checklist.map((item) => {
        const rec = siteState[item.id] || { status: 'PENDING', note: '' };
        if (item.gate === 'Mandatory') {
          mandTotal++;
          if (rec.status === 'PASS') mandPass++;
          if (rec.status === 'CONDITIONAL') mandCond++;
          if (rec.status === 'FAIL') mandFail++;
        }
        if (rec.status === 'CONDITIONAL') condCnt++;
        if (rec.status !== 'PENDING') reviewed++;
        const gateBadge = item.gate === 'Mandatory' ? '<span class="badge badge-fail">필수 Gate</span>' : item.gate === 'Conditional' ? '<span class="badge badge-cond">조건부</span>' : '<span class="badge badge-info">권고</span>';
        return `<tr><td><strong>${item.id}</strong><br/><span style="font-size:11px;color:#64748b;">${item.phase}</span></td><td>${gateBadge}</td><td><strong>${item.item}</strong><br/><span style="font-size:11.5px;color:#64748b;">기준: ${item.kgsRef} · 증빙: ${item.evidence}</span></td><td><select class="btn btn-sm chk-status" data-id="${item.id}" style="min-width:110px;"><option value="PENDING" ${rec.status === 'PENDING' ? 'selected' : ''}>미검토</option><option value="PASS" ${rec.status === 'PASS' ? 'selected' : ''}>적합 (PASS)</option><option value="CONDITIONAL" ${rec.status === 'CONDITIONAL' ? 'selected' : ''}>조건부 보완</option><option value="FAIL" ${rec.status === 'FAIL' ? 'selected' : ''}>부적합 (FAIL)</option></select></td><td><input type="text" class="chk-note" data-id="${item.id}" value="${rec.note.replace(/"/g, '&quot;')}" placeholder="실측치·보완메모 입력" style="width:100%;padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" /></td></tr>`;
      }).join('');

      document.getElementById('table-checklist').innerHTML = `<thead><tr><th style="width:130px;">코드 / 단계</th><th style="width:85px;">구분</th><th>현장 점검 항목 및 근거 기준</th><th style="width:130px;">현장 판정</th><th style="width:220px;">실측·보완 메모</th></tr></thead><tbody>${rowsHtml}</tbody>`;

      const banner = document.getElementById('chk-gate-banner');
      if (mandFail > 0) {
        banner.className = 'gate-banner gate-nogo';
        banner.innerHTML = `<div>[NO-GO] 필수(Mandatory) 항목 부적합 ${mandFail}건 발생 — 해당 필지 제외 필요</div><div>점검률 ${reviewed}/25 · 필수 통과 ${mandPass}/${mandTotal}</div>`;
      } else if (mandPass === mandTotal && condCnt === 0) {
        banner.className = 'gate-banner gate-go';
        banner.innerHTML = `<div>[GO] 필수 항목 ${mandTotal}/${mandTotal} 전수 적합 — 투자심의 상정 및 부지계약 진행 가능</div><div>점검률 ${reviewed}/25 · 조건부 0건</div>`;
      } else if (mandPass + mandCond === mandTotal && condCnt > 0) {
        banner.className = 'gate-banner gate-cond';
        banner.innerHTML = `<div>[CONDITIONAL-GO] 필수 부적합 0건, 조건부 보완 ${condCnt}건 — 보완 CAPEX 재반영 및 선행조건(CP) 명시 필요</div><div>점검률 ${reviewed}/25 · 필수 적정/조건부 ${mandPass + mandCond}/${mandTotal}</div>`;
      } else {
        banner.className = 'gate-banner gate-pending';
        banner.innerHTML = `<div>[현장실사 진행중] 필수 항목 통과 ${mandPass}/${mandTotal} · 전체 점검 ${reviewed}/25 완료</div><div>「모델 기준 자동초안」으로 후보지 사전점검 상태를 불러올 수 있습니다</div>`;
      }

      document.querySelectorAll('.chk-status').forEach((el) => {
        el.addEventListener('change', () => {
          const st = loadState(); st[siteId] = st[siteId] || {};
          st[siteId][el.dataset.id] = { ...(st[siteId][el.dataset.id] || { note: '' }), status: el.value };
          saveState(st); renderChecklistTable();
        });
      });
      document.querySelectorAll('.chk-note').forEach((el) => {
        el.addEventListener('change', () => {
          const st = loadState(); st[siteId] = st[siteId] || {};
          st[siteId][el.dataset.id] = { ...(st[siteId][el.dataset.id] || { status: 'PENDING' }), note: el.value };
          saveState(st);
        });
      });
    }

    document.getElementById('btn-chk-prefill').addEventListener('click', () => {
      const site = DATA.candidates.find((c) => c.site_id === sel.value);
      const st = loadState(); const draft = {};
      DATA.field_checklist.forEach((item) => {
        let status = 'PASS', note = '사전 데이터 모델 기준 적정';
        if (item.id === 'CHK-08' && site.regulatory.r1_protected_status === 'CONDITIONAL') { status = 'CONDITIONAL'; note = `1종 보호시설 ${site.dist_protected_1st_m}m → 방호벽(+2.2억) 반영`; }
        else if (item.id === 'CHK-01' && site.regulatory.r2_zoning_status === 'CONDITIONAL') { status = 'CONDITIONAL'; note = `${site.zoning_type} → 도시계획심의·개발행위허가(+0.8억)`; }
        else if (item.id === 'CHK-18' && site.supply_mode === '배관연계') { status = 'CONDITIONAL'; note = `수소배관 인입점(${site.dist_h2_hub_km}km) 분기 협의 필요`; }
        draft[item.id] = { status, note };
      });
      st[site.site_id] = draft; saveState(st); renderChecklistTable();
    });
    document.getElementById('btn-chk-reset').addEventListener('click', () => { const st = loadState(); delete st[sel.value]; saveState(st); renderChecklistTable(); });
    document.getElementById('btn-chk-export').addEventListener('click', () => {
      const site = DATA.candidates.find((c) => c.site_id === sel.value);
      const st = loadState()[sel.value] || {};
      const payload = {
        exported_at: new Date().toISOString(), version: 'v2.0', run_id: DATA.metadata.RUN_ID,
        site_id: site.site_id, site_name: site.site_name,
        checklist_items: DATA.field_checklist.map((item) => ({ ...item, inspection_status: (st[item.id] && st[item.id].status) || 'PENDING', inspector_note: (st[item.id] && st[item.id].note) || '' }))
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `field_checklist_v2_${site.site_id}.json`; a.click();
    });
    sel.addEventListener('change', renderChecklistTable);
    renderChecklistTable();
    window.__openChecklistFor = (siteId) => { switchTab('checklist'); if ([...sel.options].some((o) => o.value === siteId)) { sel.value = siteId; renderChecklistTable(); } };
  }

  renderHeader();
  renderOverview();
  renderModelAndReg();
  initFinanceSimulator();
  renderMemoCards();
  initChecklist();
})();
