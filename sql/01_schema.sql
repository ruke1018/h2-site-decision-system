-- ============================================================================
-- H2-Site Decision System: Data Mart Schema (SQLite / ANSI SQL Compatible)
-- Version: 1.0.0 | Seed: 2026
-- ============================================================================

PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS mart_site_decision;
DROP TABLE IF EXISTS mart_financial_feasibility;
DROP TABLE IF EXISTS mart_regulatory_audit;
DROP TABLE IF EXISTS mart_candidate_forecasts;
DROP TABLE IF EXISTS mart_h3_demand_gap;
DROP TABLE IF EXISTS fact_monthly_sales;
DROP TABLE IF EXISTS dim_candidate_sites;
DROP TABLE IF EXISTS dim_existing_stations;
DROP TABLE IF EXISTS dim_h3_grid;
DROP TABLE IF EXISTS meta_pipeline_runs;

-- 0. 파이프라인 실행 메타데이터 (버전·시드·가정 추적)
CREATE TABLE meta_pipeline_runs (
    run_id            TEXT PRIMARY KEY,
    executed_at       TEXT NOT NULL,
    seed              INTEGER NOT NULL,
    data_version      TEXT NOT NULL,
    model_version     TEXT NOT NULL,
    detour_factor     REAL NOT NULL,
    wacc_rate         REAL NOT NULL,
    base_subsidy_rate REAL NOT NULL,
    data_disclaimer   TEXT NOT NULL
);

-- 1. H3 Resolution 7 공간 격자 차원 테이블 (수도권 남부~충청권 광역 회랑)
CREATE TABLE dim_h3_grid (
    h3_index           TEXT PRIMARY KEY,
    region_sido        TEXT NOT NULL,
    region_sigungu     TEXT NOT NULL,
    corridor_zone      TEXT NOT NULL,
    center_lat         REAL NOT NULL,
    center_lng         REAL NOT NULL,
    hex_vertices_json  TEXT NOT NULL,
    fcev_passenger_cnt INTEGER NOT NULL,
    fcev_bus_truck_cnt INTEGER NOT NULL,
    aadt_traffic       INTEGER NOT NULL,
    industrial_idx     REAL NOT NULL,    -- 0~100 산업/물류단지 밀집지수
    commercial_idx     REAL NOT NULL,    -- 0~100 상권/생활권 활성지수
    land_price_krw_sqm INTEGER NOT NULL, -- 개별공시지가 기반 기준단가 (원/m2)
    population_density REAL NOT NULL     -- 명/km2
);

-- 2. 기존 운영 수소충전소 차원 테이블 (24개소)
CREATE TABLE dim_existing_stations (
    station_id           TEXT PRIMARY KEY,
    station_name         TEXT NOT NULL,
    region_sido          TEXT NOT NULL,
    region_sigungu       TEXT NOT NULL,
    lat                  REAL NOT NULL,
    lng                  REAL NOT NULL,
    h3_index             TEXT NOT NULL,
    station_type         TEXT NOT NULL CHECK (station_type IN ('일반형', '상용대용량')),
    supply_mode          TEXT NOT NULL CHECK (supply_mode IN ('튜브트레일러', '배관연계')),
    daily_capacity_kg    REAL NOT NULL,
    dispenser_cnt        INTEGER NOT NULL,
    open_year            INTEGER NOT NULL,
    selling_price_krw_kg INTEGER NOT NULL,
    h2_cost_krw_kg       INTEGER NOT NULL,
    FOREIGN KEY (h3_index) REFERENCES dim_h3_grid(h3_index)
);

-- 3. 월별 충전소 판매·가동 실적 팩트 테이블 (24개소 x 24개월 = 576행)
CREATE TABLE fact_monthly_sales (
    sale_ym          TEXT NOT NULL,      -- YYYY-MM
    station_id       TEXT NOT NULL,
    dispensed_kg     REAL NOT NULL,
    daily_avg_kg     REAL NOT NULL,
    revenue_krw      INTEGER NOT NULL,
    bus_share_pct    REAL NOT NULL,
    operating_days   INTEGER NOT NULL,
    downtime_hours   REAL NOT NULL,
    utilization_pct  REAL NOT NULL,
    PRIMARY KEY (sale_ym, station_id),
    FOREIGN KEY (station_id) REFERENCES dim_existing_stations(station_id)
);

