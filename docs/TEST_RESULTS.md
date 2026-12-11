# 테스트 결과 (2026-12-07 · 2·3차 완료)

## 실행 환경

- Node.js 24.22.3 / npm 11.19.1
- Chromium 140.0.7339.16 (Playwright headless shell)
- Linux x86_64, 2 vCPU / 2GB RAM (빌드는 `NODE_OPTIONS=--max-old-space-size=1800` 로 실행)
- `NDP_AI_MODE=disabled`, `NDP_AI_MONTHLY_BUDGET_KRW=0` — 실제 Claude 호출 없음
- E2E 웹서버만 `NDP_WEBHOOK_ALLOW_LOOPBACK=1` (로컬 127.0.0.1 수신 서버로 웹훅 전송 검증)

## 결과 요약

| 구분 | 결과 |
| --- | --- |
| TypeScript `tsc --noEmit` | 통과 (오류 0) |
| 단위 테스트 (`npm test`) | **160/160 통과** |
| E2E (`npm run test:e2e`) | **43건 통과 · 실패 0** (데스크톱 + 모바일 390px) + AI E2E 2/2 |
| 프로덕션 빌드 (`npm run build`) | 통과 |

## 화이트·차콜·코발트 테마 + 실제 파이프라인 쇼케이스 (2026-12-09)

| 항목 | 내용 | 확인 |
| --- | --- | --- |
| 색상 토큰 교체 | 종이색·딥그린·골드 제거 → `#F8FAFC`·`#0F172A`·`#2563EB`·`#4F46E5`. 랜딩·작업실·에디터·관리자 공통, 생성 페이지 기본 팔레트도 동일 | `theme-01`~`theme-11` 스크린샷 |
| 쇼케이스 재구성 | 판매자 사진 1장 → 실제 gpt-image-2 착용/사용/디테일 컷 + Gemini 카피 + 앱 렌더러(html_zip) 출력. 모달에서 848px 원본 비율로 전체 스크롤 | `theme-02`~`theme-05`, `theme-08`, `theme-09` |
| 분석 응답 관용 | enum 밖 `subjectType`(예: beauty) → `other` 로 낮춰 분석 전체 실패 방지 | 단위 `ai-generation` |

## 관리자 센터 고도화 (2026-12-09)

| 항목 | 내용 | 테스트 |
| --- | --- | --- |
| 매출·정산 | 기간별 총매출·환불·순매출, 요금제 분포, 상태 필터·검색, CSV, 관리자 환불(크레딧 회수·요금제 원복·회원 알림·감사 로그) | 단위 `admin-ops`, E2E `verify16` |
| API 사용량·원가 | 일/월/누적 호출·원가·성공률·평균 응답, 공급자·모델별 비중, 14일 차트, 호출 로그(회원·소요·원가) 필터 | 단위 `admin-ops`, E2E `verify16` |
| AI 설정 | On/Off·공급자 순서·폴백·월 예산·회원 일/월 한도, 키 교체(마스킹·DB)·연결 테스트 — 저장 즉시 런타임 반영 | 단위 `admin-ops`(한도·예산·키 마스킹), E2E `verify16` |
| 운영 설정 | 요금제 가격·포함 건수 → 랜딩·/plans·결제·회원 한도 반영, 신규 가입 크레딧, 공지 배너, 점검 모드, 관리자 비밀번호, 시스템 상태 | 단위 `admin-ops`, E2E `verify15`·`verify16` |
| 회귀 | 기존 관리자 로그인·회원 관리·PG 저장·결제 내역, 랜딩·요금제·에디터·내보내기 전체 통과 | E2E `verify1`~`verify16` |

## 모바일 미리보기 흰 화면·높이 붕괴 수정 (2026-12-09)

| 항목 | 내용 | 테스트 |
| --- | --- | --- |
| 생성 전(블록 0개) 미리보기 | 편집 모드에서만 사진·상품명·안내를 그리는 `preview-empty` 시트. 내보내기 HTML 은 그대로 빈 페이지(안내 문구 없음) | 단위 `render`, E2E `verify12` |
| 모바일 높이 붕괴 | 패널 화면에서 iframe 이 `display:none` 일 때 `scrollHeight` 가 0 으로 나와 높이가 8px 로 굳던 문제 — 본문(`#ndp-page`) 높이 측정 + 80px 미만 값 무시 + 미리보기 복귀·리사이즈 시 재측정(ResizeObserver) | E2E `verify12` |
| 미리보기 상단 바로가기 | 상품명 + `✏️ 수정` · `📤 내보내기` (모바일·데스크톱 공통) | E2E `verify12` |
| 회귀 | 4탭+더보기·AI 명령·수동 편집·인라인 편집·GIF·1000×1000 썸네일·판매처 규격·푸터 없음 모두 그대로 통과 | E2E `verify1`~`verify11` |

