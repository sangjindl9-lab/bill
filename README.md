# 누구나 상세 페이지 — 1·2·3차 구현 완료

상품 사진 1~2장을 올리면 **상품 원본 카드 → 상세페이지 초안 → 편집·저장 → 검수 → 쇼핑몰 등록용 파일**까지 한 번에 처리하는 한국어 웹앱입니다.

- **1·2·3차 + 통합 AI 명령 구현 완료** · 2026-12-09
- **나이스페이먼츠(NICEPAYMENTS) 결제 — Start API V1 직접 연동** · 2026-12-11
  - PG 모듈을 토스/포트원 어댑터에서 **나이스페이먼츠 Server 승인 모델 직접 연동**으로 바꿨습니다(기존 토스·포트원 경로는 관리자에서 선택할 수 있게 남겨 둠).
  - 결제창 `https://pay.nicepay.co.kr/v1/js/` → `AUTHNICE.requestPay({ clientId, method: "card", orderId, amount, goodsName, returnUrl })`
  - 인증 응답은 서버 `POST /api/payments/nicepay/return` 으로 받아 **금액·주문번호·signature(`hex(sha256(authToken+clientId+amount+SecretKey))`)** 를 검증한 뒤 승인 API(`POST {sandbox-}api.nicepay.co.kr/v1/payments/{tid}`, Basic 인증, 바디의 amount 는 DB 주문 금액)를 호출합니다.
  - 승인 `resultCode === "0000"` · `status === "paid"` · 금액·주문번호 일치일 때만 플랜/크레딧을 반영하고 `/checkout/complete` 에 결과를 보여 줍니다. 키가 없으면 예전처럼 주문만 대기로 남기고 결제창을 열지 않습니다.
- **회원 계정 · 관리자(/admin) · PG 결제 연결** · 2026-12-09
  - `/login`에서 가입·로그인(게스트 흐름 유지), `/admin`에서 회원·크레딧·요금제·정지와 PG 키·결제 내역 관리.
  - `/plans` → `/checkout` 주문·동의·결제. PG 키가 없으면 “미연동(테스트 준비)”으로 정직하게 표시하고 승인 전에는 크레딧을 바꾸지 않습니다.
  - 관리자 계정은 환경변수 `ADMIN_ID` / `ADMIN_PW` 로만 설정합니다.
- **상품 카테고리별 이미지·카피 분기 · 고정 배너 · OCR 상품 정보 · UI 리프레시** · 2026-12-09
  - 상품 성격(패션·자동차·전자·건강·뷰티·생활)별로 실제 사용 장면과 섹션 라벨이 달라집니다. 타이어는 차량 장착컷(`IN USE · 실제 장착 모습`), 패션은 착용컷(`LOOKBOOK`).
  - `/banners` 고정 배너 보관함: 이벤트·배송 안내 이미지를 올려 두면 새 상세페이지에 자동 첨부되고, 에디터 블록 패널에서 상단·하단에 원클릭 첨부. AI 초안을 다시 만들어도 유지됩니다.
  - 사진 속 글자(OCR)를 `상품 정보` 패널의 후보로 올리고 `승인`/`사용 안 함`. 값이 갈리면 `확인할 정보`에 `모델명 값이 서로 다릅니다`로 막습니다.
- **모바일 미리보기 흰 화면·높이 붕괴 수정** · 2026-12-09
  - 생성 전(블록 0개) 프로젝트의 미리보기가 흰 화면이던 문제: 편집 미리보기에는 상품 사진·상품명·다음 할 일 안내를 그리는 `preview-empty` 시트를 넣는다(내보내기 파일에는 넣지 않음)
  - 모바일에서 패널을 보는 동안 iframe 이 `display:none` 이 되어 높이를 0으로 재고, 미리보기가 8px 막대로 굳던 문제: 본문(`#ndp-page`) 높이를 재고, 잴 수 없는 값은 버리고, 미리보기로 돌아오면 다시 잰다(ResizeObserver + 재측정)
  - 미리보기 상단에 **상품명 + `✏️ 수정` · `📤 내보내기` 바로가기** bar 추가
- **홈페이지(공개 랜딩)·작업실·에디터 UX 개편** · 2026-12-09
  - `/` 는 고객이 처음 보는 공개 홈페이지(히어로·쇼케이스·강점 6·4단계·요금제·FAQ). 작업실은 `/workspace` (예전 `/projects` 는 리다이렉트)
  - 헤더: 남은 크레딧 배지·사용 설명서 버튼 상시 노출, 모바일은 햄버거 메뉴
  - 에디터: 9개 탭 → **4개 핵심**(✨ AI 명령 · ✏️ 직접 편집 · 🖼️ 사진·색감 · 📤 내보내기) + 탭 줄 아래 `더보기`(AI 생성 다시·사실 카드·검수·다국어·게시)
  - 모바일 에디터: 세로로 쌓지 않고 **한 번에 한 화면**(미리보기 / 블록 / AI 명령 / 직접 편집 / 내보내기 / 더보기)으로 전환, 미리보기 문구를 누르면 직접 편집 화면으로 자동 전환·해당 입력칸 포커스
