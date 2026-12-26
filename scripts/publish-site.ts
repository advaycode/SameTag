/**
 * Puts site/out where GitHub Pages serves it from, the branch gh-pages:
 *
 *   npm run site:build
 *   npm run site:publish
 *
 * Everybody can see what is there. Nothing in this folder changes, and the
 * branch keeps every earlier copy. What stands behind "--" goes into the
 * message of that commit.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "site", "out");
const BRANCH = "gh-pages";

if (!existsSync(path.join(OUT, ".nojekyll"))) {
  console.error("There is no finished copy in site/out. Run `npm run site:build` first.");
  process.exit(1);
}

/** Things that belong to this computer or to the server, and that nobody should find online. */
function secrets(): string[] {
  const env = [".env.local", ".env"].map((file) => path.join(ROOT, file)).filter((file) => existsSync(file));
  const values = env.flatMap((file) => readFileSync(file, "utf8").split(/\r?\n/).flatMap((line) => /^\s*(?:export\s+)?[A-Z_]*(?:KEY|CODE|SECRET)[A-Z_]*\s*=\s*["']?([^"'\s#]{6,})/.exec(line)?.[1] ?? []));
  const home = homedir();
  return [...values, home, home.replaceAll("\\", "/"), home.replaceAll("\\", "\\\\")];
}
const never = secrets();
for (const file of readdirSync(OUT, { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const text = readFileSync(path.join(file.parentPath, file.name), "latin1");
  if (never.some((one) => text.includes(one))) {
    console.error(`${path.relative(ROOT, path.join(file.parentPath, file.name))} holds a secret of .env.local or a folder of this computer. Nothing was put online.`);
    process.exit(1);
  }
}

const shelf = mkdtempSync(path.join(tmpdir(), "sametag-"));
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: OUT, encoding: "utf8", env: { ...process.env, GIT_DIR: path.join(ROOT, ".git"), GIT_WORK_TREE: OUT, GIT_INDEX_FILE: path.join(shelf, "index") } }).trim();

try {
  // An index of its own, so whatever is being worked on here is left alone.
  git("add", "--all", "--force", ".");
  const tree = git("write-tree");
  const before = git("ls-remote", "origin", `refs/heads/${BRANCH}`).split(/\s/)[0];
  if (before) git("fetch", "--quiet", "origin", BRANCH);
  if (before && git("rev-parse", `${before}^{tree}`) === tree) {
    console.log("Nothing has changed since the last time.");
  } else {
    const source = git("rev-parse", "--short", "HEAD");
    const more = process.argv.slice(2).flatMap((line) => ["-m", line]);
    const commit = git("commit-tree", tree, ...(before ? ["-p", before] : []), "-m", `Put up the copy made from ${source}`, ...more);
    git("push", "origin", `${commit}:refs/heads/${BRANCH}`);
    console.log(`${git("ls-tree", "-r", "--name-only", commit).split("\n").length} files are on ${BRANCH}. GitHub needs about a minute to serve them.`);
  }
} finally {
  rmSync(shelf, { recursive: true, force: true });
}
