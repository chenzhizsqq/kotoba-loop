import type { PracticeBook } from "../types";
import { parseRuby } from "./ruby";
import { analyzeJapanese, type ReadingResult } from "./japanese-engine";

let worker: Worker | null = null;
let requestId = 0;
const cache = new Map<string, ReadingResult>();
const pending = new Map<
  number,
  {
    resolve: (results: ReadingResult[]) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function resetWorker(message: string) {
  worker?.terminate();
  worker = null;
  for (const task of pending.values()) {
    clearTimeout(task.timer);
    task.reject(new Error(message));
  }
  pending.clear();
}

function convertBatch(sources: string[]): Promise<ReadingResult[]> {
  return new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL("./japanese.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (
        event: MessageEvent<{
          id: number;
          results?: ReadingResult[];
          error?: string;
        }>,
      ) => {
        const task = pending.get(event.data.id);
        if (!task) return;
        clearTimeout(task.timer);
        pending.delete(event.data.id);
        if (event.data.error || !event.data.results)
          task.reject(new Error(event.data.error ?? "自动注音失败，请重试。"));
        else task.resolve(event.data.results);
      };
      worker.onerror = () => resetWorker("自动注音服务未能启动，请重试。");
    }
    const id = ++requestId;
    const timer = setTimeout(
      () => resetWorker("自动注音准备超时，请检查网络后重试。"),
      90000,
    );
    pending.set(id, { resolve, reject, timer });
    worker.postMessage({
      id,
      sources,
      dictionaryPath: `${import.meta.env.BASE_URL}japanese-dict/`,
    });
  });
}

export async function readJapaneseMany(
  sources: string[],
): Promise<ReadingResult[]> {
  const unique = [...new Set(sources)];
  const results = new Map<string, ReadingResult>();
  const missing: string[] = [];
  for (const source of unique) {
    const cached = cache.get(source);
    if (cached) results.set(source, cached);
    else if (!parseRuby(source).missingReading)
      results.set(source, analyzeJapanese(source));
    else missing.push(source);
  }
  if (missing.length) {
    const converted = await convertBatch(missing);
    missing.forEach((source, i) => results.set(source, converted[i]));
  }
  for (const [source, result] of results) {
    cache.set(source, result);
    if (cache.size > 300) cache.delete(cache.keys().next().value!);
  }
  return sources.map((source) => results.get(source)!);
}

export async function annotateBook(book: PracticeBook): Promise<PracticeBook> {
  const turns = book.dialogues.flatMap((dialogue) => dialogue.turns);
  const results = await readJapaneseMany(turns.map((turn) => turn.annotated));
  const warnings = [...book.warnings];
  let index = 0;
  return {
    ...book,
    warnings,
    dialogues: book.dialogues.map((dialogue) => ({
      ...dialogue,
      turns: dialogue.turns.map((turn) => {
        const result = results[index++];
        if (result.unresolved.length)
          warnings.push(
            `${dialogue.title} 第${turn.order}句：未确定读音「${result.unresolved.join("、")}」，暂时保留原文；可以选填读音校正。`,
          );
        return { ...turn, tokens: result.tokens, spoken: result.hiragana };
      }),
    })),
  };
}
