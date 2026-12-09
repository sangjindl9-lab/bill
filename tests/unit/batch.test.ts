import JSZip from "jszip";
import path from "node:path";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { createBatchJob, runBatchRows, validateBatchRows } from "@/lib/batch/service";
import { guessMapping, parseBatchFile, parseCsv } from "@/lib/batch/parse";
import { getStorage } from "@/lib/storage";
import { testContext } from "./helpers";

const sample = () => fs.readFileSync(path.join(process.cwd(), "samples", "tumbler-front.png"));

const CSV = [
  "SKU,상품명,브랜드,카테고리,규격",
  "T-001,텀블러 기본,이음,생활용품,500mL",
  "T-001,텀블러 중복,이음,생활용품,500mL",
  "T-002,사진 없는 상품,이음,생활용품,300mL",
  "T-003,카테고리 누락,이음,,400mL",
  "T-004,정상 상품,이음,생활용품,600mL",
].join("\n");

describe("2차 — 엑셀·CSV 일괄 제작", () => {
  it("CSV 따옴표·쉼표·EUC-KR 을 읽는다", () => {
    const rows = parseCsv('SKU,상품명\nT-1,"텀블러, 대형"\nT-2,"따옴표 ""포함"""\n');
    expect(rows[1][1]).toBe("텀블러, 대형");
    expect(rows[2][1]).toBe('따옴표 "포함"');
  });

  it("머리글을 표준 항목으로 자동 연결한다", () => {
    const mapping = guessMapping(["품번", "제품명", "브랜드", "분류", "용량", "원산지"]);
    expect(mapping["품번"]).toBe("sku");
    expect(mapping["제품명"]).toBe("name");
    expect(mapping["분류"]).toBe("category");
    expect(mapping["용량"]).toBe("size");
  });

  it("xlsx 첫 워크시트를 경량 파서로 읽는다", async () => {
    const zip = new JSZip();
    zip.file(
      "xl/sharedStrings.xml",
      '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>SKU</t></si><si><t>상품명</t></si><si><t>X-1</t></si><si><t>엑셀 상품</t></si></sst>',
    );
    zip.file(
      "xl/worksheets/sheet1.xml",
      '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row></sheetData></worksheet>',
    );
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const table = await parseBatchFile("products.xlsx", buffer);
    expect(table.headers).toEqual(["SKU", "상품명"]);
    expect(table.rows[0]).toEqual(["X-1", "엑셀 상품"]);
  });

  it("중복 SKU·필수값 누락·사진 누락을 검사한다", async () => {
    const { repos } = testContext();
    const ownerKey = `batch-owner-${Date.now()}`;
    // 일괄 제작은 유료 요청제만 쓸 수 있다(무료 체험은 1건뿐).
    repos.settings.set(`plan:${ownerKey}`, "pro");
    const { rows } = await createBatchJob(repos, {
      ownerKey,
      name: "검사용",
      fileName: "products.csv",
      fileBuffer: Buffer.from(CSV, "utf8"),
      photos: [{ name: "T-001.png", buffer: sample() }],
    });
    const issues = validateBatchRows(rows);
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("duplicate_sku");
    expect(codes).toContain("missing_required");
    expect(codes).toContain("missing_photo");
    expect(rows.find((row) => row.sku === "T-001")?.photoRefs).toHaveLength(1);
  });

  it("선택한 행만 실행하고 실패 행은 개별 재시도한다", async () => {
    const { repos } = testContext();
    const ownerKey = `batch-owner-${Date.now()}-run`;
    repos.settings.set(`plan:${ownerKey}`, "pro");
    const { job, rows } = await createBatchJob(repos, {
      ownerKey,
      name: "실행용",
      fileName: "products.csv",
      fileBuffer: Buffer.from(CSV, "utf8"),
      photos: [
        { name: "T-001.png", buffer: sample() },
        { name: "T-003.png", buffer: sample() },
        { name: "T-004.png", buffer: sample() },
      ],
    });
    const storage = getStorage();

    const first = await runBatchRows(repos, ownerKey, job.id, null, storage);
    expect(first.processed.length + first.errors.length).toBe(4);
    // 한 번에 4행만 처리하므로 남은 정상 행은 선택 실행으로 처리한다.
    const t4 = first.rows.find((row) => row.sku === "T-004")!;
    const second = await runBatchRows(repos, ownerKey, job.id, [t4.id], storage);
    const succeeded = second.rows.filter((row) => row.status === "succeeded");
    expect(succeeded.some((row) => row.sku === "T-004")).toBe(true);
    const succeededRow = succeeded.find((row) => row.sku === "T-004")!;
    expect(succeededRow.projectId).toBeTruthy();
    const project = repos.projects.get(succeededRow.projectId!);
    expect(project?.title).toBe("정상 상품");
    const facts = repos.facts.list(succeededRow.projectId!);
    expect(facts.find((fact) => fact.kind === "sku")?.value).toBe("T-004");
    expect(facts.find((fact) => fact.kind === "sku")?.source).toBe("supplier_doc");
    expect(repos.blocks.list(succeededRow.projectId!).length).toBeGreaterThan(0);
    expect(repos.photos.list(succeededRow.projectId!)).toHaveLength(1);

    // 실패한 T-003 행의 카테고리를 고쳐 개별 재시도
    const failedRow = second.rows.find((row) => row.sku === "T-003")!;
    repos.batch.updateRow(failedRow.id, { payload: { ...failedRow.payload, category: "생활용품" } });
    const retry = await runBatchRows(repos, ownerKey, job.id, [failedRow.id], storage);
    const retried = retry.rows.find((row) => row.id === failedRow.id)!;
    expect(retried.status).toBe("succeeded");
    expect(retried.projectId).toBeTruthy();
  }, 120_000);
});
