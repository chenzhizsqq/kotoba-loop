import type { RubyToken } from "../types";
import { parseRuby } from "./ruby";

export type ReadingResult = {
  tokens: RubyToken[];
  plain: string;
  hiragana: string;
  unresolved: string[];
};
export type JapaneseTokenizer = {
  tokenize(text: string): { surface_form: string; reading?: string }[];
};
export const hasKanji = (text: string) => /[\p{Script=Han}々〆]/u.test(text);

export function toHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/gu, (letter) =>
    String.fromCharCode(letter.charCodeAt(0) - 0x60),
  );
}

function wordRuby(text: string, reading: string): RubyToken[] {
  // Keep kana outside ruby: お願い → お + 願(ねが) + い.
  const parts = text.match(/[\p{Script=Han}々〆]+|[^\p{Script=Han}々〆]+/gu)!;
  const pattern = parts
    .map((part) =>
      hasKanji(part)
        ? "(.+?)"
        : toHiragana(part).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  const match = new RegExp(`^${pattern}$`, "u").exec(reading);
  if (!match) return [{ text, reading }];
  let group = 1;
  return parts.map((part) =>
    hasKanji(part) ? { text: part, reading: match[group++] } : { text: part },
  );
}

/** Manual readings win. Ordinary Japanese is analyzed without changing its text. */
export function analyzeJapanese(
  source: string,
  tokenizer?: JapaneseTokenizer,
): ReadingResult {
  const parsed = parseRuby(source);
  const tokens: RubyToken[] = [];
  const unresolved = new Set<string>();
  for (const token of parsed.tokens) {
    if (token.reading || !hasKanji(token.text)) {
      tokens.push(token);
      continue;
    }
    if (!tokenizer) throw new Error("日语词典尚未准备好");
    let cursor = 0;
    for (const word of tokenizer.tokenize(token.text)) {
      const surface = word.surface_form;
      if (!surface) continue;
      const start = token.text.indexOf(surface, cursor);
      if (start < cursor) throw new Error("日语分析结果与原文不一致，请重试");
      if (start > cursor)
        tokens.push({ text: token.text.slice(cursor, start) });
      if (hasKanji(surface)) {
        const reading =
          word.reading && toHiragana(word.reading.normalize("NFKC"));
        if (reading && /^[\p{Script=Hiragana}ー\s]+$/u.test(reading)) {
          tokens.push(...wordRuby(surface, reading));
        } else {
          tokens.push({ text: surface });
          unresolved.add(surface);
        }
      } else {
        tokens.push({ text: surface });
      }
      cursor = start + surface.length;
    }
    if (cursor < token.text.length) {
      const rest = token.text.slice(cursor);
      tokens.push({ text: rest });
      if (hasKanji(rest)) unresolved.add(rest);
    }
  }
  return {
    tokens,
    plain: parsed.plain,
    hiragana: tokens.map((t) => t.reading ?? toHiragana(t.text)).join(""),
    unresolved: [...unresolved],
  };
}
