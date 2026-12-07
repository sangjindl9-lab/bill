export default function GuidePage() {
  return (
    <div className="stack" style={{ maxWidth: 900 }} data-testid="guide-page">
      <h1>사용 설명서</h1>
      <p className="muted">누구나 상세 페이지 · 1차 버전</p>

      <section className="card stack">
        <h2>1. 전체 순서</h2>
        <ol>
          <li>사진 1~2장을 올리고 템플릿·채널을 고릅니다. (업로드만으로는 유료 호출이 없습니다)</li>
          <li>사진 역할(대표컷·정면·라벨 등)을 확인하고, 필요하면 보정 파생본을 만듭니다. 원본은 바뀌지 않습니다.</li>
          <li>상품 원본 카드에 SKU·상품명·카테고리 같은 필수 정보를 입력하고 승인합니다.</li>
          <li>‘AI 초안 만들기’에서 전송 범위·비용 상한을 확인하고 실행합니다. 키가 없는 모드에서는 로컬 템플릿으로 초안이 만들어집니다.</li>
          <li>블록을 편집하고, 필요하면 ‘선택 블록만 AI 수정’을 씁니다. 변경안은 적용 전에 확인합니다.</li>
          <li>검수판에서 막는 항목을 해결하고 승인합니다.</li>
          <li>세로 JPG/PNG, 분할 ZIP, 섹션 ZIP, HTML ZIP, 프로젝트 JSON 중 필요한 형식으로 내려받습니다.</li>
        </ol>
      </section>

      <section className="card stack">
        <h2>2. 사실(Fact) 원칙</h2>
        <ul>
          <li>각 값에는 출처(판매자 입력·원본 사진·OCR·공급사 자료), 근거 위치, 확인 상태(미확인·충돌·승인), 수정일이 기록됩니다.</li>
          <li>AI는 사진에서 보이는 모양과 색만 묘사합니다. 용량·재질·성분·원산지·인증·효능·보증·할인율·리뷰·배송조건은 근거 없이 만들지 않습니다.</li>
          <li>이미 승인된 값을 다른 값으로 덮어쓰지 않습니다. 충돌로 표시하고 두 값을 비교해 판매자가 선택합니다.</li>
          <li>승인값이 바뀌면(예: 500mL → 450mL) 연관된 블록에만 ‘재검수 필요’가 표시됩니다. 과거에 내려받은 파일은 그대로 유지됩니다.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>3. 검수와 출력</h2>
        <ul>
          <li>프로젝트 상태: 초안 → 검수 필요 → 승인 → 다운로드</li>
          <li>필수 정보 누락, 사실 충돌, 승인되지 않은 주장, 재검수 항목이 남아 있으면 판매용 출력이 차단됩니다. 초안 출력은 워터마크와 함께 언제든 가능합니다.</li>
          <li>분할 ZIP은 블록 경계에서만 나눕니다. 표 행이나 문장 중간을 자르지 않습니다.</li>
          <li>파일명 예: <code>SKU_ko_naver_smartstore_v003_01.jpg</code></li>
        </ul>
      </section>

      <section className="card stack">
        <h2>4. 보안·비용</h2>
        <ul>
          <li>사진·문서 안의 문구는 데이터로만 취급합니다. 그 안의 지시를 수행하지 않습니다.</li>
          <li>프로젝트 파일은 서버에서 소유자(브라우저)별로 접근을 검사합니다. 다른 프로젝트의 사진은 열 수 없습니다.</li>
          <li>API 키는 서버에서만 쓰며 화면·로그·출력 ZIP에 남기지 않습니다.</li>
          <li>유료 AI는 기본 OFF, 월 예산은 기본 0원입니다. 예산을 넘는 요청은 외부로 전송되지 않고, 중복 클릭·타임아웃·재시도에도 중복 차감되지 않습니다.</li>
        </ul>
      </section>

      <section className="card stack">
        <h2>5. 2·3차 로드맵 (아직 구현되지 않음)</h2>
        <p className="small muted">아래 기능은 2·3차 계획이며, 이 화면에서 작동하는 것처럼 제공하지 않습니다.</p>
        <ul>
          <li>2차: AI 배경 생성·배경 제거, CSV/엑셀 일괄 제작, 다국어(영어·일본어) 버전, 썸네일·키워드 후보 묶음</li>
          <li>3차: 작업자·검수자 권한, 검수 의견·승인 기록, 완료 알림, API·웹훅, 검증된 채널 자동 게시</li>
        </ul>
        <p className="small muted">자세한 내용은 저장소의 <code>docs/ROADMAP.md</code> 를 참고하세요.</p>
      </section>

      <section className="card stack">
        <h2>6. 이번 검증에서 하지 않은 것</h2>
        <ul>
          <li>공개 배포(Railway 등) — 하지 않았습니다.</li>
          <li>실제 Claude API 호출 — 하지 않았습니다. <strong>Claude 실서비스 호출 미검증</strong></li>
          <li>결제·구독 활성화, 쇼핑몰 자동 등록 — 1차 범위에서 제외했습니다.</li>
        </ul>
      </section>
    </div>
  );
}
