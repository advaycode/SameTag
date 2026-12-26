/**
 * The closet cuts coats out with sharp. This does the same steps with the
 * browser's own decoder and canvas, in the order sharp does them: turned
 * upright, on a background, to size, softened, then steeper.
 */
import { Bytes } from "./bytes";

type Canvas = OffscreenCanvas | HTMLCanvasElement;
type Brush = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

interface Size {
  width: number;
  height: number;
}

interface Pixels extends Size {
  channels: number;
  data: Uint8Array | Uint8ClampedArray;
}

interface Resize extends Size {
  fit?: "inside" | "fill";
  withoutEnlargement?: boolean;
}

interface Options {
  raw?: Size & { channels: number };
  limitInputPixels?: number;
}

function canvasOf({ width, height }: Size): { canvas: Canvas; brush: Brush } {
  const canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width, height }) : new OffscreenCanvas(width, height);
  const brush = canvas.getContext("2d", { willReadFrequently: true }) as Brush | null;
  if (!brush) throw new Error("No canvas.");
  brush.imageSmoothingEnabled = true;
  brush.imageSmoothingQuality = "high";
  return { canvas, brush };
}

function encode(canvas: Canvas, type: string, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Not encoded."))), type, quality));
}

function formatOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "png";
  return bytes[8] === 0x57 && bytes[9] === 0x45 ? "webp" : "unknown";
}

/** Upright already: the browser turns a photo the way its camera was held. The same photo is asked for a few times in a row. */
const decoded = new WeakMap<Uint8Array, Promise<ImageBitmap>>();
function decode(bytes: Uint8Array): Promise<ImageBitmap> {
  let picture = decoded.get(bytes);
  if (!picture) {
    picture = createImageBitmap(new Blob([bytes as BlobPart]));
    decoded.set(bytes, picture);
  }
  return picture;
}

function sizeFor(from: Size, to: Resize | null): Size {
  if (!to) return { width: from.width, height: from.height };
  if (to.fit !== "inside") return { width: to.width, height: to.height };
  const scale = Math.min(to.width / from.width, to.height / from.height, to.withoutEnlargement ? 1 : Infinity);
  return { width: Math.max(1, Math.round(from.width * scale)), height: Math.max(1, Math.round(from.height * scale)) };
}

/** Half and half again, because in one big step a browser leaves most of a photo out. */
function shrink(picture: ImageBitmap, to: Size): CanvasImageSource {
  let from: CanvasImageSource = picture;
  let { width, height }: Size = picture;
  while (width > to.width * 2 && height > to.height * 2) {
    const half = { width: Math.ceil(width / 2), height: Math.ceil(height / 2) };
    const { canvas, brush } = canvasOf(half);
    brush.drawImage(from, 0, 0, width, height, 0, 0, half.width, half.height);
    from = canvas;
    ({ width, height } = half);
  }
  return from;
}

/** A Gauss filter, first along the rows and then along the columns. */
function soften({ width, height, channels, data }: Pixels, sigma: number): Uint8ClampedArray {
  const reach = Math.ceil(sigma * 3);
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma ** 2)));
  const sum = weights.reduce((all, one) => all + one, 0);
  const along = (from: ArrayLike<number>, to: Float32Array | Uint8ClampedArray, step: number, length: number, start: (line: number) => number, lines: number) => {
    for (let line = 0; line < lines; line += 1) {
      const first = start(line);
      for (let at = 0; at < length; at += 1) {
        let value = 0;
        for (let i = -reach; i <= reach; i += 1) value += from[first + Math.min(length - 1, Math.max(0, at + i)) * step]! * weights[i + reach]!;
        to[first + at * step] = value / sum;
      }
    }
  };
  const rows = new Float32Array(data.length);
  const out = new Uint8ClampedArray(data.length);
  along(data, rows, channels, width, (line) => Math.floor(line / channels) * width * channels + (line % channels), height * channels);
  along(rows, out, width * channels, height, (line) => line, width * channels);
  return out;
}

class Pipeline {
  readonly #input: Uint8Array;
  readonly #options: Options;
  #resize: Resize | null = null;
  #background: string | null = null;
  #opaque = false;
  #sigma = 0;
  #slope: [number, number] | null = null;
  #as: { type: "image/jpeg" | "image/png" | "image/webp"; quality: number } | null = null;

  constructor(input: Uint8Array, options: Options) {
    this.#input = input;
    this.#options = options;
  }

