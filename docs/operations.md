# 운영 가이드

실행 가능한 설정의 원본은 다음 파일이다.

- 명령과 패키지: `package.json`
- 환경변수 예시: `.env.example`
- 컨테이너 구성: `docker-compose.yml`, `Dockerfile`
- CI: `.github/workflows/ci-deploy.yml`
- 배포와 백업: `scripts/deploy.sh`, `scripts/backup-sqlite.sh`

## 로컬 개발

Node.js 20과 `pnpm`이 필요하다. 기본 AI 공급자를 사용할 경우 Ollama도
실행되어 있어야 한다.

```bash
pnpm install
cp .env.example .env
mkdir -p app_data
pnpm db:push
pnpm dev
```

기본 설정에서는 Ollama에 `.env`의 `AI_MODEL`과 같은 모델 태그가 설치되어
있어야 한다.

```bash
ollama list
```

## DB 연결 설정

배포 업체와 관계없이 같은 Node 애플리케이션과 Drizzle/libSQL 드라이버를 사용한다.
환경변수는 `src/env.ts`에서만 읽고 검증하며, DB·인증·AI는 서로의 설정을 요구하지 않는다.

| 설정 | 의미와 기본값 |
| --- | --- |
| `DATABASE_URL` | 로컬 `file:`/`:memory:` 또는 원격 libSQL 연결. 미설정 시 `file:./sqlite.db` |
| `DATABASE_AUTH_TOKEN` | 원격 연결의 인증 토큰. 기존 `TURSO_AUTH_TOKEN`은 호환 입력이며 공통 이름이 우선 |
| `DATABASE_REQUIRE_REMOTE` | 영속 디스크가 없는 호스트에서 `true`. 기본 `false`; Vercel은 기존 파일 DB 차단을 자동 유지하며 `false`로 해제할 수 없음 |

예를 들어 영속 볼륨이 있는 Docker는 `DATABASE_URL=file:/app/data/sqlite.db`를,
서버리스 호스트는 원격 URL·토큰과 `DATABASE_REQUIRE_REMOTE=true`를 사용한다.
후자는 `libsql://` 또는 `https://` 연결만 허용한다. 원격 토큰 필수 검증은 이 앱의
접근 정책이다. 토큰 없는 자체 호스팅 libSQL은 현재 지원 대상으로 추가하지 않는다.
boolean 값은 `true`/`false` 또는 `1`/`0`이며 잘못된 값은 실패한다.

앱·Drizzle Kit가 같은 URL/토큰과 로컬 판별을 공유한다. Kit의 `turso` dialect 이름은
원격 libSQL용 도구 설정이며 업무 코드의 공급자 선택이 아니다. DB 구조 변경은 연결
교체와 별도이며 실제 대상 DB를 확인한 뒤 수행한다.

## Vercel 함수 리전

`vercel.json`의 `regions`가 Vercel 함수 실행 위치의 기준이다. 현재 도쿄 `hnd1`을
명시해 도쿄 Turso DB와 가까운 곳에서 서버 코드를 실행한다. 설정 변경은 다음 배포부터
적용되므로 배포 응답의 실제 `regions`도 확인한다. DB 위치가 바뀌면 이 설정을 함께
검토한다. 업무 코드에는 리전 분기를 넣지 않으며 수동 Docker 실행에는 영향을 주지 않는다.

## 접근 정책 설정

Google 로그인은 이메일 허용 목록을 사용하지 않는다. `ALLOWED_EMAILS`와
`AUTH_REQUIRE_ALLOWLIST`는 더 이상 읽지 않는다. 자료 접근은 DB의 workspace·명시 공유
권한으로 결정한다. 미인증 API는 401, 미검증 이메일은 403, 자료 권한 부재는 존재 여부를
드러내지 않는 오류로 처리한다. `BETTER_AUTH_URL`은 실제 접속 origin이어야 한다.
공급자 오류 문구는 그대로 반영하지 않고 로그인 화면에 취소/만료/재시도 안내를 표시한다.