## 1차 검증 1~6 (기존 유지)

| 검증 | 테스트 |
| --- | --- |
| 1 사진 1·2장 전체 흐름 | `tests/e2e/verify1-flow.spec.ts` |
| 2 근거 없는 사실 금지·승인값 변경 영향 | `tests/e2e/verify2-fact-recheck.spec.ts`, `tests/unit/facts-recheck.test.ts`, `draft.test.ts` |
| 3 선택 블록 AI 수정·템플릿 복제 | `tests/e2e/verify3-ai-block-template.spec.ts` |
| 4 OCR 악성 지시·소유자 접근·키 노출 | `tests/e2e/verify4-security.spec.ts`, `tests/unit/security.test.ts` |
| 5 멱등·중복 차감 방지 | `tests/e2e/verify5-budget.spec.ts`, `tests/unit/budget.test.ts` |
| 6 모바일·긴 표 분할·HTML ZIP | `tests/e2e/verify6-export-mobile.spec.ts`, `tests/unit/export.test.ts`, `paginate.test.ts` |

## 2차 검증

| 항목 | 테스트 |
| --- | --- |
| 연출 컷: 원본 해시 불변, 1200×1200 합성, 투명 PNG, 외부 예상 비용·예산 0 차단 | `tests/unit/staged-cut.test.ts` |
| 연출 컷 UI·배지, 영어 번역본·500mL 보존·16.9 fl oz 승인·English 묶음 ZIP | `tests/e2e/verify7-phase2.spec.ts` |
| CSV(따옴표·EUC-KR)·XLSX 경량 파서·열 자동 연결 | `tests/unit/batch.test.ts` |
| 중복 SKU·필수값·사진 누락 검사, 행 실행, 실패 행 재시도, 프로젝트 생성 | `tests/unit/batch.test.ts`, `verify7` |
| 수치·단위 잠금, 변조 저장 거부, 일본어 변환 없음 | `tests/unit/i18n.test.ts` |
| 묶음 ZIP 구성(썸네일 1000px·옵션·상세·문구·키워드 보장 아님·고시·manifest) | `tests/unit/bundle-export.test.ts` |
| 일괄·팀·요금제 모바일 390px 가로 넘침 없음 | `verify7`, `verify8` |

## 3차 검증

| 항목 | 테스트 |
| --- | --- |
| 역할 권한(작업자 승인 불가·검수자 승인·관리자 팀 관리) | `tests/unit/team-publish.test.ts` |
| 팀 초대·역할 변경 `approval_logs` 기록 | `tests/unit/team-publish.test.ts`, `verify8`(UI) |
| 검수자 의견·반려, 작업자 승인 차단, 알림 배지, 감사 이력 | `tests/e2e/verify8-phase3.spec.ts` |
| 웹훅 SSRF 차단·HMAC 서명·blocked·분당 10회 제한 | `tests/unit/webhooks.test.ts` |
| 게시 체크리스트·샌드박스 게시·웹훅 실제 전송·복원 | `tests/unit/team-publish.test.ts`, `verify8` |
| 라이브 게시 차단(자격증명 없음, 미검증 안내) | `tests/unit/team-publish.test.ts` |
| 요금제 사용량·PG 비활성 | `tests/unit/team-publish.test.ts`, `verify8` |
| 요금제 4단계 가격·원가/PG 마진·충전 단가 | `tests/unit/plans.test.ts` |
| 푸터 없음·클릭 편집·AI 채팅·되돌리기·인라인 편집 | `tests/unit/render.test.ts`, `verify9` |
| 움직이는 GIF·레퍼런스 색감·1000×1000 썸네일·780/860px 내보내기 | `tests/unit/studio.test.ts`, `tests/unit/export.test.ts`, `verify9` |

## 미검증 (실행하지 않음)

공개 배포는 2026-12-07 Railway 로 완료했습니다(12절). 아래는 실서비스 자격증명이 없어 실행하지 않은 항목입니다.

- Claude 실서비스 호출
- 외부 유료 이미지 생성·번역 API
- 네이버 커머스·쿠팡 윙 라이브 API
- 실제 PG 결제·구독

## 12. 실서버(Railway) 검증 — 2026-12-07

