import type { Metadata } from "next";
import DetailMock from "@/components/landing/DetailMock";
import ShowcaseGrid from "@/components/landing/ShowcaseGrid";
import { effectivePlans } from "@/lib/services/opsService";
import { repos } from "@/lib/repos";
import { SHOWCASE_ITEMS } from "@/lib/landing/showcases";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  title: "누구나 상세 페이지 — 사진 1장으로 2분 만에 완성하는 AI 상세페이지",
  description:
    "상품 사진 1장을 올리면 AI가 착용컷·연출컷·판매 카피를 만들고, 말 한마디로 고쳐 쿠팡·스마트스토어·토스·자사몰 규격 그대로 내보냅니다. 수정은 0코인.",
};

const STRENGTHS = [
  {
    icon: "💸",
    num: "01",
    title: "건당 1,990원부터, 수정은 0원",
    body: "스타터 19,900원에 월 10건. 카피·색상·배치·재출력은 몇 번을 해도 크레딧이 빠지지 않아 실제 비용이 그대로 멈춥니다.",
    badge: "수정·재출력 무제한",
  },
  {
    icon: "✏️",
    num: "02",
    title: "카피·색상·배치는 평생 0코인",
    body: "AI 이미지·움직이는 GIF를 새로 만들 때만 1건을 씁니다. 문구를 고치고 색을 바꾸는 일은 무제한 무료입니다.",
    badge: "수정 무제한",
  },
  {
    icon: "⚡",
    num: "03",
    title: "사진 1장으로 1~2분",
    body: "긴 설명을 쓰지 않아도 AI가 상품명·후킹 카피·구매 포인트·스펙·FAQ·사용법을 한 번에 구성합니다.",
    badge: "다른 AI 에디터는 약 20분",
  },
  {
    icon: "💬",
    num: "04",
    title: "말 한마디 + 직접 편집",
    body: "“다크 네이비로 바꾸고 사용법을 위로 올려줘” 한 줄이면 색·문구·배치가 한 번에 바뀝니다. 클릭·더블클릭·▲▼로 직접 고쳐도 됩니다.",
    badge: "AI 명령 · 노코드 동시 지원",
  },
  {
    icon: "🎞",
    num: "05",
    title: "움직이는 GIF · 1000×1000 썸네일",
    body: "상세페이지용 GIF와 대표 썸네일을 추가 결제 없이 같은 화면에서 만듭니다.",
    badge: "추가 비용 0원",
  },
  {
    icon: "📐",
    num: "06",
    title: "판매처 규격 원클릭 내보내기",
    body: "스마트스토어 848/860px, 쿠팡 780px, 토스쇼핑 1080px, 자사몰 1000px. 규격에 맞춰 잘라 등록만 하면 됩니다.",
    badge: "4개 판매처 프리셋",
  },
];

const STEPS = [
  {
    title: "사진 1장 올리기",
    body: "상품 사진을 올리고 템플릿과 판매처만 고릅니다. 업로드만으로는 유료 호출이 없습니다.",
    tag: "약 20초",
  },
  {
    title: "AI가 상세페이지 초안 생성",
    body: "사용·연출·디테일·추가 컷 4장과 판매 카피, 구성, 스펙, FAQ를 한 번에 만듭니다.",
    tag: "약 1~2분",
  },
  {
    title: "말로 고치거나 직접 편집",
    body: "AI 명령 한 줄, 또는 클릭·더블클릭·▲▼로 다듬습니다. 수정은 0코인입니다.",
    tag: "0코인",
  },
  {
    title: "판매처 규격으로 내보내기",
    body: "스마트스토어·쿠팡·토스·자사몰 규격과 썸네일·GIF를 한 번에 내려받습니다.",
    tag: "원클릭",
  },
];

