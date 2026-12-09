export function won(value: number): string {
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}

export function num(value: number): string {
  return Math.round(value).toLocaleString("ko-KR");
}

export function percent(value: number): string {
  return `${Math.round(value)}%`;
}

export function ms(value: number): string {
  if (!value) return "-";
  if (value < 1000) return `${value}ms`;
  return `${(value / 1000).toFixed(1)}초`;
}

export function dayLabel(day: string): string {
  return day.slice(5).replace("-", "/");
}

/** 표 안에서 쓰는 짧은 일시 (한국 시간) — 예: 12.09 15:41 */
export function shortDateTime(iso: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(kst.getUTCMonth() + 1)}.${pad(kst.getUTCDate())} ${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`;
}

export function statusLabel(status: string): string {
  const map: Record<string, string> = {
    succeeded: "성공",
    failed: "실패",
    pending: "진행 중",
    budget_exceeded: "예산 초과",
    unknown_outcome: "확인 필요",
    paid: "완료",
    refunded: "환불",
  };
  return map[status] ?? status;
}

export function kindLabel(kind: string): string {
  const map: Record<string, string> = {
    analyze: "사진 분석",
    copy: "카피 작성",
    ai_image: "AI 이미지",
    image_bg: "배경 정리",
    block_edit: "블록 수정",
    draft: "초안",
    translate: "번역",
  };
  return map[kind] ?? kind;
}

export function providerLabel(provider: string): string {
  const map: Record<string, string> = {
    local: "로컬",
    "local:template": "로컬 템플릿",
    "local_dictionary": "로컬 번역",
    openai: "OpenAI",
    gemini: "Gemini",
    anthropic: "Anthropic",
  };
  return map[provider] ?? provider;
}
