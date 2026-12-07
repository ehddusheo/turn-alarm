# 첫컷 사진 판독 서버

## Supabase 배포

공개 웹은 `provider.json`에 등록된 Supabase Edge Function을 호출합니다. 기능 배포 디렉터리 `supabase/functions/hankan-photo/`에 `server/supabase/edge.ts`를 `index.ts`로 복사하고, `photo-worker.mjs`와 `beta-usage.mjs`를 같은 디렉터리에 넣습니다. `server/supabase/ledger.sql`을 첫컷 프로젝트 DB에 적용하고, 서버의 기존 비밀값을 Edge Function Secrets에 등록합니다. `supabase functions deploy hankan-photo --no-verify-jwt --use-api`로 배포하면 서버가 기존 초대 토큰을 검증하고, 사용량은 Postgres에 저장합니다.

## 운영자 결제형 베타

갤럭시 앱이나 첫컷 웹의 **설정 → 초대 코드 입력**에서 발급받은 코드를 한 번 입력합니다. 앱에 OpenAI API 키 입력 화면은 없습니다. 웹에서는 앱 설치 없이 사진 미션을 사용할 수 있습니다. 정시 시스템 알림은 Android 앱에서 사용할 수 있습니다.

운영자 키는 Cloudflare Workers의 `OPENAI_API_KEY` 비밀 값으로 담습니다. `HANKAN_BETA_INVITES`에는 초대 코드 SHA-256을 키로, 내부 이용자 ID, 만료 시각, 일·월 판독 한도를 값으로 담습니다. Durable Object에서 사용 횟수와 월 공용 한도를 호출 전에 원자적으로 확인합니다. API의 결제 또는 일시적인 연결 문제가 있으면 화면에 기기 내 확인을 표시하고 로컬 판독을 시도합니다.

운영 비용은 `POST /beta/admin/usage`에서 비밀 관리 토큰 `HANKAN_ADMIN_TOKEN`을 Bearer 인증으로 제공하면 월별 모델과 예상 비용을 확인할 수 있습니다. 이용 앱에는 관리 토큰과 운영자 키가 들어가지 않습니다.

운영자 개인 연결의 토큰 SHA-256을 `HANKAN_OWNER_TOKEN_HASH`에 등록하면 그 연결의 판독에 일간, 월간, 공용 횟수 한도가 적용되지 않습니다. 판독에 사용한 모델과 비용은 기존 집계에 포함됩니다.

현재 베타는 초대 코드로 이용 권한을 발급합니다. Google Play 구독은 제품과 개발자 계정에 결제 권한을 연결한 뒤 적용합니다.

출시용 유료 구독의 제안은 월 3,900원에 계정당 AI 사진 판독 1,000회입니다. 재촬영한 사진도 AI에 제출하면 1회로 계산합니다.

하루 50회째 판독을 마치면 앱에서 오늘과 이번 달에 남은 횟수를 한 번 안내합니다. 하루 최대 100회까지 판독할 수 있고, 101회째 요청은 다음 날 한국시간 자정까지 제한합니다. 월 제공량을 모두 쓰면 다음 달 한국시간 1일 자정부터 다시 판독할 수 있습니다.

## 이전 Android 앱 연결

첫컷 Android 앱은 기본 HTTPS 판독 서버 또는 사용자가 지정한 서버를 통해 OpenAI API 키를 등록합니다. 서버는 등록 중 실제 OpenAI Responses API 호출로 모델 접근을 확인합니다. 첫컷은 서버에서 받은 사진 판독 전용 토큰을 기기에 저장합니다.

## 갤럭시에서 연결하기

