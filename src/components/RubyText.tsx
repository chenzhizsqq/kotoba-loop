import type { RubyToken } from "../types";

export default function RubyText({
  tokens,
  show = true,
}: {
  tokens: RubyToken[];
  show?: boolean;
}) {
  return (
    <span lang="ja">
      {tokens.map((token, i) =>
        token.reading && show ? (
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
