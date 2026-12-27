// Headless render of a Walzer song to WAV. Run under tsx from the vendored Walzer checkout
// (see tools/render.mjs): it reuses Walzer's own WASM engine and bundled samples.
// usage: tsx render-walzer.ts <song.music.js> <out.wav> [tailSeconds]
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// cwd is the Walzer checkout; load its modules by absolute path.
const W = (p: string) => import(pathToFileURL(`${process.cwd()}/${p}`).href);
const { compileSong, missingText, nodePrepared } = await W("scripts/program.ts");
const { renderWasmScore } = await W("src/backends/wasm-runtime.ts");
const { wavBytes } = await W("src/backends/assets.ts");
const { exportTail } = await W("src/backends/timing.ts");

const [file, out, tailArg] = process.argv.slice(2);
const compiled = await compileSong(await readFile(file, "utf8"), { fetch: false });
for (const w of compiled.warnings) console.warn(`warning: ${w}`);
const prepared = await nodePrepared(compiled, { fetch: false });
const missing = missingText(prepared, compiled, false);
if (missing.length) {
  console.error(`error: missing sounds\n${missing.join("\n")}`);
  process.exit(1);
}
const tail = tailArg ? Number(tailArg) : exportTail(prepared.score);
const module = await WebAssembly.compile(await readFile("public/engine/music-engine.wasm"));
const channels = await renderWasmScore(new TextEncoder().encode(JSON.stringify(prepared.score)), module, {
  samples: prepared.samples,
  intensity: 1,
  loops: 1,
  tail,
});
await writeFile(out, Buffer.from(wavBytes(channels, 48000)));
console.log(out);
