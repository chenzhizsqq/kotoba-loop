import { useEffect, useRef, useState } from "react";
import type { PracticeBook, ReviewMark, Turn } from "./types";
import { demoBook } from "./data/demo";
import { connectGoogle, googleConfigured, prepareGoogle } from "./lib/google";
import { loadReviews, reviewKey, saveReview } from "./lib/reviews";
import { useSpeech } from "./hooks/useSpeech";
import { useLibrary } from "./hooks/useLibrary";
import { fromPractice, practiceFromDocument } from "./lib/library-model";
import { Icon } from "./components/Icon";
import RubyText, { type ReadingMode } from "./components/RubyText";
import JapaneseReading from "./components/JapaneseReading";
import LibraryPanel, {
  downloadJSON,
  saveLabel,
  googleConnectionLabel,
} from "./components/LibraryPanel";
import { annotateBook } from "./lib/japanese";

type Page = "practice" | "reading" | "materials" | "reviews";
type Modal = "connect" | "template" | null;

function App() {
  const { state: libraryState, controller, connect } = useLibrary();
  const active = controller.getBook();
  const context = libraryState.selectedId
    ? libraryState.owner + ":" + libraryState.selectedId
    : "demo";
  const [preparedBook, setBook] = useState<PracticeBook>(demoBook);
  const [loadedContext, setLoadedContext] = useState("demo");
  const book = loadedContext === context ? preparedBook : demoBook;
  const [page, setPage] = useState<Page>("practice");
  const [dialogueId, setDialogueId] = useState(demoBook.dialogues[0].id);
  const [mode, setMode] = useState<"practice" | "prepare">("practice");
  const [index, setIndex] = useState(0),
    [finished, setFinished] = useState(false);
  const readingMode = controller.getSettings().readingMode;
  const setReadingMode = (value: ReadingMode) =>
    controller.updateSettings({ readingMode: value });
  const speed = controller.getSettings().speed;
  const setSpeed = (value: number) =>
    controller.updateSettings({ speed: value });
  const [readingState, setReadingState] = useState("loading"),
    [readingIssue, setReadingIssue] = useState("");
  const [readingRetry, setReadingRetry] = useState(0);
  const [reveal, setReveal] = useState(false),
    [showAnswer, setShowAnswer] = useState(true),
    [translation, setTranslation] = useState(false);
  const [modal, setModal] = useState<Modal>(null),
    [filter, setFilter] = useState("全部"),
    [error, setError] = useState("");
  const [googleReady, setGoogleReady] = useState(false);
  const [googleRetry, setGoogleRetry] = useState(0);
  const [demoReviews, setDemoReviews] = useState(() =>
    loadReviews(demoBook.source),
  );
  const reviews =
    context === "demo"
      ? demoReviews
      : controller.getReviews(libraryState.selectedId!);
  const dialog = useRef<HTMLDialogElement>(null);
  const speech = useSpeech();
  const available = loadedContext === context && readingState === "ready";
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
    context === "demo"
      ? "示例练习册"
      : libraryState.connected
        ? "个人 Drive JSON"
        : "本机练习册";
  const tags = ["全部", ...new Set(book.dialogues.flatMap((d) => d.tags))];

  useEffect(() => {
    let activeEffect = true;
    speech.stop();
    setReadingState("loading");
    setReadingIssue("");
    setIndex(0);
    setFinished(false);
    setReveal(false);
    setTranslation(false);
    setFilter("全部");
    (async () => {
      try {
        if (context !== "demo" && (!active || active.deletedAt)) {
          setReadingState("empty");
          return;
        }
        const base =
          context === "demo"
            ? demoBook
            : practiceFromDocument(active!, libraryState.owner);
        if (!base) {
          if (activeEffect) setReadingState("empty");
          return;
        }
        const next = await annotateBook(base);
        if (!activeEffect) return;
        setBook(next);
        setLoadedContext(context);
        setDialogueId((previous) =>
          next.dialogues.some((d) => d.id === previous)
            ? previous
            : next.dialogues[0].id,
        );
        setReadingState("ready");
      } catch (e) {
        if (activeEffect) {
          setReadingIssue((e as Error).message);
          setReadingState("error");
        }
      }
    })();
    return () => {
      activeEffect = false;
    };
  }, [active, context, libraryState.owner, readingRetry, speech.stop]);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    let live = true;
    if (googleConfigured)
      prepareGoogle()
        .then(() => {
          if (live) setGoogleReady(true);
        })
        .catch((e) => {
          if (live) setError((e as Error).message);
        });
    return () => {
      live = false;
    };
  }, [modal, googleRetry]);
  function changePage(next: Page) {
    speech.stop();
    setPage(next);
  }
  function selectDialogue(id: string) {
    speech.stop();
    setDialogueId(id);
    setIndex(0);
    setFinished(false);
    setReveal(false);
    setTranslation(false);
    setPage("practice");
  }
  function closeModal() {
    setModal(null);
  }
  function mark(value: ReviewMark) {
    try {
      if (context === "demo")
        setDemoReviews(
          saveReview(demoBook.source, reviews, dialogue.id, value),
        );
      else
        controller.updateReviews(libraryState.selectedId!, {
          ...reviews,
          [dialogue.id]: { mark: value, updatedAt: new Date().toISOString() },
        });
    } catch (e) {
      setError((e as Error).message);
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
    const at = index + 1;
    setIndex(at);
    if (dialogue.turns[at].role === "partner")
      playTurn(dialogue.turns[at], at, true);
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
  async function onGoogle() {
    if (!googleReady || libraryState.connecting) return;
    dialog.current?.close();
    setModal(null);
    speech.stop();
    setPage("materials");
    await connect();
  }
  async function legacyImport() {
    const owner = libraryState.owner;
    const next = await connectGoogle();
    if (controller.getSnapshot().owner !== owner)
      throw new Error("账号已切换，已取消导入。");
    if (
      window.confirm(
        "导入「" +
          next.source.name +
          "」的" +
          next.dialogues.length +
          "个场景到当前账号？原表格不会修改。",
      )
    ) {
      await controller.createBook(fromPractice(next));
      setPage("materials");
    }
  }
  function exportReviews() {
    downloadJSON(
      {
        format: "kotoba-loop-reviews-v1",
        source: book.source,
        exportedAt: new Date().toISOString(),
        reviews,
      },
      "kotoba-loop-reviews.json",
    );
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
            changePage("materials");
          }}
        >
          <span className="source-icon">
            <Icon name="sheet" />
          </span>
          <span>
            <strong>我的练习册与同步</strong>
            <small>你的资料，由你保管</small>
          </span>
          <Icon name="chevron" size={15} />
        </button>
        <div className="sidebar-footer">
          <span className="tiny-dot" />
          浏览器练习版<span>v0.4</span>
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
              disabled={!libraryState.ready || libraryState.connecting}
              title={libraryState.account?.email}
              onClick={() => {
                setError("");
                if (libraryState.connected) changePage("materials");
                else setModal("connect");
              }}
            >
              <Icon name="sheet" size={17} />
              <span>{googleConnectionLabel(libraryState)}</span>
            </button>
          </div>
        </header>
        <main>
          {page === "reading" && <JapaneseReading />}
          {(page === "practice" || page === "reviews") && !available && (
            <section className="notice" role="status">
              <div>
                <strong>
                  {readingState === "empty"
                    ? "先写好一段对话，再来练习"
                    : readingState === "error"
                      ? "读音准备尚未完成"
                      : "正在准备台词与自动注音…"}
                </strong>
                <p>
                  {readingState === "empty"
                    ? "请在练习册中填写至少一句对方台词和一句自己的回答。资料会先保存在本机。"
                    : readingIssue || "首次使用需加载约17MB日语词典，请稍候。"}
                </p>
                <div className="button-row">
                  <button
                    className="button button-outline small"
                    onClick={() => changePage("materials")}
                  >
                    编辑练习册
                  </button>
                  {readingState === "error" && (
                    <button
                      className="text-button"
                      onClick={() => setReadingRetry((value) => value + 1)}
                    >
                      重试注音
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
          {(page === "practice" || page === "reviews") && (
            <div className="practice-library-picker">
              <label>
                当前练习册
                <select
                  aria-label="当前练习册"
                  value={libraryState.selectedId ?? ""}
                  onChange={(event) => {
                    speech.stop();
                    void controller.select(event.target.value || null);
                  }}
                >
                  <option value="">体验示例练习册</option>
                  {controller
                    .summaries()
                    .filter((item) => !item.deletedAt)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="text-button"
                onClick={() => changePage("materials")}
              >
                {libraryState.selectedId ? "编辑与同步" : "新建我的练习册"}
                <Icon name="arrow" size={16} />
              </button>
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
          {page === "practice" && available && (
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
                        ? "这里是虚构示例。在APP内新建练习册，换成你真正要说的话。"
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
                  : "练习资料自动保存到本机，连接Google后可同步到个人云盘。"}{" "}
                复习标记与当前练习册分别保存。
              </p>
            </>
          )}

          {page === "materials" && (
            <LibraryPanel
              state={libraryState}
              controller={controller}
              onConnect={() => setModal("connect")}
              onPractice={() => changePage("practice")}
              onDemo={() => {
                void controller.select(null);
                changePage("practice");
              }}
              onLegacyImport={legacyImport}
            />
          )}

          {page === "reviews" && available && (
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
                  <span>
                    {context === "demo"
                      ? "示例记录保存在此设备"
                      : saveLabel(libraryState, controller)}
                  </span>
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
                        if (context === "demo") {
                          localStorage.removeItem(reviewKey(demoBook.source));
                          setDemoReviews({});
                        } else
                          controller.updateReviews(
                            libraryState.selectedId!,
                            {},
                          );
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
            available &&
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
            保存与备份说明
          </button>
        </footer>
      </div>
      <dialog
        ref={dialog}
        className="modal"
        onCancel={closeModal}
        onClick={(event) => {
          if (event.target === dialog.current) closeModal();
        }}
      >
        <div className="modal-content">
          <button
            className="icon-button modal-close"
            aria-label="关闭"
            onClick={closeModal}
          >
            <Icon name="close" />
          </button>
          <div className="modal-symbol">
            <Icon name="book" size={32} />
          </div>
          {modal === "connect" ? (
            <>
              <div className="eyebrow">YOUR WORDS, YOUR DRIVE.</div>
              <h2>
                {libraryState.account
                  ? "继续连接你的 Google 云盘。"
                  : "登录后，资料自动建立。"}
              </h2>
              <p className="modal-subtitle">
                {libraryState.account
                  ? `已记住账号：${libraryState.account.email || libraryState.account.name}`
                  : "直接在这里编辑，自动保存到你自己的 Google Drive。"}
              </p>
              <div className="connect-explanation">
                <strong>无需选择表格，也不用自己建立文件</strong>
                <p>
                  {libraryState.account
                    ? "连接后会继续使用这个账号的练习资料，同步本机修改；无需重复建立文件。"
                    : "APP会在你的Drive里建立私人练习资料。普通日语直接填写，平假名自动生成；先保存本机，再同步云端。"}
                </p>
                <p>只使用APP创建或你明确选定的文件，默认不共享。</p>
              </div>
              {!googleConfigured && (
                <p className="notice">
                  此部署尚未配置Google连接。你仍可编辑本机练习册并导出备份。
                </p>
              )}
              <button
                className="button button-primary full-width"
                disabled={
                  !googleReady || !googleConfigured || libraryState.connecting
                }
                onClick={() => void onGoogle()}
              >
                {!googleConfigured
                  ? "Google连接尚未配置"
                  : !googleReady
                    ? "正在准备Google连接…"
                    : libraryState.account
                      ? "继续连接 Google 并同步"
                      : "登录 Google，自动建立个人资料"}
              </button>
              {error && !googleReady && (
                <div role="status" className="field-error">
                  <p>{error}</p>
                  <button
                    className="text-button"
                    onClick={() => {
                      setError("");
                      setGoogleRetry((value) => value + 1);
                    }}
                  >
                    重新准备 Google 连接
                  </button>
                </div>
              )}
              <button
                className="text-button"
                onClick={() => {
                  closeModal();
                  changePage("materials");
                }}
              >
                先在本机建立练习册 <Icon name="arrow" size={16} />
              </button>
            </>
          ) : (
            <>
              <h2>保存与备份说明</h2>
              <div className="connect-explanation">
                <p>
                  编辑后先保存到本机。停止输入5秒后合并同步，自动同步至少间隔30秒，也可以点击立即同步。
                </p>
                <p>
                  只有云端确认后才显示已同步。断网或授权过期时修改仍保留本机，重新连接后继续。
                </p>
                <p>
                  两台设备同时修改时保留双方版本，请在练习册页面选择或另存。清理浏览器前请确认已同步，或导出备份。
                </p>
                <p>
                  云端仅保留最近3个普通成功版本，冲突分支先保留；已删除练习册在APP回收站保留30天。
                </p>
              </div>
              <button
                className="button button-primary"
                onClick={() => {
                  closeModal();
                  changePage("materials");
                }}
              >
                管理练习册与备份
              </button>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}

export default App;
