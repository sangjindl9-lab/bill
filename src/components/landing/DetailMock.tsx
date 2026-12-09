import type { ShowcaseItem } from "@/lib/landing/showcases";

/**
 * 랜딩 히어로에 붙는 상세페이지 축소 미리보기.
 * 쇼케이스와 같은 실제 생성 이미지·카피를 쓴다.
 */
export default function DetailMock({ item }: { item: ShowcaseItem }) {
  const cover = item.cuts[0]?.src ?? item.input;
  return (
    <div className="lp-mock">
      <div className="lp-mock-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cover} alt={`${item.product} AI 생성 이미지`} loading="eager" />
        <div className="lp-mock-hero-copy">
          <span className="kicker">{item.category}</span>
          <h3>{item.product}</h3>
          <p>{item.heading}</p>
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
            <div key={point}>
              0{index + 1} · {point}
            </div>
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
          <b>누구나 상세 페이지</b> · 실제 생성 예시
        </span>
        <span>스마트스토어 848px</span>
      </div>
    </div>
  );
}