앱의 **설정 → OpenAI 연결 설정**에서 [본인 OpenAI API 키](https://platform.openai.com/api-keys)만 등록합니다. 첫컷의 기본 판독 서버 정보는 `provider.json`에서 읽습니다. API 키 등록에는 짧은 OpenAI 연결 확인 요청이 포함됩니다.

사진은 GPT-6.1 Terra에 고해상도 입력으로 보내며 추론 수준은 `low`로 설정합니다. **설정 → 모델별 비용**에는 OpenAI가 반환한 모델, 요청 수, 입력·출력 토큰, 월별 USD 예상 비용이 기록됩니다. GPT-6.1 Terra의 표준 단가는 입력 100만 토큰당 $1.00, 캐시 입력 $0.05, 30분 캐시 쓰기 $1.25, 출력 $5.00입니다. 판정에서 거절되어도 토큰 사용량을 받으면 기록합니다. 서비스 등급이 다르거나 사용량 정보가 없을 때는 금액 계산이 불가능할 수 있습니다. [모델 단가](https://developers.openai.com/api/docs/models/gpt-6.1-terra) · [OpenAI 사용량](https://platform.openai.com/usage)

## 자체 서버 연결

아래 명령은 Cloudflare Workers를 예로 듭니다. 직접 운영하는 서버의 실행 환경에는 `server/photo-worker.mjs`의 `fetch` 핸들러를 배포할 수 있습니다. 앱은 HTTPS 원점 아래의 `POST /register`와 `POST /verify`를 사용합니다. `GET /health`로 등록 서버의 시작 상태를 확인합니다.

1. 저장소를 체크아웃하고 `server` 폴더에서 `npx wrangler login`을 실행합니다.
2. `npx wrangler deploy`를 실행하고 배포 결과에 나온 `https://….workers.dev` 주소를 확인합니다.
3. `openssl rand -hex 32`로 등록 토큰을 암호화할 값을 생성합니다. 이 값을 `npx wrangler secret put HANKAN_REGISTRATION_KEY`가 묻는 입력란에 넣습니다.
4. 갤럭시에서 **첫컷 → 설정 → OpenAI 연결 설정 → 내 서버 사용**을 열고, 본인 서버 주소와 [본인 OpenAI 프로젝트의 API 키](https://platform.openai.com/api-keys)를 입력합니다. **등록**을 누르면 실제 연결을 확인합니다.
5. 앱에서 사진 미션을 열고 촬영합니다. OpenAI 호출은 키가 속한 API 프로젝트에 청구됩니다.

등록 서버는 키로 OpenAI 연결을 확인한 뒤 서버에서만 복호화할 수 있는 토큰을 반환합니다. 첫컷 앱은 원본 키를 저장하지 않습니다. 서버는 등록 요청 또는 판독 요청에서만 키를 사용하고 키와 사진을 디스크나 데이터베이스에 저장하지 않습니다. 판독 요청에는 조건에 필요한 사진과 사진 조건만 포함하며, Responses API에 `store: false`를 보냅니다. OpenAI 서비스의 데이터 처리 조건은 해당 계정에 적용됩니다.

앱에서 **연결 해제**를 선택하면 기기의 토큰이 삭제됩니다. 해당 키의 사용을 중지하려면 OpenAI 프로젝트에서 키를 삭제합니다. 서버의 `HANKAN_REGISTRATION_KEY`를 교체하면 그 서버에서 발급받은 기기의 토큰을 다시 등록해야 합니다.

[Cloudflare Worker 비밀 값 설정](https://developers.cloudflare.com/workers/configuration/secrets/) · [OpenAI API 키 보안](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety)

## 웹앱 예약 알림

웹앱은 **설정 → 예약 알림 → 화면 밖 알림 켜기**에서 Chrome 알림 권한을 요청합니다. 앱을 닫은 상태에서는 서비스 워커가 Web Push를 받아 알림을 표시합니다. 테스트 알림은 설정에서 보낼 수 있습니다. 일정 이름과 사진은 기기에 두고, 예약 서버에는 알림 구독과 일정 ID, 시작 시각을 등록합니다.

기존 첫컷 Supabase 프로젝트에 `server/supabase/push.sql`을 적용합니다. `push.ts`를 별도 Edge Function인 `firstcut-push`의 `index.ts`로 배포합니다. Web Push의 공개 키와 비밀 키를 `FIRSTCUT_PUSH_PUBLIC`과 `FIRSTCUT_PUSH_PRIVATE`에 등록합니다. `FIRSTCUT_PUSH_DISPATCH`에 임의의 32바이트 비밀값을 16진수로 등록하고, Supabase Vault에도 같은 값을 `firstcut_push_dispatch`로 등록합니다. 이후 `push-jobs.sql`을 실행합니다. 예약이 도래한 시점에만 Edge Function이 호출되며, Cron이 15초 간격으로 대기 일정을 확인합니다.
