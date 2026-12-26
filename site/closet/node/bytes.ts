/** Node's Buffer, as far as the closet uses it: bytes that can be read as text or as a number. */
export class Bytes extends Uint8Array<ArrayBuffer> {
  constructor(source: number | ArrayLike<number> | ArrayBuffer, offset?: number, length?: number) {
    super(source as ArrayBuffer, offset, length);
  }

  override toString(as: "hex" | "base64url" | "latin1" | "utf8" = "utf8", start = 0, end = this.length): string {
    const part = Uint8Array.prototype.subarray.call(this, start, end);
    if (as === "hex") return Array.from(part, (value) => value.toString(16).padStart(2, "0")).join("");
    if (as === "utf8") return new TextDecoder().decode(part);
    let text = "";
    for (const value of part) text += String.fromCharCode(value);
    return as === "latin1" ? text : btoa(text).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  }

  equals(other: Uint8Array): boolean {
    return other.length === this.length && this.every((value, index) => value === other[index]);
  }

  readUInt32BE(at = 0): number {
    return new DataView(this.buffer, this.byteOffset, this.byteLength).getUint32(at);
  }
}

export const Buffer = {
  /** With an offset it looks at the same memory, and does not copy it. */
  from: (source: ArrayBuffer | ArrayLike<number>, offset?: number, length?: number): Bytes => new Bytes(source, offset, length),
};