- 주소: https://nuguna-detail-page-production.up.railway.app (로그인 없음)
- 배포: Dockerfile(node:22-slim + Next 15.5.9 + Playwright Chromium), 볼륨 `/data`, 기동 시 `db:init`
- 검증 방식: 같은 이미지 계열의 임시 실행 서비스에서 Playwright 1.55 + Chromium 140 으로 실서버를 직접 호출

| 항목 | 결과 |
| --- | --- |
| 주요 7개 경로(`/`, `/new`, `/batch`, `/team`, `/integrations`, `/plans`, `/guide`) HTTP 200 | 통과 |
| 콘솔 오류·페이지 오류·요청 실패 | 0건 |
| 데스크톱(1440px)·모바일(390px) 가로 넘침 | 0px (전 경로) |
| 샘플 상품 → 편집기 미리보기 → 검수 탭 → 내보내기(JPG) | 통과 (서버 Chromium 렌더, 144,675B 파일 생성) |
| 프로젝트/사진 소유자 분리(다른 소유자 키) | 403 / 미인증 401 (curl 실측) |
| 유료 AI 차단 | `/api/usage` `monthlyBudgetKrw: 0`, `spentKrw: 0` |
| E2E 21건 중 서버 환경 제약으로 실패 | 5건 — ① 테스트가 `download` 파일명만 확인(실제 파일명·크기는 정상) ② `verify4` 침입자 컨텍스트가 `127.0.0.1:3100` 하드코딩 ③ `verify8` 웹훅이 로컬 수신 서버 필요(운영은 `ssrf_blocked` 로 차단 — 의도된 동작) |

- 위 5건은 모두 검증 도구 쪽 제약이며, ②③ 은 각각 curl·설정 확인으로 실서버 동작을 따로 확인했습니다.

## 13. AI 착용컷·고전환 개편 검증 — 2026-12-09

### 실행 환경
- Node.js 24.22.3, Chromium headless shell 140(playwright 1.55), Linux x86_64
- 단위·기존 E2E: `NDP_AI_MODE=disabled` (외부 호출 0)
- AI E2E: `NDP_AI_MODE=enabled` + `NDP_AI_MOCK=1` (고정 응답, 외부 호출·비용 0)

### 결과 요약

| 구분 | 결과 |
| --- | --- |
| TypeScript `tsc --noEmit` | 통과 (오류 0) |
| 단위 테스트 | **86/86 통과** (기존 73 + AI 13) |
| 기존 E2E | **23/23 통과** |
| AI 생성 E2E (`npm run test:e2e:ai`) | **2/2 통과** — 사진 1장·텍스트 0으로 5단계 완료, AI 컷 3장, 검수 차단 0 |
| 프로덕션 빌드 | 통과 |

### 새 검증 항목
| 항목 | 테스트 |
| --- | --- |
| 카피 정리(근거 없는 수치·최상급·자리표시 제거, 승인 수치 보존) | `tests/unit/ai-generation.test.ts` |
| 착용/생활용품 프롬프트 분기, 원본 유지 지시, 디테일 컷 조건 | `tests/unit/ai-generation.test.ts` |
| Gemini→OpenAI 폴백·실패 사유 기록·키 미노출 | `tests/unit/ai-generation.test.ts` |
| 카피→블록 조립(히어로·후크·특장점·화보·스펙·FAQ, 가격 표기, AI 컷 연결) | `tests/unit/ai-generation.test.ts` |
| 860px 세로형 렌더러 마크업·AI 이미지 고지 | `tests/unit/ai-generation.test.ts` |

### 14. 실서버 재검증 — 2026-12-09

- 주소: https://nuguna-detail-page-production.up.railway.app (로그인 없음)
- 배포: 커밋 `b24deff` (`feat/pickle-nuguna-detail-v1`), `railway up`, 볼륨 `/data` 유지
- 환경변수: `NDP_AI_MODE=enabled`, `NDP_IMAGE_PROVIDER=auto`, `NDP_AI_PROVIDER_ORDER=auto`, `NDP_AI_MONTHLY_BUDGET_KRW=50000`, `OPENAI_API_KEY`·`GEMINI_API_KEY`(서버에만 저장)

