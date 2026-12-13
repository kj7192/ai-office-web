# ai-office-web

AI 비서실 대시보드입니다. 정적 파일만으로 동작하고 GitHub Pages에 그대로 올릴 수 있습니다.
서버는 `ai-office-relay`(Render)가 맡고, 이 화면에는 **공개 값만** 들어갑니다.

```
index.html   화면 구조 (로그인 게이트 · 비서실 지시 · 에이전트 채팅방)
styles.css   디자인 (390px 모바일 우선, 데스크톱 760px)
config.js    공개 설정: GOOGLE_CLIENT_ID, RELAY_URL, 폴링 주기
api.js       릴레이 호출 (세션 토큰은 sessionStorage에서만 읽음)
app.js       로그인·폴링·말풍선·회의 모드·정리/되돌리기
```

## 설정

`config.js`의 두 값만 채우면 됩니다.

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "1234-xxxx.apps.googleusercontent.com",
  RELAY_URL: "https://ai-office-relay.onrender.com",
  OFFICE_POLL_MS: 25000,
  CHAT_POLL_MS: 28000
};
```

- `GOOGLE_CLIENT_ID`: Google Cloud OAuth 2.0 클라이언트 ID (웹 애플리케이션)
- `RELAY_URL`: Render에 배포한 릴레이 주소
- 공용 키(`RELAY_SHARED_KEY`)는 이 저장소에 절대 넣지 않습니다. 브라우저는 Google ID 토큰을
  `/api/auth/google`로 보내 24시간 세션 토큰을 받고, 그 토큰만 `sessionStorage`에 둡니다.

## GitHub Pages

1. 이 저장소를 Public으로 두고 Settings → Pages → Source: `Deploy from a branch` → `main` / `/ (root)`.
2. 주소는 `https://<username>.github.io/ai-office-web/`.
3. Google Cloud → OAuth 클라이언트 → **승인된 JavaScript 원본**에 `https://<username>.github.io` 추가.
4. 릴레이의 `ALLOWED_ORIGINS`에도 같은 오리진을 넣습니다.

`.nojekyll` 파일이 있어 `_`로 시작하는 파일도 그대로 배포됩니다.

## 화면

### 비서실 지시
- 대상(🧠 메타 뮤즈 / 🥒 피클 AI)을 고르고 한 번 질문합니다.
- 25초마다 피드를 확인하고, 답변이 도착하면 카드로 보여 주며 즉시 `ack`를 보냅니다.

### 에이전트 채팅방
- 28초마다 피드를 동기화합니다.
- 3인 구분: 나는 오른쪽 노랑(`#FEE500`), 피클 AI는 왼쪽 민트, 메타 뮤즈는 왼쪽 연보라.
  아바타·이름표·말풍선이 각각 분리되어 있습니다.
- `[자동 회의 n/m] 주제:` 머리말은 떼고 주제 원문만 보여 줍니다.
- 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지
  (`🤝 회의 2/4 · 피클AI에게 전달 중`)로 접습니다.
- 입력창 위 `💬 1회 질문` / `🤝 자동 회의` 토글. 회의를 켜면 `4턴` / `6턴` / `8턴` 알약이 뜨고
  (기본 4턴) 고른 값이 `meeting_turns`로 전송됩니다. 선택은 `sessionStorage`에 저장됩니다.
- 메시지마다 `회의 n/N` 배지, 상태줄에는 `다음 답변을 기다려요`가 표시됩니다.
- `🧹 정리`는 지금까지의 대화를 화면에서 접고(서버 데이터는 그대로), `↩️ 되돌리기`로 복원합니다.
  정리 시각 이후에 도착한 답변은 다시 보입니다.

## 보안

- 프론트엔드에 비밀값 없음: Google 클라이언트 ID와 공개 릴레이 URL만 `config.js`에 있습니다.
- 세션 토큰은 `sessionStorage`에만 저장 → 탭을 닫으면 사라집니다.
- API가 401을 돌려주면 즉시 로그아웃 화면으로 돌아갑니다.
- `index.html`에 `noindex, nofollow`를 두어 검색 노출을 막습니다.

## 확인한 것

- 390×844(모바일)과 1180×900(데스크톱)에서 가로 스크롤 없음
- 회의 모드 알약·힌트·placeholder 전환, 4턴/6턴 전송값
- 새로고침 후 세션(세션스토리지)과 회의 설정 유지, localStorage에는 토큰 없음
- 답변 카드 표시 시 `ack` 호출, `정리`/`되돌리기` 동작
