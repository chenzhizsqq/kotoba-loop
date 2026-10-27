import type { Account, LocalRecord } from "./library-model";

export interface LibraryStorage {
  records(owner: string): Promise<LocalRecord[]>;
  put(record: LocalRecord): Promise<void>;
  remove(key: string): Promise<void>;
  removeOwner(owner: string): Promise<void>;
  meta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
}
let database: Promise<IDBDatabase> | undefined;
function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("kotoba-loop-library", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const records = db.createObjectStore("records", { keyPath: "key" });
      records.createIndex("owner", "owner");
      db.createObjectStore("meta", { keyPath: "key" });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        database = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      database = undefined;
      reject(
        new Error(
          "无法打开本机存储。请检查浏览器存储权限，不要关闭未导出的内容。",
        ),
      );
    };
    request.onblocked = () =>
      reject(new Error("请关闭其他旧版页面，再重新打开本机存储。"));
  });
  return database;
}
async function transaction<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = run(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () =>
      reject(
        new Error(
          "本机保存失败，可能空间不足。请导出备份，当前内容尚未确认保存。",
        ),
      );
  });
}
export class IndexedLibraryStorage implements LibraryStorage {
  records(owner: string) {
    return transaction("records", "readonly", (s) =>
      s.index("owner").getAll(owner),
    ) as Promise<LocalRecord[]>;
  }
  async put(record: LocalRecord) {
    await transaction("records", "readwrite", (s) => s.put(record));
  }
  async remove(key: string) {
    await transaction("records", "readwrite", (s) => s.delete(key));
  }
  async meta<T>(key: string): Promise<T | undefined> {
    const row = await transaction("meta", "readonly", (s) => s.get(key));
    return row?.value as T | undefined;
  }
  async setMeta(key: string, value: unknown) {
    await transaction("meta", "readwrite", (s) => s.put({ key, value }));
  }
  async removeOwner(owner: string) {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      const request = tx
        .objectStore("records")
        .index("owner")
        .openKeyCursor(IDBKeyRange.only(owner));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          tx.objectStore("records").delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () =>
        reject(new Error("未能清除本机副本，请检查存储权限。"));
    });
  }
}
export type RememberedAccount = Account & { selectedId?: string };