| 항목 | 결과 |
| --- | --- |
| 사진 1장만 업로드(상품명·설명·가격 미입력) → 자동 생성 | **5/5 완료, 120초** |
| 사용 제공자 | 분석 `gemini-3.5-flash-lite`(6.2초) · 카피 `gpt-4o-mini`(24.5초) · 컷 3장 `gpt-image-2`(25.9/27.5/32.2초) |
| AI 컷 3장(착용·상황·디테일) 생성·페이지 반영 | 통과 (원본 사진 유지) |
| 세로형 상세페이지 렌더(높이 9,733px, 848px) | 통과 · 한글 폰트 정상 |
| 내보내기 JPG 1건 | 통과 (1,009,881B) |
| 콘솔 오류 | 0건 |
| 모바일 390px 가로 넘침 | 0px |
| Gemini 이미지 모델 | 무료 티어 한도 0(HTTP 429) → OpenAI 자동 폴백 (설계대로) |

## 2026-12-09 — 상품 카테고리 분기 · 고정 배너 · OCR 상품 정보 · UI 리프레시

- `tsc --noEmit` 0오류 · 단위 **136/136** (기존 123 + 카테고리 8 + 배너 8 + OCR 5 가운데 신규분) · E2E **36/36** (기존 34 + `verify13-banners` + `verify14-ocr-facts`)
- **카테고리별 이미지·카피 분기**: Vision 이 `categoryKey`(fashion/automotive/electronics/health/beauty/home/other)와 영어 장면(`lifestyleScenePrompt`/`usageScenePrompt`/`detailScenePrompt`), `includePerson`, 섹션 라벨을 함께 돌려주고, 없으면 글자 추론으로 보완한다. 타이어는 차량 장착 장면만 만들고(“주방에서 들고 서는” 장면 금지), 갤러리 배지는 `IN USE · 실제 장착 모습`. 패션은 기존 `LOOKBOOK`.
- **고정 배너**: `/banners` 보관함(업로드·이름·상단/하단·자동 첨부·순서·삭제) + 새 프로젝트 자동 첨부 + 에디터 블록 패널 원클릭 첨부 + AI 초안 재생성 시 유지 + 미리보기/JPG/분할 ZIP/HTML ZIP 통합 출력.
- **OCR 상품 정보**: 사진 속 글자를 `ocr` 출처 후보로 등록, `상품 정보` 패널에서 `승인`/`사용 안 함`, 같은 항목 값이 갈리면 `모델명 값이 서로 다릅니다 — 사진 속 글자(OCR): …` 로 막고, 승인 시 나머지 후보 자동 정리. 상단 `막는 항목 N`·`확인 N` 을 누르면 `확인할 정보` 패널이 바로 열린다.
- **UI 리프레시**: 토큰(색·반경·그림자·포커스), 44px 터치 타깃, 랜딩 타이포 위계와 새 기능 밴드, 에디터 블록 목록 가독성. 390px 가로 넘침 0px.

## 2026-12-09 — 회원 계정 · 관리자(/admin) · PG 결제

- `tsc --noEmit` 0오류 · 단위 **146/146** (신규 `auth-payments` 10건) · E2E **40/40** (신규 `verify15-admin-payments` 4건)
- **회원**: `/login` 로그인·회원가입(scrypt), 로그인 시 소유자 쿠키를 회원 ownerKey 로 묶는다. 비로그인 게스트 흐름은 그대로.
- **관리자**: `/admin` 로그인 게이트 + `/api/admin/*` 세션 검증. 대시보드(회원·프로젝트·이번 달 AI 이미지·예상 비용·예산 사용률·결제 합계), 회원 목록 검색, 크레딧 충전/차감, 요금제 변경, 정지(소유자 키 회전으로 기존 쿠키 접근 차단).
- **PG**: `/admin` PG 탭에서 토스/포트원 · 테스트/실운영 키 저장(마스킹 반환, secret 비노출), 웹훅 서명(HMAC) 검증. `/checkout`에서 주문 생성 → PG 미연동이면 “PG 연동 준비 중(테스트 모드)” 안내와 대기 주문만 남고, 승인 전에는 크레딧·요금제가 바뀌지 않는다. 승인(confirm/webhook) 시 플랜·크레딧 반영.

## 2026-12-09 — 관리자 세션 분리 · /admin 링크 비노출 · 크레딧 미이월

