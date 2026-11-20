import { describe, expect, it } from "vitest";
import {
  annotationFor,
  byteSize,
  defaults,
  cloneBook,
  heads,
  newBook,
  parseBackup,
  practiceFromDocument,
  retentionCandidates,
  summaryOf,
  validateData,
  validateSnapshot,
  type SnapshotMeta,
} from "./library-model";
import { normalizeSpeechRate } from "./speech-rate";

describe("versioned Japanese practice documents", () => {
  it.each([0.65, 0.85])(
    "retains legacy %s× snapshots and the user's reading mode",
    (speed) => {
      const data = { ...defaults(), speed, readingMode: "hiragana" as const };
      const snapshot = validateSnapshot({
        schemaVersion: 1,
        kind: "settings",
        entityId: "preferences",
        versionId: "old-settings",
        baseVersion: null,
        parents: [],
        updatedAt: "2026-10-27T00:00:00Z",
        data,
      });
      expect(snapshot.data).toEqual(data);
      expect(normalizeSpeechRate(speed)).toBe(0.75);
    },
  );
  it("allows editable empty drafts but starts practice only with both roles filled", () => {
    const book = newBook();
    expect(validateData(book)).toEqual(book);
    expect(practiceFromDocument(book, "guest")).toBeNull();
    book.scenes[0].turns[0].text = "自己紹介をお願いします。";
    book.scenes[0].turns[1].text = "よろしくお願いします。";
    expect(
      practiceFromDocument(book, "guest")!.dialogues[0].turns[1].plain,
    ).toBe("よろしくお願いします。");
  });
  it("keeps ordinary text and optional word-level corrections separate", () => {
    const turn = newBook().scenes[0].turns[0];
    turn.text = "大阪の日本橋へ行きます。";
    turn.corrections = [{ text: "日本橋", reading: "にっぽんばし" }];
    expect(annotationFor(turn)).toBe("大阪の{日本橋|にっぽんばし}へ行きます。");
    expect(turn.text).toBe("大阪の日本橋へ行きます。");
    turn.corrections[0].reading = "ニッポンバシ";
    expect(() => annotationFor(turn)).toThrow("平假名");
  });
  it("counts UTF-8 bytes and rejects over-capacity or duplicate-ID documents", () => {
    expect(byteSize("日本語")).toBeGreaterThan("日本語".length);
    const book = newBook();
    book.scenes[0].turns[1].id = book.scenes[0].turns[0].id;
    expect(() => validateData(book)).toThrow("ID");
    const large = newBook();
    large.scenes[0].turns = Array.from({ length: 5001 }, (_, i) => ({
      ...large.scenes[0].turns[0],
      id: `turn-${i}`,
    }));
    expect(() => validateData(large)).toThrow("5000");
  });
  it("rejects future backup/snapshot schemas before touching existing records", () => {
    expect(() =>
      parseBackup(
        JSON.stringify({
          format: "kotoba-loop-backup",
          schemaVersion: 9,
          books: [newBook()],
        }),
      ),
    ).toThrow("协议");
    expect(() => validateSnapshot({ schemaVersion: 9 })).toThrow("协议");
  });
  it("copies imported IDs and preserves multilingual originals", () => {
    const book = newBook("Việt 日本語 🙂");
    book.scenes[0].turns[1].translation = "العربية 한국어";
    const copy = cloneBook(book);
    expect(copy.id).not.toBe(book.id);
    expect(copy.scenes[0].id).not.toBe(book.scenes[0].id);
    expect(copy.scenes[0].turns[1].translation).toBe("العربية 한국어");
  });
  it("retains three ancestors only on a resolved branch, preserving all unresolved heads", () => {
    const book = newBook();
    const meta = (id: string, parents: string[]): SnapshotMeta => ({
      kind: "book",
      entityId: book.id,
      versionId: id,
      fileId: id,
      parents,
      updatedAt: "2026-10-27T00:00:00Z",
      summary: summaryOf(book),
    });
    const linear = [
      meta("v1", []),
      meta("v2", ["v1"]),
      meta("v3", ["v2"]),
      meta("v4", ["v3"]),
    ];
    expect(heads(linear).map((m) => m.versionId)).toEqual(["v4"]);
    expect(retentionCandidates(linear).map((m) => m.versionId)).toEqual(["v1"]);
    const branches = [...linear, meta("v5", ["v3"])];
    expect(heads(branches)).toHaveLength(2);
    expect(retentionCandidates(branches)).toEqual([]);
  });
});
