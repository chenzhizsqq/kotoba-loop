import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { parseRuby } from "./ruby";
import { parseWorkbook } from "./workbook";
import { demoWorkbook } from "../data/demo";
import RubyText from "../components/RubyText";
import type { WorkbookData } from "../types";

const source = { kind: "file" as const, name: "test.xlsx" };
const copy = (): WorkbookData => structuredClone(demoWorkbook);

describe("one annotated source, three useful representations", () => {
  it("keeps the original text and uses the supplied reading without speaking delimiters", () => {
    const result = parseRuby(
      "はい、{開発|かいはつ}の{経験|けいけん}があります。",
    );
    expect(result.plain).toBe("はい、開発の経験があります。");
    expect(result.spoken).toBe("はい、かいはつのけいけんがあります。");
    expect(result.missingReading).toBe(false);
    const markup = renderToStaticMarkup(
      createElement(RubyText, { tokens: result.tokens }),
    );
    expect(markup).toContain("<ruby>開発<rp>（</rp><rt>かいはつ</rt>");
    const plain = renderToStaticMarkup(
      createElement(RubyText, { tokens: result.tokens, show: false }),
    );
    expect(plain).not.toContain("<ruby>");
  });
  it.each([
    "{経験|ケイケン}",
    "{経験|}",
    "{経験|けいけん",
    "{経験{字|じ}|けいけん}",
    "経験|けいけん",
  ])("rejects malformed annotation %s", (value) => {
    expect(() => parseRuby(value)).toThrow();
  });
  it("warns about unannotated kanji without inventing a reading", () => {
    expect(parseRuby("経験があります。").missingReading).toBe(true);
    expect(parseRuby("経験があります。").spoken).toBe("経験があります。");
  });
  it("renders imported HTML as harmless text", () => {
    const value = parseRuby("<img src=x onerror=alert(1)>");
    const markup = renderToStaticMarkup(
      createElement(RubyText, { tokens: value.tokens }),
    );
    expect(markup).toContain("&lt;img");
    expect(markup).not.toContain("<img");
  });
});
describe("the Google Sheet contract", () => {
  it("groups and numerically sorts turns independently from physical row order", () => {
    const data = copy();
    data.Turns = [data.Turns[0], ...data.Turns.slice(1).reverse()];
    const book = parseWorkbook(data, source);
    expect(book.dialogues).toHaveLength(3);
    expect(book.dialogues[0].turns.map((t) => t.order)).toEqual([1, 2, 3, 4]);
    expect(book.warnings).toEqual([]);
  });
  it("reads columns by header, ignores empty rows and preserves source identity", () => {
    const data = copy();
    data.Turns = data.Turns.map((row) => [...row].reverse());
    data.Turns.splice(2, 0, []);
    const book = parseWorkbook(data, { ...source, id: "file-fingerprint" });
    expect(book.dialogues[0].turns[1].id).toBe("intro-2");
    expect(book.source.id).toBe("file-fingerprint");
  });
  it("identifies missing required columns with the sheet name", () => {
    const data = copy();
    data.Turns[0][4] = "wrong_name";
    expect(() => parseWorkbook(data, source)).toThrow(
      "Turns 第1行：缺少列 text_ruby",
    );
  });
  it("rejects duplicate IDs, invalid roles and broken scene links", () => {
    const data = copy();
    data.Turns[2][0] = data.Turns[1][0];
    data.Turns[3][1] = "missing";
    data.Turns[4][3] = "assistant";
    expect(() => parseWorkbook(data, source)).toThrow("turn_id intro-1 重复");
    expect(() => parseWorkbook(data, source)).toThrow("对应的场景不存在");
    expect(() => parseWorkbook(data, source)).toThrow(
      "role 只能为 partner 或 user",
    );
  });
  it("rejects duplicate order numbers and unsupported versions", () => {
    const data = copy();
    data.Turns[2][2] = 1;
    data.Config[1][1] = 1;
    expect(() => parseWorkbook(data, source)).toThrow("turn_order 1 重复");
    expect(() => parseWorkbook(data, source)).toThrow(
      "schema_version 必须为 2",
    );
  });
  it("excludes disabled scenes and rejects invalid boolean values", () => {
    const data = copy();
    data.Dialogues[1][3] = false;
    expect(parseWorkbook(data, source).dialogues).toHaveLength(2);
    data.Dialogues[2][3] = "yes";
    expect(() => parseWorkbook(data, source)).toThrow("enabled 只能填");
  });
  it("requires both conversation roles in an enabled scene", () => {
    const data = copy();
    data.Turns = data.Turns.filter(
      (row, i) => i === 0 || row[1] !== "intro" || row[3] !== "user",
    );
    expect(() => parseWorkbook(data, source)).toThrow(
      "至少包含一条 partner 和一条 user",
    );
  });
});
