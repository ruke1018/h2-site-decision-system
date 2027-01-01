# 데이터베이스 관계 모델 및 데이터 계보

## 설계 원칙
- 원천 엔터티와 측정값을 분리한다.
- 충전소·후보지·H3 격자를 차원으로, 월별 판매를 팩트로 관리한다.
- 분석 결과는 도메인별 마트에 저장하고 site_id 또는 h3_index로 원천 차원과 연결한다.
- 기존 data/h2_decision.db는 보존한다. Python 재구축 결과는 data/processed/h2_decision_python.db에 생성한다.
- 저장소의 CSV는 실측 운영 데이터가 아닌 Seed=2026 기반 합성·벤치마크 데이터다.

## ERD

~~~mermaid
erDiagram
    DIM_H3_GRID ||--o{ DIM_EXISTING_STATIONS : h3_index
    DIM_H3_GRID ||--o{ DIM_CANDIDATE_SITES : h3_index
    DIM_EXISTING_STATIONS ||--o{ FACT_MONTHLY_SALES : station_id
    DIM_H3_GRID ||--|| MART_H3_DEMAND_GAP : h3_index
    DIM_CANDIDATE_SITES ||--o| MART_CANDIDATE_FORECASTS : site_id
    DIM_CANDIDATE_SITES ||--o| MART_REGULATORY_AUDIT : site_id
    DIM_CANDIDATE_SITES ||--o| MART_FINANCIAL_FEASIBILITY : site_id
    DIM_CANDIDATE_SITES ||--o| MART_SITE_DECISION : site_id

    DIM_H3_GRID {
        TEXT h3_index PK
        TEXT region_sido
        TEXT region_sigungu
        REAL center_lat
        REAL center_lng
    }
    DIM_EXISTING_STATIONS {
        TEXT station_id PK
        TEXT h3_index FK
        TEXT station_name
        REAL daily_capacity_kg
    }
    FACT_MONTHLY_SALES {
        TEXT sale_ym PK
        TEXT station_id PK,FK
        REAL dispensed_kg
        INTEGER revenue_krw
    }
    DIM_CANDIDATE_SITES {
        TEXT site_id PK
        TEXT h3_index FK
        TEXT zoning_type
        REAL lat
        REAL lng
    }
    MART_H3_DEMAND_GAP {
        TEXT h3_index PK,FK
        REAL demand_potential_kg
        REAL unmet_demand_kg
        REAL gap_score
    }
    MART_CANDIDATE_FORECASTS {
        TEXT site_id PK,FK
        REAL pred_daily_kg_base
        INTEGER pred_annual_rev_krw
    }
    MART_REGULATORY_AUDIT {
        TEXT site_id PK,FK
        TEXT overall_reg_status
        INTEGER remediation_capex_krw
    }
    MART_FINANCIAL_FEASIBILITY {
        TEXT site_id PK,FK
        INTEGER capex_total_gross_krw
        INTEGER npv_sub50_krw
        REAL irr_sub50_pct
    }
    MART_SITE_DECISION {
        TEXT site_id PK,FK
        INTEGER final_rank
        REAL composite_score
        TEXT investment_grade
    }
~~~

## 관계 해석
| 관계 | 카디널리티 | 분석상 의미 |
|---|---|---|
| H3 격자 → 기존 충전소 | 1:N | 하나의 공간 셀에 여러 충전소가 위치할 수 있음 |
| H3 격자 → 신규 후보지 | 1:N | 동일 생활·산업권 내 후보지 비교 |
| 기존 충전소 → 월별 판매 | 1:N | 충전소별 시계열 실적과 가동률 분석 |
| H3 격자 → 수요공백 마트 | 1:1 | 격자 단위 잠재수요·공급커버리지·미충족 수요 |
| 후보지 → 예측/규제/재무/의사결정 마트 | 각 1:0..1 | 동일 후보지를 수요·규제·경제성 축으로 평가 |

## 데이터 계보

~~~mermaid
flowchart TD
    A["data/raw CSV<br/>H3 / stations / candidates / monthly sales"] --> B["Python ingestion<br/>CSV schema + null handling"]
    B --> C["SQLite relational model<br/>01_schema.sql"]
    D["data/mart CSV<br/>gap / forecast / audit / finance / decision"] --> B
    C --> E["SQL analytical views<br/>02_build_datamart.sql"]
    E --> F["QA<br/>row counts + FK + integrity + Top 5"]
    F --> G["Python-built SQLite mart<br/>data/processed/"]
    G --> H["Dashboard / decision memo"]
~~~

## 테이블별 역할
| 계층 | 테이블 | Grain | 주요 키 |
|---|---|---|---|
| Dimension | dim_h3_grid | H3 셀 1개 | h3_index |
| Dimension | dim_existing_stations | 운영 충전소 1개 | station_id |
| Fact | fact_monthly_sales | 충전소 × 월 1건 | (sale_ym, station_id) |
| Dimension | dim_candidate_sites | 신규 후보 필지 1개 | site_id |
| Mart | mart_h3_demand_gap | H3 셀 1개 | h3_index |
| Mart | mart_candidate_forecasts | 후보지 1개 | site_id |
| Mart | mart_regulatory_audit | 후보지 1개 | site_id |
| Mart | mart_financial_feasibility | 후보지 1개 | site_id |
| Mart | mart_site_decision | 후보지 1개 | site_id |

## Python 실행 및 검증
~~~bash
python python/run_pipeline.py
~~~

성공 조건:
- 원천 4개 CSV와 마트 5개 CSV를 FK 순서에 맞게 적재
- 기대 행 수(168개 H3, 24개 충전소, 576건 월별 판매, 30개 후보지) 검증
- PRAGMA foreign_key_check 위반 0건
- SQLite integrity_check=ok
- vw_executive_top5에서 순위 1~5의 5개 행 확인

재구축 DB는 별도 경로에 생성하며 기존 DB나 Java/Node 웹 구현을 수정하지 않는다.

## 현재 Python 이관 범위와 다음 단계
현재 Python 빌더는 원천 CSV 4종과 이미 산출된 분석 마트 CSV 5종을 관계형 스키마로 적재하고, SQL 분석 뷰 및 DB 무결성을 재생성·검증한다. H3 수요공백 및 규제 규칙의 Python 구현은 기존 src/run_all.py에 존재하지만, 새 DB 빌더가 이 함수들을 호출해 마트 값을 재계산하지는 않는다. Ridge 학습/예측, 10년 DCF, 종합 점수의 완전한 Python 재계산은 아직 기존 Node.js 파이프라인에 남아 있다. 다음 이관 단계에서는 각 도메인 계산을 Python 모듈로 옮긴 뒤 기존 CSV/DB 결과와 허용 오차 기반 회귀 비교를 수행해야 한다.