앱은 사용자별·전체 일일 AI 호출 횟수를 제한하거나 카운터를 저장하지 않는다.
Google 등 공급자 측 quota·응답 오류 처리는 그대로 적용된다. 월 비용 한도는 별도 미정이며,
앱의 횟수 제한 제거가 월 비용 상한이나 테스트 지출 승인을 의미하지 않는다.
일일 입력 4,000자와 주간 JSON 표현 16,000자 검증은 요청별 입력 검증으로 유지한다.
AI를 호출하지 않고 직접 기록을 작성·저장할 수도 있다.

### 기존 DB의 workspace 전환

- 새 빈 DB에는 현재 `src/db/schema.ts`를 사용한다.
- 기존 DB는 승인된 백업 후 `migrations/0001_workspace_access.sql`을 **한 번만** 적용한다.
  기존 recipients/records/auth 테이블을 전제로 하는 additive migration이며 새 DB에 재실행하지 않는다.
- 기존 대상자의 공간/등록자와 기록 작성자는 NULL로 남고 내용은 변경하지 않는다. 최초 로그인한
  사용자나 특정 이메일에 자동 배정하지 않는다. 미배정 자료는 새 권한 검사에서 보이지 않는다.
- 기존 자료를 사용할 때는 정확한 대상자 ID, 배정할 workspace, 관리할 사용자와 명시 공유 범위를
  별도 검토·승인한다. 작성자를 알 수 없는 기록에 임의 작성자를 넣지 않는다. 공간의 편집 권한으로
  과거 기록을 관리할 수 있다. 기관 전환·구성원 추가로 다른 자료를 묵시 공개하지 않는다.
- 적용 순서: 백업/복원 검증 → 기존 앱의 쓰기를 중지할 배포 창 확보 → schema 적용 → 새 코드 적용 →
  합성 계정 권한 검증 → 별도 승인된 기존 자료 배정. 현재 작업은 migration 파일/임시 DB 검증까지만 수행한다.
- 새 사용자의 자료가 생긴 후에는 이전의 공동 자료 코드로 단순 rollback하면 안 된다.
  장애 시 접근을 닫고 새 권한 검사를 보존한 수정 배포 또는 승인된 DB 백업 복원 절차를 사용한다.

## AI 공급자 설정

애플리케이션은 다음 공통 환경변수로 모델 API를 선택한다.

| 환경변수 | 설명 |
| --- | --- |
| `AI_PROVIDER` | `ollama` 또는 `openai-compatible` |
| `AI_MODEL` | 공급자에 전달할 모델 식별자 |
| `AI_BASE_URL` | 공급자 API의 base URL |
| `AI_API_KEY` | Bearer API key. 필요한 공급자에서만 설정 |

로컬 Ollama:

```dotenv
AI_PROVIDER=ollama
AI_MODEL=gemma4:26b
```

이 값은 예시이며, `ollama list`로 운영 호스트에 실제 설치된 모델 태그를 확인한 뒤
`AI_MODEL`을 해당 태그로 설정한다.

OpenAI 호환 API:

```dotenv
AI_PROVIDER=openai-compatible
AI_MODEL=your-model
AI_BASE_URL=https://provider.example.com/v1
AI_API_KEY=your-api-key
```

`openai-compatible`은 `/chat/completions`와 SSE 스트리밍 규격을 지원하는
서비스에 사용할 수 있다. 공급자마다 지원 옵션이 다를 수 있으므로 모델명과
base URL은 해당 서비스 문서를 확인한다.

OpenAI GPT-6.2 Sol을 사용할 때는 `AI_BASE_URL=https://api.openai.com/v1`,
`AI_MODEL=gpt-6.2-sol`과 해당 OpenAI 프로젝트의 서버용 `AI_API_KEY`를 함께 설정한다.
이 모델의 OpenAI 직접 호출에는 `temperature`를 보내지 않으며
일일·주간 기록 모두 `reasoning_effort=medium`으로 시작한다.

## 검증

```bash
pnpm test
pnpm lint
pnpm exec tsc --noEmit
pnpm build
```

`pnpm install`은 Husky Git 훅을 설정한다. 커밋할 때는 스테이징된 JavaScript와
TypeScript 파일에 `eslint --fix`를 실행하며, 수정할 수 없는 린트 오류가 남으면
커밋을 중단한다.

