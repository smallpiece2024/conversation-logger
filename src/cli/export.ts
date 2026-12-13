/**
 * 文字起こし結果を派生形式に変える。
 *
 * 使い方:
 *   npm run export -- --format txt|vtt <文字起こし結果のディレクトリ> [--out <ファイル>]
 *
 * 文字起こし結果のディレクトリは書き換えない。--out を省けば標準出力に書く。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { loadTranscript } from "../evaluate/compare.ts";
import { toTxt, toWebVtt } from "../export/formats.ts";

const formats = { txt: toTxt, vtt: toWebVtt } as const;

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    format: { type: "string" },
    out: { type: "string" },
  },
});

const format = values.format;
if (format === undefined || !(format in formats)) fail(`--format は ${Object.keys(formats).join(" か ")}`);
const dir = positionals[0] ?? fail("文字起こし結果のディレクトリを指定する");

let output: string;
try {
  output = formats[format as keyof typeof formats](loadTranscript(dir).segments);
} catch (e) {
  fail((e as Error).message);
}
if (values.out === undefined) {
  process.stdout.write(output);
} else {
  mkdirSync(dirname(values.out), { recursive: true });
  writeFileSync(values.out, output, "utf8");
  console.log(`書き出した: ${values.out}`);
}
