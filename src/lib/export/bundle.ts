import JSZip from "jszip";
import sharp from "sharp";
import type { AnyBlock, Fact, Photo, ProjectBundle } from "@/lib/domain/types";
import { escapeHtml } from "@/lib/render/html";

export const KEYWORD_NOTICE = "참고용 키워드 후보 — 검색 상위 노출·매출 보장 아님";

const STOPWORDS = new Set([
  "상품",
  "제품",
  "정보",
  "안내",
  "확인",
  "필요",
  "사진",
  "구성",
  "구성품",
  "주의",
  "주의사항",
  "배송",
  "교환",
  "반품",
  "소재",
  "색상",
  "사이즈",
  "브랜드",
  "카테고리",
  "상품명",
  "그리고",
  "합니다",
  "있습니다",
]);

/** 제목·승인 사실·구매 포인트에서 검색 키워드 후보를 만든다. (노출 보장 아님) */
export function keywordCandidates(title: string, facts: Fact[], blocks: AnyBlock[]): string[] {
  const approved = facts.filter((fact) => fact.status === "approved");
  const source = [
    title,
    ...approved.map((fact) => `${fact.label} ${fact.value}`),
    ...blocks
      .filter((block) => block.type === "points")
      .flatMap((block) => (block.type === "points" ? block.data.items.map((item) => `${item.title} ${item.body}`) : [])),
    ...approved
      .filter((fact) => ["category", "material", "color", "size", "brand"].includes(fact.kind))
      .map((fact) => fact.value),
  ].join(" ");

  const words = source
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2 && !STOPWORDS.has(word) && !/^\d+$/.test(word));

  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([word]) => word)
    .slice(0, 20);
}

export interface NoticeRow {
  label: string;
  value: string;
}

/** 상품정보제공고시 형식(요약). 승인된 사실만 채우고, 비어 있으면 "확인 필요"로 둔다. */
export function noticeRows(facts: Fact[], blocks: AnyBlock[]): NoticeRow[] {
  const approved = facts.filter((fact) => fact.status === "approved");
  const pick = (kinds: Fact["kind"][]) =>
    approved
      .filter((fact) => kinds.includes(fact.kind))
      .map((fact) => (fact.unit ? `${fact.value} ${fact.unit}` : fact.value))
      .join(", ");
  const faq = blocks.find((block) => block.type === "faq");
  return [
    { label: "품명 및 모델명", value: [pick(["name"]), pick(["model"])].filter(Boolean).join(" / ") || "확인 필요" },
    { label: "제조자/수입자", value: pick(["brand"]) || "확인 필요" },
    { label: "제조국", value: pick(["origin"]) || "확인 필요" },
    { label: "소재", value: pick(["material"]) || "확인 필요" },
    { label: "크기·용량", value: [pick(["spec"]), pick(["size"])].filter(Boolean).join(" / ") || "확인 필요" },
    { label: "구성품", value: pick(["components"]) || "확인 필요" },
    { label: "인증정보", value: pick(["certification"]) || "확인 필요" },
    { label: "주의사항", value: pick(["caution"]) || "확인 필요" },
    { label: "배송 안내", value: faq && faq.type === "faq" ? faq.data.shipping || "확인 필요" : "확인 필요" },
    { label: "교환·반품 안내", value: faq && faq.type === "faq" ? faq.data.exchange || "확인 필요" : "확인 필요" },
  ];
}

