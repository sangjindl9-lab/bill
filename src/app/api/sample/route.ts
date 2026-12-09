import { consumeGuestCreate } from "@/lib/security/rateLimit";
import { currentUser } from "@/lib/auth/cookies";
import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { fail, ok, ownerFrom, withOwnerCookie, ownerForWrite } from "@/lib/api";
import { getTemplate } from "@/lib/domain/templates";
import { generateDraft } from "@/lib/draft";
import { repos } from "@/lib/repos";
import { HttpError, badRequest } from "@/lib/security/errors";
import { createProject, addFact, updateFact } from "@/lib/services/projectService";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 권리 문제가 없는 샘플 상품(도형으로 그린 텀블러)으로 프로젝트를 만든다. */
export async function POST(request: NextRequest) {
  try {
    const { ownerKey, shouldSetCookie } = ownerForWrite(repos(), request);
    const dir = path.join(process.cwd(), "samples");
    const front = path.join(dir, "tumbler-front.png");
    const detail = path.join(dir, "tumbler-detail.png");
    if (!fs.existsSync(front) || !fs.existsSync(detail)) {
      throw badRequest("샘플 이미지가 없습니다. `npm run samples` 로 샘플을 만든 뒤 다시 시도해 주세요.");
    }

    const store = repos();

    // 샘플은 무료 크레딧에서 제외하지만, 반복 호출로 유료 AI 를 계속 돌리지 못하게 빈도를 제한한다.
    const windowMs = 10 * 60 * 1000;
    const recentSamples = store.projects
      .listByOwner(ownerKey)
      .filter((item) => item.isSample && Date.now() - Date.parse(item.createdAt) < windowMs).length;
    if (recentSamples >= 3) {
      throw new HttpError(429, "샘플은 10분에 3번까지 만들 수 있습니다. 잠시 후 다시 시도해 주세요.", "sample_rate_limited");
    }

    if (!currentUser(store, request)) consumeGuestCreate(request);

    const project = await createProject(store, getStorage(), {
      sample: true,
      ownerKey,
      title: "샘플 스테인리스 텀블러 500ml",
      templateId: "living",
      channelPresetId: "naver_smartstore",
      files: [
        { name: "tumbler-front.png", buffer: fs.readFileSync(front) },
        { name: "tumbler-detail.png", buffer: fs.readFileSync(detail) },
      ],
    });

    const facts = [
      { kind: "sku" as const, label: "SKU", value: "SAMPLE-TMB-001" },
      { kind: "name" as const, label: "상품명", value: "샘플 스테인리스 텀블러 500ml" },
      { kind: "brand" as const, label: "브랜드", value: "누구나샘플" },
      { kind: "category" as const, label: "카테고리", value: "생활용품 > 텀블러" },
      { kind: "spec" as const, label: "용량", value: "500", unit: "mL" },
      { kind: "material" as const, label: "소재", value: "스테인리스 스틸" },
      { kind: "components" as const, label: "구성품", value: "텀블러 본체, 뚜껑" },
      { kind: "caution" as const, label: "주의사항", value: "뜨거운 음료를 넣을 때 화상에 주의하세요." },
    ];

    for (const fact of facts) {
      const created = addFact(store, project, {
        kind: fact.kind,
        label: fact.label,
        value: fact.value,
        unit: fact.unit ?? null,
        source: "seller_input",
      });
      updateFact(store, project, created.id, { value: fact.value, approve: true });
    }

    const allFacts = store.facts.list(project.id);
    const blocks = generateDraft({
      project,
      template: getTemplate(project.templateId),
      photos: store.photos.list(project.id),
      facts: allFacts,
      factCandidates: [],
      brandKit: null,
      approvedName: "샘플 스테인리스 텀블러 500ml",
    });
    store.blocks.replaceAll(
      project.id,
      blocks.map((block, index) => ({
        ...block,
        id: `${project.id.slice(0, 8)}-b${index}-${block.type}`,
        projectId: project.id,
      })),
    );
    store.projects.update(project.id, { status: "needs_review" });

    const response = ok({ project: store.projects.get(project.id) }, { status: 201 });
    return shouldSetCookie ? withOwnerCookie(response, ownerKey, request) : response;
  } catch (error) {
    return fail(error);
  }
}
