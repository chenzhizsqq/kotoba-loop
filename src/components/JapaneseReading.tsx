import { useEffect, useState } from "react";
import { readJapaneseMany } from "../lib/japanese";
import type { ReadingResult } from "../lib/japanese-engine";
import RubyText from "./RubyText";

export default function JapaneseReading() {
  const [text, setText] = useState(
    "よろしくお願い\n日本語で面接の練習をします。",
  );
  const [result, setResult] = useState<ReadingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setCopied(false);
    setError("");
    setResult(null);
    setBusy(Boolean(text.trim()));
    const timer = setTimeout(() => {
      if (!text.trim()) return;
      readJapaneseMany([text])
        .then(([next]) => {
          if (active) setResult(next);
        })
        .catch((e: Error) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [text, retry]);
  async function copyReading() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.hiragana);
      setCopied(true);
    } catch {
      setError("复制未完成，请选中下方平假名手动复制。");
    }
  }
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">YOUR JAPANESE, WITH THE READING.</div>
          <h1>
            汉字的读音，自动出现<span className="heading-dot">。</span>
          </h1>
          <p>写下普通日语，自动补上平假名。不用逐个标注读音。</p>
        </div>
      </section>
      <section className="reading-input-card">
        <label htmlFor="japanese-source">输入或粘贴日语</label>
        <textarea
          id="japanese-source"
          lang="ja"
          value={text}
          maxLength={3000}
          onChange={(event) => setText(event.target.value)}
          placeholder="例如：よろしくお願いします。"
        />
        <div className="reading-input-footer">
          <span>在你的浏览器中转换，文字不会发送到外部转换服务。</span>
          <span>{text.length} / 3000</span>
        </div>
      </section>
      {busy && (
        <div className="notice" role="status">
          <p>正在自动注音…首次使用需加载约 17MB 的日语词典，请稍候。</p>
        </div>
      )}
      {error && (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button
            className="button button-outline small"
            onClick={() => setRetry((value) => value + 1)}
          >
            重试
          </button>
        </div>
      )}
      <div className="reading-results" aria-live="polite" aria-busy={busy}>
        <section className="reading-result-card">
          <h2>汉字＋平假名</h2>
          <div className="reading-japanese">
            {result ? (
              <RubyText tokens={result.tokens} />
            ) : (
              <span className="reading-placeholder">
                {busy ? "准备读音中…" : "输入日语后，读音会出现在这里。"}
              </span>
            )}
          </div>
        </section>
        <section className="reading-result-card">
          <div className="reading-result-heading">
            <h2>平假名</h2>
            <button
              className="text-button"
              disabled={!result || busy}
              onClick={copyReading}
            >
              {copied ? "已复制" : "复制平假名"}
            </button>
          </div>
          <div className="reading-japanese" lang="ja">
            {result?.hiragana || (
              <span className="reading-placeholder">
                {busy ? "转换中…" : "可以直接复制平假名用于复习。"}
              </span>
            )}
          </div>
        </section>
      </div>
      {result && result.unresolved.length > 0 && (
        <div className="notice" role="status">
          <p>
            这些词暂未确定读音，已保留原文：{result.unresolved.join("、")}。
          </p>
        </div>
      )}
      <p className="reading-footnote">
        自动读音按词典和句子分析生成。姓名、地名或多种读法的词，请结合语境确认。练习表也可以直接写普通日语，APP
        会自动注音；选填的手动读音可用于校正。
      </p>
    </>
  );
}