- 저장소: https://github.com/sangjindl9-lab/bill
- 작업 브랜치: `feat/pickle-nuguna-detail-v1`
- 검증(2026-12-11): TypeScript 0오류 · 단위 테스트 **231개** · E2E `verify15-admin-payments` **5/5**(관리자·PG·나이스페이먼츠 키 저장) · 프로덕션 클린 빌드 통과

> **미검증 범위(정직 표기)**: 실제 Claude API, 외부 유료 이미지 생성/번역 API, 네이버 커머스·쿠팡 윙 라이브 API, 실제 PG 결제는 **호출·활성화하지 않았습니다.** 어댑터·설정 화면·비용 계산·예산 연동·샌드박스 흐름까지만 구현·검증했습니다. 나이스페이먼츠도 **가맹점 키가 아직 없어 샌드박스 실거래는 돌려 보지 못했고**, 결제창 호출·returnUrl 검증·승인/취소 요청 경로를 단위 테스트(스텁)와 실서버 화면으로 확인한 단계입니다. 공개 배포는 Railway에 완료(9번)했고, 유료 AI는 배포 환경변수로 켜고 끕니다.

---

## 1. 무엇이 되나요

### 1차 — 초안·편집·검수·출력

| 단계 | 내용 |
| --- | --- |
| 사진 검증 | JPG·PNG·WebP 실제 형식·크기·픽셀 검사, 흐림·저해상도·유사 사진 경고 |
| 사진 작업실 | 역할(대표컷·정면·측면·뒷면·라벨·디테일·사용컷) 제안·수정, 원본 불변 + Sharp 파생본(크롭·확대·회전·밝기·단색 배경), 원본 비교 |
| 상품 원본 카드 | SKU·상품명·브랜드·카테고리·모델명·옵션·규격·소재·구성품·원산지·인증·주의사항을 사실(Fact)로 관리 |
| 사실 추적 | 출처(판매자 입력/원본 사진/OCR/공급사 자료), 근거 위치, 확인 상태(미확인/충돌/승인), 수정일 기록 |
| 초안 | 승인된 사실 + 템플릿으로 블록 생성. **키가 없어도 로컬 모드로 100% 동작** |
| 편집기 | 3단 PC 편집기 + 모바일 세로 미리보기·하단 패널, 7종 블록 편집, 자동 저장, 실행 취소·다시 실행, 버전 복구 |
| 검수 | 초안 → 검수 필요 → 승인 → 다운로드, 누락·충돌·미승인 주장·사진 품질 검수판 |
| 출력 | 세로 JPG/PNG, 섹션 ZIP, 블록 경계 분할 ZIP, 오프라인 HTML ZIP, 프로젝트 JSON |
| 브랜드 키트 | 로고·색상·글꼴·말투·금칙어·공통 안내, 템플릿 복제 시 상품 정보 미포함 |

### 2차 — 연출 컷·일괄 제작·다국어·묶음 출력

| 기능 | 내용 | 화면 |
| --- | --- | --- |
| 연출 컷 | `ImageBgProvider` 플러그인. 로컬 Sharp로 **배경 정리**(테두리와 이어진 배경색만 투명)와 **스튜디오 단색/그라데이션 합성**(여백·바닥 그림자), 결과는 항상 `연출 컷` 배지·제공자·설정 메타데이터가 붙은 파생본으로 저장(원본 불변). 외부 이미지 생성 어댑터는 건당 예상 비용·예산 예약/차감 연동까지 구현, 실제 호출 없음(미검증) | 사진 탭 |
| 엑셀·CSV 일괄 제작 | `.csv`(UTF-8/EUC-KR)·`.xlsx`(경량 파서, 첫 워크시트) 업로드 → 머리글 자동 열 연결(SKU·상품명·브랜드·카테고리·옵션·규격·소재·구성품·원산지·인증·주의) 미리보기 → SKU 이름 사진 매칭 → 중복 SKU·필수값·사진 누락 검사 → 선택 행 실행(작업 큐 `batch_jobs`/`batch_rows`) → 실패 행 개별 재시도 → 프로젝트 열기 | `/batch` |
| 다국어(ko/en/ja) | 한국어 원본에서 영어·일본어 별도 버전 생성·블록 편집·미리보기·검수 승인. **수치·단위 잠금**(500mL·300g·848px 원문 보존, 바꾸면 저장 거부). 단위 변환은 `500mL → 500 mL (16.9 fl oz)`처럼 원문과 변환값을 나란히 보여 주고 **승인 후에만 출력 반영**. 출력 파일명에 언어 코드 포함(`SKU_en_...`). 로컬 사전 번역, 외부 번역 어댑터는 OFF·미검증 | 편집기 `다언어` 탭 |
| 상품 콘텐츠 묶음 | 1:1 썸네일(1000×1000), 옵션 이미지(800×800), 상세 세로 이미지, 상품명, 핵심 구매 문구, 검색 키워드 후보(**“참고용 키워드 후보 — 검색 상위 노출·매출 보장 아님”** 명시), 상품정보제공고시 표, `bundle_manifest.json`을 `SKU_bundle_ko_vNNN.zip` 하나로 | 내보내기 탭 |

