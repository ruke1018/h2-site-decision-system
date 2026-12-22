# H2 Site Decision Agent v3 · Harness + MCP
기존 v1/v2와 동일한 합성 자료를 바탕으로 만든 독립 증분. **설치 적합 여부 또는 투자 수익을 실제로 판정하는 서비스가 아니다.** 가상 후보지에 대한 현장 실사 우선순위 분석 PoC이다.

## 바뀐 점
v2의 고정 생성/검증 스크립트와 분리했다. v3는 세 개의 CSV 및 JSON 설정을 입력받아 각 실행에 새 UUID, UTC 시각, 입력 SHA-256을 기록한다. 외부 MCP 로그인과 독립적으로 작동한다.

```mermaid
flowchart TD
  A[CLI 또는 MCP client] --> O[Orchestrator: 실행 ID, 데이터 계약]
  O --> D[Data Agent: 파일 수집 및 출처]
  D --> S[SQL Agent: 키, 시점, 총량 검증]
  S --> M[Modeling Agent: Mean vs Ridge vs RF]
  M --> F[Domain/Finance: 증빙 상태 및 DCF]
  F --> R[Reviewer: fail-closed 검증]
  R --> H[Report: JSON · HTML · MD]
  H --> P[사람의 실제 증빙/현장 실사 승인]
  S -. 오류/누락 .-> B[Blocked: 근거와 재입력 요청]
```

Agent 명칭은 재현 가능한 역할별 함수이며 자율 LLM 간 대화의 실행 기록으로 꾸미지 않는다. MCP 서버는 실제 stdio 프로토콜로 도구 호출을 받는다. 외부 LLM과 연결하려면 MCP 지원 클라이언트에 서버를 등록한다. 자동 호출은 클라이언트/권한이 갖춰진 경우에만 가능하다.

## 작업 규칙
| 단계 | 입력 | 처리 및 종료 조건 |
|---|---|---|
| 데이터 | 판매량, 독립 특징, 후보지, 설정 | SHA256, 후보 식별자, 각 관측 특징의 시점 |
| SQL | station_id × period | PK 중복 금지, 1:1 join, 충전량 총량 보존; 불일치 시 BLOCKED |
| 모델 | 기간·시설이 분리된 데이터 | 학습/검증/테스트 각각 독립 시설·시간; Mean/Ridge/RF 비교; 검증 최저 WMAPE 선택 후 최종 테스트 1회. 최종 기준선 미개선시 HOLD |
| 도메인 | 사람 입력 증빙 4종 | PASS/FAIL/UNKNOWN; FAIL 제외, UNKNOWN 보류; 증빙 참조 없으면 PASS를 UNKNOWN 처리 |
| 사업성 | 가격/원가/순투자/고정비/일수/할인율 | 단순 DCF; NPV 양수는 실사 검토 조건이지 투자 승인이 아님 |
| 보고 | 결과+실행 증적 | HTML, MD, JSON, SQLite; 실패 시 빈 후보 목록과 오류 기록 |

실제 KGS 기준을 자동 판정하지 않는다. PASS는 사용자가 입력한 증빙 검토 상태일 뿐이며, 원문 진위·최신 법령·도면 확인은 담당자 업무다. 수요 특징은 가용 시점 메타데이터를 검증하지만 실제 시점 확인은 공급자의 책임이다. 반복 실행은 새 출력 디렉터리를 사용한다. 차단 실행도 보고서를 저장하므로 원인 수정 후 새 실행으로 재시도한다.

## 재현 (Windows/macOS/Linux)
```sh
python -m pip install -r v3/requirements.txt
python -m unittest discover -s v3/tests -v
python v3/harness.py --sales v3/fixtures/sales.csv --features v3/fixtures/features.csv --candidates v3/fixtures/candidates_a.csv --config v3/fixtures/config.json --output v3/runs/a
python v3/harness.py --sales v3/fixtures/sales.csv --features v3/fixtures/features.csv --candidates v3/fixtures/candidates_b.csv --config v3/fixtures/config.json --output v3/runs/b
```
v3/runs/a/report.html 및 v3/runs/b/report.html을 브라우저에서 연다. 출력 디렉터리는 새 경로만 허용한다.

