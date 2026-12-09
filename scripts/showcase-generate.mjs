/**
 * 랜딩 쇼케이스용 "실제 파이프라인 산출물" 생성 러너.
 * 서버(로컬, 실키)가 떠 있는 상태에서 실행한다.
 *   1) 판매자 사진 1장으로 프로젝트 생성
 *   2) analyze → copy → hero → usage → detail (실제 gpt-image-2/카피 생성)
 *   3) html_zip 내보내기 → public/showcase/<id>/ 에 실제 렌더 결과를 푼다
 *   4) bundle JSON 을 저장해 카드 문구(실제 생성 카피)를 뽑는다
 */
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import Database from "better-sqlite3";

const BASE = process.env.SHOWCASE_BASE || "http://127.0.0.1:3115";
const ITEM = process.argv[2];
if (!ITEM) throw new Error("usage: node scripts/showcase-generate.mjs <fashion|tire|beauty|living> [--project <id>]");
const existingIndex = process.argv.indexOf("--project");
const existingProjectId = existingIndex >= 0 ? process.argv[existingIndex + 1] : null;

const ROOT = "/workspace/bill";
const DB_PATH = process.env.NDP_DB_PATH || "/workspace/bill/data/showcase-run/showcase.db";

function ownerOf(projectId) {
  const db = new Database(DB_PATH, { readonly: true });
  const row = db.prepare("SELECT owner_key FROM projects WHERE id = ?").get(projectId);
  db.close();
  return row?.owner_key ?? null;
}
const inputPath = path.join(ROOT, "public/showcase", ITEM, "input.jpg");
const outDir = path.join(ROOT, "public/showcase", ITEM);
const workDir = path.join(ROOT, "data/showcase-run", ITEM);
fs.mkdirSync(workDir, { recursive: true });

let cookie = "";
async function call(url, init = {}) {
  const response = await fetch(`${BASE}${url}`, {
    ...init,
    headers: { ...(init.headers || {}), ...(cookie ? { cookie } : {}) },
  });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  for (const entry of setCookie) {
    const [pair] = entry.split(";");
    const [name] = pair.split("=");
    const others = cookie
      .split("; ")
      .filter((part) => part && !part.startsWith(`${name}=`))
      .join("; ");
    cookie = others ? `${others}; ${pair}` : pair;
  }
  return response;
}

async function json(url, init) {
  const response = await call(url, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`${url} → ${response.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

const TITLES = {
  fashion: "데일리 소프트 레더 크로스백",
  tire: "프리미엄 올시즌 타이어 235/55R19",
  beauty: "세라마이드 배리어 세럼",
  living: "모닝 라이트 세라믹 스탠드",
};

async function createProject() {
  const form = new FormData();
  form.set("title", TITLES[ITEM] ?? `showcase-${ITEM}`);
  form.set("templateId", ITEM === "fashion" ? "fashion" : "living");
  form.set("channelPresetId", "naver_smartstore");
  const buffer = fs.readFileSync(inputPath);
  form.set("photos", new Blob([buffer], { type: "image/jpeg" }), `${ITEM}-input.jpg`);
  const response = await call("/api/projects", { method: "POST", body: form });
  const text = await response.text();
  if (!response.ok) throw new Error(`create → ${response.status} ${text.slice(0, 300)}`);
  return JSON.parse(text).project;
}

async function step(projectId, name) {
  const started = Date.now();
  const body = { step: name, idempotencyKey: `${ITEM}-${name}-${started}` };
  const response = await call(`/api/projects/${projectId}/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    return { ok: false, status: response.status, error: text.slice(0, 400), ms: Date.now() - started };
  }
  const data = JSON.parse(text);
  return { ok: true, ms: Date.now() - started, provider: data.provider, bundle: data.bundle, generation: data.generation };
}

async function main() {
  let project;
  if (existingProjectId) {
    project = { id: existingProjectId };
    const owner = ownerOf(project.id);
    if (!owner) throw new Error("프로젝트 소유자를 찾지 못했습니다.");
    cookie = `ndp_owner=${owner}`;
    console.log(`[${ITEM}] 기존 프로젝트 ${project.id} 재사용 · owner=${owner.slice(0, 6)}…`);
  } else {
    console.log(`[${ITEM}] 프로젝트 생성…`);
    project = await createProject();
    console.log(`[${ITEM}] project ${project.id}`);
  }

  for (const name of existingProjectId ? [] : ["analyze", "copy", "hero", "usage", "detail"]) {
    const result = await step(project.id, name);
    console.log(`[${ITEM}] ${name}: ${result.ok ? `ok ${Math.round(result.ms / 1000)}s` : `FAIL ${result.status} ${result.error}`}`);
    if (!result.ok) {
      // 이미지 한 컷이 실패해도 나머지는 진행하고, 실패 사실을 남긴다.
      fs.writeFileSync(path.join(workDir, `${name}-error.txt`), String(result.error));
    }
    if (result.bundle) fs.writeFileSync(path.join(workDir, "bundle.json"), JSON.stringify(result.bundle, null, 2));
  }

  console.log(`[${ITEM}] html_zip 내보내기…`);
  const exported = await json(`/api/projects/${project.id}/export`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "html_zip", draft: true }),
  });
  const download = await call(`/api/outputs/${exported.output.id}`);
  if (!download.ok) throw new Error(`download → ${download.status}`);
  const zipBuffer = Buffer.from(await download.arrayBuffer());
  const zip = await JSZip.loadAsync(zipBuffer);

  // public/showcase/<id>/page/ 아래에 실제 렌더 결과를 푼다.
  const pageDir = path.join(outDir, "page");
  fs.rmSync(pageDir, { recursive: true, force: true });
  fs.mkdirSync(pageDir, { recursive: true });
  for (const [name, file] of Object.entries(zip.files)) {
    if (file.dir) continue;
    const target = path.join(pageDir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, await file.async("nodebuffer"));
  }

  // 카드용 대표 이미지: 실제 생성된 AI 컷(히어로)을 그대로 복사
  const bundle = JSON.parse(fs.readFileSync(path.join(workDir, "bundle.json"), "utf8"));
  const aiPhotos = bundle.photos.filter((photo) => photo.roleSource === "ai");
  const hero = aiPhotos.find((photo) => photo.aiCutKind === "hero") ?? aiPhotos[0] ?? bundle.photos[0];
  if (hero) {
    const photoResponse = await call(`/api/projects/${project.id}/files/photos/${hero.id}`);
    if (photoResponse.ok) {
      fs.writeFileSync(path.join(outDir, "cover.jpg"), Buffer.from(await photoResponse.arrayBuffer()));
    }
  }

  const summary = {
    projectId: project.id,
    title: bundle.project.title,
    photos: bundle.photos.map((photo) => ({ id: photo.id, role: photo.role, source: photo.roleSource, ai: photo.aiCutKind ?? null })),
    blocks: bundle.blocks.map((block) => ({ type: block.type, data: block.data })),
    files: Object.keys(zip.files),
  };
  fs.writeFileSync(path.join(workDir, "summary.json"), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(ROOT, "data/showcase-run", `${ITEM}-summary.json`), JSON.stringify(summary, null, 2));
  console.log(`[${ITEM}] done · files=${Object.keys(zip.files).length} · aiCuts=${aiPhotos.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
