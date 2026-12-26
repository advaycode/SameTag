/** What Node has everywhere without being asked. esbuild puts these where the closet uses them. */

export { Buffer } from "./bytes";

export const process = { cwd: () => "", env: { NODE_ENV: "production" } as Record<string, string | undefined>, pid: 0 };

/** On a server a timer can say that nobody has to wait for it. A page that is closed is closed. */
const light = (id: unknown) => Object.assign(Object(id) as object, { unref: () => undefined });

export const setTimeout = (work: () => void, ms?: number) => light(globalThis.setTimeout(work, ms));
export const setInterval = (work: () => void, ms?: number) => light(globalThis.setInterval(work, ms));
