/**
 * 사이트 로고 마크 — 둥근 프레임 안에 '누' 한 글자를 기하학적 선으로 그린 모노그램.
 *
 * 헤더·푸터·로그인·관리자 화면이 모두 이 컴포넌트를 쓴다. 그래서 로고를 바꿀 때는
 * 이 파일 한 곳만 고치면 전체에 반영된다.
 *
 * 크기는 CSS(.brand-mark)가 정한다(헤더 34px, 모바일 30px, 푸터 28px).
 * 선 굵기는 viewBox(48) 기준 3.2 → 34px에서 약 2.3px로, 28~36px에서도 뭉개지지 않는 얇은 선이다.
 * 선 색은 currentColor라서 밝은 화면에서는 차콜(#0F172A), 어두운 배경(푸터·관리자 상단바)에서는
 * 흰색으로 덮어쓴다.
 */
export default function BrandMark({ className }: { className?: string }) {
  return (
    <span className={className ? `brand-mark ${className}` : "brand-mark"} aria-hidden="true">
      <svg
        viewBox="0 0 48 48"
        fill="none"
        stroke="currentColor"
        strokeWidth={3.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        {/* 둥근 사각 프레임 */}
        <rect x="5" y="5" width="38" height="38" rx="11" />
        {/* 'ㄴ' — 세로획에서 오른쪽으로 꺾이는 가로획 */}
        <path d="M15.1 13.3v7.1h19.4" />
        {/* 'ㅜ' — 가로획과 가운데에서 내려오는 세로획 */}
        <path d="M12.9 27h22.2" />
        <path d="M24 27v7.5" />
      </svg>
    </span>
  );
}
