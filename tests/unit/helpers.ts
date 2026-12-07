import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { createRepositories, type Repositories } from "@/lib/repositories";
import { addFact, createProject, updateFact } from "@/lib/services/projectService";
import { getStorage, type FileStorage } from "@/lib/storage";
import type { FactKind, Photo, Project } from "@/lib/domain/types";

let counter = 0;

export function testContext(): { repos: Repositories; storage: FileStorage } {
  return { repos: createRepositories(getDb()), storage: getStorage() };
}

export function sampleImage(name: "tumbler-front.png" | "tumbler-detail.png" = "tumbler-front.png"): {
  name: string;
  buffer: Buffer;
} {
  const file = path.join(process.cwd(), "samples", name);
  return { name, buffer: fs.readFileSync(file) };
}

export async function makeProject(options?: {
  photos?: number;
  title?: string;
  templateId?: "living" | "fashion" | "digital";
  channelPresetId?: "naver_smartstore" | "coupang" | "custom";
}): Promise<{ project: Project; photos: Photo[]; repos: Repositories }> {
  const { repos, storage } = testContext();
  const photoCount = options?.photos ?? 1;
  const files = [sampleImage("tumbler-front.png")];
  if (photoCount > 1) files.push(sampleImage("tumbler-detail.png"));

  const project = await createProject(repos, storage, {
    ownerKey: `unit-owner-${++counter}`,
    title: options?.title ?? `테스트 상품 ${counter}`,
    templateId: options?.templateId ?? "living",
    channelPresetId: options?.channelPresetId ?? "naver_smartstore",
    files,
  });

  return { project, photos: repos.photos.list(project.id), repos };
}

export function approveFact(
  repos: Repositories,
  project: Project,
  kind: FactKind,
  label: string,
  value: string,
  unit: string | null = null,
): string {
  const fact = addFact(repos, project, {
    kind,
    label,
    value,
    unit,
    source: "seller_input",
    evidence: "테스트 근거",
  });
  updateFact(repos, project, fact.id, { value, approve: true });
  return fact.id;
}