- `tsc --noEmit` 0오류 · 단위 **166/166** (신규 `admin-auth` 5건 + 요금제 정책 1건) · E2E **53/53** (신규 `verify17-admin-guard` 8건)
- **관리자 세션 분리**: 세션 토큰에 용도(`user`/`admin`)를 함께 서명해 회원 토큰은 관리자 쿠키로, 관리자 토큰은 회원 쿠키로 통과하지 못한다. 관리자 토큰은 `ndp_admin` 전용 쿠키로만 인정하고, 회원 로그인·가입 시 남아 있던 관리자 쿠키를 즉시 지운다. 관리자 로그인 실패는 IP당 10분 10회로 제한(429).
- **하드코딩 기본 비밀번호 제거**: `ADMIN_PW` 환경변수가 없으면 관리자 로그인을 닫고(추측 불가), `NDP_AUTH_SECRET` 이 없는 운영 환경은 프로세스별 임의 시크릿을 써서 기본값 위조를 막는다.
- **공개 UI**: 상단 메뉴·모바일 햄버거·푸터에서 `/admin` 링크 제거(관리자 세션일 때만 노출). `/admin` 화면은 일반 헤더(크레딧·알림·햄버거)·푸터 없이 관리자 전용 헤더(브랜드 · Admin / 사이트로 이동 / 헬스 체크 / 로그아웃)만 쓴다.
- **크레딧 미이월**: 월 제공 크레딧은 결제 주기에만 사용하고 다음 달로 이월하지 않는다. 랜딩·요금제·FAQ·결제 전 확인·운영 설정 문구를 모두 당월 소진 기준으로 바꾸고, 관리자 이월 토글을 없앴다.
- **모바일 메뉴 계정 영역**: 드로어 안에 로그인 상태에 따라 회원 이름·이메일 + `로그아웃`, 비로그인 상태에서는 `로그인`·`회원가입`(`/login?mode=signup`) 버튼을 둔다. 데스크톱 헤더에도 `로그아웃` 버튼을 추가했고, 로그아웃은 `/api/auth/logout` 호출 뒤 헤더·드로어 상태를 즉시 비로그인으로 바꾼다.
- **함께 고친 것**: 테마 개편 때 회색으로 덮였던 `다크 네이비 + 골드`/`따뜻한 아이보리` 팔레트 프리셋 색을 원래 값으로 되돌려 `verify10` 이 통과하도록 했다.

## 2026-12-10 — P0·P1 보안·과금 결함 일괄 수정 (클로드 `766fa58` 재검증 보고서)

- 커밋 `3feab6c` (`feat/pickle-nuguna-detail-v1`, main 미병합) · Railway 재배포 완료
- `tsc --noEmit` 0오류 · `next build` 통과 · 단위 **207/213 통과**
  (실패 6건은 이 작업 환경에 Chromium 시스템 라이브러리 `libnspr4` 가 없어 생기는 기존 `export.test.ts` 5건·`paid-export-gate.test.ts` 1건으로, 수정 전 커밋 `766fa58` 워크트리에서도 동일하게 실패 — 회귀 아님. 신규 `tests/unit/quota-trial-usage.test.ts` 19/19 통과)

### 항목별 수정

| 구분 | 결함 | 수정 |
| --- | --- | --- |
| P0 | 일괄 제작(`/api/batch`, `/batch/:id/run`)이 무료 한도·체험 1회를 우회 | `src/lib/plans/quota.ts` 의 `assertBatchAllowed` 로 생성 전(행 수 기준)·실행 전(선택 행 수 기준) 모두 검사. 무료 체험은 402 `batch_requires_paid_plan`, 잔여 부족은 402 `insufficient_credits`. 라우트에서 파일 파싱 전에 한 번 더 막는다. 실행으로 만든 프로젝트는 각각 사용량·체험 기록에 남는다 |
| P1 | 프로젝트를 지우면 사용 건수가 0으로 복구 | 마이그레이션 `012_usage_counters` + `usage_counters(owner_key, YYYY-MM, kind)` 리포지토리. `planOverview`·관리자 회원 목록이 누적 카운터로 계산하고, 기존 데이터는 `Math.max(누적 카운터+1, 남아 있는 이번 달 비샘플 프로젝트 수)` 로 보정(삭제해도 감소 없음) |
| P1 | 재생성 크레딧이 달을 넘어 누적 | `credit-extra:${ownerKey}:${YYYY-MM}` 월별 키. 예전 키(`credit-extra:${ownerKey}`)는 현재 달로 한 번만 이관 |
| P1 | 계정 자체 무료 체험 소진 기록 없음 | `trial-used:${ownerKey}` 영구 기록(예전 `trial-consumed:` 도 함께 읽음). 프로젝트 생성 시 무료 회원이면 자동 기록, `POST /api/auth/login` 도 `ndp_device` 쿠키 발급 + 기기·IP 기준 소진 판정 |
| P1 | 무료 체험의 미리보기 이미지 원본 저장 | `src/lib/plans/watermark.ts` — `sharp` 로 `누구나 상세 페이지 · 무료 체험` 반투명 대각선 타일 합성. 무료 체험에서는 AI 생성 컷·연출 컷에만 적용(업로드한 본인 사진·샘플 프로젝트 제외), 유료 회원은 원본 무손실. 응답 헤더 `x-ndp-watermark: free-trial` |
| P2 | 유료 회원 생성도 같은 IP 를 체험 소진으로 기록 | 무료 체험(플랜 free·보너스 0)일 때만 기기·IP 기록. 유료 회원 생성은 IP 에 남기지 않는다 |
| P2 | 일회용 메일 도메인 누락 | 1secmail 계열·mail.tm·mail.gw·wwjmp.com·esiix.com·guerrillamailblock.com 등 포함 **113개**로 확장 |
| P2 | Google 로그인이 점·플러스 변형으로 무료 체험 중복 | `loginWithGoogle` 이 `canonicalEmail` 로 비교해 새 계정을 막고 `google_email_variant` 로 안내(같은 주소 로그인은 정상) |
| P2 | 응답에 `ownerKey` 노출 | `PublicUser`·`toPublicUser` 에서 제거(가입·로그인·`/api/auth/me` 응답) |
| P2 | `/api/admin/*` 의 `X-Robots-Tag: noindex, nofollow` 가 `/api/:path*` 로 덮어써짐 | `next.config.ts` 헤더 규칙 순서 변경 |

