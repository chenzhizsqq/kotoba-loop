import type {
  Dialogue,
  PracticeBook,
  SheetRows,
  SheetValue,
  Turn,
  WorkbookData,
} from "../types";
import { parseRuby } from "./ruby";

export class WorkbookError extends Error {
  constructor(public issues: string[]) {
    super(issues.join("\n"));
    this.name = "WorkbookError";
  }
}
const text = (value: SheetValue | undefined) =>
  value == null ? "" : String(value).trim();
const empty = (row: SheetValue[]) => row.every((v) => text(v) === "");
type Row = { number: number; values: Record<string, SheetValue> };

function rows(
  sheet: string,
  data: SheetRows | undefined,
  requiredHeaders: string[],
  issues: string[],
): Row[] {
  if (!data?.length) {
    issues.push(`${sheet}：工作表或第一行表头缺失`);
    return [];
  }
  const headers = data[0].map(text);
  const seen = new Set<string>();
  for (const h of headers.filter(Boolean)) {
    if (seen.has(h)) issues.push(`${sheet} 第1行：表头 ${h} 重复`);
    seen.add(h);
  }
  for (const h of requiredHeaders)
    if (!headers.includes(h)) issues.push(`${sheet} 第1行：缺少列 ${h}`);
  return data
    .slice(1)
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => !empty(row))
    .map(({ row, index }) => ({
      number: index + 2,
      values: Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ""])),
    }));
}
function enabled(value: SheetValue | undefined): boolean {
  const s = text(value).toUpperCase();
  if (s === "" || s === "TRUE") return true;
  if (s === "FALSE") return false;
  throw new Error("enabled 只能填 TRUE、FALSE 或留空");
}

