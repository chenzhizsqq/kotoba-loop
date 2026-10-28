import { describe, expect, it } from "vitest";
import {
  DRIVE_SCOPE,
  GoogleSessionStore,
  type GoogleSession,
} from "./google-session";

function fixture() {
  const rows = new Map<string, string>();
  const storage = {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => {
      rows.set(key, value);
    },
    removeItem: (key: string) => {
      rows.delete(key);
    },
  };
  const clock = { now: 100000 };
  const store = new GoogleSessionStore(storage, () => clock.now);
  const session: GoogleSession = {
    version: 1,
    clientId: "test-client",
    scope: DRIVE_SCOPE,
    accountId: "account-a",
    token: "test-only-short-lived-token",
    expires: clock.now + 3540000,
  };
  return { rows, storage, clock, store, session };
}
describe("per-tab Google authorization session", () => {
  it("restores an unexpired session after module recreation", () => {
    const f = fixture();
    f.store.write(f.session);
    const reloaded = new GoogleSessionStore(f.storage, () => f.clock.now);
    expect(reloaded.read("test-client", "account-a")).toEqual(f.session);
  });
  it("expires without extending the original Google lifetime", () => {
    const f = fixture();
    f.store.write(f.session);
    f.clock.now = f.session.expires;
    expect(f.store.read("test-client", "account-a")).toBeNull();
    expect(f.rows.size).toBe(0);
  });
  it("rejects a different app, account or scope and corrupt credentials", () => {
    for (const change of [
      { clientId: "other-client" },
      { accountId: "account-b" },
      { scope: "all-of-drive" },
      { token: "" },
      { expires: Infinity },
      { version: 2 },
      { expires: 999999999 },
    ]) {
      const f = fixture();
      f.store.write({ ...f.session, ...change } as GoogleSession);
      expect(f.store.read("test-client", "account-a")).toBeNull();
      expect(f.rows.size).toBe(0);
    }
    const f = fixture();
    f.storage.setItem("kotoba-loop-google-session-v1", "not-json");
    expect(f.store.read("test-client")).toBeNull();
    expect(f.rows.size).toBe(0);
  });
  it("does not erase B's newer session when A's old token is rejected", () => {
    const f = fixture();
    f.store.write({
      ...f.session,
      accountId: "account-b",
      token: "new-test-token",
    });
    f.store.clear(f.session.token);
    expect(f.store.read("test-client", "account-b")?.token).toBe(
      "new-test-token",
    );
    f.store.clear("new-test-token");
    expect(f.rows.size).toBe(0);
  });
  it("falls back to memory-only behavior when browser storage is unavailable", () => {
    const broken = () => {
      throw Error("Storage disabled");
    };
    const store = new GoogleSessionStore({
      getItem: broken,
      setItem: broken,
      removeItem: broken,
    });
    expect(() => store.write(fixture().session)).not.toThrow();
    expect(store.read("test-client")).toBeNull();
    expect(() => store.clear()).not.toThrow();
  });
});
