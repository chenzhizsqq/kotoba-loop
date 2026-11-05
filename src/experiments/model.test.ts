import { describe, expect, it } from "vitest";
import { parseDraft, plain, storageKey, topics, type Version } from "./model";
import { analyzeJapanese } from "../lib/japanese-engine";

describe("independent first-use experiences", () => {
  it("keeps all five draft namespaces separate from each other and the main library", () => {
    const keys = [1, 2, 3, 4, 5].map((v) => storageKey(v as Version));
    expect(new Set(keys).size).toBe(5);
    expect(keys.every((k) => k.startsWith("kotoba-loop:experience:"))).toBe(
      true,
    );
  });
  it("recovers safely from missing, invalid, or oversized browser drafts", () => {
    for (const raw of [
      null,
      "bad json",
      "null",
      "[]",
      '{"question":1,"answer":""}',
      JSON.stringify({ question: "", answer: "a".repeat(3001) }),
    ]) {
      expect(parseDraft(raw)).toBeNull();
    }
    expect(
      parseDraft(
        JSON.stringify({
          question: "質問",
          answer: "こんにちは🌏",
          extra: true,
        }),
      ),
    ).toEqual({ question: "質問", answer: "こんにちは🌏" });
  });
  it("offers immediately readable samples without a dictionary download", () => {
    for (const topic of topics)
      for (const source of [topic.question, topic.answer]) {
        const result = analyzeJapanese(source);
        expect(result.unresolved).toEqual([]);
        expect(result.plain).toBe(plain(source));
        expect(result.hiragana).not.toMatch(/[\p{Script=Han}]/u);
      }
  });
});