`main` 대상 PR, `main` push 및 `CI` 워크플로 수동 실행은 GitHub 호스팅 runner에서
합성 회귀 테스트, 타입 검사와 production build만 수행한다. Docker 자동 배포 작업은 없다.

## 운영 구조

- 기존 Docker 운영은 명시적인 수동 배포만 지원한다. GitHub Actions는 운영 호스트에 접근하지 않는다.
- `scripts/deploy.sh`의 두 번째 인자는 운영 디렉터리의 절대 경로다.
- 운영 디렉터리의 `.env`, `app_data`, `backups`는 소스 동기화에서 제외된다.
- 앱이 바인딩되는 호스트 포트와 주소는 `docker-compose.yml`의 `ports` 설정이 기준이다.
- 외부 접속은 Named Cloudflare Tunnel, Tailscale 또는 인증된 리버스 프록시가
  담당한다.

Quick Tunnel은 고정 주소와 가용성을 보장하지 않으므로 배포 확인에만 쓴다.

## 최초 운영 준비

운영 호스트에는 Docker Desktop, `docker compose`, `sqlite3`, `rsync`가
필요하다. 예시 디렉터리:

```text
/path/to/services/carefor-all
```

GitHub 저장소와 패키지 이름은 `carefor-all`이다. 기존 Docker 스택을 새 스택으로
인식하지 않도록 Compose 프로젝트 식별자 `care-for-all`은 유지한다. 저장소 이름을
바꾸어도 이미 실행 중인 컨테이너 이름과 배포 도메인은 자동으로 변경하지 않는다.

```bash
mkdir -p /path/to/services/carefor-all
cd /path/to/services/carefor-all
mkdir -p app_data backups
cp /path/to/source/.env.example .env
```

Ollama를 사용한다면 `.env`의 `AI_MODEL`을 운영 호스트에 설치된 태그로
변경한다. 외부 API를 사용한다면 `AI_PROVIDER`, `AI_BASE_URL`, `AI_API_KEY`를
해당 공급자 값으로 설정한다.

## 배포

GitHub merge와 CI 실행은 기존 컨테이너나 DB를 변경하지 않는다. Docker 배포가 필요한
경우에만 아래 수동 명령을 별도로 실행한다.

배포 스크립트는 다음 순서로 동작한다.

1. 검증된 소스를 운영 디렉터리에 동기화한다.
2. Docker 이미지를 빌드한다.
3. 기존 SQLite DB를 온라인 백업한다.
4. Drizzle 스키마를 적용한다.
5. 앱 컨테이너를 교체한다.
6. 컨테이너 내부 `/api/test`로 상태를 확인한다.

운영 확인 (포트는 `docker-compose.yml` 기준):

```bash
cd /path/to/production
docker compose ps
docker compose logs --tail=100 app
curl --fail http://127.0.0.1:$(docker compose port app 3000 | cut -d: -f2)/api/test
cat .deploy-version
```

수동 Docker 배포 (DB 스키마 적용과 컨테이너 교체를 포함하므로 운영 변경 시에만 실행):

```bash
./scripts/deploy.sh \
  /absolute/path/to/verified/source \
  /absolute/path/to/production \
  manual
```

## 백업과 복구

실행 중인 SQLite 파일을 `cp`로 백업하지 않는다. SQLite online backup을
사용한다.

```bash
./scripts/backup-sqlite.sh
```

백업은 서버와 다른 저장장치에도 복제하고 정기적으로 복구를 시험한다.

복구:

```bash
docker compose stop app
cp backups/sqlite-YYYYMMDD-HHMMSS.db app_data/sqlite.db
docker compose up -d app
```

복구 전에 현재 DB를 별도 이름으로 보관한다.

## 실패 대응

- 검증 실패: 배포하지 않으며 기존 서비스는 유지된다.
- Docker build 실패: 컨테이너 교체 전 중단되어 기존 서비스가 유지된다.
- 스키마 적용 실패: 직전에 생성된 백업을 확인하고 배포를 중단한다.
- 상태 확인 실패: 새 컨테이너 로그를 확인하고 이전 revision 재배포 또는 DB
  복구 여부를 판단한다.

