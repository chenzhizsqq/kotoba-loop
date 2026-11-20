import { useEffect, useRef, useState, type ReactNode } from "react";
import RubyText from "../components/RubyText";
import { useSpeech } from "../hooks/useSpeech";
import SpeechRateControl from "../components/SpeechRateControl";
import { DEFAULT_SPEECH_RATE, normalizeSpeechRate } from "../lib/speech-rate";
import { readJapaneseMany } from "../lib/japanese";
import { analyzeJapanese, type ReadingResult } from "../lib/japanese-engine";
import {
  parseDraft,
  plain,
  storageKey,
  topics,
  type Draft,
  type Topic,
  type Version,
} from "./model";

function initialReading(source: string): ReadingResult | null {
  try {
    return source.trim() ? analyzeJapanese(source) : null;
  } catch {
    return null;
  }
}

function useReading(source: string) {
  const [result, setResult] = useState<ReadingResult | null>(() =>
    initialReading(source),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    const immediate = initialReading(source);
    if (!source.trim() || immediate) {
      setResult(immediate);
      setBusy(false);
      return;
    }
    setBusy(true);
    const timer = setTimeout(() => {
      readJapaneseMany([source])
        .then(([next]) => {
          if (active) setResult(next);
        })
        .catch((e: Error) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [source, attempt]);
  return { result, busy, error, retry: () => retry((v) => v + 1) };
}

function Glyph({
  kind = "play",
}: {
  kind?: "play" | "arrow" | "check" | "sound" | "edit";
}) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      {kind === "play" ? (
        <path d="m9 5 11 7-11 7V5Z" fill="currentColor" />
      ) : (
        <path
          d={
            kind === "arrow"
              ? "M5 12h14m-6-6 6 6-6 6"
              : kind === "check"
                ? "m5 12 4 4L19 6"
                : kind === "sound"
                  ? "M4 9h4l5-4v14l-5-4H4V9Zm13-1c3 2 3 6 0 8m3-11c5 4 5 10 0 14"
                  : "m15 4 5 5M4 20l4-1L21 6l-5-5L3 14l-1 7 7-2"
          }
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function Primary({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button className="xp-primary" onClick={onClick} disabled={disabled}>
      {children}
      <Glyph kind="arrow" />
    </button>
  );
}

function Session({
  version,
  draft,
  update,
  topic,
  editorFirst = false,
  converter = false,
  compact = false,
  onComplete,
}: {
  version: Version;
  draft: Draft;
  update: (next: Draft) => void;
  topic?: Topic;
  editorFirst?: boolean;
  converter?: boolean;
  compact?: boolean;
  onComplete?: () => void;
}) {
  const [editing, setEditing] = useState(editorFirst);
  const [mode, setMode] = useState<"ruby" | "hiragana">("ruby");
  const [heard, setHeard] = useState(false);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const speedKey = `kotoba-loop:experience:v${version}:speech-rate:1`;
  const [speed, setSpeed] = useState(() => {
    try {
      return normalizeSpeechRate(
        Number(localStorage.getItem(speedKey) ?? DEFAULT_SPEECH_RATE),
      );
    } catch {
      return DEFAULT_SPEECH_RATE;
    }
  });
  const field = useRef<HTMLTextAreaElement>(null);
  const answer = useReading(draft.answer);
  const question = useReading(draft.question);
  const speech = useSpeech();
  const speechStop = speech.stop;
  useEffect(() => {
    setHeard(false);
    setDone(false);
    speechStop();
  }, [draft.answer, draft.question, speechStop]);
  useEffect(() => {
    if (editing && !editorFirst) field.current?.focus();
  }, [editing, editorFirst]);
  const sample = topic && plain(draft.answer) === plain(topic.answer);
  const listen = (text: string) => {
    setHeard(true);
    speech.speak(text, speed);
  };
  async function copy() {
    setCopyError("");
    try {
      await navigator.clipboard.writeText(answer.result?.hiragana ?? "");
      setCopied(true);
    } catch {
      setCopyError("可以直接选中读音文字进行复制。");
    }
  }
  useEffect(() => {
    setCopied(false);
  }, [draft.answer]);
  const fields = (
    <div className="xp-fields">
      {!converter && (
        <label>
          对方会问什么？<span>选填，填写日语</span>
          <textarea
            aria-label="对方的问题"
            value={plain(draft.question)}
            maxLength={1000}
            rows={2}
            onChange={(e) => update({ ...draft, question: e.target.value })}
            placeholder="例：自己紹介をお願いします。"
            lang="ja"
          />
        </label>
      )}
      <label>
        {converter ? "输入或粘贴日语" : "我想说的日语"}
        <textarea
          ref={field}
          aria-label="我想练习的日语"
          value={plain(draft.answer)}
          maxLength={3000}
          rows={converter ? 5 : 3}
          onChange={(e) => update({ ...draft, answer: e.target.value })}
          placeholder="例：よろしくお願いします。"
          lang="ja"
        />
      </label>
      <div className="xp-field-footer">
        <button className="xp-text" onClick={() => update(topics[0])}>
          试用一段示例
        </button>
        <small>{plain(draft.answer).length} / 3000</small>
      </div>
    </div>
  );
  return (
    <section
      className={`xp-session ${compact ? "xp-session-compact" : ""}`}
      aria-label="日语练习"
    >
      {editing && fields}
      {!converter && draft.question.trim() && (
        <div className="xp-question">
          <div className="xp-section-label">
            <span className="xp-step">1</span>先听对方问
          </div>
          <p lang="ja" className="xp-question-text">
            {question.result ? (
              <RubyText tokens={question.result.tokens} />
            ) : (
              plain(draft.question)
            )}
          </p>
          <button
            className="xp-audio"
            disabled={question.busy || !question.result}
            onClick={() => listen(question.result!.hiragana)}
          >
            <Glyph kind="sound" />
            听问题
          </button>
        </div>
      )}
      <div className="xp-answer">
        <div className="xp-answer-heading">
          <div className="xp-section-label">
            {!converter && (
              <span className="xp-step">{draft.question.trim() ? 2 : 1}</span>
            )}
            {converter ? "读音自动出现在这里" : "跟着读音，试着回答"}
          </div>
          <button
            className="xp-text"
            aria-pressed={mode === "hiragana"}
            onClick={() => setMode((v) => (v === "ruby" ? "hiragana" : "ruby"))}
          >
            {mode === "ruby" ? "只看平假名" : "显示汉字＋平假名"}
          </button>
        </div>
        <div className="xp-japanese" lang="ja" aria-busy={answer.busy}>
          {answer.result ? (
            <RubyText tokens={answer.result.tokens} mode={mode} />
          ) : (
            <span className="xp-placeholder">
              {draft.answer.trim()
                ? plain(draft.answer)
                : "贴上日语，就能看读音、听朗读。"}
            </span>
          )}
        </div>
        <p className="xp-meaning">{sample ? topic.meaning : "\u00a0"}</p>
        <div className="xp-reading-status" role="status">
          {answer.busy ? (
            "正在准备读音，第一次可能需要稍等片刻…"
          ) : answer.error ? (
            <>
              {answer.error}{" "}
              <button className="xp-text" onClick={answer.retry}>
                重试
              </button>
            </>
          ) : answer.result?.unresolved.length ? (
            `这些词请确认读音：${answer.result.unresolved.join("、")}`
          ) : (
            "\u00a0"
          )}
        </div>
        <div className="xp-listen-row">
          <button
            className="xp-listen"
            disabled={!draft.answer.trim() || answer.busy || !answer.result}
            onClick={() => listen(answer.result!.hiragana)}
          >
            <Glyph />
            {speech.status === "speaking" ? "再听一遍" : "听日语朗读"}
          </button>
          <SpeechRateControl
            value={speed}
            onChange={(rate) => {
              speech.stop();
              setSpeed(rate);
              try {
                localStorage.setItem(speedKey, String(rate));
              } catch {
                // A blocked preference write must not prevent listening.
              }
            }}
          />
          {speech.status !== "idle" && (
            <button className="xp-text" onClick={speech.stop}>
              停止
            </button>
          )}
        </div>
        {speech.error && (
          <p className="xp-warning" role="alert">
            {speech.error}
          </p>
        )}
        {converter && (
          <div className="xp-copy">
            <button
              className="xp-text"
              disabled={!answer.result || answer.busy}
              onClick={copy}
            >
              {copied ? "已复制平假名 ✓" : "复制平假名"}
            </button>
            {copyError && <p role="status">{copyError}</p>}
          </div>
        )}
      </div>
      {!converter && (
        <div className="xp-speaking">
          <p>
            {done
              ? "这一句，已经练习过了。"
              : heard
                ? "现在轮到你。看着提示，自己说一遍。"
                : "听完之后，用自己的声音说一遍。"}
            <small>按自己的节奏，不用一次说得完美。</small>
          </p>
          <button
            className={`xp-complete ${done ? "is-done" : ""}`}
            disabled={!draft.answer.trim() || answer.busy}
            onClick={() => {
              if (done) setDone(false);
              else {
                setDone(true);
                onComplete?.();
              }
            }}
          >
            <Glyph kind="check" />
            {done ? "再练一次" : "我说完了"}
          </button>
        </div>
      )}
      {!editing && (
        <button className="xp-customize" onClick={() => setEditing(true)}>
          <Glyph kind="edit" />
          换成我自己的内容
        </button>
      )}
      {editing && !converter && (
        <button
          className="xp-text xp-close-editor"
          onClick={() => setEditing(false)}
        >
          收起输入框，专心练习 ↑
        </button>
      )}
    </section>
  );
}

export default function Experience({ version }: { version: Version }) {
  const [hadDraft] = useState(() => {
    try {
      return Boolean(parseDraft(localStorage.getItem(storageKey(version))));
    } catch {
      return false;
    }
  });
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      return (
        parseDraft(localStorage.getItem(storageKey(version))) ??
        (version === 3 ? { question: "", answer: "" } : topics[0])
      );
    } catch {
      return version === 3 ? { question: "", answer: "" } : topics[0];
    }
  });
  const [storageError, setStorageError] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [wizard, setWizard] = useState(0);
  const [lesson, setLesson] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);
  const [lessonDone, setLessonDone] = useState<number[]>([]);
  const [showVersions, setShowVersions] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const focus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey(version),
        JSON.stringify({ question: draft.question, answer: draft.answer }),
      );
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [draft, version]);
  const update = (next: Draft) =>
    setDraft({ question: next.question, answer: next.answer });
  const selectTopic = (index: number) => {
    setSelected(index);
    update(topics[index]);
  };
  useEffect(() => {
    if (selected !== null || lesson !== null || wizard > 0)
      focus.current?.focus();
  }, [selected, lesson, wizard]);
  const session = (extra: Partial<Parameters<typeof Session>[0]> = {}) => (
    <Session
      version={version}
      draft={draft}
      update={update}
      topic={topics[selected ?? 0]}
      {...extra}
    />
  );
  return (
    <div className={`xp xp-v${version}`}>
      <header className="xp-header">
        <a className="xp-brand" href={`/v${version}/`}>
          <span className="xp-logo">こ</span>
          <span>
            Kotoba Loop<small>把想说的日语，练到能开口。</small>
          </span>
        </a>
        <span className="xp-free">无需注册 · 免费体验</span>
      </header>
      <main className="xp-main">
        {version === 1 && (
          <div className="xp-demo-layout">
            <div className="xp-intro">
              <div className="xp-eyebrow">从第一句话开始</div>
              <h1>
                日语汉字，
                <br />
                不用再猜读音。
              </h1>
              <p className="xp-lead">
                平假名就在汉字上方。
                <br />
                先听一句，再自己说一遍。
              </p>
              <div className="xp-mini-example" lang="ja">
                よろしくお
                <ruby>
                  願<rt>ねが</rt>
                </ruby>
                いします。
              </div>
              <p className="xp-note">
                这段对话，现在就能试。
                <span className="xp-desktop-arrow"> ↗</span>
              </p>
              <div className="xp-proof">
                <span>✓ 自动平假名</span>
                <span>✓ 日语朗读</span>
                <span>✓ 练自己的内容</span>
              </div>
            </div>
            <div className="xp-demo">
              <div className="xp-card-caption">
                <span>01 / 面试的第一句话</span>
                <span>约 1 分钟</span>
              </div>
              {session()}
            </div>
          </div>
        )}
        {version === 2 && (
          <>
            <div className="xp-centered-intro">
              <div className="xp-eyebrow">你想说的话，我们一起练</div>
              <h1>
                今天，哪一句日语
                <br />
                让你有点没把握？
              </h1>
              <p className="xp-lead">选一个现在用得上的，马上开始。</p>
            </div>
            {selected === null ? (
              <>
                <div className="xp-topic-grid">
                  {topics.map((topic, i) => (
                    <button
                      className="xp-topic"
                      key={topic.title}
                      onClick={() => selectTopic(i)}
                    >
                      <span className="xp-topic-number">0{i + 1}</span>
                      <h2>{topic.title}</h2>
                      <p>{topic.subtitle}</p>
                      <span className="xp-topic-action">
                        练习这段对话
                        <Glyph kind="arrow" />
                      </span>
                    </button>
                  ))}
                </div>
                <button
                  className="xp-text xp-centered-link"
                  onClick={() => {
                    setSelected(0);
                    update({ question: "", answer: "" });
                    setShowSaved(true);
                  }}
                >
                  我已经有准备稿，直接练自己的 →
                </button>
              </>
            ) : (
              <div className="xp-narrow" ref={focus} tabIndex={-1}>
                <button
                  className="xp-back"
                  onClick={() => {
                    setSelected(null);
                    setShowSaved(false);
                  }}
                >
                  ← 换一个场景
                </button>
                <h2 className="xp-section-title">
                  {showSaved ? "练习自己的日语" : topics[selected].title}
                </h2>
                {session({ editorFirst: showSaved })}
              </div>
            )}
          </>
        )}
        {version === 3 && (
          <>
            <div className="xp-centered-intro">
              <div className="xp-eyebrow">你的日语，马上会读</div>
              <h1>
                看到汉字，
                <br className="xp-mobile-break" />
                也能开口。
              </h1>
              <p className="xp-lead">
                贴上一段日语，自动补上平假名。
                <br />
                再听一遍，就知道怎么念。
              </p>
            </div>
            <div className="xp-converter">
              {session({ editorFirst: true, converter: true })}
            </div>
            <p className="xp-bottom-note">
              自己的面试稿、工作用语、刚遇到的句子，都可以放进来。
            </p>
          </>
        )}
        {version === 4 && (
          <div className="xp-wizard-layout">
            <div className="xp-intro">
              <div className="xp-eyebrow">一点点准备，就能说出来</div>
              <h1>
                下一次面试，
                <br />
                从容开口。
              </h1>
              <p className="xp-lead">
                跟着三个小步骤，
                <br />
                准备一段属于自己的回答。
              </p>
              <ol className="xp-wizard-steps">
                {["选一个要练的问题", "准备自己的回答", "听一遍，开口练习"].map(
                  (label, i) => (
                    <li
                      key={label}
                      className={
                        wizard === i
                          ? "is-active"
                          : wizard > i
                            ? "is-finished"
                            : ""
                      }
                    >
                      <span>{wizard > i ? "✓" : i + 1}</span>
                      {label}
                    </li>
                  ),
                )}
              </ol>
              <p className="xp-note">每一步都有示例，随时可以改。</p>
            </div>
            <div className="xp-wizard-card" ref={focus} tabIndex={-1}>
              {wizard === 0 ? (
                <>
                  <div className="xp-eyebrow">第 1 步 / 选问题</div>
                  <h2>想先准备哪一个？</h2>
                  <div className="xp-wizard-choices">
                    {topics.slice(0, 2).map((topic, i) => (
                      <button
                        aria-pressed={selected === i}
                        key={topic.title}
                        onClick={() => selectTopic(i)}
                      >
                        <span>{topic.title}</span>
                        <small lang="ja">{plain(topic.question)}</small>
                        <span className="xp-choice-check">
                          {selected === i ? "✓" : "○"}
                        </span>
                      </button>
                    ))}
                  </div>
                  <Primary
                    disabled={selected === null}
                    onClick={() => setWizard(1)}
                  >
                    下一步，准备回答
                  </Primary>
                </>
              ) : wizard === 1 ? (
                <>
                  <button className="xp-back" onClick={() => setWizard(0)}>
                    ← 上一步
                  </button>
                  <div className="xp-eyebrow">第 2 步 / 写回答</div>
                  <h2>这句话，你会怎么回答？</h2>
                  <p className="xp-wizard-question" lang="ja">
                    {plain(draft.question)}
                  </p>
                  <label className="xp-wizard-input">
                    用日语写下自己的回答
                    <textarea
                      aria-label="准备我的回答"
                      value={plain(draft.answer)}
                      maxLength={3000}
                      rows={6}
                      onChange={(e) =>
                        update({ ...draft, answer: e.target.value })
                      }
                      lang="ja"
                    />
                  </label>
                  <p className="xp-note">
                    可以先用示例练习，再换成自己的经历。
                  </p>
                  <Primary
                    disabled={!draft.answer.trim()}
                    onClick={() => setWizard(2)}
                  >
                    准备好了，开始练习
                  </Primary>
                </>
              ) : (
                <>
                  <button className="xp-back" onClick={() => setWizard(1)}>
                    ← 修改我的回答
                  </button>
                  <div className="xp-eyebrow">第 3 步 / 开口练习</div>
                  <h2>你的回答，准备好了。</h2>
                  {session({ compact: true })}
                </>
              )}
            </div>
          </div>
        )}
        {version === 5 && (
          <div className="xp-daily-layout">
            <div className="xp-daily-header">
              <div>
                <div className="xp-eyebrow">每天一点点，让日语更顺口</div>
                <h1>
                  今天，先练好
                  <br />
                  <span>3 句话。</span>
                </h1>
                <p className="xp-lead">
                  一段自我介绍，一句工作经历，
                  <br />
                  还有一句没听清时的回应。
                </p>
              </div>
              <div className="xp-progress-circle">
                <strong>
                  {lessonDone.length}
                  <small>/ 3</small>
                </strong>
                <span>今天已练习</span>
              </div>
            </div>
            {finished ? (
              <div className="xp-finished">
                <span className="xp-finished-icon">✓</span>
                <h2>这 3 句话，你都练过了。</h2>
                <p>下一次开口，就多一点熟悉的感觉。</p>
                <Primary
                  onClick={() => {
                    setFinished(false);
                    setLesson(0);
                    update(topics[0]);
                    setLessonDone([]);
                  }}
                >
                  再练一轮
                </Primary>
                <button
                  className="xp-text"
                  onClick={() => {
                    setFinished(false);
                    setLesson(null);
                  }}
                >
                  返回今天的练习
                </button>
              </div>
            ) : lesson === null ? (
              <>
                <div className="xp-daily-list">
                  {topics.map((topic, i) => (
                    <button
                      key={topic.title}
                      onClick={() => {
                        setLesson(i);
                        update(topics[i]);
                      }}
                    >
                      <span className="xp-daily-index">
                        {lessonDone.includes(i) ? "✓" : `0${i + 1}`}
                      </span>
                      <span>
                        <strong>{topic.title}</strong>
                        <small>{topic.subtitle}</small>
                      </span>
                      <Glyph kind="arrow" />
                    </button>
                  ))}
                </div>
                <div className="xp-daily-start">
                  <Primary
                    onClick={() => {
                      setLesson(0);
                      update(topics[0]);
                    }}
                  >
                    开始今天的 3 句
                  </Primary>
                  <small>不计分，不赶时间。跟着提示开口就好。</small>
                </div>
              </>
            ) : (
              <div className="xp-narrow" ref={focus} tabIndex={-1}>
                <button className="xp-back" onClick={() => setLesson(null)}>
                  ← 今天的练习
                </button>
                <div className="xp-card-caption">
                  <span>{topics[lesson].title}</span>
                  <span>{lesson + 1} / 3</span>
                </div>
                {session({
                  topic: topics[lesson],
                  onComplete: () => {
                    setLessonDone((v) =>
                      v.includes(lesson) ? v : [...v, lesson],
                    );
                  },
                })}
                {lessonDone.includes(lesson) && (
                  <div className="xp-next">
                    <Primary
                      onClick={() => {
                        if (lesson < 2) {
                          setLesson(lesson + 1);
                          update(topics[lesson + 1]);
                        } else {
                          setFinished(true);
                          setLesson(null);
                        }
                      }}
                    >
                      {lesson === 2 ? "完成今天的练习" : "下一句"}
                    </Primary>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {((version === 2 && selected === null) ||
          (version === 4 && wizard === 0) ||
          (version === 5 && lesson === null && !finished)) &&
          hadDraft &&
          draft.answer.trim() && (
            <div className="xp-resume">
              <button
                className="xp-text"
                onClick={() => setShowSaved((v) => !v)}
              >
                {showSaved ? "收起" : "打开保存在本机的准备稿"}
              </button>
              {showSaved && (
                <Session
                  version={version}
                  draft={draft}
                  update={update}
                  editorFirst
                />
              )}
            </div>
          )}
      </main>
      <footer className="xp-footer">
        <div>
          <span className="xp-footer-flower">✳</span> 少しずつ、自分のペースで。
          <small role="status">
            {storageError
              ? "本机保存不可用，请先复制自己的文字留存。"
              : "草稿自动保存在这台设备上。"}
          </small>
        </div>
        <button
          className="xp-text"
          onClick={() => setShowVersions((v) => !v)}
          aria-expanded={showVersions}
        >
          体验版本 v{version} <span aria-hidden="true">↗</span>
        </button>
      </footer>
      {showVersions && (
        <nav className="xp-version-nav" aria-label="切换体验版本">
          {[
            "先体验效果",
            "按需要选择",
            "贴日语看读音",
            "分步准备回答",
            "短句练习",
          ].map((name, i) => (
            <a
              href={`/v${i + 1}/`}
              key={name}
              aria-current={version === i + 1 ? "page" : undefined}
            >
              v{i + 1} · {name}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
