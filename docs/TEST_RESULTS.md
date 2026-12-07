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
| 단위 테스트 (`npm test`) | **73/73 통과** |
| E2E (`npm run test:e2e`) | **18/18 통과** (데스크톱 + 모바일 390px) |
| 프로덕션 빌드 (`npm run build`) | 통과 |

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