### 3차 — 팀·알림·웹훅·게시·요금제

| 기능 | 내용 | 화면 |
| --- | --- | --- |
| 팀·권한·검수 이력 | 작업자(편집·검수 요청)·검수자(승인·반려·의견·게시)·관리자(팀·설정) 3역할. 서버가 역할별 권한을 검사. 검수 의견 `review_comments`, 승인·반려·역할 변경·게시·복원은 `approval_logs` 감사 이력. 로컬 세션 역할 전환 UI로 실제 화면 검증 가능 | `/team`, 검수 탭 |
| 알림·웹훅 | 인앱 알림 센터(검수 요청·승인/반려·일괄 완료·게시, 읽음 처리). 웹훅 등록(URL·이벤트·Secret HMAC-SHA256 서명) + **SSRF 방어**(localhost·내부 IP·메타데이터 주소 차단, DNS 검사, 리다이렉트 미추적) + 테스트 전송·전송 이력 + 분당 10회 레이트리밋 | 🔔, `/integrations` |
| 쇼핑몰 게시 커넥터 | 네이버 스마트스토어·쿠팡 연결 설정(공식 API 키 마스킹 보관, 기본 미연결) + **로컬 샌드박스 게시**: 체크리스트 → 게시 → `publish_history` → 이전 버전 복원(rollback). 라이브 API는 자격증명 필요 안내로 명확히 구분(미검증) | 게시 탭, `/integrations` |
| 요금제·사용량 | **무료 체험 0원(월 1건) / 스타터 19,900원(월 10건) / 셀러 프로 49,000원(월 30건·추천) / 팀·대행 129,000원(월 100건)** 4단계. 카드마다 월 건수·건당 단가·포함 기능을 비교하고, 월 한도를 넘으면 **1건 2,500원 / 10건 19,000원** 충전. **카피 수정·텍스트 편집·내 사진 배치는 0크레딧, AI 이미지·GIF 생성만 차감, 월 제공 크레딧은 당월에만 사용(다음 달 미이월)**. 자동 초과 결제 없음, PG 미연동. 원가·마진 근거는 `docs/PRICING.md`(내부용) | `/plans` |
| 상세페이지 끝 | 제작사·결제·고객센터·AI 고지 **푸터를 넣지 않는다.** 마지막 블록(상품 정보·FAQ)으로 끝나 쇼핑몰 상세 이미지로 바로 쓸 수 있다. AI 연출 컷 고지 문구는 내보내기 탭에서 복사해 상품 고지란에 쓸 수 있다 | 편집기 미리보기·내보내기 |
| 텍스트 바로 수정 | 미리보기에서 고칠 문구를 클릭하면 그 섹션의 편집칸으로 이동해 바로 고친다(자동 저장·미리보기 즉시 반영). **더블클릭하면 그 자리에서 인라인 편집**되고, 선택한 섹션의 글자 크기(0.7~1.5×)·글자색·배경색·정렬을 바꿀 수 있다. 상단 `텍스트·내용 수정` 버튼, 상품명·후킹·USP·사용법·스펙·FAQ·캡션까지 편집, 스펙 행·FAQ·사진 추가삭제·순서 변경 지원 | 편집기 |
| **통합 AI 명령** | 한 줄 명령으로 **문구·전체 색감·섹션 스타일·블록 배치**를 한 번에 바꾼다. 예: `전체 색감을 다크 네이비와 골드로 바꾸고, 사용법을 맨 위로 올리고, 스펙표 글자를 크게 가운데 정렬해줘`. AI가 `copyPatches`·`themePatch`·`stylePatches`·`layoutPatches` 4가지 patch로 돌려주고, 무엇을 바꿨는지 항목별로 보여 준다. **직전 명령 되돌리기**(문구·색상·배치 전부), 추천 칩 6종. Gemini `gemini-3.5-flash-lite` → OpenAI `gpt-4o-mini` 순 시도, 키가 없거나 실패하면 **로컬 규칙 파서(비용 0원)**. 색 이름(네이비·골드·베이지·민트·파스텔·고대비 등)·HEX 인식, 수치·단위 원문 유지 | 편집기 `AI 명령` 탭, 상단 `AI에게 명령하기` |
| AI 없이 배치·스타일 편집 | 왼쪽 `사진·블록` 목록의 각 블록 카드에서 **▲▼ 순서 이동·표시/숨김·복제·삭제**를 클릭만으로 하고, 블록 추가는 원하는 종류를 골라 **선택 블록 뒤**에 넣는다. 오른쪽 패널에서 정렬(왼쪽/가운데/오른쪽)·여백(좁게/보통/넓게)·글자 크기(0.7~1.5×)·글자색·배경색·포인트색, 표지는 **사진 배치(전체폭/카드형)·둥글기**까지 조절. **전체 색감**은 프리셋 4종과 색상별 직접 선택(레퍼런스 없이) | 편집기 `블록 편집` |
| 움직이는 GIF | AI 착용·연출·디테일 컷과 원본 사진으로 줌인·패닝 GIF를 서버에서 만든다(`sharp` + `gifenc`). **AI 추가 비용 0원**, 화보·포인트 섹션에 배치, GIF 개별 내려받기 | 사진 탭 |
| 판매처 규격·썸네일 | 내보내기에서 네이버 848/860px, 쿠팡 780px, 토스쇼핑 1080px, 자사몰·11번가 1000px를 골라 폭을 맞춰 출력. **1000×1000 대표 썸네일**(사진·배지·카피)을 별도 생성 | 내보내기 탭 |
| 레퍼런스 색감 | 타사 상세페이지·브랜드 이미지를 올리면 대표 색·포인트 색·배경 톤·무드를 뽑아 페이지 전체와 블록 스타일에 적용(`/new` 또는 사진 탭). Vision AI 실패·키 없음 시 로컬 색상 추출 | `/new`, 사진 탭 |

