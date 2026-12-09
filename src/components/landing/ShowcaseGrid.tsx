"use client";

import { useEffect, useState } from "react";
import DetailMock from "@/components/landing/DetailMock";
import { SHOWCASE_ITEMS, type ShowcaseItem } from "@/lib/landing/showcases";

export default function ShowcaseGrid() {
  const [active, setActive] = useState<ShowcaseItem | null>(null);

  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setActive(null);
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [active]);

  return (
    <>
      <div className="lp-showcase" data-testid="landing-showcase">
        {SHOWCASE_ITEMS.map((item) => (
          <button
            type="button"
            className="lp-case"
            key={item.id}
            onClick={() => setActive(item)}
            aria-label={`${item.product} 상세페이지 예시 미리보기`}
            data-testid={`showcase-${item.id}`}
          >
            <div className="lp-case-head">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.image} alt="" loading="lazy" />
              <div className="t">
                <b>{item.category}</b>
                <span>입력 · {item.inputNote}</span>
              </div>
              <span className="arrow" aria-hidden="true">
                →
              </span>
            </div>
            <DetailMock item={item} />
            <div className="lp-case-foot">
              <span>사진 1장 → 상세페이지 1장</span>
              <b>예시 보기</b>
            </div>
          </button>
        ))}
      </div>

      {active && (
        <div
          className="lp-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setActive(null);
          }}
        >
          <div className="lp-modal" role="dialog" aria-modal="true" aria-label={`${active.product} 상세페이지 예시`} data-testid="showcase-modal">
            <button type="button" className="lp-modal-close" onClick={() => setActive(null)} aria-label="닫기">
              ✕
            </button>
            <div className="lp-modal-shot">
              <span className="label">입력한 사진</span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={active.image} alt={`${active.product} 입력 사진`} />
              <p className="lp-modal-input-note">
                이 사진 한 장으로 오른쪽 상세페이지가 만들어집니다. AI 착용컷·연출컷도 같은 사진에서 파생됩니다.
              </p>
            </div>
            <div className="lp-modal-copy">
              <span className="kicker">{active.category}</span>
              <h3>{active.product}</h3>
              <p>{active.hook}</p>
              <DetailMock item={active} variant="modal" />
              <p className="lp-modal-note">
                화면 구성을 보여 주는 디자인 예시입니다. 실제 상품 정보·수치·인증은 판매자가 확인한 값만 반영합니다.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