-- 4. 신규 후보지 마스터 테이블 (30개 후보 부지)
CREATE TABLE dim_candidate_sites (
    site_id               TEXT PRIMARY KEY,
    site_name             TEXT NOT NULL,
    region_sido           TEXT NOT NULL,
    region_sigungu        TEXT NOT NULL,
    address_summary       TEXT NOT NULL,
    lat                   REAL NOT NULL,
    lng                   REAL NOT NULL,
    h3_index              TEXT NOT NULL,
    proposed_type         TEXT NOT NULL CHECK (proposed_type IN ('일반형', '상용대용량')),
    supply_mode           TEXT NOT NULL CHECK (supply_mode IN ('튜브트레일러', '배관연계')),
    zoning_type           TEXT NOT NULL,
    land_area_sqm         INTEGER NOT NULL,
    road_lanes            INTEGER NOT NULL,
    road_width_m          REAL NOT NULL,
    turning_radius_ok     INTEGER NOT NULL CHECK (turning_radius_ok IN (0, 1)),
    dist_protected_1st_m  REAL NOT NULL, -- 제1종 보호시설(학교·병원·주택) 이격거리(m)
    dist_protected_2nd_m  REAL NOT NULL, -- 제2종 보호시설 이격거리(m)
    dist_railway_hazard_m REAL NOT NULL, -- 철도·화기·고압선 이격거리(m)
    can_install_barrier   INTEGER NOT NULL CHECK (can_install_barrier IN (0, 1)),
    nearby_school_apt_cnt INTEGER NOT NULL, -- 반경 300m 민원 민감시설 수
    dist_ic_km            REAL NOT NULL,
    dist_h2_hub_km        REAL NOT NULL,
    land_price_krw_sqm    INTEGER NOT NULL,
    land_ownership        TEXT NOT NULL CHECK (land_ownership IN ('지자체공유지', '산단지원부지', '민간매입', '민간장기임차')),
    parcel_notes          TEXT NOT NULL,
    FOREIGN KEY (h3_index) REFERENCES dim_h3_grid(h3_index)
);

-- 5. [산출물 2] H3 수요공백 분석 마트
CREATE TABLE mart_h3_demand_gap (
    h3_index               TEXT PRIMARY KEY,
    region_sido            TEXT NOT NULL,
    region_sigungu         TEXT NOT NULL,
    demand_potential_kg    REAL NOT NULL, -- 일 잠재 수요량 (kg/일)
    gravity_supply_kg      REAL NOT NULL, -- 거리감쇠 적용 유효 공급량 (kg/일)
    nearest_station_km     REAL NOT NULL, -- 추정 도로거리 (직선 x 1.28)
    unmet_demand_kg        REAL NOT NULL,
    gap_score              REAL NOT NULL, -- 0~100 정규화 수요공백 점수
    gap_tier               TEXT NOT NULL, -- Tier 1 핵심공백 / Tier 2 보완필요 / Tier 3 균형
    FOREIGN KEY (h3_index) REFERENCES dim_h3_grid(h3_index)
);

-- 6. [산출물 3] 후보지별 충전량·매출 예측 마트
CREATE TABLE mart_candidate_forecasts (
    site_id                 TEXT PRIMARY KEY,
    fcev_10km_cnt           INTEGER NOT NULL,
    bus_truck_10km_cnt      INTEGER NOT NULL,
    aadt_local              INTEGER NOT NULL,
    nearest_comp_km         REAL NOT NULL,
    pred_daily_kg_low       REAL NOT NULL,
    pred_daily_kg_base      REAL NOT NULL,
    pred_daily_kg_high      REAL NOT NULL,
    pred_annual_kg_base     REAL NOT NULL,
    pred_annual_rev_krw     INTEGER NOT NULL,
    capacity_util_pct       REAL NOT NULL,
    model_version           TEXT NOT NULL,
    FOREIGN KEY (site_id) REFERENCES dim_candidate_sites(site_id)
);

