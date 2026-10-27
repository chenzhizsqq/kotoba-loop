declare module "@sglkc/kuromoji/src/loader/BrowserDictionaryLoader.js" {
  export default class BrowserDictionaryLoader {
    loadArrayBuffer(
      url: string,
      callback: (error: Error | null, buffer: ArrayBuffer | null) => void,
    ): void;
  }
}
