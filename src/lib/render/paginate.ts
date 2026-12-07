export interface BlockHeight {
  blockId: string;
  type: string;
  height: number;
  /** 내용이 블록 폭을 넘어 잘리는 경우 */
  overflow?: boolean;
}

export interface PagePlan {
  blockIds: string[];
  height: number;
  /** 블록 하나가 채널 세로 상한보다 커서 단독 페이지가 된 경우 */
  oversized: boolean;
}

/**
 * 블록 경계에서만 페이지를 나눈다.
 * 표 행이나 문장 중간을 자르지 않기 위해, 어떤 블록도 페이지 사이로 쪼개지 않는다.
 */
export function planPages(heights: BlockHeight[], maxHeight: number | null): PagePlan[] {
  const limit = maxHeight && maxHeight > 0 ? maxHeight : Number.POSITIVE_INFINITY;
  const pages: PagePlan[] = [];
  let current: PagePlan | null = null;

  for (const block of heights) {
    if (block.height > limit) {
      if (current && current.blockIds.length > 0) {
        pages.push(current);
        current = null;
      }
      pages.push({ blockIds: [block.blockId], height: block.height, oversized: true });
      continue;
    }
    if (!current) {
      current = { blockIds: [block.blockId], height: block.height, oversized: false };
      continue;
    }
    if (current.height + block.height > limit) {
      pages.push(current);
      current = { blockIds: [block.blockId], height: block.height, oversized: false };
    } else {
      current.blockIds.push(block.blockId);
      current.height += block.height;
    }
  }
  if (current && current.blockIds.length > 0) pages.push(current);
  return pages;
}

/** 긴 페이지를 한 장으로 이어 붙일 때, 브라우저 캡처 한계를 넘지 않도록 묶는다. */
export function chunkForStitch(heights: BlockHeight[], maxChunkHeight = 6000): BlockHeight[][] {
  const chunks: BlockHeight[][] = [];
  let current: BlockHeight[] = [];
  let total = 0;
  for (const block of heights) {
    if (current.length > 0 && total + block.height > maxChunkHeight) {
      chunks.push(current);
      current = [];
      total = 0;
    }
    current.push(block);
    total += block.height;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}