## 2. 빠르게 실행하기

```bash
# 요구사항: Node.js 20.9+ (검증은 Node 24.22.3)
cp .env.example .env.local      # 값은 그대로 두어도 됩니다
npm install
npm run db:init                 # SQLite 스키마(1·2·3차 마이그레이션 포함)
npm run samples                 # 권리 문제 없는 샘플 텀블러 이미지 생성
npm run dev                     # http://127.0.0.1:3100
```

첫 화면에서 **샘플 상품 불러오기**를 누르면 텀블러 샘플 프로젝트가 바로 만들어집니다. 일괄 제작은 `samples/batch-sample.csv`와 사진 파일 이름을 SKU(`SAMPLE-001.png`)와 같게 올려 보세요.

### 스크립트

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버(3100) |
| `npm run build` / `npm start` | 프로덕션 빌드 / 실행 (`PORT` 사용) |
| `npm run typecheck` | TypeScript 검사 |
| `npm test` | 단위 테스트(vitest) |
| `npm run test:e2e` | 빌드 후 Playwright E2E(데스크톱·모바일) |
| `npm run test:e2e:ai` | AI 생성 흐름 E2E — 외부 호출 없는 고정 응답(`NDP_AI_MOCK=1`) |
| `npm run db:init` / `db:reset -- --yes` | 스키마 생성 / 로컬 데이터 초기화 |
| `npm run samples` / `seed:sample` | 샘플 이미지 생성 / CLI 샘플 시드 |

## 2-1. AI 상세페이지 생성 (사진 1장 → 완성 페이지)

사진을 1장만 올리고 **AI 상세페이지 만들기**를 누르면 아래 5단계가 순서대로 실행됩니다. 텍스트를 하나도 입력하지 않아도 됩니다.

| 단계 | 내용 | 제공자 |
| --- | --- | --- |
| 1. 사진 분석 | 제품 종류·색·겸보기 소재·디테일·타깃 고객·사용 장면 | Gemini → OpenAI (Vision) |
| 2. 세일즈 카피 | 히어로 헤드라인·후킹·상세 설명·USP 3~4개·사용/스타일링·스펙·FAQ | Gemini → OpenAI |
| 3. 메인 착용·사용 연출컷 | 원본 제품을 유지한 모델 화보 컷 | Gemini 이미지 → OpenAI `images/edits` |
| 4. 상황별 활용컷 | 다른 장면의 사용 모습 | 동일 |
| 5. 디테일 클로즈업컷 | 소재·마감 근접 촬영 | 동일 |

- 입력이 있으면 우선합니다. 상품명·상세 설명·판매가를 직접 적으면 그 내용이 AI 카피보다 우선하고, 비어 있는 항목만 AI가 채웁니다.
- 상품명을 적지 않으면 사진 분석 결과로 상품명을 정합니다(파일명이 제목이 되지 않습니다).
- 이미지 생성은 **업로드한 사진을 입력으로 넣는 편집 방식**이라 제품 형태·색이 유지됩니다. 의류·가방이면 모델 착용·소지 컷, 생활용품이면 손 사용·공간 배치 컷으로 프롬프트가 자동으로 바뀝니다.
- 판매자가 입력하지 않은 수치·인증·최상급 표현은 만들지 않으며, 생성된 카피도 한 번 더 정리해 검수 규칙과 충돌하지 않게 합니다.
- 각 단계는 개별 재실행이 가능하고, 진행 상태·실패 사유·실제 사용된 제공자가 화면에 표시됩니다.

