@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ====================================================================
echo  수소충전소 입지 자율 분석 에이전트 (로컬 상시 감시 모드)
echo  감시 대상: data\incoming\ (신규 JSON/CSV) 및 data\raw\ (지도·데이터)
echo  변경 감지 시 자동 검증 -> SQLite/ML/법규/DCF 재분석 -> v1/v2 갱신
echo  (이 창을 닫으면 감시 에이전트가 종료됩니다)
echo ====================================================================
node scripts\auto_agent.mjs --watch
pause
