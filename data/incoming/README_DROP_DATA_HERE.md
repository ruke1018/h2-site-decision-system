# 자동 수집 폴더 (`data/incoming/`)

이 폴더에 **신규 후보지 JSON/CSV** 또는 **지역별 H3 수요·교통량·공시지가 업데이트 패치 JSON**을 넣으면,
**자율 분석 에이전트(`scripts/auto_agent.mjs` / Docker / GitHub Actions)**가 자동으로 다음을 수행합니다:

1. **스키마·좌표(한국 위경도 범위) 검증** — 오류가 있는 파일은 `data/quarantine/`으로 안전 격리
2. **`data/raw/*.csv` 자동 병합(Upsert)** 및 아카이브(`data/processed/`)
3. **SQLite 데이터마트 + H3 공백 + Ridge 예측 + KGS 5대 법규 + 10년 DCF 전체 재분석**
4. **QA 회귀테스트 + `dist/`(v1)·`dist_v2/`(v2) + 변경 리포트(`outputs/latest_change_report.md`) 자동 갱신**

- 샘플 형식은 같은 폴더의 `sample_candidate_patch.json.example`을 참고하세요 (`.example` 확장자를 제거해 `.json`으로 바꾸면 즉시 자동 수집됩니다).
