/** A browser has no folders. What a closet keeps on a disk, this one keeps on a shelf: see ../shelf.ts. */

const none = (): never => {
  throw new Error("There is no folder in a browser.");
};

export const existsSync = none;
export const mkdirSync = none;
export const readFileSync = none;
export const readdirSync = none;
export const renameSync = none;
export const rmSync = none;
export const writeFileSync = none;

/** A file of the app itself, such as a picture of a coat. It lies next to this script. */
export async function readFile(path: string): Promise<Uint8Array> {
  const answer = await fetch(new URL(path.replace(/^public\//, ""), import.meta.url));
  if (!answer.ok) throw new Error(`No file (${answer.status}).`);
  return new Uint8Array(await answer.arrayBuffer());
}
