import type { ShowcaseItem } from "@/lib/landing/showcases";

/**
 * 상세페이지 결과물의 축소 미리보기(디자인 예시).
 * 실제 에디터 결과물이 아니라 랜딩에서 구성을 보여 주기 위한 정적 목업이다.
 */
export default function DetailMock({
  item,
  variant = "card",
}: {
  item: ShowcaseItem;
  variant?: "hero" | "card" | "modal";
}) {
  if (variant === "hero") {
    return (
      <div className="lp-mock">
        <div className="lp-mock-hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.image} alt="" loading="eager" />
          <div className="lp-mock-hero-copy">
            <span className="kicker">{item.category}</span>
            <h3>{item.product}</h3>
            <p>{item.hook}</p>
          </div>
        </div>
        <div className="lp-mock-body">
          <div className="lp-mock-chips">
            {item.specs.map((spec) => (
              <span key={spec}>{spec}</span>
            ))}
          </div>
          <div className="lp-mock-points">
            {item.points.slice(0, 4).map((point, index) => (
              <div key={point}>0{index + 1} · {point.split(" ").slice(0, 4).join(" ")}</div>
            ))}
          </div>
          <div className="lp-mock-lines">
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="lp-mock-foot">
          <span>
            <b>누구나 상세 페이지</b> · AI 초안
          </span>
          <span>스마트스토어 848px</span>
        </div>
      </div>
    );
  }

  if (variant === "modal") {
    return (
      <div className="lp-modal-page">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={item.image} alt={`${item.product} 상세페이지 예시`} />
        <div className="body">
          <b>{item.product}</b>
          <div className="chips">
            {item.specs.map((spec) => (
              <span key={spec}>{spec}</span>
            ))}
          </div>
          <ul className="lp-modal-points">
            {item.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="lp-case-page">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={item.image} alt={`${item.product} 상세페이지 예시`} loading="lazy" />
      <div className="overlay">
        <b>{item.product}</b>
        <span>{item.hook}</span>
      </div>
    </div>
  );
}
