import { gunzipSync } from "fflate";

/** Some hosts set Content-Encoding: gzip, so fetch has already decompressed it. */
export function decodeDictionary(bytes: Uint8Array): ArrayBuffer {
  const data =
    bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  return data.slice().buffer as ArrayBuffer;
}
