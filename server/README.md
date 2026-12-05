# 한칸 OpenAI 연결

한칸 Android 앱은 사용자가 지정한 HTTPS 서버를 통해 자기 OpenAI API 키를 등록합니다. 서버는 등록 중 실제 OpenAI Responses API 호출로 모델 접근을 확인합니다. 한칸은 서버에서 받은 사진 판독 전용 토큰을 기기에 저장합니다.

## 서버 만들기

아래 명령은 Cloudflare Workers를 예로 듭니다. 직접 운영하는 서버의 실행 환경에는 `server/photo-worker.mjs`의 `fetch` 핸들러를 배포할 수 있습니다. 앱은 HTTPS 원점 아래의 `POST /register`와 `POST /verify`를 사용합니다.

1. 저장소를 체크아웃하고 `server` 폴더에서 `npx wrangler login`을 실행합니다.
2. `npx wrangler deploy`를 실행하고 배포 결과에 나온 `https://….workers.dev` 주소를 확인합니다.
3. `openssl rand -hex 32`로 등록 토큰을 암호화할 값을 생성합니다. 이 값을 `npx wrangler secret put HANKAN_REGISTRATION_KEY`가 묻는 입력란에 넣습니다.
4. 갤럭시에서 **한칸 → 설정 → OpenAI 연결 설정**을 열고, 본인 서버 주소와 [본인 OpenAI 프로젝트의 API 키](https://platform.openai.com/api-keys)를 입력합니다. **등록**을 누르면 실제 연결을 확인합니다.
5. 앱에서 사진 미션을 열고 촬영합니다. OpenAI 호출은 키가 속한 API 프로젝트에 청구됩니다.

등록 서버는 키로 OpenAI 연결을 확인한 뒤 서버에서만 복호화할 수 있는 토큰을 반환합니다. 한칸 앱은 원본 키를 저장하지 않습니다. 서버는 등록 요청 또는 판독 요청에서만 키를 사용하고 키와 사진을 디스크나 데이터베이스에 저장하지 않습니다. 판독 요청에는 조건에 필요한 사진과 사진 조건만 포함하며, Responses API에 `store: false`를 보냅니다. OpenAI 서비스의 데이터 처리 조건은 해당 계정에 적용됩니다.

앱에서 **연결 해제**를 선택하면 기기의 토큰이 삭제됩니다. 해당 키의 사용을 중지하려면 OpenAI 프로젝트에서 키를 삭제합니다. 서버의 `HANKAN_REGISTRATION_KEY`를 교체하면 그 서버에서 발급받은 기기의 토큰을 다시 등록해야 합니다.

[Cloudflare Worker 비밀 값 설정](https://developers.cloudflare.com/workers/configuration/secrets/) · [OpenAI API 키 보안](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety)
