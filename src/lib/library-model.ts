import type { PracticeBook, ReviewMap, WorkbookData } from "../types";
import { parseRuby } from "./ruby";
import { parseWorkbook } from "./workbook";
import { DEFAULT_SPEECH_RATE, SPEECH_RATES } from "./speech-rate";

export const MAX_BOOK_BYTES = 5 * 1024 * 1024;
export const MAX_TURNS = 5000;
export const GUEST = "guest";
export type Correction = { text: string; reading: string };
export type EditableTurn = {
  id: string;
  role: "partner" | "user";
  text: string;
  translation: string;
  translationLanguage: string;
  corrections: Correction[];
};
export type EditableScene = {
  id: string;
  title: string;
  tags: string;
  turns: EditableTurn[];
};
export type BookData = {
  kind: "book";
  id: string;
  title: string;
  language: "ja-JP";
  scenes: EditableScene[];
  deletedAt: string | null;
};
export type ProgressData = { kind: "progress"; id: string; marks: ReviewMap };
export type SettingsData = {
  kind: "settings";
  id: "preferences";
  speed: number;
  readingMode: "ruby" | "hiragana" | "original";
};
export type EntityData = BookData | ProgressData | SettingsData;
export type EntityKind = EntityData["kind"];
export type Account = { id: string; email: string; name: string };
export type BookSummary = {
  id: string;
  title: string;
  sceneCount: number;
  turnCount: number;
  deletedAt: string | null;
};
export type Snapshot = {
  schemaVersion: 1;
  kind: EntityKind;
  entityId: string;
  versionId: string;
  baseVersion: string | null;
  parents: string[];
  updatedAt: string;
  data: EntityData;
};
export type SnapshotMeta = Omit<
  Snapshot,
  "data" | "schemaVersion" | "baseVersion"
> & { fileId: string; summary?: BookSummary };
export type LocalRecord = {
  key: string;
  owner: string;
  data: EntityData;
  revision: number;
  savedRevision: number;
  baseVersions: string[];
  lastSyncedAt: string | null;
  pending?: { snapshot: Snapshot; revision: number };
};
export const defaults = (): SettingsData => ({
  kind: "settings",
  id: "preferences",
  speed: DEFAULT_SPEECH_RATE,
  readingMode: "ruby",
});
export const entityKey = (kind: EntityKind, id: string) => `${kind}:${id}`;
export const recordKey = (owner: string, kind: EntityKind, id: string) =>
  `${owner}:${entityKey(kind, id)}`;
export const dirty = (record: LocalRecord) =>
  record.revision !== record.savedRevision || Boolean(record.pending);
export const uid = () => crypto.randomUUID();
export const newTurn = (role: EditableTurn["role"]): EditableTurn => ({
  id: uid(),
  role,
  text: "",
  translation: "",
  translationLanguage: "zh-CN",
  corrections: [],
});
export const newScene = (): EditableScene => ({
  id: uid(),
  title: "新场景",
  tags: "",
  turns: [newTurn("partner"), newTurn("user")],
});
export const newBook = (title = "我的日语练习"): BookData => ({
  kind: "book",
  id: uid(),
  title,
  language: "ja-JP",
  scenes: [newScene()],
  deletedAt: null,
});
export const summaryOf = (book: BookData): BookSummary => ({
  id: book.id,
  title: book.title || "未命名练习册",
  sceneCount: book.scenes.length,
  turnCount: book.scenes.reduce((n, s) => n + s.turns.length, 0),
  deletedAt: book.deletedAt,
});
export const byteSize = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).byteLength;
export function equalJSON(a: unknown, b: unknown) {
  const canonical = (value: unknown) =>
    JSON.stringify(value, (_key, item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, item[key]]),
          )
        : item,
    );
  return canonical(a) === canonical(b);
}
export function validateAccount(value: unknown): Account {
  if (
    !object(value) ||
    !identifier(value.id) ||
    value.id === GUEST ||
    typeof value.email !== "string" ||
    value.email.length > 320 ||
    typeof value.name !== "string" ||
    value.name.length > 300
  )
    throw new Error("本机账号信息损坏，请先保留浏览器资料并检查备份。");
  return { id: value.id, email: value.email, name: value.name };
}
export function validateLocalRecord(
  value: unknown,
  owner: string,
): LocalRecord {
  const invalid = () => {
    throw new Error(
      "本机缓存格式损坏，已停止同步，未覆盖原有资料。请保留浏览器资料并检查备份。",
    );
  };
  if (
    !object(value) ||
    value.owner !== owner ||
    !Array.isArray(value.baseVersions) ||
    value.baseVersions.length > 50 ||
    !value.baseVersions.every(identifier) ||
    new Set(value.baseVersions).size !== value.baseVersions.length ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    !Number.isSafeInteger(value.savedRevision) ||
    Number(value.savedRevision) < 0 ||
    Number(value.savedRevision) > Number(value.revision) ||
    !(value.lastSyncedAt === null || date(value.lastSyncedAt))
  )
    return invalid();
  const data = validateData(value.data);
  if (value.key !== recordKey(owner, data.kind, data.id)) return invalid();
  if (value.pending !== undefined) {
    if (
      !object(value.pending) ||
      !Number.isSafeInteger(value.pending.revision) ||
      Number(value.pending.revision) < 1 ||
      Number(value.pending.revision) > Number(value.revision)
    )
      return invalid();
    const snapshot = validateSnapshot(value.pending.snapshot);
    if (
      snapshot.kind !== data.kind ||
      snapshot.entityId !== data.id ||
      !sameVersions(snapshot.parents, value.baseVersions)
    )
      return invalid();
  }
  return structuredClone(value) as unknown as LocalRecord;
}
const object = (v: unknown): v is Record<string, unknown> =>
  Boolean(v && typeof v === "object" && !Array.isArray(v));
