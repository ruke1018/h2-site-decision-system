/**
 * H2-Site Decision System v2 - Naver Cloud Platform Maps API v3 Configuration
 * ---------------------------------------------------------------------------
 * 1. 네이버 클라우드 플랫폼(NCP) 콘솔 > Services > Maps > Application 등록
 * 2. Web Dynamic Map 선택 후 Web 서비스 URL에 아래 주소 등록:
 *      - http://127.0.0.1:4174
 *      - http://localhost:4174
 *      (GitHub Pages / Vercel 배포 시 해당 https://... 도메인도 함께 등록)
 * 3. 발급받은 Client ID(ncpKeyId)를 아래 따옴표 안에 입력하거나,
 *    웹 화면 상단의 [네이버 지도 연결] 입력창에 직접 붙여넣으면 즉시 연동됩니다.
 *    (키를 비워 두면 자체 내장 한국 광역 벡터 GIS 지도가 무오류로 자동 표시됩니다.)
 */
window.H2_V2_CONFIG = {
  NAVER_NCP_KEY_ID: ''
};