### 실서버 검증 — 2026-12-10

- 주소: https://nuguna-detail-page-production.up.railway.app (로그인 없음)
- 배포: `railway up -d` (프로젝트 `nuguna-detail-page` 709c7ad2-451d-4597-b535-e8428358b256 · 서비스 4c22ac4a-5e82-4a5e-80c9-8281cfb8d239), 볼륨 `/data` 유지. 배포 후 새 빌드 확인: `1secmail.com` 가입이 `disposable_email` 400 (이전 빌드는 통과)

| 항목 | 결과 |
| --- | --- |
| `GET /api/auth/send-code` | `{"required":true,"from":"누구나 상세 페이지 <lee@ieumerp.kr>","cooldownSec":60,"ttlSec":600}` — RESEND 실동작 |
| `X-Real-IP` 위조 | 서로 다른 `X-Real-IP`(45.33.11.1~12)·`X-Forwarded-For` 로 가입 12회 → 10번째에 429 `too_many_signups`. 위조 헤더는 Railway 엣지가 실제 IP로 덮어써 한 IP 버킷으로 카운트됨(IP 위조로 체험 판정 우회 불가). 이전 빌드에서도 동일 재현 |
| 무료 계정 일괄 제작 | `/batch` 에서 CSV·사진 업로드 후 "일괄 작업 만들기" → "일괄 제작(대량 AI 생성)은 유료 요금제에서만 쓸 수 있습니다…" 표시(402 `batch_requires_paid_plan`) |
| 무료 계정 사용량 표시 | 작업실·헤더가 "무료 체험 플랜 · 이번 달 1건 중 1건 사용 · 남은 0건" — 누적 카운터 기준 표시 확인 |
| 무료 미리보기 워터마크 | 기존 프로젝트의 AI 차량 장착컷 미리보기에 `누구나 상세 페이지 · 무료 체험` 대각선 타일 합성 확인(업로드 원본 사진에는 없음). 컨테이너 안 한글 폰트 렌더 정상. 스크린샷 `browser/live-free-trial-editor-2026-12-10-052656.png` |
| `X-Robots-Tag` | `/api/admin/overview` → `noindex, nofollow` (401 과 함께), `/api/health` → `noindex` |
| 삭제 후 사용 건수 유지 | 단위 테스트로 검증(`quota-trial-usage.test.ts`). 실서버에서는 사용자 프로젝트를 삭제하지 않기로 해 계정 데이터 삭제 없이 "삭제 전 사용량 표시"까지만 확인 |
| 배포 토큰 | 임시 프로젝트 토큰 `pickle-fix-2026-12-10` 발급 → 배포 → 삭제. 같은 토큰으로 `railway status` 재시도 시 `Unauthorized. Please check that your RAILWAY_TOKEN is valid…` |

## 2026-12-10 재검증 후속 수정 (요금제 만료·재생성 크레딧·예전 기록·워터마크)

