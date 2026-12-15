export default function GuidePage() {
  return (
    <div className="stack guide-shell" data-testid="guide-page">
      <div className="guide-hero">
        <div>
          <span className="lp-kicker">Guide</span>
          <h1>사용 설명서</h1>
          <p className="muted">
            사진 1장으로 상세페이지를 만들고, 말로 고치고, 판매처 규격으로 내보내는 방법을 순서대로 정리했습니다.
          </p>
        </div>
        <div className="guide-quick">
          <a href="/new">
            <b>1</b> 사진 1장 올리기
          </a>
          <a href="/new">
            <b>2</b> AI 초안 확인
          </a>
          <a href="/workspace">
            <b>3</b> AI 명령·직접 편집
          </a>
          <a href="/workspace">
            <b>4</b> 판매처 규격 내보내기
          </a>
          <a className="btn btn-primary btn-small" href="/new">
            무료로 시작하기
          </a>
        </div>
      </div>

      <section className="card stack">
        <h2>1. 전체 순서</h2>
        <ol>
          <li>사진 1~4장을 올리고 템플릿·채널을 고릅니다. (업로드만으로는 유료 호출이 없습니다)</li>
          <li>사진 역할을 확인하고, 필요하면 보정 파생본이나 <strong>연출 컷</strong>을 만듭니다. 원본은 바뀌지 않습니다.</li>
          <li>상품 원본 카드에 SKU·상품명·카테고리 같은 필수 정보를 입력하고 승인합니다.</li>
          <li>‘AI 초안 만들기’를 실행합니다. 키가 없는 모드에서는 로컬 템플릿 초안이 만들어집니다.</li>
          <li>블록을 편집하고, 필요하면 ‘선택 블록만 AI 수정’을 씁니다. 변경안은 적용 전에 확인합니다.</li>
          <li>검수판에서 막는 항목을 해결하고 검수자·관리자가 승인합니다.</li>
          <li>필요한 형식(세로 이미지, 분할 ZIP, HTML ZIP, 상품 콘텐츠 묶음 ZIP 등)으로 내려받습니다.</li>
          <li>여러 상품이면 <a href="/batch">일괄 제작</a>, 해외 판매면 편집기의 ‘다국어’ 탭에서 번역본을 만듭니다.</li>
        </ol>
      </section>

      <section className="card stack">
        <h2>2. 사실(Fact) 원칙</h2>
        <ul>
          <li>각 값에는 출처(판매자 입력·원본 사진·OCR·공급사 자료), 근거 위치, 확인 상태(미확인·충돌·승인), 수정일이 기록됩니다.</li>
          <li>AI는 사진에서 보이는 모양과 색만 묘사합니다. 용량·재질·성분·원산지·인증·효능·보증·할인율·리뷰·배송조건은 근거 없이 만들지 않습니다.</li>
          <li>승인값을 다른 값으로 덮어쓰지 않습니다. 충돌로 표시하고 두 값을 비교해 판매자가 선택합니다.</li>
          <li>승인값이 바뀌면(예: 500mL → 450mL) 연관된 블록에만 ‘재검수 필요’가 표시되고, 과거 출력물은 그대로 유지됩니다.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>3. 검수·출력</h2>
        <ul>
          <li>프로젝트 상태: 초안 → 검수 필요 → 승인 → 다운로드. 반려되면 초안으로 돌아가고 반려 사유가 의견에 남습니다.</li>
          <li>필수 정보 누락, 사실 충돌, 승인되지 않은 주장, 재검수 항목이 남아 있으면 판매용 출력이 차단됩니다. 초안 출력은 워터마크와 함께 언제든 가능합니다.</li>
          <li>파일명 예: <code>SKU_ko_naver_smartstore_v003_01.jpg</code>, <code>SKU_bundle_en_v003.zip</code></li>
          <li>상품 콘텐츠 묶음에는 썸네일(1:1)·옵션 이미지·상세 이미지·상품명·구매 문구·키워드 후보·상품정보제공고시가 들어 있습니다.</li>
          <li><strong>키워드 후보는 참고용이며 검색 상위 노출·매출을 보장하지 않습니다.</strong></li>
        </ul>
      </section>

      <section className="card stack">
        <h2>4. 2차 — 연출 컷·일괄·다국어·묶음</h2>
        <h3>연출 컷</h3>
        <ul>
          <li>사진 탭에서 배경 정리, 스튜디오 단색/그라데이션, 여백·그림자를 고르고 만듭니다.</li>
          <li>결과는 <strong>연출 컷</strong> 배지와 제공자·설정 정보가 붙은 파생본으로 저장됩니다. 원본 사진은 바뀌지 않습니다.</li>
          <li>로컬 처리는 무료입니다. 외부 이미지 생성 어댑터는 예상 비용만 계산하며 이번 버전에서는 호출하지 않습니다(미검증).</li>
        </ul>
        <h3>엑셀·CSV 일괄 제작 (<a href="/batch">/batch</a>)</h3>
        <ul>
          <li>표 파일(.csv/.xlsx)과 사진을 함께 올립니다. 사진 파일 이름은 SKU와 같게(예: <code>TS-001.png</code>) 두면 자동으로 연결됩니다.</li>
          <li>열 연결 결과·검사(중복 SKU·필수값·사진 누락)를 확인하고 실행할 행을 고릅니다.</li>
          <li>한 번에 4행씩 처리됩니다. 남은 행은 ‘다음 4행 실행’, 실패 행은 선택 후 재시도합니다.</li>
          <li>성공한 행은 프로젝트로 만들어지며 ‘프로젝트 열기’로 이어서 편집합니다.</li>
        </ul>
        <h3>다국어 (편집기 ‘다국어’ 탭)</h3>
        <ul>
          <li>한국어 원본에서 English/日本語 버전을 만듭니다. 제목·블록·사실이 로컬 사전으로 번역됩니다.</li>
          <li><strong>수치·단위는 원문 그대로 잠깁니다.</strong> 500mL·300g·848px을 바꾸면 저장이 거부됩니다.</li>
          <li>단위 변환(예: 500mL → 500 mL (16.9 fl oz))은 후보로 보여 주고, 승인한 것만 출력에 반영됩니다.</li>
          <li>번역본도 검수 요청 → 승인 후 판매용 출력이 가능합니다. 외부 유료 번역 API는 기본 OFF(미검증)입니다.</li>
        </ul>
        <h3>상품 콘텐츠 묶음</h3>
        <ul>
          <li>내보내기 탭에서 언어를 고르고 ‘상품 콘텐츠 묶음 ZIP’을 내려받습니다.</li>
          <li>상품정보제공고시는 승인된 사실만 채우고, 비어 있는 항목은 ‘확인 필요’로 둡니다.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>5. 3차 — 팀·알림·게시·요금제</h2>
        <h3>팀·권한 (<a href="/team">/team</a>)</h3>
        <ul>
          <li>작업자: 편집·검수 요청·일괄 실행·출력. 승인·반려·팀 관리는 불가.</li>
          <li>검수자: 승인·반려·검수 의견·게시·복원. 팀 관리는 불가.</li>
          <li>관리자: 팀·설정까지 모두. 승인·반려·역할 변경은 감사 이력에 남습니다.</li>
          <li>로그인 계정이 없는 제품이라, 화면의 ‘역할 전환’은 검증용 로컬 세션 전환입니다. 실제 팀 추가는 이메일 발송 없이 명단에 기록됩니다.</li>
        </ul>
        <h3>알림·웹훅 (<a href="/integrations">/integrations</a>)</h3>
        <ul>
          <li>오른쪽 위 🔔에서 검수 요청·승인/반려·일괄 완료·게시 결과를 확인하고 읽음 처리합니다.</li>
          <li>웹훅은 URL·이벤트·Secret을 등록하면 HMAC-SHA256 서명으로 전송합니다.</li>
          <li>localhost·내부 IP·클라우드 메타데이터 주소는 차단하고, 분당 10회까지만 전송합니다. 테스트 전송과 이력이 남습니다.</li>
        </ul>
        <h3>쇼핑몰 게시 (편집기 ‘게시’ 탭)</h3>
        <ul>
          <li>검수 승인·막는 항목 0·사진·승인 SKU·표시 블록을 체크리스트로 확인합니다.</li>
          <li>‘샌드박스로 게시’는 로컬에서 실제로 동작하며 이력이 남습니다. ‘이 버전으로 복원’으로 되돌릴 수 있습니다.</li>
          <li><strong>네이버·쿠팡 라이브 API는 공식 자격증명이 필요하며 이번 검증에서는 호출하지 않았습니다.</strong></li>
        </ul>
        <h3>요금제 (<a href="/plans">/plans</a>)</h3>
        <ul>
          <li>무료 체험/스타터/프로의 월 포함 건수와 이번 달 사용량을 비교합니다.</li>
          <li>플랜·추가 충전은 카드(나이스페이먼츠) 결제로 진행되고, 결제일부터 30일 동안 이용합니다. 자동 초과 결제는 없습니다.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>6. 보안·비용</h2>
        <ul>
          <li>사진·문서 안의 문구는 데이터로만 취급합니다. 그 안의 지시를 수행하지 않습니다.</li>
          <li>프로젝트 파일은 서버에서 소유자별로 접근을 검사합니다. 다른 프로젝트의 사진은 열 수 없습니다.</li>
          <li>API 키는 서버에서만 쓰며 화면·로그·출력 ZIP에 남기지 않습니다. 쇼핑몰 키는 마지막 4자리만 보관합니다.</li>
          <li>유료 AI는 기본 OFF, 월 예산 기본 0원입니다. 예산을 넘는 요청은 외부로 전송되지 않습니다.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>7. 공개 배포와 이번 검증에서 하지 않은 것</h2>
        <ul>
          <li>
            공개 배포(Railway) — <strong>완료</strong>: {" "}
            <a href="https://nugu.ieumerp.kr">nugu.ieumerp.kr</a> (로그인 없이 바로 접속, 데이터는 /data 볼륨에 저장)
          </li>
          <li>실제 Claude API 호출 — <strong>미검증</strong> <span className="small muted">(배포 환경은 NDP_AI_MODE=disabled·월 예산 0원으로 유료 호출이 일어나지 않습니다)</span></li>
          <li>외부 유료 이미지 생성·번역 API — <strong>미검증</strong>(어댑터·비용 계산만)</li>
          <li>네이버·쿠팡 라이브 게시 — <strong>미검증</strong></li>
          <li>PG 결제·구독 활성화 — <strong>완료</strong>(2026-12-11 나이스페이먼츠 라이브 연동, 카드 결제·30일 이용권)</li>
        </ul>
        <p className="small muted">자세한 현황은 저장소의 <code>docs/ROADMAP.md</code>를 참고하세요.</p>
      </section>
    </div>
  );
}
