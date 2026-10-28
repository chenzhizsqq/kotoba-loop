import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRIVE_SCOPE, GoogleSessionStore } from "./google-session";

const account = { id: "account-a", email: "a@example.test", name: "A" };
let rows: Map<string, string>, store: GoogleSessionStore;
let prompt: ReturnType<typeof vi.fn>, fetcher: ReturnType<typeof vi.fn>;
let config: { callback: (response: unknown) => void; login_hint?: string };
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "test-client");
  rows = new Map();
  const storage = {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => {
      rows.set(key, value);
    },
    removeItem: (key: string) => {
      rows.delete(key);
    },
  };
  store = new GoogleSessionStore(storage);
  vi.stubGlobal("window", {
    sessionStorage: storage,
    setTimeout,
    clearTimeout,
  });
  vi.stubGlobal("document", {
    createElement: () => ({ remove: () => {} }),
    head: {
      append: (element: { onload: () => void }) =>
        queueMicrotask(() => element.onload()),
    },
  });
  prompt = vi.fn(() =>
    config.callback({
      access_token: "test-only-access",
      expires_in: 3600,
      scope: DRIVE_SCOPE,
    }),
  );
  vi.stubGlobal("google", {
    accounts: {
      oauth2: {
        initTokenClient: vi.fn((c) => {
          config = c;
          return { requestAccessToken: prompt };
        }),
        hasGrantedAllScopes: () => true,
      },
    },
  });
  fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          user: {
            permissionId: account.id,
            emailAddress: account.email,
            displayName: account.name,
          },
        }),
      ),
  );
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function seed() {
  store.write({
    version: 1,
    clientId: "test-client",
    scope: DRIVE_SCOPE,
    accountId: account.id,
    token: "cached-test-token",
    expires: Date.now() + 3500000,
  });
}
describe("Google connection restoration", () => {
  it("verifies and restores a cached token without GIS, a popup or an account picker", async () => {
    seed();
    const api = await import("./google");
    await api.connectDriveAccount(undefined, { restore: true, account });
    expect(prompt).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(store.read("test-client", account.id)).not.toBeNull();
  });
  it("never opens a popup when an automatic restore has no valid token", async () => {
    const api = await import("./google");
    await expect(
      api.connectDriveAccount(undefined, { restore: true, account }),
    ).rejects.toMatchObject({ code: "auth" });
    expect(prompt).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("keeps a short session after interactive authorization and reuses it after reload", async () => {
    let api = await import("./google");
    await api.connectDriveAccount(undefined, { account });
    expect(config.login_hint).toBe(account.email);
    expect(prompt).toHaveBeenCalledWith({ prompt: "" });
    expect(store.read("test-client", account.id)).not.toBeNull();
    vi.resetModules();
    api = await import("./google");
    await api.connectDriveAccount(undefined, { restore: true, account });
    expect(prompt).toHaveBeenCalledTimes(1);
  });
  it("rejects a mismatching identity before reading or creating practice files", async () => {
    seed();
    fetcher.mockResolvedValueOnce(
      new Response(JSON.stringify({ user: { permissionId: "account-b" } })),
    );
    const api = await import("./google");
    await expect(
      api.connectDriveAccount(undefined, { restore: true, account }),
    ).rejects.toMatchObject({ code: "auth" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(rows.size).toBe(0);
  });
  it("clears rejected authorization and never retries through an unsolicited popup", async () => {
    seed();
    fetcher.mockResolvedValueOnce(new Response(null, { status: 401 }));
    const api = await import("./google");
    await expect(
      api.connectDriveAccount(undefined, { restore: true, account }),
    ).rejects.toMatchObject({ code: "auth" });
    expect(rows.size).toBe(0);
    expect(prompt).not.toHaveBeenCalled();
  });
  it("discards insufficient permissions so the next user gesture can reauthorize", async () => {
    seed();
    fetcher.mockResolvedValueOnce(
      new Response("insufficientPermissions", { status: 403 }),
    );
    const api = await import("./google");
    await expect(
      api.connectDriveAccount(undefined, { restore: true, account }),
    ).rejects.toMatchObject({ code: "permission" });
    expect(rows.size).toBe(0);
    expect(prompt).not.toHaveBeenCalled();
    await api.connectDriveAccount(undefined, { account });
    expect(prompt).toHaveBeenCalledTimes(1);
  });
  it("does not restore a session from a late identity response after logout", async () => {
    seed();
    let finish!: (value: Response) => void;
    fetcher.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    const api = await import("./google"),
      pending = api.connectDriveAccount(undefined, { restore: true, account });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
    api.disconnectGoogle();
    finish(
      new Response(JSON.stringify({ user: { permissionId: account.id } })),
    );
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(rows.size).toBe(0);
  });
  it("clears the session on logout and does not resurrect a late authorization response", async () => {
    let respond!: () => void;
    prompt.mockImplementation(() => {
      respond = () =>
        config.callback({
          access_token: "late-test-access",
          expires_in: 3600,
          scope: DRIVE_SCOPE,
        });
    });
    const api = await import("./google");
    const pending = api.connectDriveAccount();
    await vi.waitFor(() => expect(prompt).toHaveBeenCalled());
    api.disconnectGoogle();
    respond();
    await expect(pending).rejects.toThrow("已取消");
    expect(rows.size).toBe(0);
  });
});
