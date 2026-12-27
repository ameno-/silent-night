// Headless render: Walzer song source -> WAV, using Walzer's own WASM engine and bundled samples
// from the vendored checkout (npm run setup). No browser.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const walzer = join(root, "vendor", "walzer");

export function renderWav(source, outPath, { tail = 4 } = {}) {
  if (!existsSync(join(walzer, "node_modules", ".bin", "tsx"))) throw new Error("vendor/walzer is missing: run `npm run setup`");
  const dir = mkdtempSync(join(tmpdir(), "silent-night-"));
  try {
    const song = join(dir, "song.music.js");
    writeFileSync(song, source);
    const r = spawnSync(join(walzer, "node_modules", ".bin", "tsx"), [join(root, "tools", "render-walzer.ts"), song, resolve(outPath), String(tail)], { cwd: walzer, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`render failed:\n${r.stderr || r.stdout}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