## 3. 환경변수

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `NDP_DATA_DIR` | `./data` | 데이터 루트 |
| `NDP_DB_PATH` | `./data/nuguna-detail-page.db` | SQLite 파일 |
| `NDP_STORAGE_DIR` | `./data/nuguna-detail-page-storage` | 원본·파생본·출력물·일괄 사진 |
| `PORT` | `3100` | HTTP 포트 |
| `NDP_AI_MODE` | `disabled` | `enabled` + 키가 있어야 실제 외부 호출 |
| `GEMINI_API_KEY` | (없음) | 1순위 제공자(Vision·카피·이미지). 서버에서만 사용 |
| `OPENAI_API_KEY` | (없음) | 2순위 폴백(Vision·카피·이미지 편집). 서버에서만 사용 |
| `NDP_AI_PROVIDER_ORDER` | `auto` | `auto`(Gemini→OpenAI) · `gemini` · `openai` |
| `NDP_GEMINI_TEXT_MODEL` | `gemini-3.5-flash-lite` | 사진 분석·카피 모델 |
| `NDP_GEMINI_IMAGE_MODEL` | `gemini-2.5-flash-image` | 착용·연출컷 모델(무료 한도 없으면 자동 폴백) |
| `NDP_OPENAI_TEXT_MODEL` | `gpt-4o-mini` | 폴백 분석·카피 모델 |
| `NDP_OPENAI_IMAGE_MODEL` | `gpt-image-2` | 폴백 이미지 편집 모델(`/v1/images/edits`) |
| `NDP_IMAGE_QUALITY` | `medium` | `low` · `medium` · `high` |
| `NDP_IMAGE_COST_KRW` | `250` | AI 컷 1장당 예상 비용(예산 예약용) |
| `NDP_AI_MOCK` | (빈 값) | **테스트 전용**. 1이면 외부 호출 없이 고정 결과 |
| `ANTHROPIC_API_KEY` | (없음) | (이전) 블록 AI 수정용 |
| `NDP_AI_MODEL` | `claude-sonnet-4-5` | 사용할 모델명 |
| `NDP_AI_MONTHLY_BUDGET_KRW` | `0` | 월 최대 예산(원). 0이면 유료 호출 불가 |
| `NDP_MAX_UPLOAD_MB` | `15` | 사진 한 장 최대 용량 |
| `NDP_CHROMIUM_PATH` | 자동 탐색 | 출력 렌더링용 Chromium |
| `NDP_IMAGE_PROVIDER` | `auto` | `auto`(Gemini→OpenAI) · `gemini` · `openai` · `local`(Sharp) |
| `NDP_IMAGE_COST_KRW` | `120` | 외부 이미지 생성 건당 예상 비용 |
| `NDP_TRANSLATE_PROVIDER` | `local` | `local`(사전) / `external`(유료·미검증) |
| `NDP_WEBHOOK_ALLOW_LOOPBACK` | (빈 값) | **테스트 전용**. 1이면 127.0.0.1 수신 허용 |
| `RESEND_API_KEY` | (없음) | 회원가입 이메일 인증번호 발송(Resend). 없으면 인증번호 없이 가입(기존 동작) |
| `MAIL_FROM` | `누구나 상세 페이지 <lee@ieumerp.kr>` | 인증 메일 발신자 |
| `NDP_TRIAL_IP_WINDOW_DAYS` | `30` | 같은 IP 를 무료 체험 사용으로 볼 기간(일). 공유 회선 오탐 완화 |
| `NDP_EMAIL_CODE_HOURLY_IP_LIMIT` | `20` | 인증번호 발송 IP 당 시간당 한도 |

## 4. 구조

```
src/
  app/                    Next.js App Router (화면 + REST API)
    api/…                 projects, facts, blocks, photos, staged, localizations,
                          batch, export, review, comments, team, notifications,
                          integrations(webhooks/connections), publish, plans, usage
    batch/ team/ integrations/ plans/ guide/ settings/ …
  components/             에디터 패널(사진/사실/블록/검수/다국어/게시/내보내기), 알림
  lib/
    domain/               사실·블록·템플릿·채널 + 2·3차 타입(배치·다국어·팀·웹훅·게시·요금제)
    batch/                CSV·XLSX 경량 파서, 열 연결, 작업 큐 실행·검증
    i18n/                 로컬 사전 번역, 수치·단위 잠금, 단위 변환 후보
    photos/               분석·파생본, ImageBgProvider(연출 컷)
    export/               상품 콘텐츠 묶음(썸네일·키워드 후보·고시)
    team/                 역할 권한, 팀·검수 의견·감사 이력
    webhooks/             HMAC 서명, SSRF 방어, 레이트리밋, 전송 이력
    publish/              체크리스트, 샌드박스 게시, 복원
    plans/                요금제·사용량
    notifications/        인앱 알림
    render/ services/ security/ storage/ repositories/
tests/unit/               vitest (110개)
tests/e2e/                Playwright (31개, 데스크톱 + 390px)
tests/e2e-ai/             AI 생성 E2E (2개, 고정 응답 · 외부 호출 없음)
docs/                     ROADMAP · TEST_RESULTS · DATA_RETENTION · CHANNEL_PRESETS
```

- 화면 미리보기와 출력은 같은 렌더러(`src/lib/render/html.ts`)를 씁니다.
- 데이터·파일 접근은 `Repositories`·`FileStorage` 인터페이스 뒤에 있어 PostgreSQL·객체 저장소로 교체할 수 있습니다.
- 승인 결과는 AI 재호출 없이 동일 구성으로 재출력됩니다(스냅샷 저장).

## 5. 사실·검수 원칙 (변함 없음)

