/**
 * Makes the copy that needs no server, for GitHub Pages or any other place
 * that only serves files:
 *
 *   npm run site:build          -> site/out
 *
 * It is the practice closet with the same pages and the same server code. The
 * code that runs on the server is packed into one script, with stand-ins for
 * what only Node has, and answers in the page itself. There is no key in it,
 * no way to Clothsy, and nothing that anybody does there is sent anywhere.
 *
 * SAMETAG_SITE_URL is the address it will have. Set it for a copy of your own.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { build, type Plugin } from "esbuild";

const ROOT = path.resolve(__dirname, "..");
const SITE = path.join(ROOT, "site");
const PUBLIC = path.join(SITE, "public");
const OUT = path.join(SITE, "out");
const at = new URL(process.env.SAMETAG_SITE_URL || "https://advaycode.github.io/SameTag");
const base = at.pathname.replace(/\/+$/, "");

const node = (file: string) => path.join(SITE, "closet", "node", `${file}.ts`);
const STAND_INS: Record<string, string> = {
  "server-only": node("small"),
  sharp: node("sharp"),
  "node:crypto": node("crypto"),
  "node:fs": node("fs"),
  "node:fs/promises": node("fs"),
  "node:path": node("small"),
  "node:zlib": node("small"),
};

const standIns: Plugin = {
  name: "stand-ins",
  setup({ onResolve }) {
    onResolve({ filter: /^(server-only|sharp|node:.+)$/ }, ({ path: name, importer }) => {
      const file = STAND_INS[name];
      return file ? { path: file } : { errors: [{ text: `${importer} wants ${name}, and there is no stand-in for it in site/closet/node.` }] };
    });
    // The only file that knows how to reach Clothsy stays out.
    onResolve({ filter: /(^|\/)providers\/clothsy$|^\.\/clothsy$/ }, () => ({ path: node("small") }));
  },
};

/** The licences of everybody whose code or letters are in the copy. */
function licences(): string {
  const parts = ["next", "react", "react-dom", "scheduler", "zod", "qrcode", "dijkstrajs", "@swc/helpers", "@fontsource-variable/archivo"].map((name) => {
    const folder = path.join(ROOT, "node_modules", name);
    const file = readdirSync(folder).find((one) => /^licen[cs]e(\.(md|txt))?$/i.test(one));
    const { version, license } = JSON.parse(readFileSync(path.join(folder, "package.json"), "utf8")) as { version: string; license: string };
    if (!file) throw new Error(`${name} comes without a licence file.`);
    return `${name} ${version} (${license})\n\n${readFileSync(path.join(folder, file), "utf8").trim()}`;
  });
  return [`SameTag (MIT)\n\n${readFileSync(path.join(ROOT, "LICENSE"), "utf8").trim()}`, ...parts].join(`\n\n${"-".repeat(72)}\n\n`) + "\n";
}

/**
 * What a page fetches ahead of a click is called __next.practice.counter.__PAGE__.txt.
 * On Windows Next.js 16.5 writes it into folders, one for each dot, where the
 * page does not find it.
 */
function dots(folder: string): void {
  for (const { name, parentPath } of readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isDirectory() && one.name.startsWith("__next."))) {
    const from = path.join(parentPath, name);
    for (const file of readdirSync(from, { recursive: true, withFileTypes: true })) {
      if (file.isFile()) renameSync(path.join(file.parentPath, file.name), path.join(parentPath, [name, ...path.relative(from, path.join(file.parentPath, file.name)).split(path.sep)].join(".")));
    }
    rmSync(from, { recursive: true });
  }
}

async function main() {
  for (const folder of [PUBLIC, OUT]) rmSync(folder, { recursive: true, force: true });
  mkdirSync(PUBLIC, { recursive: true });

  const { outputFiles } = await build({
    absWorkingDir: ROOT,
    entryPoints: [path.join(SITE, "closet", "index.ts")],
    tsconfig: path.join(ROOT, "tsconfig.json"),
    inject: [node("globals")],
    plugins: [standIns],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    charset: "utf8",
    write: false,
  });
  const code = outputFiles[0]!.contents;
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 12);
  writeFileSync(path.join(PUBLIC, `closet-${hash}.js`), code);
  console.log(`closet-${hash}.js: ${Math.round(code.length / 1024)} kB`);

  cpSync(path.join(ROOT, "public", "closet"), path.join(PUBLIC, "closet"), { recursive: true });
  cpSync(path.join(ROOT, "src", "app", "icon.svg"), path.join(PUBLIC, "icon.svg"));
  const card = path.join(ROOT, "docs", "screens", "card.jpg");
  if (existsSync(card)) cpSync(card, path.join(PUBLIC, "card.jpg"));
  else console.warn("docs/screens/card.jpg is missing, so a link to the copy has no picture.");
  writeFileSync(path.join(PUBLIC, "licences.txt"), licences());

  const { status } = spawnSync(process.execPath, [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "build", "site"], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_SAMETAG_BASE: base, NEXT_PUBLIC_SAMETAG_CLOSET: hash, SAMETAG_SITE: at.origin },
  });
  if (status !== 0) process.exit(status ?? 1);
  dots(OUT);
  // Without this file GitHub leaves out every folder that begins with a "_", and that is where the scripts are.
  writeFileSync(path.join(OUT, ".nojekyll"), "");
  console.log(`site/out is ready for ${at.href}`);
}

void main();
