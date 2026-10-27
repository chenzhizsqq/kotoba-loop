import { beforeAll, describe, expect, it } from "vitest";
import kuromoji from "@sglkc/kuromoji";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { analyzeJapanese, type JapaneseTokenizer } from "./japanese-engine";
import RubyText from "../components/RubyText";
import { demoBook } from "../data/demo";

let tokenizer: JapaneseTokenizer;
beforeAll(async () => {
  tokenizer = await new Promise((done, reject) => {
    kuromoji
      .builder({ dicPath: resolve("node_modules/@sglkc/kuromoji/dict") })
      .build((error, result) => (error ? reject(error) : done(result)));
  });
}, 20000);

describe("automatic readings from the actual bundled Japanese dictionary", () => {
  it.each([
    ["よろしくお願い", "よろしくおねがい"],
    [
      "日本語で面接の練習をします。",
      "にほんごでめんせつのれんしゅうをします。",
    ],
    ["開発の経験があります。", "かいはつのけいけんがあります。"],
    ["東京都へ行きます。", "とうきょうとへいきます。"],
    ["プログラムを作ります。", "ぷろぐらむをつくります。"],
  ])("converts %s without manual annotations", (text, expected) => {
    const result = analyzeJapanese(text, tokenizer);
    expect(result.hiragana).toBe(expected);
    expect(result.tokens.map((token) => token.text).join("")).toBe(text);
    expect(result.unresolved).toEqual([]);
  });
  it("places the reading over kanji while leaving surrounding kana intact", () => {
    expect(analyzeJapanese("お願い", tokenizer).tokens).toEqual([
      { text: "お" },
      { text: "願", reading: "ねが" },
      { text: "い" },
    ]);
  });
  it("preserves whitespace, punctuation, emoji and Latin text", () => {
    const text = "お  願いします。\n🙂 React / TypeScript 123";
    const result = analyzeJapanese(text, tokenizer);
    expect(result.plain).toBe(text);
    expect(result.tokens.map((token) => token.text).join("")).toBe(text);
    expect(result.hiragana).toBe(
      "お  ねがいします。\n🙂 React / TypeScript 123",
    );
  });
  it("gives a supplied name reading priority over dictionary defaults", () => {
    expect(
      analyzeJapanese("{日本橋|にっぽんばし}へ行きます。", tokenizer).hiragana,
    ).toBe("にっぽんばしへいきます。");
  });
  it("preserves unknown kanji and reports it instead of inventing a reading", () => {
    const result = analyzeJapanese("𠮷野さん", tokenizer);
    expect(result.hiragana).toBe("𠮷のさん");
    expect(result.unresolved).toContain("𠮷");
  });
  it("supports plain, ruby and hiragana display from the same result", () => {
    const { tokens } = analyzeJapanese("よろしくお願い", tokenizer);
    const html = (mode: "ruby" | "hiragana" | "original") =>
      renderToStaticMarkup(createElement(RubyText, { tokens, mode }));
    expect(html("ruby")).toContain("<rt>ねが</rt>");
    expect(html("hiragana")).toBe('<span lang="ja">よろしくおねがい</span>');
    expect(html("original")).not.toContain("<ruby>");
    expect(html("original")).not.toContain("ねが");
  });
  it("automatically reads every ordinary Japanese demo turn", () => {
    for (const turn of demoBook.dialogues.flatMap((scene) => scene.turns)) {
      const result = analyzeJapanese(turn.annotated, tokenizer);
      expect(result.unresolved).toEqual([]);
      expect(result.hiragana).not.toMatch(/[\p{Script=Han}]/u);
      expect(result.plain).toBe(turn.plain);
    }
  });
});
