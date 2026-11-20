import { afterEach, describe, expect, it, vi } from "vitest";
import { LibraryController } from "./library-controller";
import type { LibraryStorage } from "./library-storage";
import type { DriveLibrary } from "./drive-library";
import { DriveError } from "./google";
import { SPEECH_RATES } from "./speech-rate";
import {
  defaults,
  dirty,
  heads,
  newBook,
  retentionCandidates,
  summaryOf,
  type LocalRecord,
  type Snapshot,
  type SnapshotMeta,
  type Account,
} from "./library-model";

class MemoryStorage implements LibraryStorage {
  rows = new Map<string, LocalRecord>();
  metadata = new Map<string, unknown>();
  failKey = "";
  async records(owner: string) {
    return structuredClone(
      [...this.rows.values()].filter((r) => r.owner === owner),
    );
  }
  async put(record: LocalRecord) {
    if (record.key === this.failKey) throw Error("本机磁盘已满");
    this.rows.set(record.key, structuredClone(record));
  }
  async remove(key: string) {
    this.rows.delete(key);
  }
  async removeOwner(owner: string) {
    for (const [key, row] of this.rows)
      if (row.owner === owner) this.rows.delete(key);
  }
  async meta<T>(key: string) {
    return structuredClone(this.metadata.get(key)) as T | undefined;
  }
  async setMeta(key: string, value: unknown) {
    this.metadata.set(key, structuredClone(value));
  }
}
class Cloud implements DriveLibrary {
  folderId = "private-folder";
  versions = new Map<string, Snapshot>();
  writes: Snapshot[] = [];
  reads: string[] = [];
  catalogCount = 0;
  failList = false;
  failAfterWrite = false;
  gate: ((snapshot: Snapshot) => Promise<void>) | null = null;
  async list() {
    if (this.failList) throw new DriveError("授权已过期", "auth");
    return [...this.versions.values()].map((s) => this.meta(s));
  }
  meta(s: Snapshot): SnapshotMeta {
    return {
      fileId: s.versionId,
      versionId: s.versionId,
      kind: s.kind,
      entityId: s.entityId,
      parents: s.parents,
      updatedAt: s.updatedAt,
      ...(s.data.kind === "book" ? { summary: summaryOf(s.data) } : {}),
    };
  }
  async read(meta: SnapshotMeta) {
    this.reads.push(meta.entityId);
    const value = this.versions.get(meta.versionId);
    if (!value) throw Error("文件缺失");
    return structuredClone(value);
  }
  async write(snapshot: Snapshot) {
    if (this.gate) await this.gate(snapshot);
    if (!this.versions.has(snapshot.versionId)) {
      this.versions.set(snapshot.versionId, structuredClone(snapshot));
      this.writes.push(structuredClone(snapshot));
    }
    if (this.failAfterWrite) {
      this.failAfterWrite = false;
      throw new DriveError("响应中断", "network");
    }
    return this.meta(snapshot);
  }
  async catalog() {
    this.catalogCount++;
  }
  async trash(metas: SnapshotMeta[]) {
    for (const m of metas) this.versions.delete(m.versionId);
  }
  async prune(metas: SnapshotMeta[]) {
    const groups = new Map<string, SnapshotMeta[]>();
    for (const m of metas) {
      const key = m.kind + m.entityId;
      groups.set(key, [...(groups.get(key) ?? []), m]);
    }
    for (const ms of groups.values()) await this.trash(retentionCandidates(ms));
  }
  latest(id: string) {
    return heads(
      [...this.versions.values()]
        .filter((s) => s.kind === "book" && s.entityId === id)
        .map((s) => this.meta(s)),
    );
  }
}
const account: Account = {
  id: "account-a",
  email: "a@example.test",
  name: "A",
};
const controllers: LibraryController[] = [];
async function client(storage = new MemoryStorage()) {
  const c = new LibraryController(storage);
  controllers.push(c);
  await c.start();
  return c;
}
async function connect(c: LibraryController, cloud: Cloud, who = account) {
  await c.connect(async () => ({ account: who, drive: cloud }));
  expect(c.getSnapshot().error).toBe("");
}
function editTitle(c: LibraryController, title: string) {
  c.updateBook({ ...c.getBook()!, title });
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}
afterEach(() => {
  controllers.splice(0).forEach((c) => c.dispose());
  vi.useRealTimers();
});

