import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import RubyText from "./RubyText";
import { demoBook } from "../data/demo";
import type {
  LibraryController,
  LibraryState,
} from "../lib/library-controller";
import {
  annotationFor,
  cloneBook,
  dirty,
  fromPractice,
  GUEST,
  newScene,
  newTurn,
  parseBackup,
  validateData,
  type BookData,
  type EditableTurn,
  type SnapshotMeta,
  type ProgressData,
} from "../lib/library-model";
import { readJapaneseMany } from "../lib/japanese";
import type { ReadingResult } from "../lib/japanese-engine";
import { importExcel } from "../lib/workbook";
import type { ReviewMap } from "../types";

export function downloadJSON(value: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], {
      type: "application/json;charset=utf-8",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function saveLabel(state: LibraryState, controller: LibraryController) {
  if (state.saving) return "正在保存本机…";
  if (state.error) return "保存或同步需要处理";
  if (controller.conflicts().length) return "有版本冲突，内容已保留";
  if (state.syncing) return "正在同步 Google Drive…";
  if (state.records.some(dirty))
    return state.connected
      ? "本机已保存，等待云端同步"
      : "本机已保存，尚未同步";
  return state.connected
    ? "已同步 Google Drive"
    : state.account
      ? "已记住账号，云盘尚未连接"
      : "本机缓存，可连接 Google 同步";
}
export function compactSaveLabel(
  state: LibraryState,
  controller: LibraryController,
) {
  if (!state.ready) return "正在准备…";
  if (state.error || state.warning || controller.conflicts().length)
    return "需要处理";
  if (state.saving) return "保存中…";
  if (state.syncing) return "同步中…";
  if (!state.connected) return "已保存到本机";
  return state.records.some(dirty) ? "已保存，待同步" : "已保存";
}

function TurnEditor({
  turn,
  number,
  onChange,
  onMove,
  onRemove,
  first,
  last,
}: {
  turn: EditableTurn;
  number: number;
  onChange: (turn: EditableTurn) => void;
  onMove: (direction: number) => void;
  onRemove: () => void;
  first: boolean;
  last: boolean;
}) {
  const [reading, setReading] = useState<ReadingResult | null>(null),
    [error, setError] = useState(""),
    [updating, setUpdating] = useState(false);
  // Saving clones the whole book. Depend on correction values, not new array references.
  const correctionKey = JSON.stringify(turn.corrections);
  useEffect(() => {
    let active = true;
    setError("");
    if (!turn.text.trim()) {
      setReading(null);
      setUpdating(false);
      return;
    }
    setUpdating(true);
    const timer = setTimeout(() => {
      try {
        const source = annotationFor(turn);
        readJapaneseMany([source])
          .then(([r]) => {
            if (active) {
              setReading(r);
              setUpdating(false);
            }
          })
          .catch((e) => {
            if (active) {
              setError((e as Error).message);
              setUpdating(false);
            }
          });
      } catch (e) {
        if (active) {
          setError((e as Error).message);
          setUpdating(false);
        }
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [turn.text, correctionKey]);
  return (
    <article className="turn-editor">
      <div className="editor-row-heading">
        <strong>第 {number} 句</strong>
        <select
          aria-label={`第${number}句角色`}
          value={turn.role}
          onChange={(e) =>
            onChange({ ...turn, role: e.target.value as EditableTurn["role"] })
          }
        >
          <option value="partner">对方（APP朗读）</option>
          <option value="user">自己（开口回答）</option>
        </select>
        <div className="editor-row-actions">
          <button
            className="text-button"
            aria-label={`上移第${number}句`}
            disabled={first}
            onClick={() => onMove(-1)}
          >
            上移
          </button>
          <button
            className="text-button"
            aria-label={`下移第${number}句`}
            disabled={last}
            onClick={() => onMove(1)}
          >
            下移
          </button>
          <button
            className="text-button danger-text"
            aria-label={`删除第${number}句`}
            onClick={onRemove}
          >
            删除
          </button>
        </div>
      </div>
      <label>
        日语台词
        <textarea
          lang="ja"
          aria-label={`第${number}句日语台词`}
          rows={3}
          maxLength={50000}
          value={turn.text}
          onChange={(e) => onChange({ ...turn, text: e.target.value })}
          placeholder={
            turn.role === "partner"
              ? "例えば：自己紹介をお願いします。"
              : "例えば：これまで、ウェブ開発を担当してきました。"
          }
        />
      </label>
      <div
        className="editor-reading"
        aria-label={`第${number}句自动注音`}
        aria-busy={updating}
        tabIndex={0}
      >
        {error ? (
          <p className="field-error" role="status">
            {error}
          </p>
        ) : reading && turn.text.trim() ? (
          <>
            <RubyText tokens={reading.tokens} />
            {reading.unresolved.length > 0 && (
              <small>
                暂未确定读音：{reading.unresolved.join("、")}，可以在下方校正。
              </small>
            )}
          </>
        ) : (
          <span className="editor-reading-placeholder">
            {turn.text.trim()
              ? "正在准备平假名…"
              : "输入日语后，这里会显示平假名。"}
          </span>
        )}
      </div>
      <details className="editor-optional">
        <summary>释义与特殊读音校正（选填）</summary>
        <div className="translation-edit">
          <label>
            释义
            <textarea
              aria-label={`第${number}句释义`}
              rows={2}
              value={turn.translation}
              maxLength={50000}
              onChange={(e) =>
                onChange({ ...turn, translation: e.target.value })
              }
            />
          </label>
          <label>
            释义语言
            <select
              value={turn.translationLanguage}
              aria-label={`第${number}句释义语言`}
              onChange={(e) =>
                onChange({ ...turn, translationLanguage: e.target.value })
              }
            >
              <option value="zh-CN">中文</option>
              <option value="en">English</option>
              <option value="vi">Tiếng Việt</option>
              <option value="ko">한국어</option>
              <option value="pt">Português</option>
              <option value="es">Español</option>
              <option value="other">其他语言</option>
            </select>
          </label>
        </div>
        <p className="editor-help">
          普通台词会自动注音。姓名、地名或日期读错时，只需填写需要校正的词语。
        </p>
        {turn.corrections.map((correction, i) => (
          <div className="correction-row" key={i}>
            <label>
              原文词语
              <input
                aria-label={`第${number}句校正词语${i + 1}`}
                value={correction.text}
                maxLength={200}
                onChange={(e) =>
                  onChange({
                    ...turn,
                    corrections: turn.corrections.map((c, j) =>
                      j === i ? { ...c, text: e.target.value } : c,
                    ),
                  })
                }
                placeholder="日本橋"
              />
            </label>
            <label>
              平假名读音
              <input
                lang="ja"
                aria-label={`第${number}句校正读音${i + 1}`}
                value={correction.reading}
                maxLength={400}
                onChange={(e) =>
                  onChange({
                    ...turn,
                    corrections: turn.corrections.map((c, j) =>
                      j === i ? { ...c, reading: e.target.value } : c,
                    ),
                  })
                }
                placeholder="にっぽんばし"
              />
            </label>
            <button
              className="text-button"
              aria-label={`移除第${number}句校正${i + 1}`}
              onClick={() =>
                onChange({
                  ...turn,
                  corrections: turn.corrections.filter((_, j) => j !== i),
                })
              }
            >
              移除
            </button>
          </div>
        ))}
        <button
          className="text-button"
          disabled={turn.corrections.length >= 100}
          onClick={() =>
            onChange({
              ...turn,
              corrections: [...turn.corrections, { text: "", reading: "" }],
            })
          }
        >
          ＋ 添加读音校正
        </button>
      </details>
    </article>
  );
}

export default function LibraryPanel({
  state,
  controller,
  onConnect,
  onPractice,
  onDemo,
  onLegacyImport,
  view = "editor",
  onMaterials,
}: {
  state: LibraryState;
  controller: LibraryController;
  onConnect: () => void;
  onPractice: () => void;
  onDemo: () => void;
  onLegacyImport: () => Promise<void>;
  view?: "editor" | "settings";
  onMaterials: () => void;
}) {
  const settings = view === "settings";
  const [error, setError] = useState(""),
    [working, setWorking] = useState(false),
    [trash, setTrash] = useState(false),
    [sceneId, setSceneId] = useState(""),
    [turnPage, setTurnPage] = useState(0),
    [history, setHistory] = useState<SnapshotMeta[]>([]);
  const [preview, setPreview] = useState<{
    owner: string;
    books: BookData[];
    progress: ProgressData[];
    name: string;
  } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const book = controller.getBook(),
    summaries = controller.summaries(),
    conflicts = controller.conflicts();
  const scene = book?.scenes.find((s) => s.id === sceneId) ?? book?.scenes[0];
  const pages = scene ? Math.max(1, Math.ceil(scene.turns.length / 20)) : 1,
    page = Math.min(turnPage, pages - 1);
  useEffect(() => {
    setHistory([]);
    setSceneId("");
    setTurnPage(0);
    setPreview(null);
    setError("");
  }, [state.owner, state.selectedId]);
  useEffect(() => setError(""), [view]);
  async function run(action: () => Promise<unknown>) {
    setWorking(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setWorking(false);
    }
  }
  function edit(next: BookData) {
    try {
      controller.updateBook(next);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function editScene(change: Partial<NonNullable<typeof scene>>) {
    if (book && scene)
      edit({
        ...book,
        scenes: book.scenes.map((s) =>
          s.id === scene.id ? { ...s, ...change } : s,
        ),
      });
  }
  async function inspectFile(selected?: File) {
    if (!selected) return;
    const owner = state.owner;
    await run(async () => {
      if (selected.size > 50 * 1024 * 1024)
        throw new Error("文件超过50MiB，请分批导入。");
      let books: BookData[],
        progress: ProgressData[] = [];
      if (/\.xlsx$/i.test(selected.name)) {
        books = [fromPractice(await importExcel(selected))];
      } else {
        const text = await selected.text();
        books = parseBackup(text);
        const data = JSON.parse(text) as { progress?: unknown[] };
        if (data.progress) {
          if (!Array.isArray(data.progress))
            throw new Error("备份进度格式无效。");
          progress = data.progress.map((v) => {
            const checked = validateData(v);
            if (checked.kind !== "progress")
              throw new Error("备份进度类型无效。");
            return checked;
          });
        }
      }
      if (controller.getSnapshot().owner !== owner)
        throw new Error("账号已切换，已取消这次导入。请重新选择文件。");
      setPreview({ owner, books, progress, name: selected.name });
    });
    if (file.current) file.current.value = "";
  }
  async function confirmImport(merge: boolean) {
    if (!preview) return;
    await run(async () => {
      if (preview.owner !== controller.getSnapshot().owner)
        throw new Error("账号已切换，请重新选择导入文件。");
      const copies = preview.books.map((original) => ({
        original,
        copy: cloneBook(original),
      }));
      if (merge) {
        if (!book) throw new Error("请先选择一个练习册。");
        const merged = {
          ...book,
          scenes: [...book.scenes, ...copies.flatMap((x) => x.copy.scenes)],
        };
        validateData(merged);
        controller.updateBook(merged);
        const marks: ReviewMap = { ...controller.getReviews(book.id) };
        for (const { original, copy } of copies) {
          const old = preview.progress.find((p) => p.id === original.id);
          original.scenes.forEach((s, i) => {
            if (old?.marks[s.id]) marks[copy.scenes[i].id] = old.marks[s.id];
          });
        }
        controller.updateReviews(book.id, marks);
      } else {
        for (const { original, copy } of copies) {
          if (preview.owner !== controller.getSnapshot().owner)
            throw new Error(
              "账号已切换，已停止导入。已完成的部分保留在原账号。",
            );
          await controller.createBook(copy);
          if (preview.owner !== controller.getSnapshot().owner)
            throw new Error("账号已切换，已停止导入。");
          const old = preview.progress.find((p) => p.id === original.id);
          if (old) {
            const marks: ReviewMap = {};
            original.scenes.forEach((s, i) => {
              if (old.marks[s.id]) marks[copy.scenes[i].id] = old.marks[s.id];
            });
            controller.updateReviews(copy.id, marks);
          }
        }
      }
      setPreview(null);
    });
  }
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">
            {settings ? "YOUR SPACE, YOUR WAY." : "YOUR WORDS, YOUR SPACE."}
          </div>
          <h1>
            {settings ? "设置" : "你的练习册"}
            <span className="heading-dot">。</span>
          </h1>
          <p>
            {settings
              ? "管理账号、自动保存和资料备份。"
              : "写下想说的日语，平假名自动出现。"}
          </p>
        </div>
        {settings ? (
          <button className="button button-outline" onClick={onMaterials}>
            返回练习资料
          </button>
        ) : (
          <button
            className="button button-primary"
            disabled={!state.ready || working}
            onClick={() => void run(() => controller.createBook())}
          >
            ＋ 新建练习册
          </button>
        )}
      </section>
      {settings && (
        <section className="library-account white-card">
          <div>
            <strong>
              {state.account
                ? state.account.email || state.account.name
                : "先从本机开始，也可以连接 Google"}
            </strong>
            <p role="status">
              {state.connecting
                ? state.restoring
                  ? "正在恢复你的 Google Drive 连接…"
                  : "正在连接你的 Google 账号…"
                : saveLabel(state, controller)}
            </p>
            <small>
              {state.account
                ? state.connected
                  ? "修改会自动同步到你的 Google 云盘。"
                  : "已记住你的账号，本机资料可继续使用。点击继续连接即可同步。"
                : "无需填写表格。连接后会自动建立你的个人资料。"}
            </small>
            {state.records.some((r) => r.lastSyncedAt) && (
              <p className="muted-text">
                上次同步：
                {new Date(
                  state.records.reduce(
                    (latest, r) =>
                      Math.max(
                        latest,
                        r.lastSyncedAt ? Date.parse(r.lastSyncedAt) : 0,
                      ),
                    0,
                  ),
                ).toLocaleString()}
              </p>
            )}
          </div>
          <div className="button-row">
            {state.connected ? (
              <>
                <button
                  className="button button-outline small"
                  disabled={state.syncing || working}
                  onClick={() => void run(() => controller.sync(true))}
                >
                  <Icon name="refresh" size={16} />
                  立即同步
                </button>
                <a
                  className="text-button"
                  href="https://drive.google.com/drive/my-drive"
                  target="_blank"
                  rel="noreferrer"
                >
                  查看我的云盘
                </a>
              </>
            ) : (
              <button
                className="button button-primary small"
                disabled={!state.ready || state.connecting}
                onClick={onConnect}
              >
                {state.account
                  ? "继续连接 Google 并同步"
                  : "登录 Google 并同步"}
              </button>
            )}
          </div>
        </section>
      )}
      {settings && state.guestDrafts.length > 0 && (
        <section className="notice">
          <div>
            <strong>
              这台设备还有 {state.guestDrafts.length} 本未登录草稿
            </strong>
            <p>是否复制到当前账号？本机原稿会保留。</p>
            <div className="button-row">
              <button
                className="button button-outline small"
                onClick={() => void run(() => controller.importGuestDrafts())}
              >
                复制到当前账号
              </button>
              <button
                className="text-button"
                onClick={() => controller.dismissGuestDrafts()}
              >
                暂不导入
              </button>
            </div>
          </div>
        </section>
      )}
      {(error || (settings && state.error)) && (
        <section className="notice notice-error" role="alert">
          <div>
            <strong>操作尚未完成</strong>
            <p>{error || state.error}</p>
            <div className="button-row">
              <button
                className="text-button"
                onClick={() => void run(() => controller.retryLocal())}
              >
                重试本机保存
              </button>
              <button
                className="text-button"
                onClick={() =>
                  void run(async () =>
                    downloadJSON(
                      await controller.exportBooks(
                        book ? [book.id] : undefined,
                      ),
                      "kotoba-loop-backup.json",
                    ),
                  )
                }
              >
                先导出备份
              </button>
            </div>
          </div>
        </section>
      )}
      {settings && state.warning && (
        <p className="notice" role="status">
          {state.warning}
        </p>
      )}
      {settings &&
        conflicts.map((conflict) => (
          <section
            className="conflict-card white-card"
            key={`${conflict.kind}:${conflict.id}`}
          >
            <strong>
              {conflict.kind === "book"
                ? (controller.summaries().find((b) => b.id === conflict.id)
                    ?.title ?? "练习册")
                : conflict.kind === "progress"
                  ? "复习进度"
                  : "个人设置"}
              ：{conflict.missing ? "云端文件已缺失" : "有不同版本，需要你选择"}
            </strong>
            <p>你的修改仍然保留。选择后会建立一个新版本，其他分支先保留。</p>
            <div className="button-row">
              {controller.getRecord(conflict.kind, conflict.id) &&
                !conflict.missing && (
                  <button
                    className="button button-outline small"
                    onClick={() =>
                      void run(() =>
                        controller.resolve(conflict.kind, conflict.id, "local"),
                      )
                    }
                  >
                    保留本机版本
                  </button>
                )}
              {conflict.versions.map((version, i) => (
                <button
                  className="button button-outline small"
                  key={version.versionId}
                  onClick={() =>
                    void run(() =>
                      controller.resolve(conflict.kind, conflict.id, version),
                    )
                  }
                >
                  使用云端版本 {i + 1} ·{" "}
                  {new Date(version.updatedAt).toLocaleString()}
                </button>
              ))}
              {conflict.kind === "book" && controller.getBook(conflict.id) && (
                <button
                  className="text-button"
                  onClick={() =>
                    void run(() => controller.forkConflict(conflict.id))
                  }
                >
                  本机内容另存副本
                </button>
              )}
            </div>
          </section>
        ))}
      {!settings && (
        <div className="library-layout">
          <aside className="library-list white-card">
            <div className="section-top">
              <h2>{trash ? "回收站" : "我的练习册"}</h2>
              <button className="text-button" onClick={() => setTrash(!trash)}>
                {trash ? "返回" : "回收站"}
              </button>
            </div>
            {summaries
              .filter((s) => Boolean(s.deletedAt) === trash)
              .map((s) => (
                <button
                  className={`library-book ${state.selectedId === s.id ? "selected" : ""}`}
                  key={s.id}
                  onClick={() => void controller.select(s.id)}
                >
                  <strong>{s.title}</strong>
                  <small>
                    {s.sceneCount} 个场景 · {s.turnCount} 句
                    {s.deletedAt
                      ? ` · ${Math.max(0, 30 - Math.floor((Date.now() - Date.parse(s.deletedAt)) / 86400000))}天内可恢复`
                      : ""}
                  </small>
                </button>
              ))}
            {!summaries.filter((s) => Boolean(s.deletedAt) === trash)
              .length && (
              <p className="editor-help">
                {trash
                  ? "回收站目前是空的。"
                  : "还没有练习册。点击新建，或复制示例开始。"}
              </p>
            )}
            {!trash && (
              <>
                <button
                  className="text-button"
                  onClick={() =>
                    void run(() =>
                      controller.createBook(fromPractice(demoBook)),
                    )
                  }
                >
                  复制示例到我的练习册
                </button>
                <button className="text-button muted" onClick={onDemo}>
                  只体验示例
                </button>
              </>
            )}
            {trash && (
              <button
                className="text-button danger-text"
                disabled={!state.connected}
                onClick={() => {
                  if (
                    window.confirm(
                      "只清理已删除满30天、没有待同步修改或冲突的练习册。文件将移入Google Drive回收站，APP不再提供恢复。确定继续？",
                    )
                  )
                    void run(() => controller.purgeExpired());
                }}
              >
                清理已过期资料
              </button>
            )}
          </aside>
          <section className="book-editor white-card">
            {!book ? (
              <div className="library-empty">
                <Icon name="book" size={36} />
                <h2>
                  {state.selectedId
                    ? "正在读取练习册"
                    : "建立自己的第一本练习册"}
                </h2>
                <p>
                  {state.selectedId
                    ? "未缓存的正文需要连接Google后读取。"
                    : "写下问题和回答，APP会自动补上平假名。"}
                </p>
                <button
                  className="button button-primary"
                  onClick={() => void run(() => controller.createBook())}
                >
                  新建练习册
                </button>
              </div>
            ) : book.deletedAt ? (
              <div className="library-empty">
                <h2>{book.title} 已移入回收站</h2>
                <p>恢复后可以继续编辑与练习。</p>
                <button
                  className="button button-primary"
                  onClick={() =>
                    void run(() => controller.setDeleted(book.id, false))
                  }
                >
                  恢复练习册
                </button>
              </div>
            ) : (
              <>
                <div className="book-editor-title">
                  <label>
                    练习册名称
                    <input
                      aria-label="练习册名称"
                      value={book.title}
                      maxLength={100}
                      onChange={(e) => edit({ ...book, title: e.target.value })}
                    />
                  </label>
                  <button
                    className="button button-primary"
                    onClick={onPractice}
                  >
                    <Icon name="play" size={16} />
                    开始练习
                  </button>
                </div>
                <div className="scene-editor-heading">
                  <label>
                    当前场景
                    <select
                      aria-label="当前场景"
                      value={scene?.id ?? ""}
                      onChange={(e) => {
                        setSceneId(e.target.value);
                        setTurnPage(0);
                      }}
                    >
                      {book.scenes.map((s, i) => (
                        <option value={s.id} key={s.id}>
                          {i + 1}. {s.title || "未命名场景"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="button button-outline small"
                    disabled={book.scenes.length >= 1000}
                    onClick={() => {
                      const s = newScene();
                      edit({ ...book, scenes: [...book.scenes, s] });
                      setSceneId(s.id);
                      setTurnPage(0);
                    }}
                  >
                    ＋ 添加场景
                  </button>
                </div>
                {scene && (
                  <>
                    <div className="scene-fields">
                      <label>
                        场景名称
                        <input
                          aria-label="场景名称"
                          maxLength={100}
                          value={scene.title}
                          onChange={(e) => editScene({ title: e.target.value })}
                        />
                      </label>
                      <label>
                        标签（逗号分隔，选填）
                        <input
                          aria-label="场景标签"
                          value={scene.tags}
                          maxLength={300}
                          onChange={(e) => editScene({ tags: e.target.value })}
                        />
                      </label>
                    </div>
                    <p className="editor-help">
                      普通日语即可，不用填写汉字读音。一个可练习场景至少需要一句对方台词和一句自己的回答。
                    </p>
                    {scene.turns
                      .slice(page * 20, page * 20 + 20)
                      .map((turn, i) => {
                        const at = page * 20 + i;
                        return (
                          <TurnEditor
                            key={turn.id}
                            turn={turn}
                            number={at + 1}
                            first={at === 0}
                            last={at === scene.turns.length - 1}
                            onChange={(next) =>
                              editScene({
                                turns: scene.turns.map((t, j) =>
                                  j === at ? next : t,
                                ),
                              })
                            }
                            onMove={(direction) => {
                              const turns = [...scene.turns];
                              [turns[at], turns[at + direction]] = [
                                turns[at + direction],
                                turns[at],
                              ];
                              editScene({ turns });
                            }}
                            onRemove={() => {
                              if (
                                !turn.text ||
                                window.confirm(
                                  "删除这句台词？已同步的历史版本仍可用于恢复。",
                                )
                              )
                                editScene({
                                  turns: scene.turns.filter((_, j) => j !== at),
                                });
                            }}
                          />
                        );
                      })}
                    {pages > 1 && (
                      <div className="button-row editor-pages">
                        <button
                          className="button button-outline small"
                          disabled={page === 0}
                          onClick={() => setTurnPage(page - 1)}
                        >
                          上一页
                        </button>
                        <span>
                          第 {page + 1} / {pages} 页，每页20句
                        </span>
                        <button
                          className="button button-outline small"
                          disabled={page === pages - 1}
                          onClick={() => setTurnPage(page + 1)}
                        >
                          下一页
                        </button>
                      </div>
                    )}
                    <div className="button-row">
                      <button
                        className="button button-outline"
                        onClick={() => {
                          editScene({
                            turns: [...scene.turns, newTurn("partner")],
                          });
                          setTurnPage(Math.floor(scene.turns.length / 20));
                        }}
                      >
                        ＋ 添加对方台词
                      </button>
                      <button
                        className="button button-outline"
                        onClick={() => {
                          editScene({
                            turns: [...scene.turns, newTurn("user")],
                          });
                          setTurnPage(Math.floor(scene.turns.length / 20));
                        }}
                      >
                        ＋ 添加自己的回答
                      </button>
                      <button
                        className="text-button danger-text"
                        onClick={() => {
                          if (
                            window.confirm(
                              "删除当前整个场景？可以从已同步的历史版本恢复。",
                            )
                          ) {
                            edit({
                              ...book,
                              scenes: book.scenes.filter(
                                (s) => s.id !== scene.id,
                              ),
                            });
                            setSceneId("");
                          }
                        }}
                      >
                        删除场景
                      </button>
                    </div>
                  </>
                )}
                <div className="book-editor-tools">
                  <button
                    className="text-button"
                    onClick={() =>
                      void run(async () =>
                        downloadJSON(
                          await controller.exportBooks([book.id]),
                          "kotoba-loop-backup.json",
                        ),
                      )
                    }
                  >
                    导出当前练习册
                  </button>
                  <button
                    className="text-button"
                    disabled={!state.connected}
                    onClick={() =>
                      void run(async () =>
                        setHistory(await controller.history(book.id)),
                      )
                    }
                  >
                    查看历史版本
                  </button>
                  <button
                    className="text-button danger-text"
                    onClick={() => {
                      if (
                        window.confirm(
                          "将这本练习册移入回收站？30天内可以恢复，其他设备会在同步后看到删除状态。",
                        )
                      )
                        void run(() => controller.setDeleted(book.id, true));
                    }}
                  >
                    移入回收站
                  </button>
                </div>
                {history.length > 0 && (
                  <div className="history-list">
                    <h3>历史版本</h3>
                    <p className="editor-help">
                      恢复会建立新版本，当前内容不会直接被覆盖。
                    </p>
                    {history.map((m) => (
                      <div key={m.fileId}>
                        <span>{new Date(m.updatedAt).toLocaleString()}</span>
                        <button
                          className="text-button"
                          onClick={() => {
                            if (
                              window.confirm(
                                "使用这个历史版本建立新的当前版本？建议先导出尚未同步的修改。",
                              )
                            )
                              void run(() => controller.restore(m));
                          }}
                        >
                          恢复此版本
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
      {settings && (
        <details className="library-more white-card" open>
          <summary>备份与导入</summary>
          <div className="button-row">
            <button
              className="button button-outline small"
              disabled={working}
              onClick={() => file.current?.click()}
            >
              <Icon name="upload" size={16} />
              导入练习资料
            </button>
            <details className="settings-advanced">
              <summary>更多导入方式</summary>
              <button
                className="text-button"
                disabled={!state.connected || working}
                onClick={() => void run(onLegacyImport)}
              >
                从旧 Google Sheet 导入（可选）
              </button>
            </details>
            <button
              className="text-button"
              disabled={working || !summaries.length}
              onClick={() =>
                void run(async () =>
                  downloadJSON(
                    await controller.exportBooks(),
                    "kotoba-loop-all-backup.json",
                  ),
                )
              }
            >
              导出全部练习册
            </button>
          </div>
          <p className="editor-help">
            备份包含台词、读音校正和复习进度。支持本 APP 的备份文件和旧版
            Excel，导入前会先预览。
          </p>
          <details className="settings-advanced">
            <summary>资料如何保存？</summary>
            <p>
              编辑时会自动保存在这台设备上。连接 Google
              后，也会自动同步到你自己的云盘。
            </p>
            <p>
              离线时可以继续编辑，联网后再同步。清理浏览器资料前，请先确认同步完成，或导出一份备份。
            </p>
          </details>
          {state.account && (
            <details className="settings-advanced">
              <summary>退出与清理</summary>
              <div className="button-row">
                <button
                  className="text-button"
                  onClick={() => {
                    if (
                      state.records.some(dirty) &&
                      !window.confirm(
                        "还有未同步内容。退出后会保留在此账号的本机缓存，重新登录同一账号可继续同步。仍要退出？",
                      )
                    )
                      return;
                    void run(() => controller.disconnect(false));
                  }}
                >
                  退出账号，保留本机副本
                </button>
                <button
                  className="text-button danger-text"
                  onClick={() =>
                    void run(async () => {
                      if (state.records.some(dirty) || state.error) {
                        downloadJSON(
                          await controller.exportBooks(),
                          "kotoba-loop-before-clear.json",
                        );
                        if (
                          window.confirm(
                            "已开始下载备份。请确认文件已成功保存后，再点击确定清除此账号的本机副本。未同步内容只能从备份恢复；云端文件不会删除。",
                          )
                        )
                          await controller.disconnect(true, true);
                      } else if (
                        window.confirm(
                          "退出并清除此账号在这台设备上的缓存？云端文件不会删除。",
                        )
                      )
                        await controller.disconnect(true);
                    })
                  }
                >
                  退出并清除此机副本
                </button>
              </div>
            </details>
          )}
        </details>
      )}
      {settings && preview && (
        <section
          className="import-preview white-card"
          role="region"
          aria-label="导入预览"
        >
          <h2>导入预览</h2>
          <p>
            {preview.name} 包含 {preview.books.length} 本练习册、
            {preview.books.reduce((n, b) => n + b.scenes.length, 0)} 个场景。
          </p>
          <p>
            将保存到：{state.account?.email ?? "这台设备的未登录草稿"}
            。请选择另存或合并。
          </p>
          <ul>
            {preview.books.slice(0, 10).map((b) => (
              <li key={b.id}>
                {b.title || "未命名练习册"} · {b.scenes.length} 个场景
              </li>
            ))}
          </ul>
          <div className="button-row">
            <button
              className="button button-primary"
              disabled={working}
              onClick={() => void confirmImport(false)}
            >
              另存为新练习册
            </button>
            <button
              className="button button-outline"
              disabled={!book || Boolean(book.deletedAt) || working}
              onClick={() => void confirmImport(true)}
            >
              合并到当前练习册
            </button>
            <button className="text-button" onClick={() => setPreview(null)}>
              取消导入
            </button>
          </div>
        </section>
      )}
      <input
        ref={file}
        type="file"
        className="visually-hidden"
        accept=".json,.xlsx,application/json"
        aria-label="选择练习备份或Excel"
        onChange={(e) => void inspectFile(e.target.files?.[0])}
      />
      {settings && (
        <p className="bottom-note">
          {state.owner === GUEST
            ? "本机草稿尚未保存到云端。"
            : "资料在你自己的Google Drive中，其他账号不会自动读取。"}{" "}
          清理浏览器前，请确认云端同步完成或导出备份。
        </p>
      )}
    </>
  );
}