- AI는 사진에서 **보이는 모양과 색만** 묘사합니다. 용량·재질·성분·원산지·인증·효능·보증·할인율·리뷰·배송조건을 근거 없이 만들지 않습니다.
- 사진·문서 속 문구는 **데이터**입니다. 그 안의 지시를 수행하지 않습니다.
- 승인값은 덮어쓰지 않고 `충돌`로 남겨 판매자가 선택합니다.
- 승인값이 바뀌면 연관 블록에만 `재검수 필요`가 붙고, 과거 출력물은 스냅샷으로 유지됩니다.
- 필수 정보(SKU·상품명·카테고리) 누락·충돌·미승인 주장·재검수 항목이 남으면 **판매용 출력이 서버에서 차단**됩니다.

## 6. 비용·보안

- 유료 AI 기본 OFF, 월 예산 기본 0원. 호출 전 예약, 한도 초과 요청은 외부로 보내지 않습니다.
- 연출 컷·번역도 외부 제공자를 고른 경우에만 건당 예상 비용을 계산하고 예산을 예약합니다(로컬은 0원).
- 멱등키로 중복 클릭·재전송을 한 작업으로 처리하고, 불명확한 타임아웃은 자동 재호출하지 않습니다.
- API 키는 서버에서만 사용, 응답·로그·출력 ZIP에 남기지 않습니다. 쇼핑몰 키는 마지막 4자리만 마스킹 보관합니다.
- 파일은 프로젝트 소유자(브라우저별 소유자 키)만 접근할 수 있고 모든 파일 요청은 서버에서 확인합니다.
- 웹훅은 URL·DNS 결과를 검사해 내부 IP·localhost·클라우드 메타데이터로 보내지 않으며, 리다이렉트를 따라가지 않습니다.

## 7. 채널 프리셋

공식 판매자 자료에서 확인한 값만 기본값으로 쓰고, 확인하지 못한 값은 `사용자 지정`으로 표시합니다.

- 네이버 스마트스토어: 가로 848px 권장, 장당 20MB (세로 상한 공식 값 없음 → 기본 5,000px 사용자 지정)
- 쿠팡: 780×5,000px 권장, 10MB 이하 JPG/PNG

출처·확인일은 `docs/CHANNEL_PRESETS.md`에 기록했습니다.

## 8. 테스트

```bash
npm test           # 단위 테스트
npm run test:e2e   # E2E (데스크톱 + 모바일 390px)
```

최근 결과와 항목별 매핑은 `docs/TEST_RESULTS.md`에 있습니다.

> E2E/출력 렌더링에는 Chromium이 필요합니다. `npx playwright install chromium` 또는 `NDP_CHROMIUM_PATH` 지정.

## 9. 공개 배포 (Railway · 완료)

- 주소: **https://nuguna-detail-page-production.up.railway.app** — 로그인·비밀번호 없이 바로 접속합니다.
- Railway 프로젝트/서비스: `nuguna-detail-page` / `nuguna-detail-page` (브랜치 `feat/pickle-nuguna-detail-v1`)
- 빌드/기동: 저장소의 `Dockerfile`(node:22-slim, Next 빌드 + Playwright Chromium 포함) + `railway.toml`(헬스체크 `/api/health`), 기동 시 `npm run db:init` → `next start -p $PORT`
- 영구 볼륨 `/data` → `NDP_DATA_DIR=/data`, `NDP_DB_PATH=/data/nuguna-detail-page.db`, `NDP_STORAGE_DIR=/data/nuguna-detail-page-storage`
- 유료 기능은 배포 환경에서도 OFF: `NDP_AI_MODE=disabled`, `NDP_AI_MONTHLY_BUDGET_KRW=0`, 이미지·번역 `local`

### 다른 Railway 서비스에 배포할 때


1. **서비스명** `nuguna-detail-page` (다른 서비스와 중복 금지)
2. **볼륨** `/data` 마운트 → `NDP_DATA_DIR=/data`, `NDP_DB_PATH=/data/nuguna-detail-page.db`, `NDP_STORAGE_DIR=/data/nuguna-detail-page-storage`
3. **포트** Railway가 주입하는 `PORT` 사용(`npm start`)
4. **빌드/시작** `npm ci && npm run build` / `npm start`
5. 유료 AI·외부 이미지·번역·라이브 쇼핑몰 API·PG는 기본 OFF로 두고, 공식 자격증명이 준비되면 별도 승인 후 켭니다.

## 9-2. 무료 체험 정책 · 회원 전용 생성 · 이메일 인증 (2026-12-10)

