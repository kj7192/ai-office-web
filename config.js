/**
 * 공개 설정만 이 파일에 둡니다.
 * 공용 키(RELAY_SHARED_KEY) 같은 비밀값은 절대 여기에 넣지 마세요.
 *
 * GOOGLE_CLIENT_ID : Google Cloud > 사용자 인증 정보 > OAuth 2.0 클라이언트 ID
 *                    (애플리케이션 유형: 웹 애플리케이션)
 * RELAY_URL        : Render에 배포한 릴레이 주소 (끝의 / 는 빼고)
 */
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "1014720905242-62gaip6bj8ierir8doa48o0f3lfj2gd0.apps.googleusercontent.com",
  RELAY_URL: "https://ai-office-relay-utna.onrender.com",
  OFFICE_POLL_MS: 25000,
  CHAT_POLL_MS: 28000
};
