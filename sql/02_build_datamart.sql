-- ============================================================================
-- H2-Site Decision System: Analytical Views & Data Mart Summaries
-- Demonstrates CTEs, Window Functions, Regulatory Aggregation, Executive Views
-- ============================================================================

DROP VIEW IF EXISTS vw_station_12m_kpi;
DROP VIEW IF EXISTS vw_region_supply_demand_summary;
DROP VIEW IF EXISTS vw_regulatory_funnel;
DROP VIEW IF EXISTS vw_executive_top5;

-- 1. 기존 충전소 최근 12개월 vs 직전 12개월 성과 및 YoY 성장률 분석 뷰
CREATE VIEW vw_station_12m_kpi AS
WITH period_sales AS (
    SELECT
        s.station_id,
        s.station_name,
        s.region_sido,
        s.region_sigungu,
        s.station_type,
        s.supply_mode,
        s.daily_capacity_kg,
        CASE
            WHEN f.sale_ym >= '2025-11' THEN 'L12M'
            ELSE 'P12M'
        END AS period_flag,
        SUM(f.dispensed_kg) AS total_kg,
        AVG(f.daily_avg_kg) AS avg_daily_kg,
        SUM(f.revenue_krw) AS total_rev_krw,
        AVG(f.utilization_pct) AS avg_util_pct,
        AVG(f.bus_share_pct) AS avg_bus_share_pct,
        SUM(f.downtime_hours) AS total_downtime_hr
    FROM fact_monthly_sales f
    JOIN dim_existing_stations s ON f.station_id = s.station_id
    GROUP BY s.station_id, period_flag
),
pivoted AS (
    SELECT
        l.station_id,
        l.station_name,
        l.region_sido,
        l.region_sigungu,
        l.station_type,
        l.supply_mode,
        l.daily_capacity_kg,
        ROUND(l.avg_daily_kg, 1) AS l12m_daily_kg,
        ROUND(p.avg_daily_kg, 1) AS p12m_daily_kg,
        ROUND((l.avg_daily_kg - p.avg_daily_kg) * 100.0 / NULLIF(p.avg_daily_kg, 0), 1) AS yoy_growth_pct,
        ROUND(l.total_rev_krw / 100000000.0, 2) AS l12m_rev_eok,
        ROUND(l.avg_util_pct, 1) AS l12m_util_pct,
        ROUND(l.avg_bus_share_pct, 1) AS l12m_bus_share_pct,
        ROUND(l.total_downtime_hr, 1) AS l12m_downtime_hr
    FROM period_sales l
    LEFT JOIN period_sales p
      ON l.station_id = p.station_id AND p.period_flag = 'P12M'
    WHERE l.period_flag = 'L12M'
)
SELECT
    *,
    RANK() OVER (ORDER BY l12m_daily_kg DESC) AS volume_rank,
    CASE
        WHEN l12m_util_pct >= 78.0 THEN '과포화(증설필요)'
        WHEN l12m_util_pct >= 55.0 THEN '안정가동'
        ELSE '저가동(수요보강)'
    END AS capacity_status
FROM pivoted;

-- 2. 시군구별 H3 수요공백 및 기존 충전소 분포 요약 뷰
CREATE VIEW vw_region_supply_demand_summary AS
SELECT
    g.region_sido,
    g.region_sigungu,
    COUNT(g.h3_index) AS h3_cell_cnt,
    SUM(g.fcev_passenger_cnt) AS total_fcev_passenger,
    SUM(g.fcev_bus_truck_cnt) AS total_fcev_bus_truck,
    ROUND(AVG(m.gap_score), 1) AS avg_gap_score,
    ROUND(MAX(m.gap_score), 1) AS max_gap_score,
    SUM(CASE WHEN m.gap_tier = 'Tier 1 핵심공백' THEN 1 ELSE 0 END) AS tier1_gap_cells,
    ROUND(SUM(m.unmet_demand_kg), 1) AS total_unmet_kg_day,
    (SELECT COUNT(*) FROM dim_existing_stations es
      WHERE es.region_sido = g.region_sido AND es.region_sigungu = g.region_sigungu) AS existing_station_cnt,
    (SELECT COUNT(*) FROM dim_candidate_sites cs
      WHERE cs.region_sido = g.region_sido AND cs.region_sigungu = g.region_sigungu) AS candidate_cnt
FROM dim_h3_grid g
JOIN mart_h3_demand_gap m ON g.h3_index = m.h3_index
GROUP BY g.region_sido, g.region_sigungu
ORDER BY total_unmet_kg_day DESC;

-- 3. 법규·도로·안전 필터 통과/조건부/탈락 퍼널 요약 뷰
CREATE VIEW vw_regulatory_funnel AS
SELECT
    overall_reg_status,
    COUNT(*) AS site_cnt,
    ROUND(COUNT(*) * 100.0 / (SELECT COUNT(*) FROM mart_regulatory_audit), 1) AS share_pct,
    ROUND(AVG(regulatory_score), 1) AS avg_reg_score,
    ROUND(AVG(remediation_capex_krw) / 100000000.0, 2) AS avg_remediation_eok
FROM mart_regulatory_audit
GROUP BY overall_reg_status
ORDER BY CASE overall_reg_status WHEN 'PASS' THEN 1 WHEN 'CONDITIONAL' THEN 2 ELSE 3 END;

-- 4. 경영진 보고용 최종 후보지 Top 5 통합 스코어카드 뷰
CREATE VIEW vw_executive_top5 AS
SELECT
    d.final_rank,
    c.site_id,
    c.site_name,
    c.region_sido || ' ' || c.region_sigungu AS region_label,
    c.proposed_type,
    c.supply_mode,
    c.zoning_type,
    c.land_area_sqm,
    d.overall_reg_status,
    ROUND(g.gap_score, 1) AS h3_gap_score,
    ROUND(fc.pred_daily_kg_base, 1) AS pred_daily_kg,
    ROUND(fc.pred_annual_rev_krw / 100000000.0, 2) AS annual_rev_eok,
    ROUND(fi.capex_total_gross_krw / 100000000.0, 2) AS capex_gross_eok,
    ROUND(fi.capex_net_base_krw / 100000000.0, 2) AS capex_net50_eok,
    ROUND(fi.annual_ebitda_krw / 100000000.0, 2) AS annual_ebitda_eok,
    ROUND(fi.npv_sub50_krw / 100000000.0, 2) AS npv_sub50_eok,
    ROUND(fi.irr_sub50_pct, 1) AS irr_sub50_pct,
    ROUND(fi.payback_sub50_yr, 1) AS payback_sub50_yr,
    ROUND(fi.bep_daily_kg, 1) AS bep_daily_kg,
    ROUND(d.composite_score, 1) AS composite_score,
    d.investment_grade,
    d.key_strength,
    d.primary_risk,
    d.mitigation_plan
FROM mart_site_decision d
JOIN dim_candidate_sites c ON d.site_id = c.site_id
JOIN mart_h3_demand_gap g ON c.h3_index = g.h3_index
JOIN mart_candidate_forecasts fc ON d.site_id = fc.site_id
JOIN mart_financial_feasibility fi ON d.site_id = fi.site_id
WHERE d.is_top5 = 1
ORDER BY d.final_rank ASC;
