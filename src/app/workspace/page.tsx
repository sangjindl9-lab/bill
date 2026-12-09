import type { Metadata } from "next";
import Workspace from "@/components/Workspace";

export const metadata: Metadata = {
  title: "작업실 — 누구나 상세 페이지",
  description: "내 크레딧과 사용량, 사용 설명서, 만든 상품을 한 화면에서 확인합니다.",
};

export default function WorkspacePage() {
  return <Workspace />;
}