describe("local-first personal libraries", () => {
  it("saves all five speech rates and restores the selected rate locally and on another device", async () => {
    const store = new MemoryStorage(),
      c = await client(store),
      cloud = new Cloud();
    await connect(c, cloud);
    c.updateSettings({ readingMode: "hiragana" });
    for (const speed of SPEECH_RATES) {
      c.updateSettings({ speed });
      await c.sync(true);
      expect(c.getSnapshot().error).toBe("");
      expect(
        cloud.writes.filter((s) => s.kind === "settings").at(-1)?.data,
      ).toMatchObject({ speed, readingMode: "hiragana" });
    }
    const reopened = await client(store);
    expect(reopened.getSettings()).toMatchObject({
      speed: 1.5,
      readingMode: "hiragana",
    });
    const otherDevice = await client();
    await connect(otherDevice, cloud);
    expect(otherDevice.getSettings()).toMatchObject({
      speed: 1.5,
      readingMode: "hiragana",
    });
  });
  it("keeps local edits and the user's selection during a background connection restore", async () => {
    const storage = new MemoryStorage(),
      first = await client(storage),
      cloud = new Cloud();
    await connect(first, cloud);
    const original = first.getBook()!.id;
    await first.createBook(newBook("另一册"));
    const second = first.getBook()!.id;
    await first.sync(true);
    await first.select(original);
    first.dispose();
    const reloaded = await client(storage),
      entered = deferred(),
      release = deferred(),
      selections: (string | null)[] = [];
    reloaded.subscribe(() =>
      selections.push(reloaded.getSnapshot().selectedId),
    );
    const restoring = reloaded.connect(
      async () => {
        entered.resolve();
        await release.promise;
        return { account, drive: cloud };
      },
      { restoreAccountId: account.id },
    );
    await entered.promise;
    expect(reloaded.getSnapshot().restoring).toBe(true);
    editTitle(reloaded, "恢复期间输入的内容");
    await reloaded.select(second);
    release.resolve();
    await restoring;
    expect(reloaded.getBook()?.id).toBe(second);
    expect(reloaded.getBook(original)?.title).toBe("恢复期间输入的内容");
    expect(selections).not.toContain(null);
    expect(reloaded.getSnapshot().connected).toBe(true);
    expect(reloaded.getSnapshot().restoring).toBe(false);
  });
  it("keeps a remembered account and unsynced drafts when restoring authorization fails", async () => {
    const storage = new MemoryStorage(),
      first = await client(storage),
      cloud = new Cloud();
    await connect(first, cloud);
    editTitle(first, "未同步的准备稿");
    await first.sync(true);
    first.dispose();
    const reloaded = await client(storage);
    editTitle(reloaded, "刷新后继续输入");
    await reloaded.connect(
      async () => {
        throw new DriveError("授权已失效", "auth");
      },
      { restoreAccountId: account.id },
    );
    expect(reloaded.getSnapshot()).toMatchObject({
      account,
      connected: false,
      restoring: false,
      error: "",
    });
    expect(reloaded.getSnapshot().warning).toContain("续接");
    expect(reloaded.getBook()?.title).toBe("刷新后继续输入");
  });
  it("does not switch accounts or create files when an automatic restore returns another identity", async () => {
    const c = await client(),
      a = new Cloud(),
      b = new Cloud();
    await connect(c, a);
    const id = c.getBook()!.id;
    await c.connect(
      async () => ({
        account: { id: "account-b", email: "b@example.test", name: "B" },
        drive: b,
      }),
      { restoreAccountId: account.id },
    );
    expect(c.getSnapshot().owner).toBe(account.id);
    expect(c.getBook()?.id).toBe(id);
    expect(b.writes).toHaveLength(0);
    expect(c.getSnapshot().connected).toBe(false);
  });
  it("keeps edits made during first connection queued for automatic synchronization", async () => {
    vi.useFakeTimers();
    const c = await client(),
      cloud = new Cloud(),
      entered = deferred(),
      release = deferred();
    cloud.gate = async (s) => {
      if (s.kind === "book") {
        entered.resolve();
        await release.promise;
      }
    };
    const connecting = c.connect(async () => ({ account, drive: cloud }));
    await entered.promise;
    editTitle(c, "连接期间继续输入");
    release.resolve();
    await connecting;
    expect(dirty(c.getRecord("book", c.getBook()!.id)!)).toBe(true);
    cloud.gate = null;
    await vi.advanceTimersByTimeAsync(30000);
    expect(cloud.writes.at(-1)!.data).toMatchObject({
      title: "连接期间继续输入",
    });
  });
  it("offers the latest guest draft after an authorization window finishes", async () => {
    const c = await client(),
      cloud = new Cloud(),
      entered = deferred(),
      release = deferred();
    await c.createBook(newBook("旧草稿"));
    const connecting = c.connect(async () => {
      entered.resolve();
      await release.promise;
      return { account, drive: cloud };
    });
    await entered.promise;
    editTitle(c, "授权窗口期间更新的草稿");
    release.resolve();
    await connecting;
    expect(c.getSnapshot().guestDrafts[0].title).toBe("授权窗口期间更新的草稿");
    expect(
      cloud.writes.some(
        (s) => s.data.kind === "book" && s.data.title.includes("草稿"),
      ),
    ).toBe(false);
  });
  it("creates account-owned settings, an editable book, progress and catalog without a picker", async () => {
    const c = await client(),
      cloud = new Cloud();
    await connect(c, cloud);
    expect(c.getBook()?.title).toBe("我的日语练习");
    expect(cloud.writes.map((s) => s.kind).sort()).toEqual([
      "book",
      "progress",
      "settings",
    ]);
    expect(cloud.catalogCount).toBe(1);
    expect(c.getSnapshot().records.every((r) => !dirty(r))).toBe(true);
  });
  it("restores UTF-8 drafts after restart without network access", async () => {
    const store = new MemoryStorage(),
      c = await client(store),
      book = newBook("日本語 中文 Việt العربية 🙂");
    book.scenes[0].turns[0].text = "よろしくお願い";
    await c.createBook(book);
    c.dispose();
    const restarted = await client(store);
    expect(restarted.getBook()).toEqual(book);
    expect(restarted.getSnapshot().connected).toBe(false);
  });
  it("loads selected cloud content on another device while leaving other book bodies unloaded", async () => {
    const c = await client(),
      cloud = new Cloud();
    await connect(c, cloud);
    const first = c.getBook()!.id;
    await c.createBook(newBook("第二册"));
    await c.sync(true);
    await c.select(first);
    cloud.reads = [];
    const other = await client();
    await connect(other, cloud);
    expect(other.getBook()!.id).toBe(first);
    expect(cloud.reads).not.toContain(
      c.summaries().find((b) => b.id !== first)!.id,
    );
  });
  it("coalesces typing and obeys the 30-second automatic upload interval", async () => {
    vi.useFakeTimers();
    const c = await client(),
      cloud = new Cloud();
    await connect(c, cloud);
    const count = cloud.writes.length;
    editTitle(c, "第");
    editTitle(c, "第一");
    editTitle(c, "第一册");
    await vi.advanceTimersByTimeAsync(5000);
    expect(cloud.writes).toHaveLength(count);
    await vi.advanceTimersByTimeAsync(25000);
    expect(cloud.writes).toHaveLength(count + 1);
    expect(cloud.writes.at(-1)!.data).toMatchObject({ title: "第一册" });
  });
  it("recovers an upload whose response was lost without creating duplicate versions", async () => {
    const store = new MemoryStorage(),
      c = await client(store),
      cloud = new Cloud();
    await connect(c, cloud);
    editTitle(c, "响应中断后恢复");
    cloud.failAfterWrite = true;
    await c.sync(true);
    const count = cloud.writes.length;
    expect(c.getSnapshot().error).toBe("响应中断");
    expect(c.getRecord("book", c.getBook()!.id)?.pending).toBeTruthy();
    c.dispose();
    const restarted = await client(store);
    await connect(restarted, cloud);
    expect(cloud.writes).toHaveLength(count);
    expect(restarted.getBook()?.title).toBe("响应中断后恢复");
    expect(restarted.getSnapshot().records.every((r) => !dirty(r))).toBe(true);
  });
  it("keeps newer local keystrokes made while an older revision is uploading", async () => {
    const c = await client(),
      cloud = new Cloud();
    await connect(c, cloud);
    const entered = deferred(),
      release = deferred();
    cloud.gate = async (s) => {
      if (s.kind === "book") {
        entered.resolve();
        await release.promise;
      }
    };
    editTitle(c, "上传中的版本");
    const syncing = c.sync(true);
    await entered.promise;
    editTitle(c, "上传期间继续输入");
    release.resolve();
    await syncing;
    expect(c.getBook()?.title).toBe("上传期间继续输入");
    expect(dirty(c.getRecord("book", c.getBook()!.id)!)).toBe(true);
    cloud.gate = null;
    await c.sync(true);
    expect(cloud.writes.at(-1)!.data).toMatchObject({
      title: "上传期间继续输入",
    });
  });
  it("preserves simultaneous writers as branches and resolves by explicitly choosing a version", async () => {
    const a = await client(),
      b = await client(),
      cloud = new Cloud();
    await connect(a, cloud);
    await connect(b, cloud);
    const id = a.getBook()!.id;
    let arrivals = 0;
    const barrier = deferred();
    cloud.gate = async (s) => {
      if (s.kind === "book") {
        if (++arrivals === 2) barrier.resolve();
        await barrier.promise;
      }
    };
    editTitle(a, "电脑上的准备稿");
    editTitle(b, "手机上的准备稿");
    await Promise.all([a.sync(true), b.sync(true)]);
    cloud.gate = null;
    const branches = cloud.latest(id);
    expect(branches).toHaveLength(2);
    expect(a.conflicts().some((c) => c.id === id)).toBe(true);
    const titles = branches.map(
      (m) => (cloud.versions.get(m.versionId)!.data as { title: string }).title,
    );
    expect(titles.sort()).toEqual(["手机上的准备稿", "电脑上的准备稿"].sort());
    await a.resolve("book", id, "local");
    expect(cloud.latest(id)).toHaveLength(1);
    const resolved = cloud.versions.get(cloud.latest(id)[0].versionId)!;
    expect(resolved.parents.sort()).toEqual(
      branches.map((m) => m.versionId).sort(),
    );
    expect(a.conflicts()).toEqual([]);
  });
  it("does not overwrite a remote change with an older offline draft", async () => {
    const a = await client(),
      b = await client(),
      cloud = new Cloud();
    await connect(a, cloud);
    await connect(b, cloud);
    editTitle(b, "离线修改");
    editTitle(a, "较新的云端修改");
    await a.sync(true);
    const count = cloud.writes.length;
    await b.sync(true);
    expect(cloud.writes).toHaveLength(count);
    expect(b.getBook()?.title).toBe("离线修改");
    expect(b.conflicts()).toHaveLength(1);
  });
  it("keeps unsynced edits after authorization expiry and separates the next account", async () => {
    const store = new MemoryStorage(),
      c = await client(store),
      a = new Cloud(),
      b = new Cloud();
    await connect(c, a);
    const id = c.getBook()!.id;
    editTitle(c, "A的未同步资料");
    a.failList = true;
    await c.sync(true);
    expect(c.getSnapshot().connected).toBe(false);
    await connect(c, b, {
      id: "account-b",
      email: "b@example.test",
      name: "B",
    });
    expect(c.getBook()!.id).not.toBe(id);
    expect(b.writes.some((s) => s.entityId === id)).toBe(false);
    expect(
      (await store.records(account.id)).find((r) => r.data.id === id)!.data,
    ).toMatchObject({ title: "A的未同步资料" });
  });
  it("does not let another successful cache write conceal a failed book write", async () => {
    const store = new MemoryStorage(),
      c = await client(store),
      cloud = new Cloud();
    await connect(c, cloud);
    const id = c.getBook()!.id,
      count = cloud.writes.length;
    store.failKey = c.getRecord("book", id)!.key;
    editTitle(c, "本机尚未成功写入");
    c.updateSettings({ speed: 1 });
    await c.sync(true);
    expect(cloud.writes).toHaveLength(count);
    expect(c.getSnapshot().error).toContain("本机写入尚未成功");
    store.failKey = "";
    await c.retryLocal();
    await c.sync(true);
    expect(
      cloud.writes.some(
        (s) => s.data.kind === "book" && s.data.title === "本机尚未成功写入",
      ),
    ).toBe(true);
  });
  it("soft-deletes, restores a prior version, and blocks cache clearing with unsynced changes", async () => {
    const c = await client(),
      cloud = new Cloud();
    await connect(c, cloud);
    const id = c.getBook()!.id,
      original = cloud.latest(id)[0];
    await c.setDeleted(id, true);
    await c.sync(true);
    expect(c.getBook()?.deletedAt).toBeTruthy();
    await c.restore(original);
    expect(c.getBook()?.deletedAt).toBeNull();
    editTitle(c, "还没上传");
    await expect(c.disconnect(true)).rejects.toThrow("还有未同步修改");
    expect(c.getBook()?.title).toBe("还没上传");
  });
  it("keeps a missing remote file as a recoverable conflict instead of silently recreating it", async () => {
    const c = await client(),
      cloud = new Cloud();
    await connect(c, cloud);
    const id = c.getBook()!.id;
    for (const [version, s] of cloud.versions)
      if (s.entityId === id) cloud.versions.delete(version);
    await c.sync(true);
    expect(c.conflicts().find((x) => x.id === id)?.missing).toBe(true);
    expect(c.getBook()).toBeTruthy();
  });
  it("ignores a late upload response after switching to another account", async () => {
    const store = new MemoryStorage(),
      c = await client(store),
      a = new Cloud(),
      b = new Cloud();
    await connect(c, a);
    const id = c.getBook()!.id,
      entered = deferred(),
      release = deferred();
    a.gate = async (s) => {
      if (s.kind === "book") {
        entered.resolve();
        await release.promise;
      }
    };
    editTitle(c, "A还在上传");
    const oldSync = c.sync(true);
    await entered.promise;
    await connect(c, b, {
      id: "account-b",
      email: "b@example.test",
      name: "B",
    });
    release.resolve();
    await oldSync;
    expect(c.getSnapshot().owner).toBe("account-b");
    expect(c.getSnapshot().records.every((r) => r.owner === "account-b")).toBe(
      true,
    );
    expect(b.writes.some((s) => s.entityId === id)).toBe(false);
    expect(
      (await store.records(account.id)).some(
        (r) => r.data.id === id && dirty(r),
      ),
    ).toBe(true);
  });
  it("does not acknowledge a damaged pending upload based only on its version metadata", async () => {
    const c = await client(),
      cloud = new Cloud();
    await connect(c, cloud);
    editTitle(c, "应该保留的内容");
    cloud.failAfterWrite = true;
    await c.sync(true);
    const r = c.getRecord("book", c.getBook()!.id)!,
      saved = cloud.versions.get(r.pending!.snapshot.versionId)!;
    cloud.versions.set(saved.versionId, {
      ...saved,
      data: { ...saved.data, title: "被破坏的内容" } as typeof saved.data,
    });
    await c.sync(true);
    expect(c.getSnapshot().error).toContain("内容不一致");
    expect(dirty(c.getRecord("book", c.getBook()!.id)!)).toBe(true);
    expect(c.getBook()?.title).toBe("应该保留的内容");
  });
  it("fails closed on a damaged local cache", async () => {
    const store = new MemoryStorage(),
      c = await client(store);
    await c.createBook();
    c.dispose();
    const row = [...store.rows.values()][0];
    store.rows.set(row.key, { ...row, savedRevision: 999 });
    const restarted = await client(store);
    expect(restarted.getSnapshot().error).toContain("缓存格式损坏");
    await expect(restarted.createBook()).rejects.toThrow("尚未成功读取");
    const cloud = new Cloud();
    await restarted.connect(async () => ({ account, drive: cloud }));
    expect(cloud.writes).toHaveLength(0);
  });
});
