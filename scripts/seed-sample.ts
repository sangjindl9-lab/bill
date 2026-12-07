import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { createRepositories } from "@/lib/repositories";
import { getStorage } from "@/lib/storage";
import { createProject, addFact, updateFact } from "@/lib/services/projectService";
import { generateDraft } from "@/lib/draft";
import { getTemplate } from "@/lib/domain/templates";

/**
 * 권리 문제가 없는 샘플 상품(텀블러)을 로컬 DB 에 만든다.
 * 실행: npm run seed:sample
 */
const OWNER = "sample-owner";
const SAMPLE_DIR = path.join(process.cwd(), "samples");

async function main() {
  if (!fs.existsSync(path.join(SAMPLE_DIR, "tumbler-front.png"))) {
    console.error("샘플 이미지가 없습니다. 먼저 `npm run samples` 를 실행해 주세요.");
    process.exit(1);
  }

  const repos = createRepositories(getDb());
  const storage = getStorage();

  const existing = repos.projects
    .listByOwner(OWNER)
    .find((project) => project.title.startsWith("샘플 스테인리스 텀블러"));
  if (existing) {
    console.log(`이미 샘플 프로젝트가 있습니다: ${existing.id}`);
    return;
  }

  const project = await createProject(repos, storage, {
    ownerKey: OWNER,
    title: "샘플 스테인리스 텀블러 500ml",
    templateId: "living",
    channelPresetId: "naver_smartstore",
    files: [
      { name: "tumbler-front.png", buffer: fs.readFileSync(path.join(SAMPLE_DIR, "tumbler-front.png")) },
      { name: "tumbler-detail.png", buffer: fs.readFileSync(path.join(SAMPLE_DIR, "tumbler-detail.png")) },
    ],
  });

  const facts = [
    { kind: "sku" as const, label: "SKU", value: "SAMPLE-TMB-001", source: "seller_input" as const },
    { kind: "name" as const, label: "상품명", value: "샘플 스테인리스 텀블러 500ml", source: "seller_input" as const },
    { kind: "brand" as const, label: "브랜드", value: "누구나샘플", source: "seller_input" as const },
    { kind: "category" as const, label: "카테고리", value: "생활용품 > 텀블러", source: "seller_input" as const },
    { kind: "spec" as const, label: "용량", value: "500", unit: "mL", source: "seller_input" as const, evidence: "라벨 앞면" },
    { kind: "material" as const, label: "소재", value: "스테인리스 스틸", source: "seller_input" as const },
    { kind: "components" as const, label: "구성품", value: "텀블러 본체, 뚜껑", source: "seller_input" as const },
    { kind: "caution" as const, label: "주의사항", value: "뜨거운 음료를 넣을 때 화상에 주의하세요.", source: "seller_input" as const },
  ];

  for (const fact of facts) {
    const created = addFact(repos, project, fact);
    updateFact(repos, project, created.id, { value: fact.value, approve: true });
  }

  const allFacts = repos.facts.list(project.id);
  const photos = repos.photos.list(project.id);
  const blocks = generateDraft({
    project,
    template: getTemplate(project.templateId),
    photos,
    facts: allFacts,
    factCandidates: [],
    brandKit: null,
    approvedName: "샘플 스테인리스 텀블러 500ml",
  });

  repos.blocks.replaceAll(
    project.id,
    blocks.map((block, index) => ({
      ...block,
      id: `${project.id.slice(0, 8)}-b${index}-${block.type}`,
      projectId: project.id,
    })),
  );

  repos.projects.update(project.id, { status: "needs_review" });

  console.log("샘플 프로젝트를 만들었습니다.");
  console.log(`- 프로젝트 ID: ${project.id}`);
  console.log(`- 주소: /projects/${project.id}`);
  console.log("- 사진 2장, 승인된 사실만으로 초안 블록을 만들었습니다. 검수판에서 남은 자리표시 문구를 확인하세요.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
