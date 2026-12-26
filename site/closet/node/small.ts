/** node:path and node:zlib, "server-only", and the way to Clothsy: what is left of them in a page. */

const path = {
  join: (...parts: string[]) => parts.filter((part) => part !== "").join("/"),
  resolve: (...parts: string[]) => path.join(...parts),
  dirname: (file: string) => file.replace(/\/?[^/]*$/, ""),
  basename: (file: string) => file.replace(/^.*\//, ""),
};
export default path;

export function inflateSync(): never {
  throw new Error("Only a real try-on has a label to read.");
}

/** There is no key here and no way out. A page that everybody can open could keep no secret. */
export class ClothsyProvider {
  constructor() {
    throw new Error("This copy cannot reach Clothsy.");
  }
}
export const allowedResult = () => null;
