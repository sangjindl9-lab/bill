"use client";

/**
 * 관리자 대시보드용 가벼운 SVG 차트.
 * - 외부 라이브러리 없이 반응형(viewBox)으로 그린다.
 * - 값은 <title> 로도 남겨 마우스를 올리면 원래 숫자를 볼 수 있다.
 * - 색은 앱의 디자인 토큰(--primary, --accent, --danger)을 그대로 쓴다.
 */

export function compactWon(value: number): string {
  if (value === 0) return "0원";
  if (Math.abs(value) >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}억`;
  if (Math.abs(value) >= 10_000) {
    const man = value / 10_000;
    return `${man >= 100 ? Math.round(man) : man.toFixed(1)}만`;
  }
  return `${value.toLocaleString("ko-KR")}원`;
}

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

interface Series {
  label: string;
  values: number[];
  color: string;
  /** 막대 위에 겹쳐 그릴 값(환불 등) */
  overlay?: number[];
}

export function GroupedBarChart({
  labels,
  series,
  height = 200,
  format = compactWon,
  ariaLabel,
  emptyText,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  format?: (value: number) => string;
  ariaLabel: string;
  emptyText?: string;
}) {
  if (series.every((item) => item.values.every((value) => value === 0))) {
    return <ChartEmpty height={height} text={emptyText ?? "아직 기록이 없습니다."} label={ariaLabel} />;
  }
  const width = 720;
  const padding = { top: 16, right: 12, bottom: 28, left: 48 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const max = niceMax(Math.max(1, ...series.flatMap((item) => item.values)));
  const group = labels.length > 0 ? plotW / labels.length : plotW;
  const barW = Math.max(3, (group * 0.64) / Math.max(1, series.length));
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const gridColor = "#e8e3d9";

  return (
    <svg
      className="chart-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={ariaLabel}
      preserveAspectRatio="none"
    >
      <title>{ariaLabel}</title>
      {ticks.map((tick) => {
        const y = padding.top + plotH * (1 - tick);
        return (
          <g key={tick}>
            <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke={gridColor} strokeWidth={1} />
            <text x={padding.left - 8} y={y + 4} textAnchor="end" fontSize={11} fill="#6b665c">
              {format(Math.round(max * tick))}
            </text>
          </g>
        );
      })}
      {labels.map((label, index) => {
        const groupX = padding.left + group * index + group / 2;
        return (
          <g key={`${label}-${index}`}>
            {series.map((item, s) => {
              const value = item.values[index] ?? 0;
              const barH = max > 0 ? (value / max) * plotH : 0;
              const x = groupX - (barW * series.length) / 2 + barW * s;
              return (
                <rect
                  key={item.label}
                  x={x}
                  y={padding.top + plotH - barH}
                  width={barW}
                  height={Math.max(0, barH)}
                  rx={Math.min(3, barW / 2)}
                  fill={item.color}
                  opacity={0.92}
                >
                  <title>{`${label} · ${item.label} ${format(value)}`}</title>
                </rect>
              );
            })}
            {(labels.length <= 8 || index % 2 === 0) && (
              <text x={groupX} y={height - 8} textAnchor="middle" fontSize={11} fill="#6b665c">
                {label.slice(5)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function AreaLineChart({
  labels,
  values,
  color = "var(--primary)",
  height = 180,
  format = compactWon,
  ariaLabel,
  emptyText,
}: {
  labels: string[];
  values: number[];
  color?: string;
  height?: number;
  format?: (value: number) => string;
  ariaLabel: string;
  emptyText?: string;
}) {
  if (values.every((value) => value === 0)) {
    return <ChartEmpty height={height} text={emptyText ?? "아직 기록이 없습니다."} label={ariaLabel} />;
  }
  const width = 720;
  const padding = { top: 16, right: 12, bottom: 28, left: 48 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const max = niceMax(Math.max(1, ...values));
  const stepX = labels.length > 1 ? plotW / (labels.length - 1) : plotW;
  const points = values.map((value, index) => {
    const x = padding.left + stepX * index;
    const y = padding.top + plotH - (max > 0 ? (value / max) * plotH : 0);
    return { x, y, value };
  });
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");
  const area = `${line} L${padding.left + plotW},${padding.top + plotH} L${padding.left},${padding.top + plotH} Z`;
  const ticks = [0, 0.5, 1];

  return (
    <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel} preserveAspectRatio="none">
      <title>{ariaLabel}</title>
      {ticks.map((tick) => {
        const y = padding.top + plotH * (1 - tick);
        return (
          <g key={tick}>
            <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#e8e3d9" strokeWidth={1} />
            <text x={padding.left - 8} y={y + 4} textAnchor="end" fontSize={11} fill="#6b665c">
              {format(Math.round(max * tick))}
            </text>
          </g>
        );
      })}
      <path d={area} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((point, index) => (
        <g key={`${labels[index]}-${index}`}>
          <circle cx={point.x} cy={point.y} r={3} fill={color}>
            <title>{`${labels[index]} · ${format(point.value)}`}</title>
          </circle>
          {(labels.length <= 8 || index % 2 === 0) && (
            <text x={point.x} y={height - 8} textAnchor="middle" fontSize={11} fill="#6b665c">
              {labels[index].slice(5)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function ChartEmpty({ height, text, label }: { height: number; text: string; label: string }) {
  return (
    <div className="chart-empty" style={{ minHeight: height }} role="img" aria-label={`${label} · ${text}`}>
      <span className="chart-empty-mark" aria-hidden="true">—</span>
      <p>{text}</p>
    </div>
  );
}

export function ShareBars({
  rows,
  format = compactWon,
}: {
  rows: { label: string; sub?: string; value: number; percent: number; tone?: "primary" | "accent" }[];
  format?: (value: number) => string;
}) {
  if (rows.length === 0) {
    return <p className="muted small">아직 사용 기록이 없습니다.</p>;
  }
  return (
    <ul className="share-bars">
      {rows.map((row) => (
        <li key={`${row.label}-${row.sub ?? ""}`}>
          <div className="share-bars-head">
            <strong>{row.label}</strong>
            {row.sub && <span className="muted small">{row.sub}</span>}
            <span className="share-bars-value">
              {format(row.value)} · {row.percent}%
            </span>
          </div>
          <div className="share-bars-track" aria-hidden="true">
            <i
              style={{
                width: `${Math.min(100, Math.max(2, row.percent))}%`,
                background: row.tone === "accent" ? "var(--accent)" : "var(--primary)",
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
