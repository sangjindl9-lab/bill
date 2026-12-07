# 테스트 결과 (2026-12-07)

## 실행 환경

- Node.js 24.22.3 / npm 11.19.1
- Chromium 140.0.7339.16 (Playwright headless shell)
- Linux x86_64, 2 vCPU / 2GB RAM
- `NDP_AI_MODE=disabled`, `NDP_AI_MONTHLY_BUDGET_KRW=0` (실제 Claude 호출 없음)

## 결과 요약

| 구분 | 결과 |
| --- | --- |
| TypeScript `tsc --noEmit` | 통과 (오류 0) |
| 단위 테스트 (`npm test`) | **43/43 통과** |
| E2E (`npm run test:e2e`, Playwright) | **12/12 통과** (36.5s) |
| 프로덕션 빌드 (`npm run build`) | 통과 |

## 필수 검증 1~6 매핑

### 검증 1 — 사진 한 장·두 장 초안·편집·저장·새로고침·JPG/ZIP

| 테스트 | 파일 |
| --- | --- |
| 사진 1장 전체 흐름 | `tests/e2e/verify1-flow.spec.ts` |
| 사진 2장 전체 흐름 | `tests/e2e/verify1-flow.spec.ts` |

- UI 업로드 → 초안 생성 → 제목 수정 → 자동 저장 → **새로고침 후 값 유지** → JPG 다운로드(파일명 `_v001_01.jpg`) → 분할 ZIP 다운로드(manifest 포함) 확인.

### 검증 2 — 근거 없는 사실 생성 금지·승인값 변경 영향 범위

| 테스트 | 파일 |
| --- | --- |
| 500mL→450mL 변경 시 연관 블록만 재검수, 과거 출력 유지 | `tests/e2e/verify2-fact-recheck.spec.ts` |
| 사진만 넣으면 용량·보온·인증을 만들지 않음 | `tests/e2e/verify2-fact-recheck.spec.ts`, `tests/unit/draft.test.ts` |
| 재검수 전파·충돌 처리(단위) | `tests/unit/facts-recheck.test.ts` |

- 변경 후 `spec`·`points` 블록에만 배너, `gallery`·`faq` 는 없음.
- 변경 전 만든 출력물의 스냅샷은 여전히 `500 mL` 이고 다운로드 200.

### 검증 3 — 선택 블록 AI 수정·템플릿 복제

| 테스트 | 파일 |
| --- | --- |
| AI 수정이 다른 블록·사실을 바꾸지 않음 | `tests/e2e/verify3-ai-block-template.spec.ts` |
| 템플릿 복제 시 사진·SKU·사양 미포함 | `tests/e2e/verify3-ai-block-template.spec.ts`, `tests/unit/facts-recheck.test.ts` |

### 검증 4 — 보안

| 테스트 | 파일 |
| --- | --- |
| OCR 속 악성 지시 무시 | `tests/e2e/verify4-security.spec.ts`, `tests/unit/claims.test.ts`, `tests/unit/draft.test.ts` |
| 다른 소유자 프로젝트·사진·출력 접근 차단(403/404) | `tests/e2e/verify4-security.spec.ts`, `tests/unit/security.test.ts` |
| 키가 응답·설정·ZIP·로그에 없음 | `tests/e2e/verify4-security.spec.ts`, `tests/unit/security.test.ts` |
| HTML 이스케이프 | `tests/unit/render.test.ts` |

### 검증 5 — 예산·중복 차감

| 테스트 | 파일 |
| --- | --- |
| 예산 초과 요청은 제공자에게 전송되지 않음(호출 0회) | `tests/unit/budget.test.ts` |
| 동시 중복 클릭 1회 실행·1회 차감 | `tests/unit/budget.test.ts`, `tests/e2e/verify5-budget.spec.ts` |
| 타임아웃은 자동 재호출 없이 `unknown_outcome` | `tests/unit/budget.test.ts` |
| 환불 시 사용량에서 제외 | `tests/unit/budget.test.ts` |

### 검증 6 — 긴 표·오프라인 HTML·모바일

| 테스트 | 파일 |
| --- | --- |
| 긴 한글 표가 블록 경계에서만 분할(블록 중복·누락 없음) | `tests/e2e/verify6-export-mobile.spec.ts`, `tests/unit/paginate.test.ts`, `tests/unit/export.test.ts` |
| HTML ZIP 외부 접속 없음(https/http·script 없음, 이미지 포함) | `tests/e2e/verify6-export-mobile.spec.ts`, `tests/unit/export.test.ts` |
| 모바일 390px 사진 추가·검수·다운로드 | `tests/e2e/verify6-export-mobile.spec.ts` |

## 새 클론 검증

GitHub 의 `feat/pickle-nuguna-detail-v1` 를 새 디렉터리에 클론해 `npm ci` → `npm run build` → `npm run db:init` → `npm test`(43/43) → 서버 기동 → 샘플 프로젝트 생성 → JPG 출력(147KB)까지 다시 확인했습니다.

## 미검증 항목

- **Claude 실서비스 호출 미검증** — 실제 API 키로 호출하지 않았습니다. `ClaudeProvider` 코드 경로는 작성되어 있으나 실행 검증은 없습니다.
- 공개 배포(Railway 등) 미실시.
- 실제 쇼핑몰(네이버·쿠팡) 업로드 성공 여부 미검증. 파일 규격은 공식 자료 기준으로만 구성했습니다.
- 결제·구독 미검증(구현하지 않음).
- Windows·macOS 에서의 Chromium 렌더링은 이 환경에서 확인하지 않았습니다(코드는 OS 공통 경로 탐색).