  readonly rotate = () => this;
  readonly toColourspace = () => this;
  readonly raw = () => this;
  readonly removeAlpha = () => ((this.#opaque = true), this);
  readonly flatten = ({ background }: { background: string }) => ((this.#background = background), (this.#opaque = true), this);
  readonly blur = (sigma: number) => ((this.#sigma = sigma), this);
  readonly linear = (by: number, plus: number) => ((this.#slope = [by, plus]), this);
  readonly resize = (to: Resize | number, height = 0, how: Partial<Resize> = {}) => ((this.#resize = typeof to === "number" ? { ...how, width: to, height } : to), this);
  readonly jpeg = ({ quality }: { quality: number }) => ((this.#as = { type: "image/jpeg", quality: quality / 100 }), this);
  readonly webp = ({ quality }: { quality: number }) => ((this.#as = { type: "image/webp", quality: quality / 100 }), this);
  readonly png = () => ((this.#as = { type: "image/png", quality: 1 }), this);

  async metadata(): Promise<Size & { format: string; orientation: number }> {
    const { width, height } = await this.#picture();
    return { format: formatOf(this.#input), width, height, orientation: 1 };
  }

  async #picture(): Promise<ImageBitmap> {
    const picture = await decode(this.#input);
    if (picture.width * picture.height > (this.#options.limitInputPixels ?? Infinity)) throw new Error("Too many pixels.");
    return picture;
  }

  /** On a canvas, for everything that has colours. */
  async #drawn(): Promise<{ canvas: Canvas; brush: Brush } & Size> {
    const { raw } = this.#options;
    let from: CanvasImageSource;
    let size: Size;
    if (raw) {
      size = raw;
      const { canvas, brush } = canvasOf(raw);
      brush.putImageData(new ImageData(new Uint8ClampedArray(this.#input), raw.width, raw.height), 0, 0);
      from = canvas;
    } else {
      const picture = await this.#picture();
      size = sizeFor(picture, this.#resize);
      from = shrink(picture, size);
    }
    const { canvas, brush } = canvasOf(size);
    if (this.#background) {
      brush.fillStyle = this.#background;
      brush.fillRect(0, 0, size.width, size.height);
    }
    brush.drawImage(from, 0, 0, size.width, size.height);
    return { canvas, brush, width: size.width, height: size.height };
  }

  /** One value for each point: how much of a coat is there. */
  #mask({ width, height }: Size): Pixels {
    const to = sizeFor({ width, height }, this.#resize);
    if (to.width === width && to.height === height) return { width, height, channels: 1, data: this.#input };
    const data = new Uint8ClampedArray(to.width * to.height);
    const at = (x: number, y: number) => this.#input[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]!;
    for (let y = 0, i = 0; y < to.height; y += 1) {
      const v = ((y + 0.5) * height) / to.height - 0.5;
      const top = Math.floor(v);
      for (let x = 0; x < to.width; x += 1, i += 1) {
        const u = ((x + 0.5) * width) / to.width - 0.5;
        const left = Math.floor(u);
        const upper = at(left, top) * (1 - u + left) + at(left + 1, top) * (u - left);
        const lower = at(left, top + 1) * (1 - u + left) + at(left + 1, top + 1) * (u - left);
        data[i] = upper * (1 - v + top) + lower * (v - top);
      }
    }
    return { ...to, channels: 1, data };
  }

  async #pixels(): Promise<Pixels> {
    const { raw } = this.#options;
    let pixels: Pixels;
    if (raw?.channels === 1) pixels = this.#mask(raw);
    else {
      const { brush, width, height } = await this.#drawn();
      const { data } = brush.getImageData(0, 0, width, height);
      pixels = { width, height, channels: 4, data };
      if (this.#opaque) {
        const three = new Uint8ClampedArray(width * height * 3);
        for (let i = 0, to = 0; i < data.length; i += 4) for (let c = 0; c < 3; c += 1, to += 1) three[to] = data[i + c]!;
        pixels = { width, height, channels: 3, data: three };
      }
    }
    if (this.#sigma > 0) pixels.data = soften(pixels, this.#sigma);
    if (this.#slope) {
      const [by, plus] = this.#slope;
      pixels.data = Uint8ClampedArray.from(pixels.data, (value) => value * by + plus);
    }
    return pixels;
  }

  toBuffer(options: { resolveWithObject: true }): Promise<{ data: Bytes; info: Size & { channels: number } }>;
  toBuffer(): Promise<Bytes>;
  async toBuffer(options?: { resolveWithObject: true }): Promise<Bytes | { data: Bytes; info: Size & { channels: number } }> {
    let data: Bytes;
    let info: Size & { channels: number };
    if (this.#as) {
      const { canvas, width, height } = await this.#drawn();
      data = new Bytes(await (await encode(canvas, this.#as.type, this.#as.quality)).arrayBuffer());
      info = { width, height, channels: 4 };
    } else {
      const { width, height, channels, data: values } = await this.#pixels();
      data = new Bytes(values);
      info = { width, height, channels };
    }
    return options ? { data, info } : data;
  }
}

export default function sharp(input: Uint8Array, options: Options = {}): Pipeline {
  return new Pipeline(input, options);
}
