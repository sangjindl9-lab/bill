"use client";

import { useEffect, useRef, useState } from "react";
import { SHOWCASE_ITEMS, type ShowcaseItem } from "@/lib/landing/showcases";

const PAGE_WIDTH = 848;

/**
 * 실제 파이프라인 출력물(html_zip)을 그대로 보여 준다.
 * - 카드: AI가 만든 착용·사용·디테일 컷 3장 + 생성된 히어로 카피
 * - 모달: 앱이 렌더링한 상세페이지를 848px 원본 비율로 축소해 끝까지 스크롤
 */
export default function ShowcaseGrid() {
  const [active, setActive] = useState<ShowcaseItem | null>(null);

  return (
    <>
      <div className="lp-showcase" data-testid="landing-showcase">
        {SHOWCASE_ITEMS.map((item) => (
          <button
            type="button"
            className="lp-case"
            key={item.id}
            onClick={() => setActive(item)}
            aria-label={`${item.product} 실제 생성 상세페이지 보기`}
            data-testid={`showcase-${item.id}`}
          >
            <div className="lp-case-head">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.input} alt="" loading="lazy" />
              <div className="t">
                <b>{item.category}</b>
                <span>입력 · {item.inputNote}</span>
              </div>
              <span className="lp-case-flag">실제 생성</span>
            </div>

            <div className="lp-case-cover">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.cuts[0].src} alt={`${item.product} AI 생성 이미지`} loading="lazy" />
              <div className="lp-case-cover-copy">
                <span>{item.product}</span>
                <strong>{item.heading}</strong>
              </div>
            </div>

            <div className="lp-case-cuts">
              {item.cuts.slice(1).map((cut) => (
                <figure key={cut.src}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={cut.src} alt={`${item.product} ${cut.label}`} loading="lazy" />
                  <figcaption>{cut.label}</figcaption>
                </figure>
              ))}
              <div className="lp-case-cuts-note">
                <b>사진 1장</b>
                <span>으로 AI가 만든 컷</span>
              </div>
            </div>

            <div className="lp-case-foot">
              <span>{item.engine}</span>
              <b>상세페이지 전체 보기 →</b>
            </div>
          </button>
        ))}
      </div>

      {active && <ShowcaseModal item={active} onClose={() => setActive(null)} onNavigate={setActive} />}
    </>
  );
}

function ShowcaseModal({
  item,
  onClose,
  onNavigate,
}: {
  item: ShowcaseItem;
  onClose: () => void;
  onNavigate: (item: ShowcaseItem | null) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [scale, setScale] = useState(1);
  const [pageHeight, setPageHeight] = useState(1400);

  const index = SHOWCASE_ITEMS.findIndex((entry) => entry.id === item.id);
  const prev = SHOWCASE_ITEMS[(index - 1 + SHOWCASE_ITEMS.length) % SHOWCASE_ITEMS.length];
  const next = SHOWCASE_ITEMS[(index + 1) % SHOWCASE_ITEMS.length];

  useEffect(() => {
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") onNavigate(next);
      if (event.key === "ArrowLeft") onNavigate(prev);
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose, onNavigate, next, prev]);

  useEffect(() => {
    const measure = () => {
      const wrap = wrapRef.current;
      const frame = frameRef.current;
      if (!wrap) return;
      const width = wrap.clientWidth || PAGE_WIDTH;
      setScale(Math.min(1, width / PAGE_WIDTH));
      try {
        const height = frame?.contentDocument?.documentElement.scrollHeight;
        if (height && height > 400) setPageHeight(height);
      } catch {
        // 다른 출처면 높이를 읽을 수 없다 — 기본 높이를 쓴다.
      }
    };
    measure();
    const timers = [200, 800, 1600, 2600].map((ms) => setTimeout(measure, ms));
    window.addEventListener("resize", measure);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", measure);
    };
  }, [item.id]);

  return (
    <div
      className="lp-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="showcase-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${item.product} 실제 생성 상세페이지`}
        data-testid="showcase-modal"
      >
        <header className="showcase-modal-head">
          <div className="showcase-modal-input">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.input} alt={`${item.product} 입력 사진`} />
            <div>
              <b>{item.product}</b>
              <span>{item.inputNote} → AI 상세페이지</span>
            </div>
          </div>
          <div className="showcase-modal-actions">
            <a className="btn btn-small" href={item.page} target="_blank" rel="noreferrer">
              새 탭에서 열기
            </a>
            <button ref={closeRef} type="button" className="showcase-close" onClick={onClose} aria-label="닫기" data-testid="showcase-close">
              ✕
            </button>
          </div>
        </header>

        <div className="showcase-modal-body">
          <div
            className="showcase-frame-wrap"
            ref={wrapRef}
            style={{ height: Math.round(pageHeight * scale) }}
          >
            <iframe
              ref={frameRef}
              key={item.id}
              src={item.page}
              title={`${item.product} 상세페이지`}
              className="showcase-frame"
              scrolling="no"
              style={{ width: PAGE_WIDTH, height: pageHeight, transform: `scale(${scale})` }}
              onLoad={() => {
                try {
                  const height = frameRef.current?.contentDocument?.documentElement.scrollHeight;
                  if (height && height > 400) setPageHeight(height);
                } catch {
                  // 높이를 못 읽으면 기본값 유지
                }
              }}
            />
          </div>
        </div>

        <footer className="showcase-modal-foot">
          <span className="showcase-modal-note">
            실제 생성 결과입니다. {item.engine}로 사진 1장에서 착용·사용·디테일 컷과 카피·스펙·FAQ를 만들고, 앱의
            상세페이지 렌더러로 출력했습니다. 페이지의 “초안” 배지는 판매 전 검수 전 상태라는 뜻이며, 상품
            정보·수치는 판매자가 확인한 값만 반영합니다.
          </span>
          <div className="showcase-nav">
            <button type="button" className="btn btn-small" onClick={() => onNavigate(prev)} aria-label="이전 예시">
              ← {prev.category}
            </button>
            <button type="button" className="btn btn-small" onClick={() => onNavigate(next)} aria-label="다음 예시">
              {next.category} →
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