const FAQ = [
  {
    q: "정말 사진 한 장이면 되나요?",
    a: "네. 상품 사진 1장을 올리면 AI가 사진에서 보이는 모양·색을 분석해 상세페이지 초안을 만듭니다. 상품명·가격·배송 조건처럼 사진에 없는 정보는 직접 입력하거나 확인 후 반영합니다.",
  },
  {
    q: "용량·재질·인증 같은 정보도 AI가 만들어 주나요?",
    a: "아니요. 이 제품은 사진에서 보이는 사실만 묘사하고, 용량·재질·성분·원산지·인증·효능·할인율·리뷰·배송 조건은 근거 없이 만들지 않습니다. 판매자가 확인한 값만 상세페이지에 들어가며, 승인되지 않은 주장은 판매용 출력이 막힙니다.",
  },
  {
    q: "수정할 때마다 크레딧이 차감되나요?",
    a: "카피·텍스트·색상·배치 수정과 다시 내보내기는 0코인입니다. AI 컷(한 장당 1크레딧)이나 움직이는 GIF를 새로 만들 때만 크레딧을 씁니다.",
  },
  {
    q: "쓰지 않은 크레딧은 다음 달로 넘어가나요?",
    a: "아니요. 월 제공 크레딧은 결제한 달에만 사용할 수 있고, 쓰지 않은 크레딧은 다음 달로 이월되지 않습니다(매월 리셋). 대신 카피·색상·배치 수정과 재출력은 0코인이라 크레딧이 줄지 않습니다.",
  },
  {
    q: "어떤 판매처에 바로 올릴 수 있나요?",
    a: "스마트스토어(848px·860px), 쿠팡(780px), 토스쇼핑(1080px), 자사몰·11번가(1000px) 규격으로 내보냅니다. 분할 ZIP, HTML ZIP, 상품 콘텐츠 묶음(썸네일·상품정보제공고시 포함)도 지원합니다.",
  },
  {
    q: "상세페이지에 다른 프로그램의 푸터나 워터마크가 붙나요?",
    a: "결과물에는 제작사 푸터·안전결제 배너·워터마크가 들어가지 않습니다. 초안 출력에만 미리보기 표시가 붙고, 승인 후 판매용 출력에는 붙지 않습니다.",
  },
  {
    q: "무료 체험으로 어디까지 할 수 있나요?",
    a: "이메일 인증 또는 Google 로그인 후 사진 1장으로 AI 상세페이지 1건을 만들고 미리보기·직접 편집까지 해 볼 수 있습니다. 실제 이미지·HTML 내보내기와 다운로드는 유료 요금제에서 열립니다. 같은 기기·IP에서는 무료 체험 1건이 한 번만 제공됩니다.",
  },
  {
    q: "요금은 어떻게 내나요?",
    a: "로그인 후 무료 1건(미리보기·편집 전용)으로 시작하고, 이후 스타터 19,900원 / 셀러 프로 49,000원 / 팀·대행 129,000원 중에서 고릅니다. 내보내기·다운로드는 유료 플랜에서 열립니다. 결제는 카드로 바로 진행되며, 결제한 날부터 30일 동안 쓸 수 있습니다. 자동 결제는 없습니다.",
  },
  {
    q: "내 상품 사진과 정보는 안전한가요?",
    a: "프로젝트 파일은 소유자별로 접근을 검사하고, 다른 프로젝트의 사진은 열 수 없습니다. API 키는 서버에서만 쓰며 화면·로그·출력물에 남기지 않습니다.",
  },
];

