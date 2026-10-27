import { useEffect, useRef, useState } from "react";
import type { PracticeBook, ReviewMap, ReviewMark, Turn } from "./types";
import { demoBook, demoWorkbook } from "./data/demo";
import { importExcel } from "./lib/workbook";
import {
  connectGoogle,
  disconnectGoogle,
  googleConfigured,
  prepareGoogle,
  readGoogleSheet,
  templateUrl,
} from "./lib/google";
import { loadReviews, reviewKey, saveReview } from "./lib/reviews";
import { useSpeech } from "./hooks/useSpeech";
import { Icon } from "./components/Icon";
import RubyText, { type ReadingMode } from "./components/RubyText";
import JapaneseReading from "./components/JapaneseReading";
import { annotateBook } from "./lib/japanese";

type Page = "practice" | "reading" | "materials" | "reviews";
type Modal = "connect" | "template" | null;

function App() {
  const [book, setBook] = useState<PracticeBook>(demoBook);
  const [page, setPage] = useState<Page>("practice");
  const [dialogueId, setDialogueId] = useState(demoBook.dialogues[0].id);
  const [mode, setMode] = useState<"practice" | "prepare">("practice");
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState(false);
  const [readingMode, setReadingMode] = useState<ReadingMode>("ruby");
  const [readingState, setReadingState] = useState("loading");
  const [readingRetry, setReadingRetry] = useState(0);
  const [reveal, setReveal] = useState(false);
  const [showAnswer, setShowAnswer] = useState(true);
  const [translation, setTranslation] = useState(false);
  const [speed, setSpeed] = useState(0.85);
  const [modal, setModal] = useState<Modal>(null);
  const [templateTab, setTemplateTab] =
    useState<keyof typeof demoWorkbook>("Config");
  const [filter, setFilter] = useState("全部");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [reviews, setReviews] = useState<ReviewMap>(() =>
    loadReviews(demoBook.source),
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const operation = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const speech = useSpeech();

  const dialogue =
    book.dialogues.find((d) => d.id === dialogueId) ?? book.dialogues[0];
  const current = dialogue.turns[index];
  const partnerIndex = (() => {
    for (let i = Math.min(index, dialogue.turns.length - 1); i >= 0; i--)
      if (dialogue.turns[i].role === "partner") return i;
    return -1;
  })();
  const partner = partnerIndex >= 0 ? dialogue.turns[partnerIndex] : null;
  const answer =
    current?.role === "user"
      ? current
      : dialogue.turns.slice(index + 1).find((t) => t.role === "user");
  const completed = book.dialogues.filter(
    (d) => reviews[d.id]?.mark === "done",
  ).length;
  const again = book.dialogues.filter(
    (d) => reviews[d.id]?.mark === "again",
  ).length;
  const progress = finished
    ? 100
    : Math.round((index / dialogue.turns.length) * 100);
  const sourceLabel =
    book.source.kind === "google"
      ? "Google Sheet 已连接"
      : book.source.kind === "file"
        ? "Excel 已导入"
        : "示例练习册";
  const tags = ["全部", ...new Set(book.dialogues.flatMap((d) => d.tags))];

  useEffect(() => {
    if (book !== demoBook) {
      setReadingState("ready");
      return;
    }
    let active = true;
    setReadingState("loading");
    annotateBook(demoBook)
      .then((next) => {
        if (active) {
          setBook(next);
          setReadingState("ready");
        }
      })
      .catch(() => {
        if (active) setReadingState("error");
      });
    return () => {
      active = false;
    };
  }, [book, readingRetry]);

  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    if (!googleConfigured || modal !== "connect") return;
    let active = true;
    prepareGoogle()
      .then(() => {
        if (active) setGoogleReady(true);
      })
      .catch((e) => {
        if (active) setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, [modal]);
  useEffect(
    () => () => {
      abort.current?.abort();
      operation.current++;
    },
    [],
  );

  function selectDialogue(id: string) {
    speech.stop();
    setDialogueId(id);
    setIndex(0);
    setFinished(false);
    setReveal(false);
    setTranslation(false);
    setPage("practice");
  }
  function changePage(next: Page) {
    speech.stop();
    setPage(next);
  }
  function loadBook(next: PracticeBook) {
    speech.stop();
    setBook(next);
    setDialogueId(next.dialogues[0].id);
    setIndex(0);
    setFinished(false);
    setReveal(false);
    setTranslation(false);
    setFilter("全部");
    setReviews(loadReviews(next.source));
    setError("");
    setPage("practice");
    setModal(null);
  }
  function closeModal() {
    operation.current++;
    abort.current?.abort();
    setBusy(false);
    setModal(null);
  }
  function mark(value: ReviewMark) {
    try {
      setReviews(saveReview(book.source, reviews, dialogue.id, value));
    } catch {
      setError("浏览器无法保存复习标记，请检查存储权限。你仍可以继续练习。");
    }
  }
  function playTurn(turn: Turn, at?: number, continueAfter = false) {
    setTranslation(false);
    if (at !== undefined) setIndex(at);
    speech.speak(turn.spoken, speed, () => {
      if (!continueAfter || at === undefined) return;
      if (at + 1 < dialogue.turns.length) {
        setIndex(at + 1);
        setReveal(false);
      } else setFinished(true);
    });
  }
  function next() {
    speech.stop();
    setTranslation(false);
    setReveal(false);
    if (index + 1 >= dialogue.turns.length) {
      setFinished(true);
      return;
    }
    const nextIndex = index + 1;
    setIndex(nextIndex);
    if (dialogue.turns[nextIndex].role === "partner")
      playTurn(dialogue.turns[nextIndex], nextIndex, true);
  }
  function previous() {
    speech.stop();
    setIndex(finished ? index : Math.max(0, index - 1));
    setFinished(false);
    setReveal(false);
    setTranslation(false);
  }
  function restart() {
    speech.stop();
    setIndex(0);
    setFinished(false);
    setReveal(false);
    setTranslation(false);
  }
  async function onFile(file?: File) {
    if (!file) return;
    const op = ++operation.current;
    setBusy(true);
    setError("");
    try {
      const nextBook = await annotateBook(await importExcel(file));
      if (operation.current !== op) return;
      disconnectGoogle();
      loadBook(nextBook);
    } catch (e) {
      if (operation.current === op) setError((e as Error).message);
    } finally {
      if (operation.current === op) setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  async function onGoogle() {
    if (busy || !googleConfigured || !googleReady) return;
    const op = ++operation.current;
    abort.current?.abort();
    abort.current = new AbortController();
    speech.stop();
    setBook(demoBook);
    setDialogueId(demoBook.dialogues[0].id);
    setIndex(0);
    setFinished(false);
    setReviews(loadReviews(demoBook.source));
    setFilter("全部");
    setBusy(true);
    setError("");
    // Google Picker mounts under body and cannot receive input behind a native modal.
    dialog.current?.close();
    setModal(null);
    try {
      const nextBook = await annotateBook(
        await connectGoogle(abort.current.signal),
      );
      if (operation.current !== op) {
        disconnectGoogle();
        return;
      }
      loadBook(nextBook);
    } catch (e) {
      if (operation.current === op && (e as Error).name !== "AbortError") {
        disconnectGoogle();
        setError((e as Error).message);
        setModal("connect");
      }
    } finally {
      if (operation.current === op) setBusy(false);
    }
  }
  async function refresh() {
    if (book.source.kind !== "google" || !book.source.id || busy) return;
    const op = ++operation.current;
    setBusy(true);
    setError("");
    speech.stop();
    abort.current?.abort();
    abort.current = new AbortController();
    try {
      const nextBook = await annotateBook(
        await readGoogleSheet(book.source.id, abort.current.signal),
      );
      if (op === operation.current) loadBook(nextBook);
    } catch (e) {
      if (op === operation.current) {
        disconnectGoogle();
        loadBook(demoBook);
        setError((e as Error).message);
      }
    } finally {
      if (op === operation.current) setBusy(false);
    }
  }
  function disconnect() {
    operation.current++;
    abort.current?.abort();
    disconnectGoogle();
    setBusy(false);
    loadBook(demoBook);
  }
  function exportReviews() {
    const payload = {
      format: "kotoba-loop-reviews-v1",
      source: book.source,
      exportedAt: new Date().toISOString(),
      reviews,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "kotoba-loop-reviews.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            changePage("practice");
          }}
          aria-label="Kotoba Loop 首页"
        >
          <span className="brand-symbol">言</span>
          <span>
            <strong>Kotoba Loop</strong>
            <small>ことばを、自分の声に。</small>
          </span>
        </a>
        <div className="sidebar-label">我的练习空间</div>
        <nav aria-label="主导航">
          <button
            className={page === "practice" ? "nav-item active" : "nav-item"}
            onClick={() => changePage("practice")}
          >
            <Icon name="volume" />
            对话练习
            <span className="nav-dot" />
          </button>
          <button
            className={page === "reading" ? "nav-item active" : "nav-item"}
            onClick={() => changePage("reading")}
          >
            <span className="nav-kana" aria-hidden="true">
              あ
            </span>
            日语自动注音
          </button>
          <button
            className={page === "materials" ? "nav-item active" : "nav-item"}
            onClick={() => changePage("materials")}
          >
            <Icon name="book" />
            我的练习资料
          </button>
          <button
            className={page === "reviews" ? "nav-item active" : "nav-item"}
            onClick={() => changePage("reviews")}
          >
            <Icon name="history" />
            复习记录{again > 0 && <span className="nav-count">{again}</span>}
          </button>
        </nav>
        <div className="sidebar-note">
          <span className="note-kana">こ と ば</span>
          <p>
            先听一遍，
            <br />
            再用自己的声音回答。
          </p>
          <div className="note-line" />
          <small>每一次开口，都是一次练习。</small>
        </div>
        <button
          className="sidebar-source"
          onClick={() => {
            setError("");
            setModal("connect");
          }}
        >
          <span className="source-icon">
            <Icon name="sheet" />
          </span>
          <span>
            <strong>
              {book.source.kind === "demo" ? "连接你的练习表" : "管理练习资料"}
            </strong>
            <small>你的资料，由你保管</small>
          </span>
          <Icon name="chevron" size={15} />
        </button>
        <div className="sidebar-footer">
          <span className="tiny-dot" />
          浏览器练习版<span>v0.1</span>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            我的空间<span>/</span>
            <strong>
              {
                {
                  practice: "对话练习",
                  reading: "日语自动注音",
                  materials: "练习资料",
                  reviews: "复习记录",
                }[page]
              }
            </strong>
          </div>
          <div className="topbar-actions">
            <span className="source-pill">
              <span className="tiny-dot" />
              {sourceLabel}
            </span>
            <button
              className="button button-outline small"
              onClick={() => {
                setError("");
                setModal("connect");
              }}
            >
              <Icon name="sheet" size={17} />
              <span>连接 Google Sheet</span>
            </button>
          </div>
        </header>
        <main>
          {page === "reading" && <JapaneseReading />}
          {page === "practice" && readingState !== "ready" && (
            <div className="notice" role="status">
              <Icon name="info" />
              <p>
                {readingState === "loading"
                  ? "正在自动补充平假名…首次使用需加载约 17MB 的日语词典。"
                  : "自动注音词典未能加载，当前显示原文。请重试。"}
              </p>
              {readingState === "error" && (
                <button
                  className="button button-outline small"
                  onClick={() => setReadingRetry((value) => value + 1)}
                >
                  重试自动注音
                </button>
              )}
            </div>
          )}
          {error && (
            <div className="notice notice-error" role="alert">
              <Icon name="info" />
              <div>
                <strong>暂时没有完成操作</strong>
                <p>{error}</p>
              </div>
              <button
                className="icon-button"
                aria-label="关闭错误提示"
                onClick={() => setError("")}
              >
                <Icon name="close" />
              </button>
            </div>
          )}
          {speech.error && page === "practice" && (
            <div className="notice" role="status">
              <Icon name="volume" />
              <p>{speech.error}</p>
            </div>
          )}
          {page === "practice" && (
            <>
              <section className="page-heading">
                <div>
                  <div className="eyebrow">LISTEN. RESPOND. REPEAT.</div>
                  <h1>
                    开始一段日语对话<span className="heading-dot">。</span>
                  </h1>
                  <p>听对方说，看平假名提示，用自己的准备稿回答。</p>
                </div>
                <div className="practice-summary">
                  <span className="summary-number">
                    {String(completed).padStart(2, "0")}
                  </span>
                  <span>
                    已完成场景
                    <br />
                    <small>共 {book.dialogues.length} 段对话</small>
                  </span>
                </div>
              </section>
              <section className="scene-section" aria-label="选择对话场景">
                <div className="section-top">
                  <h2>选择练习场景</h2>
                  <span>
                    {book.source.kind === "demo"
                      ? "先用示例，找到练习的感觉"
                      : book.source.name}
                  </span>
                </div>
                <div className="scene-grid">
                  {book.dialogues.map((d, i) => (
                    <button
                      key={d.id}
                      className={`scene-card ${d.id === dialogue.id ? "selected" : ""}`}
                      onClick={() => selectDialogue(d.id)}
                    >
                      <span className="scene-number">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="scene-info">
                        <strong lang="ja">{d.title}</strong>
                        <small>
                          {d.tags[0] ?? "日语对话"}
                          <span>·</span>
                          {d.turns.length} 句对话
                        </small>
                      </span>
                      <span className="scene-end">
                        {reviews[d.id]?.mark === "done" ? (
                          <Icon name="check" size={17} />
                        ) : (
                          <Icon name="chevron" size={17} />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              <div className="practice-layout">
                <section className="practice-panel" aria-label="对话练习区">
                  <div className="practice-panel-header">
                    <div className="segmented" aria-label="练习模式">
                      <button
                        className={mode === "practice" ? "selected" : ""}
                        onClick={() => {
                          speech.stop();
                          setMode("practice");
                        }}
                      >
                        听答练习
                      </button>
                      <button
                        className={mode === "prepare" ? "selected" : ""}
                        onClick={() => {
                          speech.stop();
                          setMode("prepare");
                        }}
                      >
                        准备台词
                      </button>
                    </div>
                    <label className="reading-mode">
                      <span>日语显示</span>
                      <select
                        aria-label="日语显示方式"
                        value={readingMode}
                        onChange={(event) =>
                          setReadingMode(event.target.value as ReadingMode)
                        }
                      >
                        <option value="ruby">汉字＋平假名</option>
                        <option value="hiragana">只看平假名</option>
                        <option value="original">只看原文</option>
                      </select>
                    </label>
                  </div>
                  {mode === "practice" ? (
                    <div className="conversation">
                      <div className="conversation-heading">
                        <span className="session-label">
                          <span
                            className={
                              speech.status === "speaking"
                                ? "tiny-dot pulse"
                                : "tiny-dot"
                            }
                          />
                          {finished
                            ? "这一段，练习完成"
                            : current.role === "partner"
                              ? speech.status === "speaking"
                                ? "正在听对方说"
                                : "先听对方说"
                              : "轮到你回答了"}
                        </span>
                        <span className="turn-count">
                          {finished ? dialogue.turns.length : index + 1}{" "}
                          <span>/ {dialogue.turns.length}</span>
                        </span>
                      </div>
                      {finished ? (
                        <div className="completion">
                          <div className="completion-icon">
                            <Icon name="check" size={32} />
                          </div>
                          <h2>又完成了一段对话。</h2>
                          <p>按自己的节奏，再练一遍，或者换一个场景。</p>
                          <div className="completion-actions">
                            <button
                              className="button button-primary"
                              onClick={() => mark("done")}
                            >
                              <Icon name="check" />
                              {reviews[dialogue.id]?.mark === "done"
                                ? "已标记为掌握"
                                : "标记已掌握"}
                            </button>
                            <button
                              className="button button-outline"
                              onClick={() => mark("again")}
                            >
                              <Icon name="loop" />
                              {reviews[dialogue.id]?.mark === "again"
                                ? "已加入待复习"
                                : "还想再练"}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {partner && (
                            <article
                              className={`dialogue-card partner-card ${current.role === "partner" ? "current" : ""}`}
                            >
                              <div className="speaker-line">
                                <span className="avatar partner-avatar">
                                  相手
                                </span>
                                <span>
                                  <strong>对方</strong>
                                  <small>先听，不急着看原文</small>
                                </span>
                                <button
                                  className="text-button"
                                  onClick={() => setReveal((v) => !v)}
                                >
                                  <Icon
                                    name={reveal ? "eye-off" : "eye"}
                                    size={16}
                                  />
                                  {reveal ? "隐藏原文" : "查看原文"}
                                </button>
                              </div>
                              <div className="japanese-text partner-text">
                                {reveal ? (
                                  <RubyText
                                    tokens={partner.tokens}
                                    mode={readingMode}
                                  />
                                ) : (
                                  <div className="listening-placeholder">
                                    <div
                                      className={`waveform ${speech.status === "speaking" ? "playing" : ""}`}
                                      aria-hidden="true"
                                    >
                                      {[
                                        12, 21, 34, 18, 42, 28, 17, 33, 24, 40,
                                        20, 12,
                                      ].map((h, i) => (
                                        <i
                                          key={i}
                                          style={{
                                            height: h,
                                            animationDelay: `${i * 0.08}s`,
                                          }}
                                        />
                                      ))}
                                    </div>
                                    <span>把注意力，留给听见的声音。</span>
                                  </div>
                                )}
                              </div>
                            </article>
                          )}
                          {answer && (
                            <article
                              className={`dialogue-card answer-card ${current.role === "user" ? "current" : ""}`}
                            >
                              <div className="speaker-line">
                                <span className="avatar user-avatar">
                                  わたし
                                </span>
                                <span>
                                  <strong>你的回答</strong>
                                  <small>平假名会陪你一起读</small>
                                </span>
                                <button
                                  className="text-button"
                                  onClick={() => setShowAnswer((v) => !v)}
                                >
                                  <Icon
                                    name={showAnswer ? "eye-off" : "eye"}
                                    size={16}
                                  />
                                  {showAnswer ? "隐藏提示" : "显示提示"}
                                </button>
                              </div>
                              <div className="japanese-text">
                                {showAnswer ? (
                                  <RubyText
                                    tokens={answer.tokens}
                                    mode={readingMode}
                                  />
                                ) : (
                                  <p className="answer-hidden">
                                    试着不看稿，把回答说出来。
                                  </p>
                                )}
                              </div>
                              <div className="answer-footer">
                                <button
                                  className="text-button"
                                  onClick={() => playTurn(answer)}
                                >
                                  <Icon name="volume" size={16} />
                                  听示范
                                </button>
                                <button
                                  className="text-button muted"
                                  onClick={() => setTranslation((v) => !v)}
                                >
                                  {translation ? "收起中文" : "查看中文释义"}
                                </button>
                              </div>
                              {translation && (
                                <p className="translation">
                                  {answer.translation ||
                                    "这句台词暂时没有中文释义。"}
                                </p>
                              )}
                            </article>
                          )}
                        </>
                      )}
                      <div className="session-controls">
                        <div className="control-buttons">
                          <button
                            className="icon-button framed"
                            title="上一句"
                            aria-label="上一句"
                            disabled={index === 0 && !finished}
                            onClick={previous}
                          >
                            <Icon name="back" size={18} />
                          </button>
                          <button
                            className="icon-button framed"
                            title="重播当前句"
                            aria-label="重播当前句"
                            disabled={finished}
                            onClick={() => playTurn(current)}
                          >
                            <Icon name="loop" size={18} />
                          </button>
                          <button
                            className="icon-button framed"
                            title={
                              speech.status === "paused"
                                ? "继续朗读"
                                : "暂停朗读"
                            }
                            aria-label={
                              speech.status === "paused"
                                ? "继续朗读"
                                : "暂停朗读"
                            }
                            disabled={speech.status === "idle"}
                            onClick={speech.togglePause}
                          >
                            <Icon
                              name={
                                speech.status === "paused" ? "play" : "pause"
                              }
                              size={18}
                            />
                          </button>
                          <label className="speed-control">
                            <span>语速</span>
                            <select
                              value={speed}
                              onChange={(e) => {
                                speech.stop();
                                setSpeed(Number(e.target.value));
                              }}
                              aria-label="朗读语速"
                            >
                              <option value={0.65}>0.65×</option>
                              <option value={0.85}>0.85×</option>
                              <option value={1}>1.0×</option>
                            </select>
                          </label>
                        </div>
                        <button
                          className="button button-primary main-action"
                          onClick={() =>
                            finished
                              ? restart()
                              : current.role === "user"
                                ? next()
                                : playTurn(current, index, true)
                          }
                        >
                          {finished ? (
                            <>
                              <Icon name="loop" />
                              再练一遍
                            </>
                          ) : current.role === "user" ? (
                            <>
                              我答完了
                              <Icon name="arrow" />
                            </>
                          ) : (
                            <>
                              <Icon name="play" />
                              {speech.status === "speaking"
                                ? "重新听一遍"
                                : "播放对方台词"}
                            </>
                          )}
                        </button>
                      </div>
                      <div className="session-progress">
                        <div className="progress-track">
                          <div style={{ width: `${progress}%` }} />
                        </div>
                        <span>
                          {finished ? "练习完成" : "按照自己的节奏继续"}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="transcript">
                      <p className="transcript-intro">
                        平假名已自动补充。先把台词读顺，再进入听答练习。
                      </p>
                      {dialogue.turns.map((turn, i) => (
                        <article
                          className={`transcript-turn ${turn.role}`}
                          key={turn.id}
                        >
                          <div className="transcript-label">
                            <span>{String(i + 1).padStart(2, "0")}</span>
                            <strong>
                              {turn.role === "partner" ? "对方" : "我的回答"}
                            </strong>
                            <button
                              className="text-button"
                              onClick={() => playTurn(turn)}
                              aria-label={`播放第${i + 1}句`}
                            >
                              <Icon name="volume" size={17} />
                              朗读
                            </button>
                          </div>
                          <p className="japanese-text">
                            <RubyText tokens={turn.tokens} mode={readingMode} />
                          </p>
                          {turn.translation && (
                            <p className="translation">{turn.translation}</p>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </section>
                <aside className="practice-aside">
                  <section className="tip-card">
                    <span className="card-overline">练习小提示</span>
                    <h3>不用一次说得完美。</h3>
                    <ol>
                      <li>
                        <span>01</span>
                        <div>
                          <strong>先听一遍</strong>
                          <p>
                            把注意力放在问题上，
                            <br />
                            没听清就再听一次。
                          </p>
                        </div>
                      </li>
                      <li>
                        <span>02</span>
                        <div>
                          <strong>跟着注音回答</strong>
                          <p>
                            遇到忘记读音的汉字，
                            <br />
                            看看上方的平假名。
                          </p>
                        </div>
                      </li>
                      <li>
                        <span>03</span>
                        <div>
                          <strong>慢慢脱离提示</strong>
                          <p>
                            熟悉之后隐藏回答，
                            <br />
                            试着用自己的话说。
                          </p>
                        </div>
                      </li>
                    </ol>
                    <div className="tip-footer" lang="ja">
                      少しずつ、自分のペースで。
                    </div>
                  </section>
                  <section className="source-card">
                    <Icon name="sheet" size={24} />
                    <h3>用自己的内容练习</h3>
                    <p>
                      {book.source.kind === "demo"
                        ? "这里是虚构示例。连接自己的表格，换成你真正要说的话。"
                        : `当前资料：${book.source.name}`}
                    </p>
                    <button
                      className="text-button"
                      onClick={() => {
                        setPage("materials");
                        speech.stop();
                      }}
                    >
                      管理练习资料
                      <Icon name="arrow" size={16} />
                    </button>
                  </section>
                </aside>
              </div>
              <p className="bottom-note">
                <Icon name="info" size={14} />
                {book.source.kind === "demo"
                  ? "示例台词仅用于体验，请换成自己的真实准备稿。"
                  : "练习资料只在当前页面读取，关闭页面后需要重新导入或连接。"}{" "}
                复习标记保存在当前浏览器。
              </p>
            </>
          )}

          {page === "materials" && (
            <>
              <section className="page-heading">
                <div>
                  <div className="eyebrow">YOUR WORDS, YOUR SHEET.</div>
                  <h1>
                    你的练习资料<span className="heading-dot">。</span>
                  </h1>
                  <p>
                    先整理好自己要说的话，再让它变成一段可以反复练习的对话。
                  </p>
                </div>
              </section>
              <section className="material-intro">
                <div className="material-illustration" aria-hidden="true">
                  <span className="paper-corner" />
                  <Icon name="sheet" size={44} />
                  <div className="paper-line" />
                  <div className="paper-line short" />
                  <span className="paper-kana">あ</span>
                </div>
                <div>
                  <span className="card-overline">从一张表格开始</span>
                  <h2>把 Google Sheet 变成练习册。</h2>
                  <p>
                    每位用户维护自己的表格。按照模板填写场景和普通日语台词，
                    <br className="desktop-break" />
                    APP 自动补充平假名，负责朗读和练习，资料仍由你自己保管。
                  </p>
                  <div className="button-row">
                    <button
                      className="button button-primary"
                      onClick={() => {
                        setError("");
                        setModal("connect");
                      }}
                    >
                      <Icon name="link" />
                      连接 Google Sheet
                    </button>
                    <button
                      className="button button-outline"
                      onClick={() => setModal("template")}
                    >
                      <Icon name="book" />
                      查看模板格式
                    </button>
                  </div>
                </div>
              </section>
              <div className="material-grid">
                <section className="white-card">
                  <div className="section-top">
                    <h2>三个工作表，一套清楚的格式</h2>
                    <button
                      className="text-button"
                      onClick={() => setModal("template")}
                    >
                      查看字段
                      <Icon name="arrow" size={16} />
                    </button>
                  </div>
                  <div className="schema-row">
                    <span className="schema-number">01</span>
                    <code>Config</code>
                    <span>版本与默认语言</span>
                  </div>
                  <div className="schema-row">
                    <span className="schema-number">02</span>
                    <code>Dialogues</code>
                    <span>场景名称、标签与启用状态</span>
                  </div>
                  <div className="schema-row">
                    <span className="schema-number">03</span>
                    <code>Turns</code>
                    <span>双方的普通日语台词与顺序</span>
                  </div>
                  <div className="annotation-example">
                    <strong>直接写普通日语，自动补充读音</strong>
                    <code>経験があります。</code>
                    <span className="annotation-arrow">显示为</span>
                    <p className="japanese-text">
                      <RubyText
                        tokens={[
                          { text: "経験", reading: "けいけん" },
                          { text: "があります。" },
                        ]}
                      />
                    </p>
                  </div>
                </section>
                <section className="white-card import-card">
                  <span className="card-overline">也可以从文件开始</span>
                  <h2>下载、填写，再导入。</h2>
                  <p>
                    模板可以上传到 Google Sheet 编辑。填写后，下载为
                    Excel，再导入这里；无需把表格公开。
                  </p>
                  <a
                    className="button button-outline"
                    href="/kotoba-loop-template.xlsx"
                    download
                  >
                    <Icon name="download" />
                    下载 Excel 模板
                  </a>
                  <button
                    className="button button-primary"
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                  >
                    <Icon name="upload" />
                    {busy ? "正在读取并自动注音…" : "导入 Excel 文件"}
                  </button>
                  <small>支持 .xlsx，最大 5MB。文件在浏览器内处理。</small>
                  {templateUrl && (
                    <a
                      className="text-button"
                      href={templateUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开 Google Sheet 模板
                      <Icon name="arrow" size={16} />
                    </a>
                  )}
                </section>
              </div>
              <section className="white-card current-source">
                <div>
                  <span className="card-overline">当前练习册</span>
                  <h2>{book.source.name}</h2>
                  <p>
                    {book.dialogues.length} 个场景 ·{" "}
                    {book.dialogues.reduce((sum, d) => sum + d.turns.length, 0)}{" "}
                    条台词 · {sourceLabel}
                  </p>
                </div>
                <div className="button-row">
                  {book.source.kind === "google" && (
                    <button
                      className="button button-outline"
                      disabled={busy}
                      onClick={refresh}
                    >
                      <Icon name="refresh" />
                      {busy ? "正在刷新…" : "刷新表格"}
                    </button>
                  )}
                  {book.source.kind !== "demo" && (
                    <button
                      className="button button-outline"
                      onClick={disconnect}
                    >
                      <Icon name="logout" />
                      断开并清除素材
                    </button>
                  )}
                </div>
              </section>
              {book.warnings.length > 0 && (
                <section className="notice">
                  <Icon name="info" />
                  <div>
                    <strong>这些地方还可以补充读音</strong>
                    <ul>
                      {book.warnings.slice(0, 8).map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                    {book.warnings.length > 8 && (
                      <p>另有 {book.warnings.length - 8} 条提示。</p>
                    )}
                  </div>
                </section>
              )}
            </>
          )}

          {page === "reviews" && (
            <>
              <section className="page-heading">
                <div>
                  <div className="eyebrow">A LITTLE MORE PRACTICE.</div>
                  <h1>
                    再练一次，也很好<span className="heading-dot">。</span>
                  </h1>
                  <p>标记还想练习的场景，让复习更有方向。</p>
                </div>
                <button
                  className="button button-outline"
                  onClick={exportReviews}
                  disabled={!Object.keys(reviews).length}
                >
                  <Icon name="download" />
                  导出记录
                </button>
              </section>
              <section className="review-summary">
                <div>
                  <strong>{book.dialogues.length}</strong>
                  <span>全部场景</span>
                </div>
                <div>
                  <strong>{again}</strong>
                  <span>需要再练</span>
                </div>
                <div>
                  <strong>{completed}</strong>
                  <span>已经掌握</span>
                </div>
              </section>
              <section className="white-card">
                <div className="section-top">
                  <h2>当前练习册的记录</h2>
                  <span>只保存在这台设备</span>
                </div>
                {book.dialogues.map((d) => (
                  <div className="review-row" key={d.id}>
                    <div>
                      <strong lang="ja">{d.title}</strong>
                      <small>
                        {reviews[d.id]
                          ? new Date(reviews[d.id].updatedAt).toLocaleString(
                              "zh-CN",
                            )
                          : "还没有标记，练习完成后可以自评"}
                      </small>
                    </div>
                    <span
                      className={`review-badge ${reviews[d.id]?.mark ?? ""}`}
                    >
                      {reviews[d.id]?.mark === "done"
                        ? "已经掌握"
                        : reviews[d.id]?.mark === "again"
                          ? "需要再练"
                          : "待练习"}
                    </span>
                    <button
                      className="text-button"
                      onClick={() => selectDialogue(d.id)}
                    >
                      去练习
                      <Icon name="arrow" size={16} />
                    </button>
                  </div>
                ))}
                <div className="review-clear">
                  <button
                    className="text-button muted"
                    disabled={!Object.keys(reviews).length}
                    onClick={() => {
                      try {
                        localStorage.removeItem(reviewKey(book.source));
                        setReviews({});
                      } catch {
                        setError("无法清除记录，请检查浏览器存储设置。");
                      }
                    }}
                  >
                    清除当前练习册的复习标记
                  </button>
                </div>
              </section>
            </>
          )}
          {page === "practice" &&
            tags.length > 4 &&
            book.dialogues.length > 4 && (
              <section className="all-scenes white-card">
                <div className="section-top">
                  <h2>按主题选择</h2>
                </div>
                <div className="tag-list">
                  {tags.map((tag) => (
                    <button
                      key={tag}
                      className={filter === tag ? "selected" : ""}
                      onClick={() => setFilter(tag)}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
                {book.dialogues
                  .filter((d) => filter === "全部" || d.tags.includes(filter))
                  .map((d) => (
                    <button
                      className="scene-list-item"
                      key={d.id}
                      onClick={() => selectDialogue(d.id)}
                    >
                      {d.title}
                      <Icon name="arrow" size={16} />
                    </button>
                  ))}
              </section>
            )}
        </main>
        <footer className="workspace-footer">
          <span>Kotoba Loop</span>
          <span>听一遍，答一句，再练习。</span>
          <button className="text-button" onClick={() => setModal("template")}>
            表格格式说明
          </button>
        </footer>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="visually-hidden"
        aria-label="选择 Excel 练习文件"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      <dialog
        ref={dialog}
        className={`modal ${modal === "template" ? "template-modal" : ""}`}
        onCancel={(e) => {
          e.preventDefault();
          closeModal();
        }}
        onClick={(e) => {
          if (e.target === dialog.current) closeModal();
        }}
      >
        <div className="modal-content">
          <button
            className="icon-button modal-close"
            onClick={closeModal}
            aria-label="关闭对话框"
          >
            <Icon name="close" />
          </button>
          {modal === "connect" && (
            <>
              <span className="modal-symbol">
                <Icon name="sheet" size={30} />
              </span>
              <div className="eyebrow">BRING YOUR OWN WORDS.</div>
              <h2>连接你的练习册</h2>
              <p className="modal-subtitle">内容在你的表格里，练习在这里。</p>
              {googleConfigured ? (
                <>
                  <div className="connect-explanation">
                    <strong>授权后，选择一份练习表</strong>
                    <p>
                      只访问你通过 Google
                      文件选择器选中的文件。首版仅执行读取，但 Google
                      的按文件授权本身包含编辑能力。
                    </p>
                  </div>
                  <button
                    className="button button-primary full-width"
                    disabled={busy || !googleReady}
                    onClick={onGoogle}
                  >
                    <Icon name="sheet" />
                    {busy
                      ? "等待 Google 授权、读取与自动注音…"
                      : !googleReady
                        ? "正在准备 Google 连接…"
                        : "用 Google 选择练习表"}
                  </button>
                </>
              ) : (
                <>
                  <div className="connect-explanation">
                    <strong>Google 直连尚未启用</strong>
                    <p>
                      当前版本还没有配置 Google
                      应用授权。你可以先使用同一份模板，通过 Excel
                      文件导入开始练习。
                    </p>
                  </div>
                  <ol className="import-steps">
                    <li>下载模板，上传到自己的 Google Sheet</li>
                    <li>填写普通日语台词，下载为 Microsoft Excel</li>
                    <li>导入 .xlsx，校验通过后开始练习</li>
                  </ol>
                  <div className="button-row">
                    <a
                      className="button button-outline"
                      href="/kotoba-loop-template.xlsx"
                      download
                    >
                      <Icon name="download" />
                      下载模板
                    </a>
                    <button
                      className="button button-primary"
                      disabled={busy}
                      onClick={() => fileInput.current?.click()}
                    >
                      <Icon name="upload" />
                      {busy ? "正在校验…" : "导入 Excel"}
                    </button>
                  </div>
                </>
              )}
              {error && (
                <div className="modal-error" role="alert">
                  {error}
                </div>
              )}
              <button
                className="text-button connect-help"
                onClick={() => {
                  setModal("template");
                }}
              >
                先看看表格应该怎么填
                <Icon name="arrow" size={16} />
              </button>
              <p className="privacy-note">
                文件导入在浏览器内处理，不上传到运营方服务器。
              </p>
            </>
          )}
          {modal === "template" && (
            <>
              <div className="eyebrow">ONE TEMPLATE. YOUR CONVERSATIONS.</div>
              <h2>练习表怎么填写？</h2>
              <p className="modal-subtitle">
                一个 Google Sheet，三个固定名称的工作表。
              </p>
              <div className="template-tabs">
                {(["Config", "Dialogues", "Turns"] as const).map((name) => (
                  <button
                    key={name}
                    className={templateTab === name ? "selected" : ""}
                    onClick={() => setTemplateTab(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <p className="template-description">
                {
                  {
                    Config: "保持格式版本为 2、默认语言为 ja-JP 即可。",
                    Dialogues:
                      "每行是一段对话场景。场景 ID 保持唯一，台词用它关联。",
                    Turns:
                      "每行是一句台词。partner 由 APP 朗读，user 留给你回答。",
                  }[templateTab]
                }
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {demoWorkbook[templateTab][0].map((header, i) => (
                        <th key={i}>{String(header)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {demoWorkbook[templateTab]
                      .slice(1, templateTab === "Turns" ? 5 : 4)
                      .map((row, i) => (
                        <tr key={i}>
                          {row.map((value, j) => (
                            <td key={j}>{String(value)}</td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div className="template-rules">
                <strong>直接填写普通日语即可</strong>
                <code>開発の経験があります。</code>
                <p>
                  text_ruby 列直接写普通日语，APP
                  会自动在汉字上方补充平假名。无需逐个标注；也可以切换为只看平假名。
                </p>
                <p>
                  姓名等特殊读音可选填校正，例如 {"{日本橋|にっぽんばし}"}
                  。手动读音优先于自动生成。
                </p>
                <p>
                  第一行必须是表头，列顺序可以调整。turn_order
                  在同一场景内不能重复，dialogue_id 必须对应已有场景。
                </p>
              </div>
              <div className="button-row">
                <a
                  className="button button-primary"
                  href="/kotoba-loop-template.xlsx"
                  download
                >
                  <Icon name="download" />
                  下载完整模板
                </a>
                {templateUrl && (
                  <a
                    className="button button-outline"
                    href={templateUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icon name="sheet" />
                    打开 Google 模板
                  </a>
                )}
                <button
                  className="button button-outline"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <Icon name="upload" />
                  导入填写好的文件
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}

export default App;
