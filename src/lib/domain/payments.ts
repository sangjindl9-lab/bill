/** 결제(PG) 연동 설정과 결제 내역. */

export type PgProvider = "toss" | "portone";
export type PgMode = "test" | "live";
export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";
export type PaymentItemKind = "plan" | "credit";

export const PG_PROVIDER_LABEL: Record<PgProvider, string> = {
  toss: "토스페이먼츠",
  portone: "포트원(PortOne)",
};

export const PG_MODE_LABEL: Record<PgMode, string> = {
  test: "테스트 모드",
  live: "실운영 모드",
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: "대기",
  paid: "완료",
  failed: "실패",
  refunded: "환불",
};

export interface PgConfig {
  provider: PgProvider;
  mode: PgMode;
  clientKey: string;
  secretKey: string;
  webhookSecret: string;
  updatedAt: string | null;
}

export const EMPTY_PG_CONFIG: PgConfig = {
  provider: "toss",
  mode: "test",
  clientKey: "",
  secretKey: "",
  webhookSecret: "",
  updatedAt: null,
};

export interface Payment {
  id: string;
  orderId: string;
  ownerKey: string;
  userId: string | null;
  itemKind: PaymentItemKind;
  itemId: string;
  itemName: string;
  amountKrw: number;
  provider: string;
  mode: string;
  status: PaymentStatus;
  paymentKey: string | null;
  receiptUrl: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
  /** 관리자 환불 처리 시각·사유 (환불 전에는 null) */
  refundedAt?: string | null;
  refundReason?: string | null;
}
