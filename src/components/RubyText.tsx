import type { RubyToken } from "../types";
import { toHiragana } from "../lib/japanese-engine";

export type ReadingMode = "ruby" | "hiragana" | "original";

export default function RubyText({
  tokens,
  show = true,
  mode = show ? "ruby" : "original",
}: {
  tokens: RubyToken[];
  show?: boolean;
  mode?: ReadingMode;
}) {
  if (mode === "hiragana")
    return (
      <span lang="ja">
        {tokens
          .map((token) => token.reading ?? toHiragana(token.text))
          .join("")}
      </span>
    );
  return (
    <span lang="ja">
      {tokens.map((token, i) =>
        token.reading && mode === "ruby" ? (
          <ruby key={i}>
            {token.text}
            <rp>（</rp>
            <rt>{token.reading}</rt>
            <rp>）</rp>
          </ruby>
        ) : (
          <span key={i}>{token.text}</span>
        ),
      )}
    </span>
  );
}
