/**
 * 고정 배너 — 쇼퍼몰마다 늘 같은 이미지(이벤트·공지·배송 안내·브랜드 인트로/아웃트로)를
 * 상세페이지 위/아래에 붙이고 싶어 한다. 한 번 올려 두면 새 페이지에 자동으로 붙거나,
 * 에디터에서 클릭 한 번으로 붙일 수 있다.
 */

export type BannerPosition = "top" | "bottom";

export const BANNER_POSITION_LABEL: Record<BannerPosition, string> = {
  top: "상단 고정",
  bottom: "하단 고정",
};

export interface FixedBanner {
  id: string;
  ownerKey: string;
  name: string;
  position: BannerPosition;
  /** 새 상세페이지를 만들 때 자동으로 붙일지 */
  autoAttach: boolean;
  orderIndex: number;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  createdAt: string;
  updatedAt: string;
}

export const MAX_BANNERS = 20;
export const MAX_BANNER_BYTES = 8 * 1024 * 1024;
export const BANNER_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