- **요금제 이용 기간**: 결제 1회 = 30일 이용권(`plan-term:{ownerKey}`). 기간이 끝나면 무료로 되돌아가고 내보내기도 다시 잠긴다. 같은 요금제를 기간 안에 다시 결제하면 30일이 이어 붙는다. 자동 재결제는 없다. 관리자가 회원 화면에서 직접 지정한 요금제는 만료되지 않는다.
- **사용량 주기**: 결제 이용권이 있으면 결제일부터 30일 단위로, 없으면 달력 월(UTC)로 센다(월말 결제로 두 달 치 건수를 받는 것을 막는다).
- **컷 재생성 크레딧**: 요금제 화면과 같은 누적 사용량 기준으로 판정한다. 프로젝트를 지워도 재생성 가능 횟수가 되살아나지 않는다.
- **예전 재생성 기록**: 월 구분 없던 `credit-extra:{ownerKey}` 는 실제로 쓰인 2026-12 에만 반영하고, 그 뒤에 처음 읽히면 버린다.
- **워터마크**: 줄 간격을 좁혀(1200px 기준 약 90px) 이미지 전체에 이음매 없이 깔고, 글자를 더 진하게 했다.
- 검증: `tests/unit/plan-term.test.ts`(7건), `tests/unit/quota-trial-usage.test.ts` 예전 기록 2건. 단위 테스트 전체 221건 중 215건 통과 — 실패 6건은 검증 환경에 Chromium 이 없어 생긴 출력 렌더링 테스트로, 이번 변경과 무관하다(변경 전에도 같은 6건). `tsc --noEmit`·`next build` 통과.

## 나이스페이먼츠(NICEPAYMENTS) Start API V1 직접 연동 (2026-12-11)

| 구분 | 결과 |
| --- | --- |
| `tsc --noEmit` | 통과 (오류 0) |
| 단위 테스트 (`npx vitest run tests/unit`) | **231/231 통과** (신규 `auth-payments` 나이스페이먼츠 7건 + `nicepay-return` 3건 · 클로드 `42b0482` 요금제 30일 이용권 변경과 병합 후) |
| 프로덕션 빌드 (`npm run build`) | 통과 (`.next` 삭제 후 클린 빌드) |
| E2E `verify15-admin-payments.spec.ts` | **5/5 통과** — 관리자 게이트, 회원 크레딧·요금제·정지, 토스 키 저장·마스킹, **나이스페이먼츠 기본값·샌드박스 저장·안내 문구**, 관리자 최근 목록 |

### 바뀐 것

| 구분 | 내용 |
| --- | --- |
| 도메인 | `PgProvider` 에 `nicepay` 추가, 기본 PG사를 나이스페이먼츠로 변경(`EMPTY_PG_CONFIG`). 모드 라벨은 나이스페이먼츠일 때 `샌드박스(테스트) 모드`/`운영 모드` |
| 서비스 | `nicepayApiBase`·`nicepayBasicAuth`·`nicepayAuthSignature`·`approveNicepayPayment`·`completeNicepayPayment` 추가. `readPgConfig`·`savePgConfig`·`pgStatus`·`verifyWithProvider` 가 nicepay 처리 |
| 결제창 | `/checkout` 이 `https://pay.nicepay.co.kr/v1/js/` 의 `AUTHNICE.requestPay()` 를 호출(goodsName 40바이트 제한 적용, buyerName·buyerEmail 전달, `fnError` 로 결제창 오류 표시) |
| 인증 응답 | 신규 `POST /api/payments/nicepay/return` — form-urlencoded/JSON 모두 파싱 → 금액·주문번호·clientId·signature 검증 → 승인 API → `303` `/checkout/complete`. 리다이렉트 주소는 `x-forwarded-host`/`x-forwarded-proto` 로 만든 외부 주소(실서버 첫 배포에서 `localhost:8080` 으로 가던 것을 잡음) |
| 결과 화면 | 신규 `/checkout/complete` + `GET /api/payments/orders/[orderId]` — 본인 주문만 조회, 대기면 1.5초 간격 4회 재확인, 매출전표 링크 |
| 관리자 | PG 탭 기본값 나이스페이먼츠, Client Key(clientId)·Secret Key·모드(샌드박스/운영) 저장, 키 발급 위치·SDK·returnUrl·승인 API 안내. 기존 toss·portone 선택은 유지 |
| 환불 | `cancelWithProvider` 에 nicepay 분기 — `POST {sandbox-}api.nicepay.co.kr/v1/payments/{tid}/cancel` `{ reason, orderId }`, `resultCode 0000` 만 성공 |

### 단위 테스트로 확인한 것 (`tests/unit/auth-payments.test.ts`)