| 구분 | 내용 |
| --- | --- |
| 생성 | **로그인 + 이메일 인증(또는 Google) 회원만**. `POST /api/projects`·`/generate`·`/api/batch`·`/api/batch/[id]/run`·`/api/sample` 은 비로그인 시 `401 login_required` |
| 무료 체험 1건 | 새 상품 생성·에디터 미리보기·직접 편집·AI 명령·검수까지 가능 |
| 내보내기·다운로드 | 플랜 `free` 이고 `bonus <= 0` 이면 `402 paid_export_required` — `POST /api/projects/[id]/export`, `GET /api/outputs/[id]`, 사진 `?download=1`, 대표 썸네일 생성, GIF 생성 |
| 유료 | `starter`·`pro`·`agency` 또는 `credit-bonus > 0` 이면 정상 동작 |
| 같은 기기·IP | `ndp_device` HttpOnly 쿠키 + IP HMAC 해시로 무료 체험 1회만 지급. 이미 쓴 기기·IP 의 새 계정은 무료 1건이 0건 → 생성 시 `402 trial_already_used` |
| 이메일 | 일회용 메일 도메인 차단, Gmail 점(.)·플러스(+) 변형 중복 차단, 인증번호 6자리(10분·재발송 60초·5회) |

- 관련 코드: `src/lib/plans/access.ts`(내보내기 판정), `src/lib/security/trial.ts`(기기·IP), `src/lib/security/emailGuard.ts`(일회용·별칭), `src/lib/mail/service.ts`(Resend 발송·코드 검증), `src/app/api/auth/send-code/route.ts`.
- 운영 설정: Railway `nuguna-detail-page` 서비스에 `RESEND_API_KEY`, `MAIL_FROM` 을 둡니다(코드·저장소에 키를 넣지 않습니다).
- 원문 IP 는 저장하지 않고 HMAC 해시만 남깁니다. IP 기록은 `NDP_TRIAL_IP_WINDOW_DAYS`(기본 30일) 뒤 무시합니다.
- 단위 테스트: `tests/unit/paid-export-gate.test.ts`, `tests/unit/signup-guard.test.ts`.

## 9-0. 디자인 시스템 · 쇼케이스

- **색상**: 쿨 화이트(`#F8FAFC`) · 딥 차콜(`#0F172A`) · 코발트 블루(`#2563EB`) · 인디고(`#4F46E5`).
  배경/텍스트/테두리/포커스/그림자까지 토큰(`src/app/globals.css`의 마지막 `:root`)으로만 씁니다.
  생성되는 상세페이지의 기본 팔레트(템플릿·브랜드 키트·썸네일)도 같은 색 계열입니다.
- **랜딩 쇼케이스는 실제 파이프라인 출력입니다.** `public/showcase/<id>/page/index.html` 은 앱의 렌더러(html_zip)가
  뽑은 결과물 그대로이고, 안의 이미지는 판매자 사진 1장에서 `gpt-image-2` 가 만든 착용·사용·디테일 컷입니다.
  랜딩 카드를 누르면 모달에서 848px 원본 비율로 끝까지 스크롤해 볼 수 있고, `새 탭에서 열기`로 단독 페이지도 열립니다.
- 쇼케이스 4종(패션 가방 · 자동차 타이어 · 뷰티 세럼 · 리빙 조명)은 **실서버와 같은 모델·렌더러**로 다시 생성해 넣었습니다.
  재생성 절차: 판매자 사진 1장 업로드 → `analyze → copy → hero → usage → detail` → `html_zip` 내보내기 → `public/showcase/<id>/` 에 풀기.

## 9-1. 관리자 센터 (`/admin`)

운영에 필요한 매출·AI 원가·설정을 한 화면에서 봅니다. 관리자 계정은 환경변수 `ADMIN_ID` / `ADMIN_PW`
`admin` 계정으로 로그인합니다. **비밀번호는 저장소에 적지 않습니다** — Railway 환경변수 `ADMIN_PW`로만 설정하고, 운영 중에는 `/admin → 운영 설정`에서 화면으로 바꿀 수 있습니다
(바꾼 값은 DB에 해시로 저장되고, `환경변수 값으로 되돌리기`로 `ADMIN_PW` 로 복귀).

| 탭 | 내용 |
| --- | --- |
| 대시보드 | 오늘/이번 달/누적 매출, 결제·환불 건수, 이번 달 AI 호출·원가, 월 예산 소진율, 활성 회원·프로젝트, 최근 14일 매출·AI 원가 차트(한국 시간 기준), 공급자·모델별 사용 비중, 최근 오류 |
| 매출·결제 | 기간(오늘·이번 주·이번 달·전체)별 총매출·환불·순매출, 요금제별 분포, 상태 필터·검색, **환불/주문 취소**, CSV 내보내기 |
| API·비용 관리 | AI On/Off, 공급자 우선순위·폴백, 월 예산 상한, 회원 1인당 일/월 한도, OpenAI·Gemini 키 교체(마스킹·DB 저장)·연결 테스트, 호출 상세 로그(일시·회원·작업·모델·성공/실패·소요·원가, 상태/공급자/모델 필터) |
| 회원 관리 | 요금제·크레딧·정지/활성화, 이번 달 AI 원가 |
| 운영 설정 | 요금제 가격·포함 건수·표시 이름, 신규 가입 크레딧, 크레딧 이월(기본 미이월), 공지 배너, 점검 모드, 관리자 비밀번호, 시스템 상태(DB·파일·가동 시간) |
| PG 연결 | PG사(기본 **나이스페이먼츠**)·모드(샌드박스/운영)·Client Key·Secret Key 저장(마스킹), 나이스페이먼츠 연동 정보(키 발급 위치·SDK·returnUrl·승인 API), 웹훅 서명 안내 |

