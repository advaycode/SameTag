/** Small helpers for WebGL2. Everything the film draws itself goes through here. */

export type GL = WebGL2RenderingContext;
type Value = number | readonly number[] | WebGLTexture;

export interface Program {
  set(values: Record<string, Value>): Program;
}

export function program(gl: GL, vertex: string, fragment: string): Program {
  const p = gl.createProgram()!;
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`${gl.getShaderInfoLog(shader)}\n${source.split("\n").map((line, i) => `${i + 1} ${line}`).join("\n")}`);
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
  const at = new Map<string, { loc: WebGLUniformLocation; type: number }>();
  let units = 0;
  const unit = new Map<string, number>();
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i += 1) {
    const { name, type } = gl.getActiveUniform(p, i)!;
    at.set(name.replace("[0]", ""), { loc: gl.getUniformLocation(p, name)!, type });
    if (type === gl.SAMPLER_2D) unit.set(name, units++);
  }
  const it: Program = {
    set(values) {
      gl.useProgram(p);
      for (const [name, value] of Object.entries(values)) {
        const u = at.get(name);
        if (!u) continue;
        if (value instanceof WebGLTexture) {
          const n = unit.get(name)!;
          gl.activeTexture(gl.TEXTURE0 + n);
          gl.bindTexture(gl.TEXTURE_2D, value);
          gl.uniform1i(u.loc, n);
        } else if (typeof value === "number") {
          if (u.type === gl.INT || u.type === gl.BOOL) gl.uniform1i(u.loc, value);
          else gl.uniform1f(u.loc, value);
        } else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, value as number[]);
        else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, value as number[]);
        else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, value as number[]);
        else if (u.type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(u.loc, false, value as number[]);
        else throw new Error(`uniform ${name}`);
      }
      return it;
    },
  };
  return it;
}

export async function picture(src: string): Promise<ImageBitmap> {
  const answer = await fetch(src);
  if (!answer.ok) throw new Error(`${answer.status} ${src}`);
  return createImageBitmap(await answer.blob(), { premultiplyAlpha: "premultiply" });
}

export function texture(gl: GL, image: TexImageSource, { repeat = false }: { repeat?: boolean } = {}): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return t;
}

/** One number per cell, with everything in between. */
export function field(gl: GL, values: Float32Array, cols: number, rows: number): WebGLTexture {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, cols, rows, 0, gl.RED, gl.FLOAT, values);
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
  return t;
}

export interface Board {
  texture: WebGLTexture;
  frame: WebGLFramebuffer;
  W: number;
  H: number;
}

export function board(gl: GL, W: number, H: number): Board {
  const t = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, W, H, 0, gl.RGBA, gl.HALF_FLOAT, null);
  for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
  const frame = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("board");
  return { texture: t, frame, W, H };
}

export function onto(gl: GL, to: Board | null, W: number, H: number): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.frame : null);
  gl.viewport(0, 0, W, H);
}

export class Sheet {
  readonly #vao: WebGLVertexArrayObject;
  readonly #buffer: WebGLBuffer;
  constructor(readonly gl: GL) {
    this.#vao = gl.createVertexArray()!;
    this.#buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  }
  /** x, y, z, u, v per corner. */
  draw(corners: readonly number[], strip = true): void {
    const { gl } = this;
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.DYNAMIC_DRAW);
    gl.drawArrays(strip ? gl.TRIANGLE_STRIP : gl.TRIANGLES, 0, corners.length / 5);
  }
  /** The whole board. */
  all(): void {
    this.draw([-1, -1, 0, 0, 0, 1, -1, 0, 1, 0, -1, 1, 0, 0, 1, 1, 1, 0, 1, 1]);
  }
}

export const WHOLE = `#version 300 es
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUv; out vec2 vUv;
void main() { vUv = aUv; gl_Position = vec4(aPos.xy, 0., 1.); }`;

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Slow away, slow in, and never quite the same speed twice. */
export const ease = (t: number) => {
  const u = clamp(t);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
export const out = (t: number, n = 3) => 1 - (1 - clamp(t)) ** n;
export const RAD = Math.PI / 180;
/** Always the same "random" number for the same n. */
export const chance = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