- 기본 PG사가 `nicepay`, signature 규칙 `hex(sha256(authToken+clientId+amount+SecretKey))` 일치(64자)
- 키 저장 시 `나이스페이먼츠 · 샌드박스(테스트) 모드 · 키 저장됨`, secret 평문은 응답에 없음
- 인증 응답 검증 통과 → 승인 스텁 호출 → 주문 `paid`·`tid`·`receiptUrl` 저장·요금제 반영
- 금액 불일치(`amount_mismatch`)·서명 불일치(`signature_mismatch`) → 주문 `failed`, 승인 API 미호출, 요금제 유지
- 키 없음(`pg_not_configured`) → 주문 `pending` 유지, 크레딧 0
- 승인 실패(`approve_failed`) → `failed`+사유, 같은 주문 재수신(`already_paid`) 시 승인 재호출 없음·크레딧 중복 없음
- 인증 실패 응답(`auth_failed`) → `failed`+`authResultMsg` 기록

### E2E 기대값 정정 (회귀 아님)

`verify15-admin-payments.spec.ts` 의 `member-row` 가 `10건`을 기대하던 부분은 2026-12-10 커밋 `3feab6c` 의
**무료 체험 소진 판정**(같은 기기에서 체험을 쓴 계정은 무료 1건 미지급) 이후 실제로 `9건`이 되어 실패하고 있었습니다.
결제·PG 코드와 무관한 기대값 문제라, 충전이 반영됐는지 보는 값을 `보너스 10` 으로 바꿔 정책과 맞췄습니다.

### 실서버 (2026-12-11)

- 주소: https://nuguna-detail-page-production.up.railway.app (로그인 없음)
- 배포: Railway 프로젝트 `nuguna-detail-page`(`709c7ad2-451d-4597-b535-e8428358b256`) · 서비스 `nuguna-detail-page`(`4c22ac4a-5e82-4a5e-80c9-8281cfb8d239`) · production, 볼륨 `/data` 유지
  - 1차 `railway up -d` → deployment `06306ce0-e9a5-4fbb-821d-91b26f255003` SUCCESS (커밋 `7a18ba0`)
  - 2차(리다이렉트 수정) → deployment `f571dc7c-a29e-43c3-81cb-7f4c000794f4` SUCCESS (커밋 `5980b4b`)
  - 임시 프로젝트 토큰 `pickle-nicepay-2026-12-11`·`pickle-nicepay-2026-12-11b` 발급 후 각각 **삭제**, 재사용 시도 시 둘 다 `Invalid RAILWAY_TOKEN` 확인. 대시보드는 "You have no tokens yet"

| 항목 | 결과 |
| --- | --- |
| `GET /api/health` | 200 `{"status":"ok","app":"누구나 상세 페이지",...}` |
| `/`·`/checkout`·`/checkout/complete`·`/plans`·`/admin` | 모두 200 |
| `GET /api/payments/config` | `{"provider":"nicepay","mode":"test","clientKey":"","ready":false,"scriptUrl":"https://pay.nicepay.co.kr/v1/js/"}` — 기본 PG사가 나이스페이먼츠, 키 없으면 `ready:false` |
| `/checkout?kind=plan&id=starter` | `나이스페이먼츠 · 샌드박스(테스트) 모드` + "아직 PG 키가 등록되지 않았습니다" 안내. 동의 후 결제하기 → **주문 `NDP-20261211-6AF9790B` 대기 저장, 결제·크레딧 반영 없음**(화면 확인). 스크린샷 `browser/bill-nicepay-checkout-live-2026-12-11-195552.png` |
| `POST /api/payments/nicepay/return` (가짜 인증 응답) | 1차 배포에서 `location: https://localhost:8080/...` (내부 주소) → 수정 후 `303 location: https://nuguna-detail-page-production.up.railway.app/checkout/complete?orderId=NDP-20261211-DOESNOTEXIST&result=order_not_found` |
| `GET /api/payments/nicepay/return` | 405 (결제창 POST 전용) |
| `/admin` | 로그인 화면 200. **대시보드·PG 탭은 열지 못함** — 저장된 비밀번호와 기록된 `ddr3rdmix6014!` 모두 불일치(운영 설정에서 바뀐 것으로 보임). 같은 빌드로 E2E 에서 PG 탭을 확인함 |
| 결제창 실제 호출 | **미검증** — 나이스페이먼츠 Client/Secret Key 가 없어 `AUTHNICE.requestPay` 실호출·샌드박스 승인은 못 돌려 봄 |