-- 7. [산출물 4] 법규·도로·안전 제약조건 필터 감사 마트
CREATE TABLE mart_regulatory_audit (
    site_id                 TEXT PRIMARY KEY,
    r1_protected_status     TEXT NOT NULL, -- PASS / CONDITIONAL / FAIL
    r2_zoning_status        TEXT NOT NULL,
    r3_road_status          TEXT NOT NULL,
    r4_area_status          TEXT NOT NULL,
    r5_hazard_minwon_status TEXT NOT NULL,
    overall_reg_status      TEXT NOT NULL CHECK (overall_reg_status IN ('PASS', 'CONDITIONAL', 'FAIL')),
    fail_reasons            TEXT NOT NULL,
    conditional_remedies    TEXT NOT NULL,
    remediation_capex_krw   INTEGER NOT NULL,
    regulatory_score        REAL NOT NULL, -- 0~100
    FOREIGN KEY (site_id) REFERENCES dim_candidate_sites(site_id)
);

-- 8. [산출물 5] 투자비·운영비·회수기간(10년 DCF) 재무 마트
CREATE TABLE mart_financial_feasibility (
    site_id                  TEXT PRIMARY KEY,
    capex_land_krw           INTEGER NOT NULL,
    capex_equipment_krw      INTEGER NOT NULL,
    capex_civil_permit_krw   INTEGER NOT NULL,
    capex_remediation_krw    INTEGER NOT NULL,
    capex_total_gross_krw    INTEGER NOT NULL,
    subsidy_50_krw           INTEGER NOT NULL,
    capex_net_base_krw       INTEGER NOT NULL, -- 보조금 50% 기준 순투자비
    annual_rev_krw           INTEGER NOT NULL,
    annual_h2_cogs_krw       INTEGER NOT NULL,
    annual_fixed_opex_krw    INTEGER NOT NULL,
    annual_ebitda_krw        INTEGER NOT NULL,
    bep_daily_kg             REAL NOT NULL,
    npv_sub0_krw             INTEGER NOT NULL,
    irr_sub0_pct             REAL NOT NULL,
    payback_sub0_yr          REAL NOT NULL,
    npv_sub50_krw            INTEGER NOT NULL,
    irr_sub50_pct            REAL NOT NULL,
    payback_sub50_yr         REAL NOT NULL,
    npv_sub70_krw            INTEGER NOT NULL,
    irr_sub70_pct            REAL NOT NULL,
    payback_sub70_yr         REAL NOT NULL,
    financial_score          REAL NOT NULL,
    FOREIGN KEY (site_id) REFERENCES dim_candidate_sites(site_id)
);

-- 9. 최종 통합 입지 의사결정 마트
CREATE TABLE mart_site_decision (
    site_id              TEXT PRIMARY KEY,
    final_rank           INTEGER,           -- 법규 통과 후보지 내 순위 (탈락 시 NULL)
    is_top5              INTEGER NOT NULL CHECK (is_top5 IN (0, 1)),
    overall_reg_status   TEXT NOT NULL,
    demand_score         REAL NOT NULL,
    financial_score      REAL NOT NULL,
    regulatory_score     REAL NOT NULL,
    infra_score          REAL NOT NULL,
    composite_score      REAL NOT NULL,
    investment_grade     TEXT NOT NULL,     -- S(최우선) / A(추천) / B(조건부검토) / F(부적합탈락)
    key_strength         TEXT NOT NULL,
    primary_risk         TEXT NOT NULL,
    mitigation_plan      TEXT NOT NULL,
    FOREIGN KEY (site_id) REFERENCES dim_candidate_sites(site_id)
);

CREATE INDEX idx_sales_station_ym ON fact_monthly_sales(station_id, sale_ym);
CREATE INDEX idx_h3_region ON dim_h3_grid(region_sido, region_sigungu);
CREATE INDEX idx_candidate_h3 ON dim_candidate_sites(h3_index);
CREATE INDEX idx_decision_rank ON mart_site_decision(final_rank);