function won(value: number): string {
  return `${value.toLocaleString("ko-KR")}원`;
}

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  // 관리자 운영 설정(요금제 가격·포함 건수)을 랜딩 첫 화면부터 그대로 반영한다.
  const plans = effectivePlans(repos());
  const hero = SHOWCASE_ITEMS[0];

  return (
    <div className="ndp-landing">
      {/* ── 히어로 ── */}
      <section className="lp-hero" data-testid="landing-hero">
        <div className="lp-wrap lp-hero-inner">
          <div>
            <span className="lp-eyebrow">
              <span className="dot" aria-hidden="true">
                ✦
              </span>
              사진 1장 → 상세페이지 · AI 상세페이지 스튜디오
            </span>
            <h1>
              사진 1장이면,
              <br />
              <span className="lp-em">2분</span> 만에 팔리는
              <br />
              상세페이지
            </h1>
            <p className="lp-hero-sub">
              상품명도, 카피도, 착용컷도 몰라도 됩니다. 사진을 올리면 AI가 구성·이미지·판매 문구를 만들고,
              말 한마디로 고친 뒤 쿠팡·스마트스토어 규격 그대로 내보냅니다.
            </p>
            <div className="lp-hero-cta">
              <a className="btn btn-primary btn-lg" href="/new" data-testid="landing-cta-start">
                무료 체험 시작하기
              </a>
              <a className="btn btn-outline btn-lg" href="/workspace" data-testid="landing-cta-workspace">
                작업실 들어가기
              </a>
            </div>
            <div className="lp-hero-micro">
              <span>카드 등록 없이 시작</span>
              <span>로그인 후 무료 1건</span>
              <span>내보내기는 유료 플랜</span>
            </div>
            <div className="lp-stats">
              <div className="lp-stat">
                <strong>1~2분</strong>
                <span>사진 1장 → 초안 완성</span>
              </div>
              <div className="lp-stat">
                <strong>0코인</strong>
                <span>카피·색·배치 수정</span>
              </div>
              <div className="lp-stat">
                <strong>4곳</strong>
                <span>판매처 규격 프리셋</span>
              </div>
            </div>
          </div>

          <div className="lp-hero-visual" aria-hidden="false">
            <div className="lp-frame">
              <div className="lp-frame-bar">
                <i />
                <i />
                <i />
                <span>nuguna-detail-page · 미리보기</span>
              </div>
              <DetailMock item={hero} />
            </div>
            <div className="lp-before">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={hero.input} alt="" loading="eager" />
              <span>올린 사진 1장</span>
            </div>
            <span className="lp-float lp-float-one">
              <span className="ico" aria-hidden="true">
                🖼
              </span>
              AI 착용컷 완성
            </span>
            <span className="lp-float lp-float-two">
              <span className="ico" aria-hidden="true">
                ✏️
              </span>
              0코인 수정
            </span>
            <span className="lp-float lp-float-three">
              <span className="ico" aria-hidden="true">
                📐
              </span>
              848px 내보내기
            </span>
          </div>
        </div>
      </section>

      {/* ── 쇼케이스 ── */}
      <section className="lp-section" id="showcase">
        <div className="lp-wrap">
          <div className="lp-section-head">
            <span className="lp-kicker">Showcase</span>
            <h2 className="lp-h2">이렇게 나옵니다</h2>
            <p className="lp-lead">
              사진 한 장이 어떤 상세페이지가 되는지, 카테고리별로 그대로 보여드립니다. 카드를 누르면 예시를 크게 볼 수 있습니다.
            </p>
          </div>
          <ShowcaseGrid />
          <p className="lp-showcase-note">
            화면 구성을 보여 주는 디자인 예시입니다. 실제 판매 문구·수치·인증은 판매자가 확인한 값만 반영합니다.
          </p>
        </div>
      </section>

      {/* ── 새로워진 3가지 ── */}
      <section className="lp-section tight" data-testid="landing-features" style={{ paddingTop: 0 }}>
        <div className="lp-wrap">
          <div className="lp-feature-band">
            <article>
              <span className="lp-kicker">Fit to product</span>
              <h3>상품에 맞는 장면만</h3>
              <p>
                타이어는 차량에 장착된 모습, 비타민은 아침 식탁, 가방은 모델 착용. 카테고리마다 장면·섹션 이름이
                달라집니다. 주방에서 타이어를 들고 서는 그림은 나오지 않습니다.
              </p>
            </article>
            <article>
              <span className="lp-kicker">Fixed banners</span>
              <h3>늘 쓰는 배너는 한 번만</h3>
              <p>
                이벤트·배송 안내·브랜드 인트로를 올려 두면 새 상세페이지에 자동으로 붙습니다. 에디터에서 상단·하단에
                한 번 더 붙일 수도 있습니다.
              </p>
            </article>
            <article>
              <span className="lp-kicker">Read the label</span>
              <h3>사진 속 글자는 후보로</h3>
              <p>
                사진에 인쇄된 브랜드·모델명·규격을 읽어 후보로 올립니다. 값이 갈리면 충돌로 알려 주고, 승인한 값만
                페이지에 씁니다.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* ── 강점 ── */}
      <section className="lp-section tight" id="strengths" style={{ background: "#f8fafc", borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)" }}>
        <div className="lp-wrap">
          <div className="lp-section-head">
            <span className="lp-kicker">Why us</span>
            <h2 className="lp-h2">타 업체와 다른 6가지</h2>
            <p className="lp-lead">상세페이지를 한 번 만들고 끝내지 않습니다. 고치고, 다시 뽑고, 다음 상품으로 넘어가는 일까지 가볍게.</p>
          </div>
          <div className="lp-strengths" data-testid="landing-strengths">
            {STRENGTHS.map((item) => (
              <article className="lp-strength" key={item.num}>
                <span className="lp-num">{item.num}</span>
                <span className="lp-ico" aria-hidden="true">
                  {item.icon}
                </span>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
                <span className="badge">{item.badge}</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ── 이용 방법 ── */}
      <section className="lp-section" id="how">
        <div className="lp-wrap">
          <div className="lp-section-head">
            <span className="lp-kicker">How it works</span>
            <h2 className="lp-h2">4단계면 끝납니다</h2>
            <p className="lp-lead">이메일 인증(또는 Google)만 하면 카드 등록 없이 시작합니다.</p>
          </div>
          <div className="lp-steps" data-testid="landing-steps">
            {STEPS.map((step, index) => (
              <article className="lp-step" key={step.title}>
                <span className="lp-step-num">{index + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
                <span className="tag">{step.tag}</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ── 비교 밴드 ── */}
      <section className="lp-section tight" style={{ paddingTop: 0 }}>
        <div className="lp-wrap">
          <div className="lp-band">
            <div className="lp-band-head">
              <div>
                <h2>같은 작업, 더 적은 비용</h2>
                <p>고칠 때마다 돈이 나가는 구조가 아니라, 만들 때만 쓰는 구조입니다.</p>
              </div>
              <span className="lp-band-note">2026년 12월 공개 요금 기준 · 부가세 포함</span>
            </div>
            <div className="lp-band-grid">
              <div className="lp-band-item">
                <strong>1,990원</strong>
                <b>건당 시작가</b>
                <span>스타터 19,900원 ÷ 월 10건</span>
              </div>
              <div className="lp-band-item">
                <strong>0원</strong>
                <b>수정 · 재출력</b>
                <span>카피·색상·배치 수정 무제한(유료 플랜 내보내기)</span>
              </div>
              <div className="lp-band-item">
                <strong>4종</strong>
                <b>판매처 규격</b>
                <span>스마트스토어·쿠팡·토스·자사몰</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 요금제 ── */}
      <section className="lp-section" id="pricing" style={{ background: "#f8fafc", borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)" }}>
        <div className="lp-wrap">
          <div className="lp-section-head">
            <span className="lp-kicker">Pricing</span>
            <h2 className="lp-h2">필요한 만큼만, 약정 없이</h2>
            <p className="lp-lead">유료 플랜에는 수정 0코인 · 판매처 규격 출력 · 약정 없음이 똑같이 적용됩니다. 무료 체험은 미리보기·편집까지입니다.</p>
          </div>
          <div className="lp-plans" data-testid="landing-pricing">
            {plans.map((plan) => (
              <article className={`lp-plan ${plan.recommended ? "is-featured" : ""}`} key={plan.id} data-testid={`landing-plan-${plan.id}`}>
                <div className="lp-plan-top">
                  <span className="lp-plan-name">{plan.name}</span>
                  {plan.recommended && <span className="lp-plan-flag">추천</span>}
                </div>
                <div className="lp-plan-price">
                  {plan.priceKrw === 0 ? "0원" : won(plan.priceKrw)}
                  <small> /월</small>
                </div>
                <p className="lp-plan-tagline">{plan.tagline}</p>
                <p className="lp-plan-meta">
                  AI 상세페이지 <b>월 {plan.monthlyProjects}건</b>
                  {plan.priceKrw > 0 && ` · 건당 약 ${won(Math.round(plan.priceKrw / plan.monthlyProjects))}`}
                </p>
                <ul>
                  {plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                <a className={`btn ${plan.recommended ? "btn-primary" : "btn-outline"}`} href={plan.id === "free" ? "/new" : "/plans"}>
                  {plan.id === "free" ? "무료로 시작" : "자세히 보기"}
                </a>
              </article>
            ))}
          </div>
          <p className="lp-plan-note">
            모든 플랜은 카드 결제로 바로 시작할 수 있고, 결제일부터 30일 동안 이용합니다. 자동 결제는 없으며, 건수가 부족하면 필요할 때 직접 충전합니다.
          </p>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className="lp-section" id="faq">
        <div className="lp-wrap">
          <div className="lp-section-head">
            <span className="lp-kicker">FAQ</span>
            <h2 className="lp-h2">자주 묻는 질문</h2>
          </div>
          <div className="lp-faq" data-testid="landing-faq">
            {FAQ.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <div className="answer">{item.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── 마지막 CTA ── */}
      <section className="lp-section tight" style={{ paddingTop: 0 }}>
        <div className="lp-wrap">
          <div className="lp-cta" data-testid="landing-cta">
            <h2>오늘 올린 상품, 오늘 상세페이지까지</h2>
            <p>사진 한 장으로 시작해 보세요. 만드는 데 2분, 고치는 데 0원입니다.</p>
            <div className="lp-hero-cta">
              <a className="btn btn-primary btn-lg" href="/new">
                무료 체험 시작하기
              </a>
              <a className="btn btn-outline btn-lg" href="/workspace">
                내 작업실 보기
              </a>
            </div>
            <div className="lp-cta-micro">카드 등록 없이 · 로그인 후 무료 1건(미리보기·편집) · 내보내기는 유료 플랜</div>
          </div>
        </div>
      </section>
    </div>
  );
}
