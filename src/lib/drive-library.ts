import { DriveError, type GoogleTransport } from "./google";
import {
  summaryOf,
  validateSnapshot,
  retentionCandidates,
  heads,
  equalJSON,
  type Snapshot,
  type SnapshotMeta,
  type EntityKind,
} from "./library-model";

const BASE = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const APP = "kotoba-loop-v04";
type FileMeta = {
  id: string;
  name: string;
  description?: string;
  appProperties?: Record<string, string>;
  size?: string;
};
const fields = "id,name,description,appProperties,size";
const validId = (v: unknown): v is string =>
  typeof v === "string" && /^[\w-]{1,160}$/.test(v);
const qString = (value: string) =>
  `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
export interface DriveLibrary {
  folderId: string;
  list(): Promise<SnapshotMeta[]>;
  read(meta: SnapshotMeta): Promise<Snapshot>;
  write(snapshot: Snapshot): Promise<SnapshotMeta>;
  catalog(metas: SnapshotMeta[]): Promise<void>;
  prune(metas: SnapshotMeta[]): Promise<void>;
  trash(metas: SnapshotMeta[]): Promise<void>;
}

export class GoogleDriveLibrary implements DriveLibrary {
  folderId = "";
  private folders: string[] = [];
  private catalogId: string | undefined;
  constructor(private transport: GoogleTransport) {}
  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await this.transport.request(url, init);
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > 6 * 1024 * 1024)
      throw new Error("云端文件过大，已停止加载，未覆盖本机资料。");
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error("云端JSON损坏，已保留本机资料。请从历史版本恢复或导出。");
    }
  }
  private async files(q: string): Promise<FileMeta[]> {
    const files: FileMeta[] = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({
        q,
        pageSize: "1000",
        fields: `nextPageToken,files(${fields})`,
        spaces: "drive",
        ...(pageToken ? { pageToken } : {}),
      });
      const page = await this.json<{
        nextPageToken?: string;
        files?: FileMeta[];
      }>(`${BASE}?${params}`);
      files.push(...(page.files ?? []));
      if (files.length > 50000)
        throw new Error("云端目录过大，请先导出分批整理；未创建空资料覆盖。");
      pageToken = page.nextPageToken ?? "";
    } while (pageToken);
    return files;
  }
  async initialize() {
    const roots = await this.files(
      `trashed = false and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='app' and value='${APP}' }`,
    );
    if (!roots.length)
      roots.push(
        await this.json<FileMeta>(`${BASE}?fields=${fields}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Kotoba Loop",
            mimeType: "application/vnd.google-apps.folder",
            appProperties: { app: APP },
          }),
        }),
      );
    this.folders = roots.map((r) => r.id).sort();
    this.folderId = this.folders[0];
    return this;
  }
  private folderQuery() {
    if (!this.folderId) throw new Error("尚未初始化个人资料文件夹。");
    return `(${this.folders.map((id) => `${qString(id)} in parents`).join(" or ")}) and trashed = false and appProperties has { key='app' and value='${APP}' }`;
  }
  async list(): Promise<SnapshotMeta[]> {
    const files = await this.files(this.folderQuery());
    const result: SnapshotMeta[] = [];
    for (const file of files) {
      if (file.appProperties?.kind === "catalog") {
        this.catalogId ??= file.id;
        continue;
      }
      let meta: unknown;
      try {
        meta = JSON.parse(file.description ?? "");
      } catch {
        throw new Error("云端目录包含损坏的版本信息，已停止同步，未覆盖资料。");
      }
      if (!meta || typeof meta !== "object")
        throw new Error("云端目录格式不支持，已停止同步。");
      const m = meta as SnapshotMeta;
      if (
        !validId(m.versionId) ||
        !validId(m.entityId) ||
        !["book", "progress", "settings"].includes(m.kind) ||
        !Array.isArray(m.parents) ||
        m.parents.length > 50 ||
        !m.parents.every(validId) ||
        m.parents.includes(m.versionId) ||
        new Set(m.parents).size !== m.parents.length ||
        !Number.isFinite(Date.parse(m.updatedAt)) ||
        Number(file.size) > 6 * 1024 * 1024 ||
        file.appProperties?.versionId !== m.versionId ||
        file.appProperties?.kind !== m.kind ||
        file.appProperties?.entityId !== m.entityId ||
        !validId(file.id)
      )
        throw new Error("云端版本信息无效或文件过大，已保留本机资料。");
      if (
        m.kind === "book" &&
        (!m.summary ||
          m.summary.id !== m.entityId ||
          typeof m.summary.title !== "string" ||
          m.summary.title.length > 100 ||
          !Number.isInteger(m.summary.sceneCount) ||
          m.summary.sceneCount < 0 ||
          m.summary.sceneCount > 1000 ||
          !Number.isInteger(m.summary.turnCount) ||
          m.summary.turnCount < 0 ||
          m.summary.turnCount > 5000 ||
          !(
            m.summary.deletedAt === null ||
            Number.isFinite(Date.parse(m.summary.deletedAt))
          ))
      )
        throw new Error("云端练习册目录损坏，不能创建空册覆盖。");
      result.push({ ...m, fileId: file.id });
    }
    const versions = new Map<string, SnapshotMeta>();
    for (const m of result) {
      const previous = versions.get(m.versionId);
      if (
        previous &&
        !equalJSON({ ...previous, fileId: "" }, { ...m, fileId: "" })
      )
        throw new Error("云端出现不一致的重复版本，已停止同步。");
      versions.set(m.versionId, m);
    }
    const incoming = new Map<string, number>(),
      children = new Map<string, string[]>();
    for (const m of versions.values()) {
      const known = m.parents.filter((id) => versions.has(id));
      incoming.set(m.versionId, known.length);
      for (const id of known) {
        const parent = versions.get(id)!;
        if (parent.kind !== m.kind || parent.entityId !== m.entityId)
          throw new Error("云端版本关联了其他资料，已停止同步。");
        children.set(id, [...(children.get(id) ?? []), m.versionId]);
      }
    }
    const queue = [...incoming]
      .filter(([, count]) => count === 0)
      .map(([id]) => id);
    let visited = 0;
    for (let i = 0; i < queue.length; i++) {
      visited++;
      for (const id of children.get(queue[i]) ?? []) {
        const remaining = incoming.get(id)! - 1;
        incoming.set(id, remaining);
        if (remaining === 0) queue.push(id);
      }
    }
    if (visited !== versions.size)
      throw new Error("云端版本存在循环，已停止同步并保留本机资料。");
    return result;
  }
  async read(meta: SnapshotMeta): Promise<Snapshot> {
    const snapshot = validateSnapshot(
      await this.json<unknown>(
        `${BASE}/${encodeURIComponent(meta.fileId)}?alt=media`,
      ),
    );
    if (
      snapshot.versionId !== meta.versionId ||
      snapshot.kind !== meta.kind ||
      snapshot.entityId !== meta.entityId ||
      JSON.stringify(snapshot.parents) !== JSON.stringify(meta.parents)
    )
      throw new Error("云端文件内容与目录不一致，未覆盖资料。");
    return snapshot;
  }
  private metadata(snapshot: Snapshot): Omit<SnapshotMeta, "fileId"> {
    return {
      kind: snapshot.kind,
      entityId: snapshot.entityId,
      versionId: snapshot.versionId,
      parents: snapshot.parents,
      updatedAt: snapshot.updatedAt,
      ...(snapshot.data.kind === "book"
        ? { summary: summaryOf(snapshot.data) }
        : {}),
    };
  }
  async write(snapshot: Snapshot): Promise<SnapshotMeta> {
    validateSnapshot(snapshot);
    // Search a stable version ID before retrying an upload with an unknown outcome.
    const existing = await this.files(
      `${this.folderQuery()} and appProperties has { key='versionId' and value=${qString(snapshot.versionId)} }`,
    );
    if (existing.length) {
      const meta = { ...this.metadata(snapshot), fileId: existing[0].id };
      const saved = await this.read(meta);
      if (!equalJSON(saved, snapshot))
        throw new Error("版本ID出现不一致，已停止同步以保护资料。");
      return meta;
    }
    const meta = this.metadata(snapshot);
    const file = await this.upload(
      {
        name:
          snapshot.kind === "book"
            ? `${snapshot.data.kind === "book" ? snapshot.data.title || "未命名练习册" : "练习册"}.json`
            : `${snapshot.kind}-${snapshot.entityId}.json`,
        mimeType: "application/json",
        parents: [this.folderId],
        appProperties: {
          app: APP,
          kind: snapshot.kind,
          versionId: snapshot.versionId,
          entityId: snapshot.entityId,
        },
        description: JSON.stringify(meta),
      },
      snapshot,
    );
    return { ...meta, fileId: file.id };
  }
  private async upload(
    metadata: Record<string, unknown>,
    value: unknown,
    id?: string,
  ): Promise<FileMeta> {
    const body = JSON.stringify(value);
    const start = await this.transport.request(
      `${UPLOAD}${id ? `/${encodeURIComponent(id)}` : ""}?uploadType=resumable&fields=${fields}`,
      {
        method: id ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Upload-Content-Type": "application/json; charset=utf-8",
          "X-Upload-Content-Length": String(
            new TextEncoder().encode(body).byteLength,
          ),
        },
        body: JSON.stringify(metadata),
      },
    );
    const location = start.headers.get("Location");
    if (!location || new URL(location).origin !== "https://www.googleapis.com")
      throw new DriveError("未取得安全的上传地址，本机资料仍保留。", "network");
    return this.json<FileMeta>(location, {
      method: "PUT",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body,
    });
  }
  async catalog(metas: SnapshotMeta[]) {
    const books = new Map<string, SnapshotMeta[]>();
    for (const m of metas)
      if (m.kind === "book")
        books.set(m.entityId, [...(books.get(m.entityId) ?? []), m]);
    const value = {
      schemaVersion: 1,
      kind: "catalog",
      updatedAt: new Date().toISOString(),
      books: [...books.values()].map((ms) => ({
        id: ms[0].entityId,
        heads: heads(ms).map((m) => ({
          versionId: m.versionId,
          fileId: m.fileId,
          ...m.summary,
        })),
      })),
    };
    // The catalog is a disposable mirror. Canonical snapshots are never overwritten.
    const file = await this.upload(
      {
        name: "index.json",
        mimeType: "application/json",
        appProperties: { app: APP, kind: "catalog" },
        ...(!this.catalogId ? { parents: [this.folderId] } : {}),
      },
      value,
      this.catalogId,
    );
    this.catalogId = file.id;
  }
  async trash(metas: SnapshotMeta[]) {
    for (const m of metas)
      await this.transport.request(`${BASE}/${encodeURIComponent(m.fileId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trashed: true }),
      });
  }
  async prune(metas: SnapshotMeta[]) {
    const groups = new Map<string, SnapshotMeta[]>();
    for (const m of metas) {
      const key = `${m.kind}:${m.entityId}`;
      groups.set(key, [...(groups.get(key) ?? []), m]);
    }
    for (const group of groups.values())
      await this.trash(retentionCandidates(group));
  }
}