## 정기 점검

- `app_data`, `.env`, `backups`가 Git에 포함되지 않았는지 확인한다.
- 디스크 여유 공간과 백업 성공 여부를 확인한다.
- 백업 복구를 주기적으로 시험한다.
- 프롬프트와 생성 결과가 일반 로그에 남지 않는지 확인한다.
- Docker와 호스트 OS의 보안 업데이트를 적용한다.


## Vercel + Turso + Gemini 준비

기존 Docker/로컬 SQLite 설정과 AI 공급자 인터페이스는 유지한다. 아래는 배포
준비 절차이며 실제 계정 생성·키 설정·DB 이전·배포가 완료되었다는 뜻은 아니다.

1. Vercel Hobby의 개인 비상업적 이용 조건에 맞는지 확인한다. 센터의 실제 업무용
   사용을 무료로 단정하지 않는다. 유료 플랜 변경은 별도 결정이다.
2. 합성 데이터용 Turso **libSQL** DB와 필요한 자격 증명을 준비한다. 기존
   `@libsql/client`를 유지한다. 앱 실행과 schema 적용에 같은 URL/토큰을 사용하되,
   운영 DB와 Preview DB는 분리한다. URL과 토큰은 서버 전용 환경변수로 저장한다.
3. `DATABASE_URL=libsql://<database-host>`와 `DATABASE_AUTH_TOKEN`을 설정한다.
   기존 `TURSO_AUTH_TOKEN`도 계속 지원하므로 기존 secret 교체는 필수가 아니다.
   Drizzle Kit는 원격일 때 `turso`, 파일일 때 `sqlite` dialect를 선택한다.
   `pnpm db:push`는 대상 DB를 바꾸므로 명시적으로 확인한 빈 테스트 DB에만 실행한다.
   Vercel 빌드 명령에 DB push를 넣지 않는다.
