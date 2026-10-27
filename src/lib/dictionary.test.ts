import { expect, it } from "vitest";
import { gzipSync } from "fflate";
import { decodeDictionary } from "./dictionary";

it("loads the same dictionary bytes with or without HTTP gzip decompression", () => {
  const data = new Uint8Array([3, 0, 1, 0, 255, 1]);
  expect(new Uint8Array(decodeDictionary(gzipSync(data)))).toEqual(data);
  expect(new Uint8Array(decodeDictionary(data))).toEqual(data);
});
it("propagates corrupt gzip errors instead of leaving a loading promise pending", () => {
  expect(() => decodeDictionary(new Uint8Array([0x1f, 0x8b, 0]))).toThrow();
});
