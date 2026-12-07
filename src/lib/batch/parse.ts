import JSZip from "jszip";
import { BATCH_FIELDS, type BatchField } from "@/lib/domain/phase23";

export interface ParsedTable {
  headers: string[];
  rows: string[][];
  format: "csv" | "xlsx";
}

const MAX_ROWS = 500;
const MAX_COLUMNS = 40;

function decodeText(buffer: Buffer): string {
  const utf8 = new TextDecoder("utf-8").decode(buffer);
  const broken = (utf8.match(/\uFFFD/g) ?? []).length;
  if (broken > 0) {
    try {
      return new TextDecoder("euc-kr").decode(buffer);
    } catch {
      return utf8;
    }
  }
  return utf8.replace(/^\uFEFF/, "");
}

/** 따옴표·줄바꿈·쉼표가 섞인 CSV 도 처리하는 간단 파서 */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = ["\t", ";", ","].sort(
    (a, b) => (firstLine.split(b).length - firstLine.split(a).length),
  )[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (char === "\n") {
      row.push(field.trim());
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else if (char === "\r") {
      // skip
    } else {
      field += char;
    }
  }
  row.push(field.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

function columnIndexFromRef(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, "").toUpperCase();
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return Math.max(0, index - 1);
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
}

function textOf(xml: string): string {
  const parts = [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXmlEntities(match[1]));
  return parts.join("");
}

/** 경량 XLSX 리더: 첫 워크시트의 값만 읽는다 (공유 문자열·인라인 문자열·숫자). */
export async function parseXlsx(buffer: Buffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buffer);
  const sharedFile = zip.file("xl/sharedStrings.xml");
  const shared: string[] = [];
  if (sharedFile) {
    const xml = await sharedFile.async("string");
    for (const match of xml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)) shared.push(textOf(match[1]));
  }

  const sheetFiles = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort();
  if (sheetFiles.length === 0) throw new Error("XLSX 안에서 워크시트를 찾지 못했습니다.");
  const sheet = await zip.file(sheetFiles[0])!.async("string");

  const rows: string[][] = [];
  for (const rowMatch of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const values: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1] ?? "";
      const index = ref ? columnIndexFromRef(ref) : values.length;
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? "";
      let value = "";
      if (type === "s") {
        const sharedIndex = Number(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? -1);
        value = shared[sharedIndex] ?? "";
      } else if (type === "inlineStr") {
        value = textOf(body);
      } else if (type === "str") {
        value = decodeXmlEntities(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
      } else {
        value = decodeXmlEntities(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
      }
      while (values.length < index) values.push("");
      values[index] = value.trim();
    }
    if (values.some((value) => value !== "")) rows.push(values);
  }
  return rows;
}

export async function parseBatchFile(filename: string, buffer: Buffer): Promise<ParsedTable> {
  const lower = filename.toLowerCase();
  let table: string[][];
  let format: ParsedTable["format"];

  if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
    table = await parseXlsx(buffer);
    format = "xlsx";
  } else if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) {
    table = parseCsv(decodeText(buffer));
    format = "csv";
  } else {
    throw new Error(".csv 또는 .xlsx 파일만 올릴 수 있습니다.");
  }

  if (table.length < 2) throw new Error("머리글과 데이터 행이 있는 파일을 올려 주세요.");
  const headers = table[0].slice(0, MAX_COLUMNS).map((header) => header.trim());
  if (headers.every((header) => !header)) throw new Error("머리글(열 이름)이 비어 있습니다.");

  const rows = table
    .slice(1, 1 + MAX_ROWS)
    .map((row) => headers.map((_, index) => (row[index] ?? "").trim()))
    .filter((row) => row.some((value) => value !== ""));

  return { headers, rows, format };
}

const SYNONYMS: Record<BatchField, string[]> = {
  sku: ["sku", "상품코드", "코드", "품번", "sku코드", "productcode", "product code", "id"],
  name: ["상품명", "제품명", "품명", "name", "productname", "product name", "title"],
  brand: ["브랜드", "제조사", "상호", "brand", "maker"],
  category: ["카테고리", "분류", "category", "cate"],
  model: ["모델명", "모델", "model", "modelno", "model no"],
  color: ["색상", "컬러", "color", "colour"],
  size: ["사이즈", "크기", "용량", "size", "capacity"],
  spec: ["규격", "스펙", "사양", "spec", "specification"],
  material: ["소재", "재질", "material"],
  components: ["구성", "구성품", "포함품", "components", "package"],
  origin: ["원산지", "제조국", "origin", "made in"],
  certification: ["인증", "인증번호", "certification", "cert"],
  caution: ["주의", "주의사항", "caution", "warning"],
};

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[\s_\-()[\]/]/g, "");
}

/** 머리글 이름으로 열 연결을 자동 추정한다. 사용자가 화면에서 바꿀 수 있다. */
export function guessMapping(headers: string[]): Record<string, BatchField | null> {
  const mapping: Record<string, BatchField | null> = {};
  const used = new Set<BatchField>();
  const normalized = headers.map(normalizeHeader);

  for (const field of BATCH_FIELDS) {
    const synonyms = SYNONYMS[field].map(normalizeHeader);
    const exact = normalized.findIndex((header) => header && synonyms.includes(header));
    const partial = normalized.findIndex(
      (header) => header && synonyms.some((synonym) => header.includes(synonym) || synonym.includes(header)),
    );
    const index = exact >= 0 ? exact : partial;
    if (index >= 0 && !used.has(field)) {
      mapping[headers[index]] = field;
      used.add(field);
    }
  }
  for (const header of headers) {
    if (!(header in mapping)) mapping[header] = null;
  }
  return mapping;
}

export function rowFromMapping(
  headers: string[],
  row: string[],
  mapping: Record<string, BatchField | null>,
): Partial<Record<BatchField, string>> {
  const payload: Partial<Record<BatchField, string>> = {};
  headers.forEach((header, index) => {
    const field = mapping[header];
    if (!field) return;
    const value = (row[index] ?? "").trim();
    if (value) payload[field] = value;
  });
  return payload;
}
