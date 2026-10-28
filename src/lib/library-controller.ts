import type { LibraryStorage } from "./library-storage";
import type { DriveLibrary } from "./drive-library";
import { DriveError, disconnectGoogle } from "./google";
import {
  GUEST,
  cloneBook,
  byteSize,
  defaults,
  dirty,
  equalJSON,
  entityKey,
  heads,
  newBook,
  recordKey,
  sameVersions,
  summaryOf,
  uid,
  validateData,
  validateAccount,
  validateLocalRecord,
  type Account,
  type BookData,
  type BookSummary,
  type EntityData,
  type EntityKind,
  type LocalRecord,
  type Snapshot,
  type SnapshotMeta,
} from "./library-model";

export type LibraryState = {
  ready: boolean;
  owner: string;
  account: Account | null;
  connected: boolean;
  connecting: boolean;
  restoring: boolean;
  syncing: boolean;
  saving: number;
  error: string;
  warning: string;
  records: LocalRecord[];
  remote: SnapshotMeta[];
  selectedId: string | null;
  guestDrafts: BookData[];
  lastChecked: number;
};
export type Conflict = {
  kind: EntityKind;
  id: string;
  versions: SnapshotMeta[];
  missing: boolean;
};
export class LibraryController {
  private state: LibraryState = {
    ready: false,
    owner: GUEST,
    account: null,
    connected: false,
    connecting: false,
    restoring: false,
    syncing: false,
    saving: 0,
    error: "",
    warning: "",
    records: [],
    remote: [],
    selectedId: null,
    guestDrafts: [],
    lastChecked: 0,
  };
  private listeners = new Set<() => void>();
  private started?: Promise<void>;
  private writes = Promise.resolve();
  private storageFailed = false;
  private cacheReadFailed = false;
  private failedWrites = new Map<string, number>();
  private epoch = 0;
  private selectionEpoch = 0;
  private drive: DriveLibrary | null = null;
  private sessionAbort: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastAttempt = 0;
  private retryCount = 0;
  private activeSync?: Promise<void>;
  constructor(
    private storage: LibraryStorage,
    private now = () => Date.now(),
  ) {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(change: Partial<LibraryState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((fn) => fn());
  }
  clearError() {
    this.set({ error: "", warning: "" });
  }
  private error(error: unknown) {
    this.set({
      error:
        error instanceof Error ? error.message : "操作未完成，本机内容仍保留。",
    });
  }
  getRecord(kind: EntityKind, id: string) {
    return this.state.records.find(
      (r) => r.data.kind === kind && r.data.id === id,
    );
  }
  getBook(id = this.state.selectedId) {
    const r = id ? this.getRecord("book", id) : undefined;
    return r?.data.kind === "book" ? r.data : null;
  }
  getSettings() {
    const data = this.getRecord("settings", "preferences")?.data;
    return data?.kind === "settings" ? data : defaults();
  }
  getReviews(id: string) {
    const data = this.getRecord("progress", id)?.data;
    return data?.kind === "progress" ? data.marks : {};
  }
  summaries(): BookSummary[] {
    const remoteGroups = new Map<string, SnapshotMeta[]>();
    for (const m of this.state.remote)
      if (m.kind === "book")
        remoteGroups.set(m.entityId, [
          ...(remoteGroups.get(m.entityId) ?? []),
          m,
        ]);
    const books = new Map<string, BookSummary>();
    for (const [id, group] of remoteGroups) {
      const summary = heads(group)[0]?.summary;
      if (summary) books.set(id, summary);
    }
    for (const r of this.state.records)
      if (r.data.kind === "book") books.set(r.data.id, summaryOf(r.data));
    return [...books.values()];
  }
  conflicts(): Conflict[] {
    if (!this.state.connected) return [];
    const groups = new Map<
      string,
      { kind: EntityKind; id: string; versions: SnapshotMeta[] }
    >();
    for (const m of this.state.remote) {
      const key = entityKey(m.kind, m.entityId);
      const group = groups.get(key) ?? {
        kind: m.kind,
        id: m.entityId,
        versions: [],
      };
      group.versions.push(m);
      groups.set(key, group);
    }
    for (const r of this.state.records) {
      const key = entityKey(r.data.kind, r.data.id);
      if (!groups.has(key))
        groups.set(key, { kind: r.data.kind, id: r.data.id, versions: [] });
    }
    const conflicts: Conflict[] = [];
    for (const group of groups.values()) {
      const current = heads(group.versions),
        record = this.getRecord(group.kind, group.id);
      const same =
        record &&
        sameVersions(
          record.baseVersions,
          current.map((m) => m.versionId),
        );
      if (
        (current.length > 1 && !same) ||
        (record && record.baseVersions.length > 0 && current.length === 0) ||
        (record && dirty(record) && !same)
      )
        conflicts.push({
          kind: group.kind,
          id: group.id,
          versions: current,
          missing: current.length === 0,
        });
    }
    return conflicts;
  }
  start() {
    this.started ??= (async () => {
      try {
        const savedAccount = await this.storage.meta<unknown>("lastAccount");
        const account =
          savedAccount == null ? undefined : validateAccount(savedAccount);
        const owner = account?.id ?? GUEST;
        const records = (await this.storage.records(owner)).map((r) =>
          validateLocalRecord(r, owner),
        );
        const selected = await this.storage.meta<string>(`selected:${owner}`);
        this.set({
          ready: true,
          owner,
          account: account ?? null,
          records,
          selectedId:
            selected &&
            records.some(
              (r) => r.data.kind === "book" && r.data.id === selected,
            )
              ? selected
              : (records.find(
                  (r) => r.data.kind === "book" && !r.data.deletedAt,
                )?.data.id ?? null),
        });
      } catch (e) {
        this.set({ ready: true });
        this.storageFailed = true;
        this.cacheReadFailed = true;
        this.error(e);
      }
    })();
    return this.started;
  }
  private replace(record: LocalRecord) {
    this.set({
      records: [
        ...this.state.records.filter((r) => r.key !== record.key),
        record,
      ],
    });
  }
  private persist(record: LocalRecord) {
    const captured = structuredClone(record);
    this.set({ saving: this.state.saving + 1 });
    const operation = this.writes.then(() => this.storage.put(captured));
    this.writes = operation
      .then(
        () => {
          if ((this.failedWrites.get(captured.key) ?? -1) <= captured.revision)
            this.failedWrites.delete(captured.key);
          this.storageFailed =
            this.cacheReadFailed || this.failedWrites.size > 0;
        },
        (e) => {
          this.failedWrites.set(captured.key, captured.revision);
          this.storageFailed = true;
          this.error(e);
        },
      )
      .finally(() => this.set({ saving: Math.max(0, this.state.saving - 1) }));
    return operation;
  }
  private async flush() {
    await this.writes;
    if (this.storageFailed)
      throw new Error(
        "本机写入尚未成功，暂停云端同步。请先导出当前资料并检查浏览器存储空间。",
      );
  }
  async retryLocal() {
    for (const record of this.state.records.filter((r) =>
      this.failedWrites.has(r.key),
    ))
      await this.persist(record);
    await this.flush();
    this.set({ error: "" });
    this.schedule();
  }
  private putData(data: EntityData) {
    if (this.cacheReadFailed)
      throw new Error(
        "本机缓存尚未成功读取，请保留资料并重新载入页面，暂不建立空资料覆盖。",
      );
    const checked = validateData(data),
      existing = this.getRecord(data.kind, data.id);
    const record: LocalRecord = {
      key: recordKey(this.state.owner, data.kind, data.id),
      owner: this.state.owner,
      data: checked,
      revision: (existing?.revision ?? 0) + 1,
      savedRevision: existing?.savedRevision ?? 0,
      baseVersions: existing?.baseVersions ?? [],
      lastSyncedAt: existing?.lastSyncedAt ?? null,
      ...(existing?.pending ? { pending: existing.pending } : {}),
    };
    this.replace(record);
    void this.persist(record).catch(() => {});
    this.retryCount = 0;
    this.schedule();
    return record;
  }
  updateBook(book: BookData) {
    try {
      this.putData(book);
    } catch (e) {
      this.error(e);
      throw e;
    }
  }
  updateSettings(
    change: Partial<Pick<ReturnType<typeof defaults>, "speed" | "readingMode">>,
  ) {
    this.putData({ ...this.getSettings(), ...change });
  }
  updateReviews(
    id: string,
    marks: ReturnType<LibraryController["getReviews"]>,
  ) {
    this.putData({ kind: "progress", id, marks });
  }
  async createBook(book = newBook()) {
    const owner = this.state.owner,
      epoch = this.epoch;
    this.putData(book);
    this.putData({ kind: "progress", id: book.id, marks: {} });
    this.set({ selectedId: book.id });
    await this.flush();
    await this.storage.setMeta(`selected:${owner}`, book.id);
    if (epoch !== this.epoch)
      throw new Error("账号已切换，资料仍保存在原账号。");
    return book.id;
  }
  private group(kind: EntityKind, id: string) {
    return this.state.remote.filter(
      (m) => m.kind === kind && m.entityId === id,
    );
  }
  private async pull(kind: EntityKind, id: string, epoch: number) {
    const current = heads(this.group(kind, id));
    const record = this.getRecord(kind, id);
    if (
      current.length !== 1 ||
      (record && dirty(record)) ||
      (record && sameVersions(record.baseVersions, [current[0].versionId]))
    )
      return;
    const snapshot = await this.drive!.read(current[0]);
    if (
      epoch !== this.epoch ||
      (this.getRecord(kind, id) && dirty(this.getRecord(kind, id)!))
    )
      return;
    const next: LocalRecord = {
      key: recordKey(this.state.owner, kind, id),
      owner: this.state.owner,
      data: snapshot.data,
      revision: (record?.revision ?? 0) + 1,
      savedRevision: (record?.revision ?? 0) + 1,
      baseVersions: [snapshot.versionId],
      lastSyncedAt: snapshot.updatedAt,
    };
    this.replace(next);
    await this.persist(next);
  }
  async select(id: string | null) {
    const epoch = this.epoch,
      selection = ++this.selectionEpoch;
    this.set({ selectedId: id, error: "" });
    try {
      await this.storage.setMeta(`selected:${this.state.owner}`, id);
      if (id && this.state.connected && this.drive) {
        await this.pull("book", id, epoch);
        if (epoch !== this.epoch || selection !== this.selectionEpoch) return;
        await this.pull("progress", id, epoch);
      }
    } catch (e) {
      if (epoch === this.epoch) this.error(e);
    }
  }
  async connect(
    open: (
      signal: AbortSignal,
    ) => Promise<{ account: Account; drive: DriveLibrary }>,
    options: { restoreAccountId?: string } = {},
  ) {
    clearTimeout(this.timer);
    this.sessionAbort?.abort();
    this.sessionAbort = new AbortController();
    const epoch = ++this.epoch;
    this.activeSync = undefined;
    const wasGuest = this.state.owner === GUEST;
    const selection = this.selectionEpoch;
    this.drive = null;
    this.set({
      connecting: true,
      restoring: Boolean(options.restoreAccountId),
      connected: false,
      syncing: false,
      error: "",
      warning: "",
    });
    try {
      await this.flush();
      const { account: rawAccount, drive } = await open(
        this.sessionAbort.signal,
      );
      const account = validateAccount(rawAccount);
      if (epoch !== this.epoch) return;
      if (options.restoreAccountId && account.id !== options.restoreAccountId)
        throw new DriveError(
          "账号发生变化，已停止自动连接。本机资料仍保留。",
          "auth",
        );
      const cachedRecords = (await this.storage.records(account.id)).map((r) =>
        validateLocalRecord(r, account.id),
      );
      const remote = await drive.list();
      if (epoch !== this.epoch) return;
      // A background restore must keep edits and selection made while the network was pending.
      const sameOwner = this.state.owner === account.id;
      const records = sameOwner ? this.state.records : cachedRecords;
      this.drive = drive;
      this.set({
        owner: account.id,
        account,
        records,
        remote,
        connected: true,
        guestDrafts: wasGuest
          ? this.state.records
              .filter((r) => r.data.kind === "book" && !r.data.deletedAt)
              .map((r) => r.data as BookData)
          : [],
        selectedId: sameOwner ? this.state.selectedId : null,
        lastChecked: this.now(),
      });
      await this.storage.setMeta("lastAccount", account);
      if (
        !this.getRecord("settings", "preferences") &&
        !remote.some((m) => m.kind === "settings")
      )
        this.putData(defaults());
      await this.pull("settings", "preferences", epoch);
      const books = this.summaries().filter((b) => !b.deletedAt);
      if (!books.length && !remote.some((m) => m.kind === "book"))
        await this.createBook();
      const previous = await this.storage.meta<string>(
        `selected:${account.id}`,
      );
      const preferred = sameOwner ? this.state.selectedId : previous;
      if (!sameOwner || selection === this.selectionEpoch)
        await this.select(
          preferred &&
            this.summaries().some((b) => b.id === preferred && !b.deletedAt)
            ? preferred
            : (this.summaries().find((b) => !b.deletedAt)?.id ?? null),
        );
      if (epoch === this.epoch) await this.sync(true);
    } catch (e) {
      if (epoch === this.epoch) {
        this.set({ connected: false });
        if (
          options.restoreAccountId &&
          e instanceof DriveError &&
          ["auth", "network"].includes(e.code)
        )
          this.set({
            warning:
              e.code === "auth"
                ? "已记住你的账号。Google授权需要续接，请点击继续连接；本机修改仍保留。"
                : "暂时无法恢复云盘连接，当前可继续使用本机资料，稍后点击继续连接重试。",
          });
        else this.error(e);
      }
    } finally {
      if (epoch === this.epoch) {
        this.set({ connecting: false, restoring: false });
        if (
          this.state.connected &&
          !this.state.error &&
          this.state.records.some(dirty)
        )
          this.schedule();
      }
    }
  }
  async importGuestDrafts() {
    const epoch = this.epoch;
    const drafts = this.state.guestDrafts;
    for (const draft of drafts) {
      if (epoch !== this.epoch) return;
      await this.createBook(cloneBook(draft));
    }
    if (epoch !== this.epoch) return;
    this.set({ guestDrafts: [] });
    await this.sync(true);
  }
  dismissGuestDrafts() {
    this.set({ guestDrafts: [] });
  }
  private schedule(delay?: number) {
    clearTimeout(this.timer);
    if (!this.state.connected || this.state.connecting || this.storageFailed)
      return;
    this.timer = setTimeout(
      () => {
        void this.sync(false);
      },
      delay ?? Math.max(5000, 30000 - (this.now() - this.lastAttempt)),
    );
  }
  sync(force = true): Promise<void> {
    if (this.activeSync) return this.activeSync;
    if (!this.state.connected || !this.drive) return Promise.resolve();
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.set({ warning: "当前离线。修改保留本机，恢复网络后再同步。" });
      return Promise.resolve();
    }
    if (!force && this.now() - this.lastAttempt < 30000) {
      this.schedule();
      return Promise.resolve();
    }
    const epoch = this.epoch,
      drive = this.drive;
    clearTimeout(this.timer);
    this.lastAttempt = this.now();
    this.set({ syncing: true, error: "", warning: "" });
    const task = (async () => {
      try {
        await this.flush();
        let remote = await drive.list();
        if (epoch !== this.epoch) return;
        this.set({ remote, lastChecked: this.now() });
        const keys = this.state.records.filter(dirty).map((r) => r.key);
        for (const key of keys) {
          if (epoch !== this.epoch) return;
          let record = this.state.records.find((r) => r.key === key)!;
          // An interrupted response may have left an already-uploaded pending version.
          const recovered =
            record.pending &&
            remote.find(
              (m) => m.versionId === record.pending!.snapshot.versionId,
            );
          if (record.pending && recovered) {
            const saved = await drive.read(recovered);
            if (epoch !== this.epoch) return;
            if (!equalJSON(saved, record.pending.snapshot))
              throw new Error(
                "云端重试版本内容不一致，已停止同步并保留本机修改。",
              );
            await this.ack(
              record,
              record.pending.snapshot,
              record.pending.revision,
            );
            record = this.state.records.find((r) => r.key === key)!;
          }
          if (!dirty(record)) continue;
          const current = heads(
            remote.filter(
              (m) =>
                m.kind === record.data.kind && m.entityId === record.data.id,
            ),
          );
          if (
            !sameVersions(
              record.baseVersions,
              current.map((m) => m.versionId),
            )
          )
            continue;
          if (!record.pending) {
            const snapshot: Snapshot = {
              schemaVersion: 1,
              kind: record.data.kind,
              entityId: record.data.id,
              versionId: uid(),
              parents: [...record.baseVersions],
              baseVersion: record.baseVersions[0] ?? null,
              updatedAt: new Date(this.now()).toISOString(),
              data: structuredClone(record.data),
            };
            record = {
              ...record,
              pending: { snapshot, revision: record.revision },
            };
            this.replace(record);
            await this.persist(record);
          }
          const pending = record.pending!;
          const meta = await drive.write(pending.snapshot);
          if (epoch !== this.epoch) return;
          remote = [...remote.filter((m) => m.fileId !== meta.fileId), meta];
          this.set({ remote });
          await this.ack(record, pending.snapshot, pending.revision);
        }
        // A concurrent writer can appear after our initial read. Both branches survive.
        remote = await drive.list();
        if (epoch !== this.epoch) return;
        this.set({ remote, lastChecked: this.now() });
        await this.pull("settings", "preferences", epoch);
        if (this.state.selectedId) {
          await this.pull("book", this.state.selectedId, epoch);
          await this.pull("progress", this.state.selectedId, epoch);
        }
        if (epoch !== this.epoch) return;
        try {
          await drive.catalog(remote);
        } catch {
          this.set({
            warning:
              "正文已独立保存，目录更新未完成。下次连接会从版本文件恢复目录。",
          });
        }
        if (!this.conflicts().length)
          try {
            await drive.prune(remote);
          } catch {
            this.set({ warning: "资料已同步，旧版本清理暂未完成。" });
          }
        this.retryCount = 0;
      } catch (e) {
        if (epoch !== this.epoch) return;
        this.error(e);
        if (e instanceof DriveError && ["auth", "permission"].includes(e.code))
          this.set({ connected: false });
        else if (
          !this.storageFailed &&
          (!(e instanceof DriveError) ||
            ["network", "quota"].includes(e.code)) &&
          this.retryCount < 3
        ) {
          this.retryCount++;
          this.schedule(Math.max(30000, 30000 * 2 ** (this.retryCount - 1)));
        }
      } finally {
        if (epoch === this.epoch) {
          this.set({ syncing: false });
          if (
            !this.state.error &&
            this.state.records.some(dirty) &&
            !this.conflicts().length
          )
            this.schedule();
        }
      }
    })();
    const tracked = task.finally(() => {
      if (this.activeSync === tracked) this.activeSync = undefined;
    });
    this.activeSync = tracked;
    return this.activeSync;
  }
  private async ack(record: LocalRecord, snapshot: Snapshot, revision: number) {
    const latest = this.state.records.find((r) => r.key === record.key);
    if (!latest) return;
    const next = {
      ...latest,
      savedRevision: revision,
      baseVersions: [snapshot.versionId],
      lastSyncedAt: snapshot.updatedAt,
      pending: undefined,
    };
    this.replace(next);
    await this.persist(next);
  }
  async resolve(kind: EntityKind, id: string, choice: "local" | SnapshotMeta) {
    if (!this.drive || !this.state.connected)
      throw new Error("请先连接Google，再选择冲突版本。");
    const epoch = this.epoch;
    try {
      const remote = await this.drive.list();
      if (epoch !== this.epoch) return;
      this.set({ remote });
      const current = heads(this.group(kind, id));
      if (!current.length)
        throw new Error(
          "云端资料已缺失。请把本机内容另存为新练习册，或导出备份。",
        );
      const record = this.getRecord(kind, id);
      const data =
        choice === "local"
          ? record?.data
          : (await this.drive.read(choice)).data;
      if (!data || epoch !== this.epoch) return;
      const next: LocalRecord = {
        key: recordKey(this.state.owner, kind, id),
        owner: this.state.owner,
        data: validateData(data),
        revision: (record?.revision ?? 0) + 1,
        savedRevision: record?.savedRevision ?? 0,
        baseVersions: current.map((m) => m.versionId),
        lastSyncedAt: record?.lastSyncedAt ?? null,
      };
      this.replace(next);
      await this.persist(next);
      await this.sync(true);
    } catch (e) {
      if (epoch === this.epoch) this.error(e);
    }
  }
  async forkConflict(id: string) {
    const book = this.getBook(id);
    if (!book) throw new Error("此机没有可另存的正文。");
    await this.createBook(cloneBook(book));
  }
  async setDeleted(id: string, deleted: boolean) {
    const epoch = this.epoch;
    const book = this.getBook(id);
    if (!book) await this.select(id);
    if (epoch !== this.epoch) return;
    const loaded = this.getBook(id);
    if (!loaded) throw new Error("请先加载练习册再操作。");
    this.updateBook({
      ...loaded,
      deletedAt: deleted ? new Date(this.now()).toISOString() : null,
    });
    await this.flush();
  }
  async history(id: string) {
    if (!this.drive || !this.state.connected) return [];
    const epoch = this.epoch;
    const remote = await this.drive.list();
    if (epoch !== this.epoch) return [];
    this.set({ remote });
    return this.group("book", id).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
  }
  async restore(meta: SnapshotMeta) {
    await this.resolve(meta.kind, meta.entityId, meta);
  }
  async exportBooks(ids?: string[]) {
    const epoch = this.epoch,
      owner = this.state.owner;
    const list = ids ?? this.summaries().map((b) => b.id),
      books: BookData[] = [],
      progress: EntityData[] = [];
    if (!list.length || list.length > 100)
      throw new Error("单个备份需要1至100本练习册，请按当前练习册分批导出。");
    for (const id of list) {
      let book = this.getBook(id);
      if (!book && this.drive && this.state.connected) {
        const current = heads(this.group("book", id));
        if (current.length !== 1)
          throw new Error("有练习册尚未解决版本冲突，请先处理或逐册导出。");
        const snapshot = await this.drive.read(current[0]);
        if (snapshot.data.kind === "book") book = snapshot.data;
      }
      let review = this.getRecord("progress", id)?.data;
      if (!review && this.drive && this.state.connected) {
        const current = heads(this.group("progress", id));
        if (current.length > 1)
          throw new Error("有复习进度尚未解决冲突，请先处理再导出全部。");
        if (current.length === 1)
          review = (await this.drive.read(current[0])).data;
      }
      if (review) progress.push(review);
      if (epoch !== this.epoch || owner !== this.state.owner)
        throw new Error("账号已切换，已取消导出。");
      if (!book)
        throw new Error("部分练习册未缓存，请连接Google后再导出全部。");
      books.push(book);
      if (byteSize({ books, progress }) > 50 * 1024 * 1024 - 1024)
        throw new Error("备份超过50MiB，请按当前练习册分批导出。");
    }
    return {
      format: "kotoba-loop-backup",
      schemaVersion: 1,
      exportedAt: new Date(this.now()).toISOString(),
      books,
      progress,
    };
  }
  async purgeExpired() {
    if (!this.drive || !this.state.connected)
      throw new Error("请先连接Google。");
    const epoch = this.epoch,
      drive = this.drive;
    await this.sync(true);
    if (epoch !== this.epoch) return;
    if (this.state.error) throw new Error(this.state.error);
    const expired = this.summaries().filter(
      (b) =>
        b.deletedAt && this.now() - Date.parse(b.deletedAt) >= 30 * 86400000,
    );
    for (const book of expired) {
      if (epoch !== this.epoch) return;
      if (
        this.conflicts().some((c) => c.id === book.id) ||
        this.state.records.some((r) => r.data.id === book.id && dirty(r))
      )
        continue;
      const metas = this.state.remote.filter((m) => m.entityId === book.id);
      await drive.trash(metas);
      if (epoch !== this.epoch) return;
      for (const r of this.state.records.filter((r) => r.data.id === book.id)) {
        await this.storage.remove(r.key);
      }
      if (epoch !== this.epoch) return;
      this.set({
        records: this.state.records.filter((r) => r.data.id !== book.id),
        remote: this.state.remote.filter((m) => m.entityId !== book.id),
      });
    }
    if (expired.some((b) => b.id === this.state.selectedId))
      await this.select(null);
  }
  async disconnect(clearLocal = false, exportedAndConfirmed = false) {
    const owner = this.state.owner;
    clearTimeout(this.timer);
    this.sessionAbort?.abort();
    disconnectGoogle();
    const epoch = ++this.epoch;
    this.drive = null;
    this.activeSync = undefined;
    this.set({
      connected: false,
      connecting: false,
      restoring: false,
      syncing: false,
    });
    if (clearLocal) {
      await this.writes;
      if (epoch !== this.epoch) return;
      if (
        (this.storageFailed || this.state.records.some(dirty)) &&
        !exportedAndConfirmed
      )
        throw new Error(
          "还有未同步修改，请先完成同步或导出备份，再清除此机副本。",
        );
      await this.storage.removeOwner(owner);
      if (epoch !== this.epoch) return;
      this.failedWrites.clear();
      this.storageFailed = false;
    }
    await this.storage.setMeta("lastAccount", null);
    const records = (await this.storage.records(GUEST)).map((r) =>
      validateLocalRecord(r, GUEST),
    );
    if (epoch !== this.epoch) return;
    this.set({
      owner: GUEST,
      account: null,
      records,
      remote: [],
      selectedId:
        records.find((r) => r.data.kind === "book" && !r.data.deletedAt)?.data
          .id ?? null,
      guestDrafts: [],
      error: "",
      warning: "",
    });
  }
  dispose() {
    clearTimeout(this.timer);
    this.sessionAbort?.abort();
    ++this.epoch;
    this.listeners.clear();
  }
}