## 입력 계약
- sales.csv: station_id, period YYYY-MM, dispensed_kg(월 kg), operating_days(월 일수).
- features.csv: station_id, period, feature_as_of YYYY-MM-DD, passenger_count, commercial_count, traffic(AADT), industrial_index, capacity_kg_day, commercial(0/1), pipeline(0/1). feature_as_of는 기간 시작 전.
- candidates.csv: site_id, site_name, feature_as_of, 동일 7개 특징, net_capex_krw, price_krw_kg, variable_cost_krw_kg, fixed_cost_krw_year, operating_days_year, land_use/site_access/safety_evidence/permit_evidence (PASS/FAIL/UNKNOWN), evidence_ref.
- config: source_kind (synthetic/observed), source_description, prediction_date, train_end, validation_end, discount_rate, horizon_years, connector_status/connector_note. 관측 출처이면 수집일·버전·라이선스 등을 기록한다.
- 표준화는 각 학습 집합으로만 적합. 신설 후보지는 자기 과거 실적이 없으므로 lag 판매량을 쓰지 않는다. Mean은 단순 기준선, Ridge는 다중 선형 관계의 과적합 완화, RF는 비선형 후보. WMAPE는 전체 절대오차/실제량 합. 예측은 용량 범위 제한.
- 모델 입력 특징이 v2의 정적 격자 형식에서 만들어졌고 과거 가용성을 가정했으므로 성능은 합성 검증치. 실제 자료로 교체하려면 관측 시점/공간 정합성/공간 블록 검증 추가.
- DCF는 연간 일정 수요 및 비용 가정; 세금·부채·성장·잔존가치 제외.
- BigValue: 외부 주거 데이터 MCP 재인증 대기. 주거 단지/가구 수는 충전 수요 그 자체가 아니므로 현재 모델 입력에 포함하지 않음. 연결되면 시간·공간 단위와 이용권한을 확인하고 학습/후보 양쪽에서 동일 공간 특징으로 검증 후 추가한다. API 키와 실데이터는 공개 저장소에 넣지 않는다.

## MCP 연결 (실제 로컬 서버)
MCP 지원 클라이언트의 stdio 서버 설정 예 (경로는 로컬 환경에 맞게 변경):
```json
{
  "mcpServers": {
    "h2-site-analysis": {
      "command": "python",
      "args": ["/absolute/path/h2-site-decision-system/v3/mcp_server.py"],
      "env": {
        "H2_INPUT_ROOT": "/absolute/path/h2-site-decision-system/v3/fixtures",
        "H2_OUTPUT_ROOT": "/absolute/path/private-h2-runs"
      }
    }
  }
}
```
도구: list_inputs → analyze_sites(sales_file, features_file, candidates_file, config_file) → get_run_report(run_key).
서버는 지정 폴더 안 파일과 결과만 접근한다. 외부 MCP 서버 자체의 로그인이나 API 접근을 대신하지 않는다. 비공개 실데이터는 별도 폴더/환경 변수로 설정한다.

## 새 입력 B 검증
A와 B는 판매량·특징 데이터 동일, 후보 증빙/비용 변경:
- CAND-01: 안전 증빙 PASS → UNKNOWN, 실사 검토 → 보류.
- CAND-02: 초기투자비 20억 → 150억, NPV 음수 → 보류.
- CAND-03: 안전 증빙 UNKNOWN → PASS, 양의 NPV 및 모델 검증 충족 시 실사 검토.
- CAND-05: 접근 증빙 FAIL 유지 → 제외.
별도로 중복 관측, 미래 특징, 누락 join을 넣으면 차단되어 추천이 생성되지 않는다.
PR CI는 기존 v1/v2 테스트와 신규 v3 테스트를 돌리며 배포하지 않는다. 운영 배포는 아직 하지 않는다.