const identifier = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-zA-Z0-9_-]{1,160}$/.test(v) &&
  !["__proto__", "constructor", "prototype"].includes(v);
const string = (v: unknown, max = 50000): v is string =>
  typeof v === "string" && v.length <= max;
const date = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
export function validateData(value: unknown): EntityData {
  if (!object(value) || !identifier(value.id))
    throw new Error("资料ID或结构无效，未覆盖现有资料。");
  if (value.kind === "book") {
    if (
      !string(value.title, 100) ||
      value.language !== "ja-JP" ||
      !Array.isArray(value.scenes) ||
      value.scenes.length > 1000 ||
      !(value.deletedAt === null || date(value.deletedAt))
    )
      throw new Error("练习册格式无效，未覆盖现有资料。");
    const ids = new Set<string>([value.id]);
    let count = 0;
    for (const scene of value.scenes) {
      if (
        !object(scene) ||
        !identifier(scene.id) ||
        ids.has(scene.id) ||
        !string(scene.title, 100) ||
        !string(scene.tags, 300) ||
        !Array.isArray(scene.turns)
      )
        throw new Error("场景格式或ID重复，请检查导入文件。");
      ids.add(scene.id);
      for (const turn of scene.turns) {
        if (
          !object(turn) ||
          !identifier(turn.id) ||
          ids.has(turn.id) ||
          !["partner", "user"].includes(String(turn.role)) ||
          !string(turn.text) ||
          !string(turn.translation) ||
          !string(turn.translationLanguage, 30) ||
          !Array.isArray(turn.corrections) ||
          turn.corrections.length > 100
        )
          throw new Error("台词格式或ID无效，请检查资料。");
        ids.add(turn.id);
        for (const c of turn.corrections)
          if (!object(c) || !string(c.text, 200) || !string(c.reading, 400))
            throw new Error("读音校正格式无效。");
        count++;
      }
    }
    if (count > MAX_TURNS || byteSize(value) > MAX_BOOK_BYTES)
      throw new Error("每册最多5000条台词、5MiB正文，请先拆成多个练习册。");
  } else if (value.kind === "progress") {
    if (
      !object(value.marks) ||
      Object.keys(value.marks).length > 1000 ||
      Object.entries(value.marks).some(
        ([id, mark]) =>
          !identifier(id) ||
          !object(mark) ||
          !["again", "done"].includes(String(mark.mark)) ||
          !date(mark.updatedAt),
      )
    )
      throw new Error("复习记录格式无效。");
  } else if (value.kind === "settings") {
    if (
      value.id !== "preferences" ||
      ![...SPEECH_RATES, 0.65, 0.85].includes(Number(value.speed)) ||
      !["ruby", "hiragana", "original"].includes(String(value.readingMode))
    )
      throw new Error("设置格式无效。");
  } else throw new Error("无法识别的资料类型，未覆盖现有资料。");
  return structuredClone(value) as EntityData;
}
export function validateSnapshot(value: unknown): Snapshot {
  if (!object(value) || value.schemaVersion !== 1)
    throw new Error(
      "不支持的JSON协议版本，请更新APP或导出资料，未覆盖现有内容。",
    );
  if (
    !identifier(value.versionId) ||
    !identifier(value.entityId) ||
    !date(value.updatedAt) ||
    !Array.isArray(value.parents) ||
    value.parents.length > 50 ||
    !value.parents.every(identifier) ||
    new Set(value.parents).size !== value.parents.length ||
    value.parents.includes(value.versionId) ||
    value.baseVersion !== (value.parents[0] ?? null)
  )
    throw new Error("云端版本信息损坏，未覆盖现有内容。");
  const data = validateData(value.data);
  if (data.kind !== value.kind || data.id !== value.entityId)
    throw new Error("云端文件与资料ID不一致，已停止读取。");
  return {
    schemaVersion: 1,
    kind: data.kind,
    entityId: data.id,
    versionId: value.versionId,
    parents: [...value.parents],
    baseVersion: value.baseVersion as string | null,
    updatedAt: value.updatedAt,
    data,
  };
}
/** Snapshots are immutable; concurrent writers create branches instead of overwriting. */
export function heads(metas: SnapshotMeta[]): SnapshotMeta[] {
  const consumed = new Set(metas.flatMap((m) => m.parents));
  const byVersion = new Map<string, SnapshotMeta>();
  for (const meta of metas) byVersion.set(meta.versionId, meta);
  return [...byVersion.values()]
    .filter((m) => !consumed.has(m.versionId))
    .sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) ||
        a.versionId.localeCompare(b.versionId),
    );
}
export function sameVersions(a: string[], b: string[]) {
  return [...a].sort().join(",") === [...b].sort().join(",");
}
export function retentionCandidates(
  metas: SnapshotMeta[],
  keep = 3,
): SnapshotMeta[] {
  const current = heads(metas);
  if (current.length !== 1) return [];
  const versions = new Map(metas.map((m) => [m.versionId, m]));
  const retained = new Set<string>();
  const queue = [...current];
  while (queue.length && retained.size < keep) {
    const next = queue.shift()!;
    if (retained.has(next.versionId)) continue;
    retained.add(next.versionId);
    for (const parent of next.parents) {
      const previous = versions.get(parent);
      if (previous) queue.push(previous);
    }
  }
  return metas.filter((m) => !retained.has(m.versionId));
}
export function annotationFor(turn: EditableTurn): string {
  if (!turn.text.trim()) return "";
  // Legacy annotated imports remain supported. Ordinary editing uses separate fields.
  if (!turn.corrections.some((c) => c.text || c.reading)) {
    parseRuby(turn.text);
    return turn.text;
  }
  if (/[{}|]/.test(turn.text))
    throw new Error("请先移除旧读音标记，再使用下方校正字段。");
  const rules = turn.corrections
    .filter((c) => c.text || c.reading)
    .sort((a, b) => b.text.length - a.text.length);
  const seen = new Set<string>();
  for (const c of rules) {
    if (
      !c.text ||
      !c.reading ||
      !turn.text.includes(c.text) ||
      /[{}|]/.test(c.text) ||
      !/^[\p{Script=Hiragana}ー\s]+$/u.test(c.reading) ||
      seen.has(c.text)
    )
      throw new Error("读音校正需要原句中的词语与平假名读音，每个词只填一次。");
    seen.add(c.text);
  }
  let result = "",
    at = 0;
  while (at < turn.text.length) {
    const rule = rules.find((c) => turn.text.startsWith(c.text, at));
    if (rule) {
      result += `{${rule.text}|${rule.reading}}`;
      at += rule.text.length;
    } else result += turn.text[at++];
  }
  return result;
}
export function practiceFromDocument(
  book: BookData,
  owner: string,
): PracticeBook | null {
  const scenes = book.scenes.filter(
    (s) =>
      s.turns.some((t) => t.role === "partner" && t.text.trim()) &&
      s.turns.some((t) => t.role === "user" && t.text.trim()),
  );
  if (!scenes.length) return null;
  const workbook: WorkbookData = {
    Config: [
      ["key", "value"],
      ["schema_version", 2],
      ["default_language", "ja-JP"],
    ],
    Dialogues: [
      ["dialogue_id", "title", "tags", "enabled"],
      ...scenes.map((s) => [s.id, s.title || "未命名场景", s.tags, true]),
    ],
    Turns: [
      [
        "turn_id",
        "dialogue_id",
        "turn_order",
        "role",
        "text_ruby",
        "translation_zh",
      ],
      ...scenes.flatMap((s) =>
        s.turns
          .filter((t) => t.text.trim())
          .map((t, i) => [
            t.id,
            s.id,
            i + 1,
            t.role,
            annotationFor(t),
            t.translation,
          ]),
      ),
    ],
  };
  return parseWorkbook(workbook, {
    kind: "library",
    id: `${owner}:${book.id}`,
    name: book.title || "未命名练习册",
  });
}
export function fromPractice(book: PracticeBook): BookData {
  return {
    kind: "book",
    id: uid(),
    title: book.source.name.replace(/\.xlsx$/i, ""),
    language: "ja-JP",
    deletedAt: null,
    scenes: book.dialogues.map((s) => ({
      id: uid(),
      title: s.title,
      tags: s.tags.join(","),
      turns: s.turns.map((t) => ({
        id: uid(),
        role: t.role,
        text: t.annotated,
        translation: t.translation,
        translationLanguage: "zh-CN",
        corrections: [],
      })),
    })),
  };
}
export function cloneBook(book: BookData): BookData {
  return {
    ...structuredClone(book),
    id: uid(),
    title: `${book.title}（副本）`.slice(0, 100),
    deletedAt: null,
    scenes: book.scenes.map((s) => ({
      ...structuredClone(s),
      id: uid(),
      turns: s.turns.map((t) => ({ ...structuredClone(t), id: uid() })),
    })),
  };
}
export function parseBackup(text: string): BookData[] {
  if (new TextEncoder().encode(text).byteLength > 50 * 1024 * 1024)
    throw new Error("备份文件超过50MiB，请分批导入。");
  const value: unknown = JSON.parse(text);
  if (
    !object(value) ||
    value.format !== "kotoba-loop-backup" ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.books) ||
    !value.books.length ||
    value.books.length > 100
  )
    throw new Error("备份格式或协议不支持，未改动现有资料。");
  return value.books.map((v) => {
    const book = validateData(v);
    if (book.kind !== "book") throw new Error("备份内包含无效练习册。");
    return book;
  });
}