4. [공통 접근 정책](#접근-정책-설정)에 따라 schema와 자료 접근 권한을 검증한다.
   모든 호스트에서 같은 workspace 정책을 사용한다. 서로 다른 합성 계정의 직접 ID 접근과 공유 철회를 확인한다.
5. Better Auth secret, Google OAuth ID/secret과 실제 배포 도메인의 callback을
   준비한다. `BETTER_AUTH_URL`을 명시하면 우선 사용한다. Vercel에서만 이 값이 없을 때
   시스템 `VERCEL_URL`의 검증된 `*.vercel.app` 호스트에 HTTPS를 붙여 사용한다.
   Google redirect URI에는 해당 origin의 `/api/auth/callback/google`을 정확히 등록한다.
   Preview URL은 deployment protection을 유지하며, 보호 설정을 우회하지 않는다.
   운영과 Preview 설정을 구분하며, 비밀값은 Git이나 채팅에 붙여넣지 않는다.
6. Gemini에는 기존 `AI_PROVIDER=openai-compatible`을 사용한다. `AI_BASE_URL`은
   `https://generativelanguage.googleapis.com/v1beta/openai`, `AI_MODEL`은 프로젝트에서
   사용할 수 있는 모델 ID, `AI_API_KEY`는 Gemini 키로 설정한다. 새 SDK는 필요 없다.
7. 합성 입력으로 일일 스트림·일일 일반 응답·주간 생성과 오류·잘림·사용자 취소를
   확인한다. 앱은 출력 토큰·컨텍스트·추론 설정과 자체 생성 타임아웃을 강제하지 않고
   선택한 모델·공급자의 기본값과 필수 한도를 따른다. OpenAI 호환 API에는
   `max_tokens`를 보내지 않으며 Ollama에도 `num_predict`, `num_ctx`, `think`를
   보내지 않는다. Gemini의 출력 기본값은 모델별 한도를 따르며 현재 사용 모델의
   공식 정보에서 확인한다. 다른 호환 공급자의 기본값까지 동일하다고 가정하지 않는다.
   이는 무제한 실행·무제한 비용을 보장한다는 뜻이 아니다. 최종 영역별 1,000자
   검증과 불완전 응답 거부를 유지한다. 호환 문서와 mock 테스트를 실제 API 검증으로 보지 않는다.
   AI_PROVIDER와 AI_MODEL은 생성 요청 시 검증하며, 누락 시 임의 공급자나 모델로
   대체하지 않는다. 로그인과 DB 조회는 AI 설정이 없어도 동작한다. 일일 생성 API는
   인증 후 AI 설정 누락을 503 구성 오류로 응답한다.
8. 무료 조건·계정 연결·테스트가 충족된 경우에만 Preview를 배포한다. Node 런타임을
   사용하며 앱의 `maxDuration` 재정의 없이 플랫폼의 실행 한도를 따른다.
   Vercel Fluid Compute의 Hobby 기본·최대 실행 시간은 300초이며, 실제 프로젝트
   설정과 배포 결과를 확인한다. 로컬 Node 서버와 다른 호스트의 네트워크·실행
   타임아웃은 각 런타임의 정책을 따른다.

근거: [Gemini 생성 설정](https://ai.google.dev/api/generate-content#v1beta.GenerationConfig),
[Ollama Chat](https://docs.ollama.com/api/chat),
[Vercel 실행 시간](https://vercel.com/docs/functions/configuring-functions/duration).

API 오류는 Error 또는 스트림 오류로 전달한다. OpenAI 호환 어댑터는 잘림·차단·
도구 호출 등 완성되지 않은 종료 이유를 실패로 처리한다. 같은 어댑터의 스트림은
정상 `stop`과 비어 있지 않은 본문을 확인하며, 중간 EOF나 `stop` 없는 `[DONE]`은 실패다.
이 어댑터의 HTTP 오류는 민감 내용이 포함될 수 있는 응답 본문을 제외하고 상태만 전달한다.
기존 Ollama 어댑터에는 이 종료 상태·오류 본문 처리가 아직 적용되지 않았다.

공급자와 관계없이 일일 생성은 서버와 클라이언트에서 최종 형식을 검증하고,
검토 후 저장/수정에도 같은 초안 스키마를 적용한다. 형식 검증이 공급자의 정상 완료나
사실성 검증을 대신하지는 않는다.
생성 중 reader 취소는 stream pipe를 통해 상류로 전달한다. 일일 HTTP 요청의
AbortSignal도 공급자 fetch에 전달해 응답 시작 전 취소를 전파한다. 이미 전송된
요청의 공급자 과금 취소까지 보장하지 않는다.

`pnpm test`와 호환 별칭 `pnpm test:cloud`는 기존 TypeScript와 Node test runner를 사용한다.
실제 소스의 어댑터·인증 경계, DB 어댑터의 메모리/임시 파일 SQLite와 재연결·CRUD·오류 전파,
CTE·distinct·batch·실행 결과와 파일 SQLite의 트랜잭션 commit/rollback,
공급자 import 경계, 원격 연결 설정 전달(mock)·기존 토큰 호환, 설치된 Better Auth의 생성 훅, 메모리 libSQL의 주간
상태 전이와 빈 초안 저장 차단을 합성 데이터로 확인한다. KST 경계는 UTC·Seoul·
Los Angeles 프로세스에서 비교한다. 외부 서비스를 호출하지 않으며, 실제 브라우저
Google OAuth·원격 DB·Gemini 품질 검증은 별도다.
`tests/types/database-adapter.ts`의 전체 Drizzle API·결과 추론과 잘못된 입력 거부는 별도로 `pnpm exec tsc --noEmit`과 빌드에서 검사한다.

GitHub Actions는 검증만 수행하며 Docker 자동 배포는 제거했다. 기존 서버와 DB는
유지한다. 실제 이전 시에는 일관된 SQLite 백업, 관계/건수 확인, 쓰기 전환과 복구 절차를
별도로 수행한다. Gemini 무료 API에는 실제 민감·개인 기록을 넣지 않는다.

참고: [Gemini 호환 API](https://ai.google.dev/gemini-api/docs/openai),
[Turso SDK](https://docs.turso.tech/sdk/ts/reference),
[Vercel Hobby 조건](https://vercel.com/docs/limits/fair-use-guidelines).
