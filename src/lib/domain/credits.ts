/**
 * 크레딧 정책 — 한 곳에서 정하고 화면·서버가 같이 본다.
 *
 * 원칙: 고객 크레딧(요금제 포함 건수)은 **새 이미지를 만드는 일**에만 쓴다.
 *  - AI 상세페이지 1건(=기본 컷 4장 포함) = 1크레딧
 *  - 컷을 다시 만들거나 추가로 만드는 1장 = 1크레딧
 *  - GIF·썸네일처럼 새 이미지를 만드는 동작 = 1크레딧
 * 나머지(AI 명령·템플릿 변경·직접 편집·문구 재작성·내보내기·되돌리기)는 0크레딧이다.
 * 몇 번을 고쳐도 크레딧이 줄지 않아야 사용자가 마음껏 다듬을 수 있다.
 *
 * 운영 원가(텍스트 20~30원, 이미지 250원)는 고객 크레딧과 별개로 aiRuns 에만 기록하고
 * 관리자 화면에서만 본다.
 */

export type CreditAction =
  | "project"
  | "cut"
  | "gif"
  | "thumbnail"
  | "ai_command"
  | "template"
  | "direct_edit"
  | "copy_rewrite"
  | "export"
  | "undo";

export const CREDIT_COST: Record<CreditAction, number> = {
  project: 1,
  cut: 1,
  gif: 1,
  thumbnail: 1,
  ai_command: 0,
  template: 0,
  direct_edit: 0,
  copy_rewrite: 0,
  export: 0,
  undo: 0,
};

export const CREDIT_ACTION_LABEL: Record<CreditAction, string> = {
  project: "AI 상세페이지 1건(기본 컷 4장 포함)",
  cut: "AI 컷 1장",
  gif: "움직이는 GIF",
  thumbnail: "대표 썸네일",
  ai_command: "AI 명령(문구·색감·배치)",
  template: "템플릿·디자인 전체 변경",
  direct_edit: "직접 편집",
  copy_rewrite: "문구 재작성",
  export: "내보내기·재출력",
  undo: "되돌리기",
};

export function creditCost(action: CreditAction): number {
  return CREDIT_COST[action] ?? 0;
}

/** 화면에 붙이는 배지 문구 — "0크레딧" / "1크레딧" */
export function creditBadge(action: CreditAction): string {
  const cost = creditCost(action);
  return cost === 0 ? "0크레딧" : `${cost}크레딧`;
}

/** 이미지 생성이 크레딧을 쓰는지 (한도 소진 시 402로 막아야 하는 동작) */
export function consumesCredit(action: CreditAction): boolean {
  return creditCost(action) > 0;
}

export const CREDIT_POLICY_LINES: string[] = [
  "AI 상세페이지 1건(기본 컷 4장 포함) = 1크레딧",
  "AI 컷 추가 생성 · GIF · 썸네일 = 1크레딧",
  "AI 명령 · 템플릿 변경 · 직접 편집 · 문구 재작성 · 내보내기 = 0크레딧(무제한)",
  "한도를 다 써도 편집은 계속 되고, 내보내기·다운로드는 유료 요금제에서 열립니다",
];

/** 결과 요약창에 넣는 한 줄 */
export function creditSummary(action: CreditAction, remaining?: number): string {
  const cost = creditCost(action);
  if (cost === 0) return "이번 작업: 크레딧 0 (이미지 생성 없음)";
  return remaining === undefined
    ? `이번 작업: 크레딧 ${cost} 사용 (이미지 생성)`
    : `이번 작업: 크레딧 ${cost} 사용 · 남은 ${remaining}`;
}