export function parseWorkbook(
  data: WorkbookData,
  source: PracticeBook["source"],
): PracticeBook {
  const issues: string[] = [];
  const warnings: string[] = [];
  if (
    (data.Config?.length ?? 0) > 101 ||
    (data.Dialogues?.length ?? 0) > 1001 ||
    (data.Turns?.length ?? 0) > 5001
  )
    throw new WorkbookError([
      "第一版最多支持100条配置、1000个场景和5000条台词，请拆分练习册",
    ]);
  const configRows = rows("Config", data.Config, ["key", "value"], issues);
  const config = new Map<string, string>();
  for (const row of configRows) {
    const key = text(row.values.key);
    if (!key || !text(row.values.value))
      issues.push(`Config 第${row.number}行：key 和 value 不能为空`);
    if (config.has(key))
      issues.push(`Config 第${row.number}行：key ${key} 重复`);
    config.set(key, text(row.values.value));
  }
  if (config.get("schema_version") !== "2")
    issues.push("Config：schema_version 必须为 2，请使用当前模板");
  const language = config.get("default_language");
  if (language !== "ja-JP")
    issues.push("Config：第一版 default_language 请填 ja-JP");
  const dialogueRows = rows(
    "Dialogues",
    data.Dialogues,
    ["dialogue_id", "title", "tags", "enabled"],
    issues,
  );
  const dialogueMap = new Map<string, Dialogue & { enabled: boolean }>();
  for (const row of dialogueRows) {
    const id = text(row.values.dialogue_id);
    const title = text(row.values.title);
    if (!id || /\s/.test(id))
      issues.push(`Dialogues 第${row.number}行：dialogue_id 不能为空或含空格`);
    if (dialogueMap.has(id))
      issues.push(`Dialogues 第${row.number}行：dialogue_id ${id} 重复`);
    if (!title) issues.push(`Dialogues 第${row.number}行：title 不能为空`);
    let active = true;
    try {
      active = enabled(row.values.enabled);
    } catch (e) {
      issues.push(`Dialogues 第${row.number}行：${(e as Error).message}`);
    }
    dialogueMap.set(id, {
      id,
      title,
      tags: text(row.values.tags)
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      enabled: active,
      turns: [],
    });
  }
  const turnRows = rows(
    "Turns",
    data.Turns,
    [
      "turn_id",
      "dialogue_id",
      "turn_order",
      "role",
      "text_ruby",
      "translation_zh",
    ],
    issues,
  );
  const ids = new Set<string>();
  const orders = new Set<string>();
  for (const row of turnRows) {
    const v = row.values;
    const id = text(v.turn_id);
    const parentId = text(v.dialogue_id);
    const parent = dialogueMap.get(parentId);
    const prefix = `Turns 第${row.number}行`;
    if (!id || /\s/.test(id))
      issues.push(`${prefix}：turn_id 不能为空或含空格`);
    if (ids.has(id)) issues.push(`${prefix}：turn_id ${id} 重复`);
    ids.add(id);
    if (!parent)
      issues.push(`${prefix}：dialogue_id ${parentId} 对应的场景不存在`);
    const order = Number(v.turn_order);
    if (!Number.isSafeInteger(order) || order < 1)
      issues.push(`${prefix}：turn_order 必须为正整数`);
    const orderKey = `${parentId}\u0000${order}`;
    if (orders.has(orderKey))
      issues.push(`${prefix}：同一场景的 turn_order ${order} 重复`);
    orders.add(orderKey);
    const role = text(v.role);
    if (role !== "partner" && role !== "user")
      issues.push(`${prefix}：role 只能为 partner 或 user`);
    try {
      const annotated = text(v.text_ruby);
      const ruby = parseRuby(annotated);
      if (ruby.missingReading)
        warnings.push(`${prefix}：有汉字尚未注音，可以在表格里补充读音`);
      if (parent && (role === "partner" || role === "user")) {
        const turn: Turn = {
          id,
          dialogueId: parentId,
          order,
          role,
          annotated,
          translation: text(v.translation_zh),
          tokens: ruby.tokens,
          plain: ruby.plain,
          spoken: ruby.spoken,
        };
        parent.turns.push(turn);
      }
    } catch (e) {
      issues.push(`${prefix} text_ruby：${(e as Error).message}`);
    }
  }
  const dialogues: Dialogue[] = [];
  for (const d of dialogueMap.values()) {
    if (!d.enabled) continue;
    d.turns.sort((a, b) => a.order - b.order);
    if (
      !d.turns.some((t) => t.role === "partner") ||
      !d.turns.some((t) => t.role === "user")
    )
      issues.push(
        `Dialogues ${d.id}：启用的场景至少包含一条 partner 和一条 user 台词`,
      );
    dialogues.push({ id: d.id, title: d.title, tags: d.tags, turns: d.turns });
  }
  if (issues.length) throw new WorkbookError(issues);
  if (!dialogues.length)
    throw new WorkbookError([
      "没有可练习的场景，请在 Dialogues 添加场景并启用",
    ]);
  return { language: language!, dialogues, warnings, source };
}

/** Local file import is a fallback for Sheets users who export an Excel copy. */
export async function importExcel(file: File): Promise<PracticeBook> {
  if (!/\.xlsx$/i.test(file.name))
    throw new WorkbookError([
      "请选择 .xlsx 文件；Google 表格可通过“文件 → 下载 → Microsoft Excel”导出",
    ]);
  if (file.size > 5 * 1024 * 1024)
    throw new WorkbookError(["文件超过 5MB，请删除图片或多余内容后再导入"]);
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const names = ["Config", "Dialogues", "Turns"] as const;
  const data = {} as WorkbookData;
  let sheets;
  try {
    sheets = await readXlsxFile(file);
  } catch {
    throw new WorkbookError([
      "无法解析这个Excel文件，请重新从Google表格下载 .xlsx 格式",
    ]);
  }
  for (const name of names) {
    const sheet = sheets.find((s) => s.sheet === name);
    if (!sheet)
      throw new WorkbookError([`缺少 ${name} 工作表，请使用下载的模板`]);
    data[name] = sheet.data.map((row) =>
      row.map((value) => {
        if (
          value == null ||
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"
        )
          return value;
        throw new WorkbookError([
          `${name} 中有不支持的日期类型，请将ID和正文设为纯文本`,
        ]);
      }),
    );
  }
  const fingerprint = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  const id = Array.from(new Uint8Array(fingerprint), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return parseWorkbook(data, { kind: "file", name: file.name, id });
}