- 요금제 설정은 **랜딩 첫 화면(`/`)·요금제(`/plans`)·결제 주문·회원 관리 한도**에 같은 값으로 반영됩니다.
- 공지 배너·점검 모드는 로그인 없이 `/api/ops/public` 으로 읽어 모든 화면에 표시합니다(관리자 화면은 점검 안내를 덮지 않음).
- AI 설정은 저장 즉시 새 요청부터 적용됩니다. `AI 생성 OFF` 면 분석·카피·이미지 호출이 503으로 막히고,
  한도(0 = 제한 없음)를 넘으면 429로 막습니다. 키는 DB(`ai:key:openai`·`ai:key:gemini`)에 저장되고 화면·응답·로그에는 마스킹만 나갑니다.
- 환불은 결제 상태를 `refunded` 로 바꾸고, 지급한 크레딧(또는 요금제)을 회수하며 회원 알림·감사 로그를 남깁니다.
  **PG가 미연동이면 실제 카드사 환불은 일어나지 않고 기록만 남습니다** — 화면에도 그렇게 표시합니다.

## 9-2. 나이스페이먼츠 결제 연동

**결제 흐름 (Server 승인 모델 · Basic 인증)**

1. `/checkout` → `POST /api/payments/orders` 로 주문 생성(`pending`). 키가 없으면 여기서 안내만 하고 끝납니다.
2. `POST /api/payments/config` 가 내려 준 `clientKey` 로 결제창 JS SDK(`https://pay.nicepay.co.kr/v1/js/`)를 불러
   `AUTHNICE.requestPay({ clientId, method: "card", orderId, amount, goodsName(<40byte), returnUrl, buyerName, buyerEmail, fnError })` 를 호출합니다.
3. 나이스페이먼츠가 인증 결과를 `returnUrl`(`/api/payments/nicepay/return`)로 `application/x-www-form-urlencoded` POST 합니다.
4. 서버는 `authResultCode === "0000"`, `orderId`, `amount`(DB 주문 금액과 일치), `clientId`(저장된 키와 일치), `signature`
   `hex(sha256(authToken + clientId + amount + SecretKey))` 를 검증합니다. 하나라도 어긋나면 주문을 `failed` 로 남기고 승인하지 않습니다.
5. `POST {https://sandbox-api.nicepay.co.kr | https://api.nicepay.co.kr}/v1/payments/{tid}` (Authorization: `Basic Base64(clientKey:secretKey)`, 바디 `{ amount: 주문금액 }`)
6. `resultCode === "0000"` · `status === "paid"` · 응답 `amount`/`orderId` 일치일 때만 `applyPaidOrder` 로 플랜·크레딧을 반영하고 `tid`·`receiptUrl` 을 저장합니다.
7. 브라우저는 `303` 으로 `/checkout/complete?orderId=…` 로 이동해 승인 결과·매출전표 링크를 봅니다(대기면 몇 초간 재확인).

**키 위치**: 나이스페이먼츠 가맹점 관리자 → 개발정보 → KEY 정보. Client Key 는 **Server 승인** 유형, Secret Key 는 **Basic 인증** 유형이어야 합니다.
샌드박스 키는 `S2_…`, 운영 키는 `R1_/R2_…` 이며, 모드를 `운영`으로 바꿀 때 키도 함께 바꿔야 합니다. 키는 `settings(pg:config)` 에만 저장하고 화면에는 마스킹해서 보여 줍니다.

**환불**: `/admin → 매출·결제` 의 환불/주문 취소는 나이스페이먼츠일 때 `POST {sandbox-}api.nicepay.co.kr/v1/payments/{tid}/cancel`(`{ reason, orderId }`)을 호출하고, 실패하면 기록만 남기지 않고 실패 사유를 화면에 돌려 줍니다.

**안전장치**: 키 미등록·인증 실패·금액 불일치·서명 불일치·승인 실패 어느 경우에도 크레딧을 먼저 올리지 않습니다(승인 성공만 반영). 같은 주문을 다시 받아도(`already_paid`) 크레딧이 두 번 늘지 않습니다.

## 10. 데이터 보존·삭제

`docs/DATA_RETENTION.md` 참고. 프로젝트 삭제 시 원본·파생본·출력물·일괄 사진·번역본·게시 이력과 DB 행이 함께 삭제됩니다.

## 11. 이번 단계에서 하지 않은 것 (미검증)

- 공개 배포(Railway·Vercel 등): **Railway 완료**(위 9번)
- 실제 Claude API 호출: **미검증**
- 외부 유료 이미지 생성·번역 API: **미검증**(어댑터·비용 계산만)
- 네이버 커머스·쿠팡 윙 라이브 API: **미검증**(샌드박스·설정 화면만)
- 실제 PG 결제·구독 활성화: **나이스페이먼츠 연동 코드·관리자 키 입력 화면까지 완료, 실거래는 키 발급 후 검증 필요**
- 검색 키워드 후보의 실제 노출·매출 효과: **보장하지 않음**
