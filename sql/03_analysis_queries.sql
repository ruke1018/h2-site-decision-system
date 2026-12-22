-- ============================================================================
-- H2-Site Decision System: Key Analytical SQL Queries (Portfolio Showcase)
-- ============================================================================

-- [Q1] 기존 충전소 중 최근 12개월 가동률 78% 이상 과포화(병목) 충전소 식별
SELECT
    station_id,
    station_name,
    region_sido || ' ' || region_sigungu AS region,
    station_type,
    l12m_daily_kg,
    daily_capacity_kg,
    l12m_util_pct,
    yoy_growth_pct,
    l12m_rev_eok
FROM vw_station_12m_kpi
WHERE l12m_util_pct >= 75.0
ORDER BY l12m_util_pct DESC;

-- [Q2] 시군구별 H3 핵심 수요공백(Tier 1) 순위 및 미충족 일수요량
SELECT
    region_sido,
    region_sigungu,
    h3_cell_cnt,
    tier1_gap_cells,
    existing_station_cnt,
    total_unmet_kg_day,
    avg_gap_score
FROM vw_region_supply_demand_summary
ORDER BY total_unmet_kg_day DESC
LIMIT 10;

-- [Q3] 법규·도로·안전 필터 탈락(FAIL) 및 조건부(CONDITIONAL) 사유 감사 리포트
SELECT
    c.site_id,
    c.site_name,
    c.region_sigungu,
    r.overall_reg_status,
    r.fail_reasons,
    r.conditional_remedies,
    ROUND(r.remediation_capex_krw / 100000000.0, 2) AS remediation_eok
FROM mart_regulatory_audit r
JOIN dim_candidate_sites c ON r.site_id = c.site_id
WHERE r.overall_reg_status IN ('FAIL', 'CONDITIONAL')
ORDER BY r.overall_reg_status, remediation_eok DESC;

-- [Q4] 국고보조금 시나리오(0% vs 50% vs 70%)별 경제성 통과(IRR >= 10%, 회수 <= 7년) 후보지 비교
SELECT
    d.final_rank,
    c.site_name,
    c.proposed_type,
    ROUND(fi.npv_sub0_krw / 100000000.0, 2) AS npv_0_eok,
    ROUND(fi.payback_sub0_yr, 1) AS pb_0_yr,
    ROUND(fi.npv_sub50_krw / 100000000.0, 2) AS npv_50_eok,
    ROUND(fi.irr_sub50_pct, 1) AS irr_50_pct,
    ROUND(fi.payback_sub50_yr, 1) AS pb_50_yr,
    ROUND(fi.npv_sub70_krw / 100000000.0, 2) AS npv_70_eok,
    ROUND(fi.payback_sub70_yr, 1) AS pb_70_yr
FROM mart_site_decision d
JOIN dim_candidate_sites c ON d.site_id = c.site_id
JOIN mart_financial_feasibility fi ON d.site_id = fi.site_id
WHERE d.overall_reg_status != 'FAIL'
ORDER BY d.final_rank ASC
LIMIT 10;

-- [Q5] 최종 경영진 추천 후보지 Top 5 스코어카드
SELECT * FROM vw_executive_top5;
