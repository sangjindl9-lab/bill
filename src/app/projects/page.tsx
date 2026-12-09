import { redirect } from "next/navigation";

/** 예전 목록 주소(/projects)는 작업실로 보낸다. (/projects/[id] 편집기는 그대로) */
export default function ProjectsIndexPage() {
  redirect("/workspace");
}
