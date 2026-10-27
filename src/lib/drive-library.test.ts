import { describe, expect, it } from "vitest";
import { GoogleDriveLibrary } from "./drive-library";
import type { GoogleTransport } from "./google";
import { newBook, summaryOf, type Snapshot } from "./library-model";

const makeSnapshot = (): Snapshot => {
  const data = newBook("日本語 中文 Việt العربية 🙂");
  return {
    schemaVersion: 1,
    kind: "book",
    entityId: data.id,
    versionId: "version-1",
    baseVersion: null,
    parents: [],
    updatedAt: "2026-10-27T12:00:00.000Z",
    data,
  };
};
const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });
const metadata = (s: Snapshot) => ({
  id: s.versionId,
  name: "book.json",
  size: "1024",
  description: JSON.stringify({
    kind: s.kind,
    entityId: s.entityId,
    versionId: s.versionId,
    parents: s.parents,
    updatedAt: s.updatedAt,
    summary: summaryOf(s.data as ReturnType<typeof newBook>),
  }),
  appProperties: {
    app: "kotoba-loop-v04",
    kind: s.kind,
    entityId: s.entityId,
    versionId: s.versionId,
  },
});

describe("personal Drive JSON transport", () => {
  it("creates a private app folder, uses paginated metadata and uploads UTF-8 via a resumable session", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const s = makeSnapshot();
    let rootQueries = 0;
    const transport: GoogleTransport = {
      async request(url, init) {
        calls.push({ url, init });
        const u = new URL(url);
        if (u.pathname.includes("/upload/") && u.searchParams.has("uploadType"))
          return new Response(null, {
            headers: {
              Location: "https://www.googleapis.com/upload/session-test",
            },
          });
        if (u.pathname === "/upload/session-test")
          return json({ id: "uploaded" });
        if (init?.method === "POST")
          return json({ id: "private-folder", name: "Kotoba Loop" });
        if (u.searchParams.get("q")?.includes("mimeType")) {
          rootQueries++;
          return rootQueries === 1
            ? json({ files: [], nextPageToken: "page-two" })
            : json({ files: [] });
        }
        return json({ files: [] });
      },
    };
    const drive = await new GoogleDriveLibrary(transport).initialize();
    await drive.write(s);
    expect(
      calls.some(
        (c) => new URL(c.url).searchParams.get("pageToken") === "page-two",
      ),
    ).toBe(true);
    const create = calls.find(
      (c) => c.init?.method === "POST" && !c.url.includes("/upload/"),
    )!;
    expect(JSON.parse(String(create.init!.body))).toMatchObject({
      name: "Kotoba Loop",
      appProperties: { app: "kotoba-loop-v04" },
    });
    const start = calls.find((c) => c.url.includes("uploadType=resumable"))!;
    expect(JSON.parse(String(start.init!.body)).parents).toEqual([
      "private-folder",
    ]);
    const put = calls.find((c) => c.init?.method === "PUT")!;
    expect(JSON.parse(String(put.init!.body))).toEqual(s);
    expect(
      new Headers(start.init!.headers).get("X-Upload-Content-Length"),
    ).toBe(String(new TextEncoder().encode(String(put.init!.body)).byteLength));
  });
  it("recognizes an existing version after a lost response and checks the body before acknowledging it", async () => {
    const s = makeSnapshot();
    let uploads = 0,
      damage = false;
    const drive = await new GoogleDriveLibrary({
      async request(url) {
        const u = new URL(url);
        if (u.pathname.includes("/upload/")) uploads++;
        if (u.searchParams.get("q")?.includes("mimeType"))
          return json({ files: [{ id: "folder" }] });
        if (u.searchParams.get("alt") === "media")
          return json(
            damage ? { ...s, data: { ...s.data, title: "不同内容" } } : s,
          );
        return json({ files: [metadata(s)] });
      },
    }).initialize();
    await drive.write(s);
    expect(uploads).toBe(0);
    damage = true;
    await expect(drive.write(s)).rejects.toThrow("不一致");
  });
  it("rejects corrupt, cyclic, inconsistent or future-version files without silently replacing them", async () => {
    const s = makeSnapshot();
    let rows = [metadata(s)],
      body: unknown = s;
    const drive = await new GoogleDriveLibrary({
      async request(url) {
        const u = new URL(url);
        if (u.searchParams.get("q")?.includes("mimeType"))
          return json({ files: [{ id: "folder" }] });
        if (u.searchParams.get("alt") === "media") return json(body);
        return json({ files: rows });
      },
    }).initialize();
    const [meta] = await drive.list();
    body = { ...s, schemaVersion: 2 };
    await expect(drive.read(meta)).rejects.toThrow();
    rows = [{ ...metadata(s), description: "broken" }];
    await expect(drive.list()).rejects.toThrow("损坏");
    const second = {
      ...s,
      versionId: "version-2",
      parents: [s.versionId],
      baseVersion: s.versionId,
    };
    rows = [
      metadata({
        ...s,
        parents: [second.versionId],
        baseVersion: second.versionId,
      }),
      metadata(second),
    ];
    await expect(drive.list()).rejects.toThrow("循环");
    rows = [
      {
        ...metadata(s),
        appProperties: { ...metadata(s).appProperties, entityId: "other" },
      },
    ];
    await expect(drive.list()).rejects.toThrow("版本信息");
  });
  it("rejects a resumable upload URL on an unexpected origin", async () => {
    const s = makeSnapshot();
    const drive = await new GoogleDriveLibrary({
      async request(url) {
        const u = new URL(url);
        if (u.pathname.includes("/upload/"))
          return new Response(null, {
            headers: { Location: "https://unexpected.example/upload" },
          });
        return json({
          files: u.searchParams.get("q")?.includes("mimeType")
            ? [{ id: "folder" }]
            : [],
        });
      },
    }).initialize();
    await expect(drive.write(s)).rejects.toThrow("安全的上传地址");
  });
});