export function noticeHtml(title: string, rows: NoticeRow[]): string {
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"/><title>${escapeHtml(title)} 상품정보제공고시</title>
<style>
  body{font-family:'Noto Sans KR',sans-serif;margin:24px;color:#22201c}
  h1{font-size:20px}
  table{border-collapse:collapse;width:100%;max-width:720px}
  th,td{border:1px solid #d8d2c6;padding:8px 10px;font-size:13px;text-align:left;vertical-align:top}
  th{background:#f4f1ea;width:160px}
  p{font-size:12px;color:#6b6457}
</style></head><body>
<h1>${escapeHtml(title)} — 상품정보제공고시</h1>
<table><tbody>
${rows.map((row) => `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`).join("\n")}
</tbody></table>
<p>승인된 사실만 표시했습니다. 비어 있는 항목은 판매자가 확인한 뒤 채워야 합니다.</p>
</body></html>`;
}

export interface BundleInput {
  bundle: ProjectBundle;
  blocks: AnyBlock[];
  facts: Fact[];
  title: string;
  photos: Photo[];
  photoBuffers: Map<string, { buffer: Buffer; mime: string }>;
  detailJpeg: Buffer | null;
  locale: string;
  versionLabel: string;
}

export interface BundleResult {
  buffer: Buffer;
  filename: string;
  manifest: Record<string, unknown>;
}

/** 상품 콘텐츠 묶음: 썸네일·옵션 이미지·상세 이미지·문구·키워드 후보·상품정보고시를 ZIP 하나로. */
export async function buildContentBundle(input: BundleInput): Promise<BundleResult> {
  const { blocks, facts, title, photos, photoBuffers } = input;
  const zip = new JSZip();
  const files: { name: string; bytes: number; kind: string }[] = [];

  const add = async (name: string, data: Buffer, kind: string) => {
    zip.file(name, data);
    files.push({ name, bytes: data.byteLength, kind });
  };

  const heroBlock = input.bundle.blocks.find((block) => block.type === "hero");
  const heroId = heroBlock && heroBlock.type === "hero" ? heroBlock.data.imagePhotoId : null;
  const heroPhoto = photos.find((photo) => photo.id === heroId) ?? photos[0] ?? null;
  const heroBuffer = heroPhoto ? photoBuffers.get(heroPhoto.id) : undefined;
  if (heroBuffer) {
    const thumbnail = await sharp(heroBuffer.buffer)
      .resize(1000, 1000, { fit: "cover", position: "centre" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();
    await add("thumbnail_1x1.jpg", thumbnail, "thumbnail");
  }

  for (let index = 0; index < photos.length; index++) {
    const photo = photos[index];
    const buffer = photoBuffers.get(photo.id);
    if (!buffer) continue;
    const option = await sharp(buffer.buffer)
      .resize(800, 800, { fit: "cover", position: "centre" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
    await add(`option_${String(index + 1).padStart(2, "0")}_${photo.role}.jpg`, option, "option");
  }

  if (input.detailJpeg) await add("detail_full.jpg", input.detailJpeg, "detail");

  const pointsBlock = blocks.find((block) => block.type === "points");
  const pointLines =
    pointsBlock && pointsBlock.type === "points"
      ? pointsBlock.data.items.map((item) => `- ${item.title}: ${item.body}`)
      : [];
  await add("product_name.txt", Buffer.from(`${title}\n`, "utf8"), "text");
  await add(
    "purchase_points.txt",
    Buffer.from(
      [`${title}`, "", ...(pointLines.length ? pointLines : ["- 구매 포인트를 확인해 주세요."]), "", "승인된 사실만으로 작성했습니다."].join(
        "\n",
      ),
      "utf8",
    ),
    "text",
  );

  const keywords = keywordCandidates(title, facts, blocks);
  await add(
    "keywords.txt",
    Buffer.from([KEYWORD_NOTICE, "", ...keywords.map((word) => `- ${word}`), "", "검색 노출·순위는 쇼핑몰 정책과 경쟁에 따라 달라집니다."].join("\n"), "utf8"),
    "text",
  );

  const rows = noticeRows(facts, blocks);
  await add("product_info_notice.html", Buffer.from(noticeHtml(title, rows), "utf8"), "notice");

  const manifest = {
    product: title,
    locale: input.locale,
    version: input.versionLabel,
    createdAt: new Date().toISOString(),
    channel: {
      id: input.bundle.channel.id,
      width: input.bundle.channel.width,
      maxHeight: input.bundle.channel.maxHeight,
    },
    thumbnail: heroPhoto ? { sourcePhotoId: heroPhoto.id, size: "1000x1000", ratio: "1:1" } : null,
    keywords: { candidates: keywords, notice: KEYWORD_NOTICE },
    notice: rows,
    files,
    stagedCuts: input.bundle.derivatives.filter((item) => item.staged).map((item) => item.id),
    disclaimer: [
      "키워드 후보는 참고용이며 검색 상위 노출·매출을 보장하지 않습니다.",
      "연출 컷은 원본을 합성한 파생 이미지이며 원본과 구분됩니다.",
      "상품정보제공고시 값은 승인된 사실만 표시했습니다.",
    ],
  };
  zip.file("bundle_manifest.json", JSON.stringify(manifest, null, 2));

  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buffer, filename: "", manifest };
}
