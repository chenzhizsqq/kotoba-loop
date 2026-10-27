import type { RubyToken } from "../types";

/** A single annotated source drives both the display and the spoken reading. */
export function parseRuby(source: string): {
  tokens: RubyToken[];
  plain: string;
  spoken: string;
  missingReading: boolean;
} {
  if (!source.trim()) throw new Error("台词不能为空");
  if (source.length > 50000) throw new Error("单句台词过长，请拆成多条");
  const tokens: RubyToken[] = [];
  let cursor = 0;
  let buffer = "";
  let missingReading = false;
  const flush = () => {
    if (!buffer) return;
    tokens.push({ text: buffer });
    if (/[\p{Script=Han}々〆]/u.test(buffer)) missingReading = true;
    buffer = "";
  };
  while (cursor < source.length) {
    const char = source[cursor];
    if (char === "}" || char === "|")
      throw new Error("注音标记必须使用 {原文|ひらがな}");
    if (char !== "{") {
      buffer += char;
      cursor++;
      continue;
    }
    flush();
    const end = source.indexOf("}", cursor + 1);
    if (end < 0) throw new Error("注音缺少右大括号 }");
    const content = source.slice(cursor + 1, end);
    const parts = content.split("|");
    if (parts.length !== 2 || content.includes("{"))
      throw new Error("注音格式应为 {原文|ひらがな}，不能嵌套");
    const [text, reading] = parts;
    if (!text.trim() || !reading.trim())
      throw new Error("注音的原文和读音都不能为空");
    if (!/^[\p{Script=Hiragana}ー\s]+$/u.test(reading))
      throw new Error("读音请使用平假名，可包含长音符和空格");
    tokens.push({ text, reading });
    cursor = end + 1;
  }
  flush();
  return {
    tokens,
    plain: tokens.map((t) => t.text).join(""),
    spoken: tokens.map((t) => t.reading ?? t.text).join(""),
    missingReading,
  };
}
