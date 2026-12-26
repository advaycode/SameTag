import "server-only";

import { inflateSync } from "node:zlib";

/**
 * Clothsy marks every picture it makes, inside the file: an XMP block with
 * the IPTC Digital Source Type "compositeWithTrainedAlgorithmicMedia". This
 * app keeps the file byte for byte, and refuses to keep one that arrives
 * without the mark, so nothing AI-made can end up on the rail unlabelled.
 */
const MARK = "compositeWithTrainedAlgorithmicMedia";

function ascii(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
}

/** PNG may carry XMP compressed, inside an iTXt chunk. */
function pngText(bytes: Uint8Array): string {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let out = "";
  let at = 8;
  while (at + 12 <= view.length) {
    const size = view.readUInt32BE(at);
    const kind = view.toString("latin1", at + 4, at + 8);
    const end = at + 8 + size;
    if (end + 4 > view.length) break;
    if (kind === "iTXt") {
      const body = view.subarray(at + 8, end);
      const keywordEnd = body.indexOf(0);
      if (keywordEnd > 0 && body[keywordEnd + 1] === 1) {
        // keyword \0 flag method language \0 translated \0 text
        const languageEnd = body.indexOf(0, keywordEnd + 3);
        const translatedEnd = languageEnd === -1 ? -1 : body.indexOf(0, languageEnd + 1);
        if (translatedEnd !== -1) {
          try {
            out += inflateSync(body.subarray(translatedEnd + 1), { maxOutputLength: 1_000_000 }).toString("latin1");
          } catch {
            /* damaged chunk: it simply carries no mark */
          }
        }
      }
    }
    if (kind === "zTXt") {
      // keyword \0 method text
      const body = view.subarray(at + 8, end);
      const keywordEnd = body.indexOf(0);
      try {
        if (keywordEnd > 0) out += inflateSync(body.subarray(keywordEnd + 2), { maxOutputLength: 1_000_000 }).toString("latin1");
      } catch {
        /* damaged chunk: it simply carries no mark */
      }
    }
    if (kind === "IEND") break;
    at = end + 4;
  }
  return out;
}

export function hasAiLabel(bytes: Uint8Array): boolean {
  if (ascii(bytes).includes(MARK)) return true;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  return png && pngText(bytes).includes(MARK);
}
