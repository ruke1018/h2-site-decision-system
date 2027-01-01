# 수요·수익성·안전·인허가를 결합한 수소충전소 최적 입지 의사결정 시스템

> **"에너지 인프라 현장을 이해하고, 공간·금융 데이터로 투자 가능한 입지를 제안할 수 있는 분석가"**를 증명하는 End-to-End 데이터·공간·금융 포트폴리오 프로젝트입니다.

- **GitHub Repository**: https://github.com/ruke1018/h2-site-decision-system
- **Live Web App (v2 · Naver Maps + 벡터 GIS 듀얼 엔진)**: https://ruke1018.github.io/h2-site-decision-system/
- **Live Web App (v1 · 자체 내장 벡터 GIS)**: https://ruke1018.github.io/h2-site-decision-system/v1/

[![Build Pipeline](https://img.shields.io/badge/Pipeline-SQLite%20%2B%20H3%20%2B%20Ridge%20ML%20%2B%2010Y%20DCF-0284c7)]()
[![Dual GIS](https://img.shields.io/badge/GIS-Built--in%20Vector%20%2B%20Naver%20Maps%20v3-03c75a)]()
[![Deploy Ready](https://img.shields.io/badge/Deploy-GitHub%20Pages%20%7C%20Vercel-10b981)]()
[![Data Transparency](https://img.shields.io/badge/Data-Benchmark%20Synthetic%20(Seed%3D2026)-f59e0b)]()

---

## 1. 프로젝트 개요 및 정직한 역량 포지셔닝

수소충전소 구축 사업은 개소당 **30~64억 원**이 투입되는 인프라 투자이지만, 현장에서는 **수요 중심 검토(인허가 반려)**와 **규제 중심 검토(운영 적자)**가 단절되어 사업 좌초가 반복됩니다. 본 시스템은 **수도권 남부–충청권 광역 회랑(12개 시군구)**을 대상으로 **수요(H3·ML) × 안전·인허가(KGS 5대 법규) × 수익성(10년 DCF)**을 단일 파이프라인으로 통합하여 **투자 가능한 후보지 Top 5**를 도출합니다.

### 기존 현장 경험(약 630건 기술검토) vs 본 프로젝트의 정직한 분리
- **약 630건의 기술검토 이력**: 데이터 모델링 성과로 과장하지 않고, **법규·도로·안전 규칙 엔진(`R1~R5`), 조건부 보완 공사비(방호벽·가감속차로) 산정, 25항목 현장검토 체크리스트**의 도메인 판단 근거로 활용했습니다.
- **SQL · Python · 공간모델링 · 금융분석 · 배포 역량**: 본 저장소의 실행 가능한 코드, SQLite 데이터마트, 교차검증 예측모델, 10년 DCF 시뮬레이터, v1/v2 인터랙티브 GIS 웹 앱, 자동 검증 CI/CD 파이프라인으로 독립 증명했습니다.

---

## 2. 핵심 분석 결과 요약 (Seed = 2026 · WACC 7.5% · 보조금 50% 기본)

- **공간 데이터마트**: H3 Resolution-7 `168개` 격자 (`Tier 1 핵심공백 31개`), 기존 `24개소 × 24개월 = 576건` 판매 실적, 신규 후보지 `30개소`
- **충전량 예측 (5-Fold GroupKFold Ridge)**: `CV R² = 0.876`, `RMSE = 76.1 kg/일`, `MAPE = 12.7%`
- **KGS 5대 법규 필터**: `PASS 10개(33.3%)` · `CONDITIONAL 9개(30.0%, 평균 보완비 +4.08억)` · `FAIL 11개(36.7%, 사전 차단)`
- **Top 5 포트폴리오 성과 (보조금 50%)**: 평균 일충전량 `750.9 kg/일`, 합산 연매출 `136.7억`, 합산 NPV **`+59.2억`**, 평균 IRR **`13.6%`**, 평균 회수기간 **`6.2년`**
- **보조금 시사점**: 무보조(`0%`) 시 전 후보지 IRR `2.8~6.1%`로 WACC(7.5%) 미달 → **상용 공모 보조금(50~70%) + 배관연계/지자체 공유지 확보**가 투자 성립의 필수 조건

| 순위 | 후보지명 | 권역 | 공급/소유 | 법규 | 일 예측(kg) | 순투자(50%) | NPV(50%) | IRR(50%) | IRR(70%) | 종합점수 |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| **1** | **평택 고덕 물류복합 거점** | 경기 평택 | 배관 / 산단지원 | PASS | 733.8 | 38.32억 | **+14.41억** | **13.5%** | 19.7% | **73.1** |
| **2** | **천안 성환 북부물류 회랑** | 충남 천안 | 배관 / 산단지원 | PASS | 723.7 | 33.47억 | **+17.79억** | **16.1%** | 24.2% | **72.8** |
| **3** | **음성 대소 중부물류 거점** | 충북 음성 | 튜브 / 공유지 | PASS | 730.8 | 25.39억 | **+10.25억** | **14.3%** | **25.1%** | **69.9** |
| **4** | **안성 원곡 물류허브IC 부지** | 경기 안성 | 튜브 / 장기임차 | COND (+3.0억) | **806.7** | 29.51억 | **+9.37억** | **12.9%** | 21.2% | **64.5** |
| **5** | **청주 오창 테크노폴리스IC 거점** | 충북 청주 | 튜브 / 산단지원 | PASS | 759.6 | 32.19억 | **+7.40억** | **11.3%** | 18.0% | **64.2** |

---

## 3. 9대 핵심 산출물 및 저장소 구조

```text
h2-site-decision-system/
├── docs/
│   ├── 01_프로젝트_기획서.md                      # 주제 선정·경계선·아키텍처·KPI 기획서
│   ├── 02_배포_아키텍처_및_운영가이드.md          # CI/CD·GitHub Pages·Vercel·실데이터 전환 가이드
│   ├── 03_후보지_Top5_추천근거_및_위험요인.md     # [산출물 7] Top 5 투자메모 & 리스크 완화 전략
│   └── 04_v2_네이버지도_연동가이드.md             # v2 네이버 지도 API v3·지적편집도·안전반경 가이드
├── sql/
│   ├── 01_schema.sql                              # [산출물 1] Star/Mart 테이블 DDL
│   ├── 02_build_datamart.sql                      # [산출물 1] CTE·Window Function 기반 4개 분석 뷰
│   └── 03_analysis_queries.sql                    # [산출물 1] 5대 핵심 비즈니스 SQL 질의
├── data/
│   ├── h2_decision.db                             # [산출물 1] 검증 완료 SQLite 데이터마트
│   ├── raw/*.csv                                  # 원천 4개 테이블 CSV
│   └── mart/*.csv                                 # [산출물 2~5] H3·예측·법규·재무·의사결정 마트 CSV
├── src/
│   ├── run_all.py                                 # Python 검증 러너 (SQLite·H3·KGS 법규)
│   └── financial_model.py                         # Python 10년 DCF·NPV·IRR 모듈
├── scripts/
│   ├── run_pipeline.mjs                           # 통합 결정론적 파이프라인 (Seed=2026)
│   ├── verify_outputs.mjs                         # 자동 QA·정합성·회귀테스트 + v1 dist/ 패키저
│   ├── build_v2.mjs                               # v2 네이버 지도 듀얼엔진 dist_v2/ 패키저
│   ├── build_pptx.mjs                             # [산출물 8] 네이티브 차트·표 PPTX 자동 생성기
│   ├── serve.mjs / serve_v2.mjs                   # 로컬 프리뷰 서버 (4173 / 4174)
├── web/                                           # [산출물 6 · v1] 100% 자체 내장 벡터 GIS 웹앱
├── web_v2/                                        # [산출물 6 · v2] 네이버 지도 API v3 + 지적도·30m/300m 안전원 + 벡터 폴백
├── deliverables/
│   ├── 경영진_10분_발표자료.pptx                  # [산출물 8] 11슬라이드 경영진용 발표자료 (편집 가능)
│   ├── 경영진_10분_발표_대본.md                   # [산출물 8] 10분 발표 대본 및 Q&A 5선
│   ├── 실제_현장검토_체크리스트.md                # [산출물 9] 5단계 25항목 현장검토·Go/No-Go 프로토콜
│   └── 실제_현장검토_체크리스트.csv               # [산출물 9] 현장 점검표 CSV
├── .github/workflows/deploy.yml                   # GitHub Actions 자동 빌드·검증·Pages 배포 (v1+v2)
└── vercel.json                                    # Vercel 원클릭 정적 배포 설정
```

---

## 4. 자율 분석 에이전트 · Docker · CI/CD 자동 실행

지도 자료(`data/raw/*.csv`, `data/incoming/*.json`)나 외부 공공 API 피드가 변경되면 **자동 감지 → 스키마 검증(오류 파일 `data/quarantine/` 격리) → SQLite·H3·ML·KGS·DCF 재분석 → 변경 리포트(`outputs/latest_change_report.md`) → `v1`/`v2` 자동 재배포**가 수행됩니다. (상세: `docs/05_자동화_에이전트_도커_운영가이드.md`)

```bash
# 1) Docker Compose 상시 감시 에이전트 + v1/v2 웹 서버 일괄 실행
docker compose up -d --build

# 2) 로컬 무도커(Zero-Docker) 실행
node scripts/auto_agent.mjs --once       # 1회 변경감지 및 재분석
node scripts/auto_agent.mjs --watch      # 로컬 상시 감시 데몬
node scripts/serve.mjs                   # v1: http://127.0.0.1:4173
node scripts/serve_v2.mjs                # v2: http://127.0.0.1:4174 (네이버 지도 API v3 연동)
```
- **GitHub Actions 24/7 클라우드 자동화**: `data/raw/**`·`data/incoming/**` 푸시 시 즉시, 그리고 매주 월요일 06:00 KST(`cron`) 자동 재분석·변경 요약(Job Summary)·GitHub Pages 재배포 수행
- **Windows 원클릭 런처**: `실행하기_자동분석_에이전트.bat` · `실행하기_로컬서버.bat` (v1) · `실행하기_v2_네이버지도.bat` (v2)
- **Python 환경 검증**: `python src/run_all.py`

---

## 5. 데이터 투명성 및 가정 고지
- 본 프로젝트의 데이터는 국내 공공데이터(H2NBIZ·국토부·VWorld·KGS 기준) 스키마와 공표 벤치마크를 반영한 **시드(`2026`) 기반 합성 데이터**입니다.
- 도로 이동거리는 `Haversine 직선거리 × 1.28` 추정치를 사용했으며, 실무 투입 시 `data/raw/*.csv`를 실제 공공데이터와 Kakao/TMAP 내비 API로 1:1 교체할 수 있습니다.


---

## 10. 데이터베이스 관계망과 Python 데이터 파이프라인

기존 구현과 원본 산출물은 유지하고, Python 데이터 엔지니어링 계층을 독립 실행 가능한 형태로 추가했습니다. 데이터 모델의 상세 ERD와 데이터 계보는 [docs/06_데이터베이스_ERD_및_데이터계보.md](docs/06_데이터베이스_ERD_및_데이터계보.md)를 참고하세요.

### 데이터 관계 한눈에 보기

~~~mermaid
erDiagram
    DIM_H3_GRID ||--o{ DIM_EXISTING_STATIONS : contains
    DIM_H3_GRID ||--o{ DIM_CANDIDATE_SITES : locates
    DIM_EXISTING_STATIONS ||--o{ FACT_MONTHLY_SALES : records
    DIM_H3_GRID ||--|| MART_H3_DEMAND_GAP : scores
    DIM_CANDIDATE_SITES ||--o| MART_CANDIDATE_FORECASTS : predicts
    DIM_CANDIDATE_SITES ||--o| MART_REGULATORY_AUDIT : audits
    DIM_CANDIDATE_SITES ||--o| MART_FINANCIAL_FEASIBILITY : evaluates
    DIM_CANDIDATE_SITES ||--o| MART_SITE_DECISION : ranks
~~~

### 데이터 모델
- **Dimension**: dim_h3_grid, dim_existing_stations, dim_candidate_sites
- **Fact**: fact_monthly_sales — 충전소 × 월 단위 실적
- **Analytics Mart**: H3 수요공백, 충전량 예측, 규제 감사, 재무 타당성, 최종 의사결정
- **Primary / Foreign Key**: h3_index, station_id, site_id, (sale_ym, station_id)를 통해 데이터의 연결 구조와 분석 단위를 명시합니다.

### Python으로 전체 데이터마트 재구축
기존 data/h2_decision.db는 그대로 보존합니다. 새 Python 파이프라인은 원천 CSV 4종과 분석 마트 CSV 5종을 FK 순서에 맞춰 적재하고 분석 뷰를 생성합니다.

~~~bash
python python/run_pipeline.py
~~~

기본 출력: data/processed/h2_decision_python.db

검증 항목:
1. 원천·마트별 행 수
2. SQLite Foreign Key 제약조건 위반
3. SQLite integrity_check
4. vw_executive_top5의 1~5위 후보지 출력

이 파이프라인은 저장소에 포함된 CSV 데이터셋을 재현하는 로컬 빌더입니다. 원천 CSV가 바뀌면 같은 스키마로 재실행할 수 있으며, 외부 실데이터 API를 자동 수집한다고 주장하지 않습니다. 현재 데이터는 Seed=2026 합성·벤치마크 데이터입니다.

### 포트폴리오 관점의 핵심
이 프로젝트의 핵심은 지도에 후보지를 표시하는 데 그치지 않습니다. **공간 셀(H3)–운영 충전소–월별 판매 실적–신규 후보지–규제 적합성–투자 타당성–최종 순위**를 관계형 데이터 모델로 연결하고, 각 분석 결과가 어떤 원천 데이터와 키를 통해 생성되는지 추적할 수 있도록 설계한 것입니다.


> **구현 범위 고지:** 현재 Python 빌더는 원천 CSV와 기존 분석 마트 CSV를 관계형 SQLite로 재구축하고 무결성을 검증합니다. Ridge 학습·교차검증, 예측값 생성, 10년 DCF, 최종 가중치 산정의 원천 계산은 아직 기존 Node.js 파이프라인이 담당합니다. 분석 로직까지 Python으로 완전 이관하는 작업은 다음 단계이며, 현재 단계에서 이를 Python이 전부 재계산한다고 표현하지 않습니다.
