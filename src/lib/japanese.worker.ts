/// <reference lib="webworker" />
import kuromoji, { type IpadicFeatures, type Tokenizer } from "@sglkc/kuromoji";
import BrowserDictionaryLoader from "@sglkc/kuromoji/src/loader/BrowserDictionaryLoader.js";
import { analyzeJapanese } from "./japanese-engine";
import { decodeDictionary } from "./dictionary";

// The pinned library's loader always gunzips and misses asynchronous decode errors.
// Support both ordinary .gz files and hosts that transparently decompress them.
BrowserDictionaryLoader.prototype.loadArrayBuffer = (url, callback) => {
  fetch(url)
    .then(async (response) => {
      if (!response.ok) throw new Error(`Dictionary HTTP ${response.status}`);
      return decodeDictionary(new Uint8Array(await response.arrayBuffer()));
    })
    .then(
      (buffer) => callback(null, buffer),
      (error: Error) => callback(error, null),
    );
};

let ready: Promise<Tokenizer<IpadicFeatures>> | undefined;
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (
  event: MessageEvent<{
    id: number;
    sources: string[];
    dictionaryPath: string;
  }>,
) => {
  const { id, sources, dictionaryPath } = event.data;
  try {
    ready ??= new Promise((resolve, reject) => {
      kuromoji
        .builder({ dicPath: dictionaryPath })
        .build((error, tokenizer) => {
          if (error) reject(error);
          else resolve(tokenizer);
        });
    });
    const tokenizer = await ready;
    const results = sources.map((source) => analyzeJapanese(source, tokenizer));
    scope.postMessage({ id, results });
  } catch {
    ready = undefined;
    scope.postMessage({
      id,
      error: "自动注音词典未能加载，请检查网络后重试。",
    });
  }
};
