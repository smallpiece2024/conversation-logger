/**
 * 同じ録音の文字起こし結果を比べ、Markdown の報告を書く。
 *
 * 使い方:
 *   npm run compare -- <文字起こし結果のディレクトリ> <文字起こし結果のディレクトリ> [...]
 *     [--reference <正解のテキストファイル>] [--bucket-sec 30] [--out report.md]
 *
 * --reference を渡すと、各結果の CER を出す。渡さなければ、結果どうしの食い違いの割合を出す。
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import {
  bucketByTime,
  characterErrorRate,
  fullText,
  loadTranscript,
  summarize,
  type LoadedTranscript,
} from "../evaluate/compare.ts";
import { formatTimestamp } from "../export/formats.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    reference: { type: "string" },
    "bucket-sec": { type: "string", default: "30" },
    out: { type: "string" },
  },
});

if (positionals.length < 1) fail("比べる文字起こし結果のディレクトリを指定する");
const bucketSec = Number(values["bucket-sec"]);
if (!Number.isFinite(bucketSec) || bucketSec <= 0) fail("--bucket-sec は正の数にする");

let transcripts: LoadedTranscript[];
try {
  transcripts = positionals.map(loadTranscript);
} catch (e) {
  fail((e as Error).message);
}
const recordingIds = new Set(transcripts.map((t) => t.metadata.recordingId));
if (recordingIds.size > 1) fail(`別の録音の結果が混ざっている: ${[...recordingIds].join(", ")}`);

const label = (t: LoadedTranscript) => `${t.metadata.transcription.provider}（${t.metadata.transcriptId}）`;
const percent = (v: number | null) => (v === null ? "-" : `${(v * 100).toFixed(1)}%`);
const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", "<br>");

const lines: string[] = [];
lines.push(`# 文字起こし結果の比較: ${[...recordingIds][0]}`, "");

lines.push("## 概要", "");
lines.push("| 結果 | モデル | セグメント | 話者 | 文字数 | 最後の発言の終わり | トークンの時刻 | 処理時間 |");
lines.push("|---|---|---|---|---|---|---|---|");
for (const t of transcripts) {
  const s = summarize(t);
  lines.push(
    `| ${label(t)} | ${s.model} | ${s.segments} | ${s.speakers} | ${s.chars} | ${formatTimestamp(s.lastEndMs)} | ${s.hasTokens ? "あり" : "なし"} | ${s.processingMs === undefined ? "-" : `${(s.processingMs / 1000).toFixed(1)} 秒`} |`,
  );
}
lines.push("", "文字数は、空白、句読点、記号を除き、字幅をそろえたあとの数。", "");

if (values.reference !== undefined) {
  const reference = readFileSync(values.reference, "utf8");
  lines.push("## 正解との比較（CER）", "");
  lines.push("| 結果 | CER | 編集距離 | 正解の文字数 |");
  lines.push("|---|---|---|---|");
  for (const t of transcripts) {
    const r = characterErrorRate(reference, fullText(t.segments));
    lines.push(`| ${label(t)} | ${percent(r.cer)} | ${r.distance} | ${r.referenceChars} |`);
  }
  lines.push("", "漢数字とアラビア数字の違い、漢字とかなの違いも誤りとして数える。", "");
}

if (transcripts.length >= 2) {
  lines.push("## 結果どうしの食い違い", "");
  lines.push("片方を仮の正解とみなした文字の食い違いの割合。どちらが正しいかは表していない。", "");
  lines.push("| 仮の正解 | 比べた結果 | 食い違い |");
  lines.push("|---|---|---|");
  for (let i = 0; i < transcripts.length; i++) {
    for (let j = i + 1; j < transcripts.length; j++) {
      const a = transcripts[i]!;
      const b = transcripts[j]!;
      const r = characterErrorRate(fullText(a.segments), fullText(b.segments));
      lines.push(`| ${label(a)} | ${label(b)} | ${percent(r.cer)} |`);
    }
  }
  lines.push("");
}

lines.push(`## ${bucketSec} 秒ごとの並べ表示`, "");
lines.push("各区切りで始まるセグメントを並べる。区切りごとの食い違いは、最初の結果を仮の正解とした割合。", "");
const bucketMs = bucketSec * 1000;
const bucketed = transcripts.map((t) => bucketByTime(t.segments, bucketMs));
const keys = [...new Set(bucketed.flatMap((b) => [...b.keys()]))].sort((a, b) => a - b);
lines.push(`| 時刻 | ${transcripts.map(label).join(" | ")} |${transcripts.length >= 2 ? " 食い違い |" : ""}`);
lines.push(`|---|${transcripts.map(() => "---").join("|")}|${transcripts.length >= 2 ? "---|" : ""}`);
for (const key of keys) {
  const texts = bucketed.map((b) =>
    (b.get(key) ?? []).map((s) => (s.speakerId === undefined ? s.text : `${s.speakerId}: ${s.text}`)).join("\n"),
  );
  const plain = bucketed.map((b) => (b.get(key) ?? []).map((s) => s.text).join(""));
  const diff =
    transcripts.length >= 2 ? ` ${percent(characterErrorRate(plain[0]!, plain[1]!).cer)} |` : "";
  lines.push(`| ${formatTimestamp(key * bucketMs).slice(0, 8)} | ${texts.map(cell).join(" | ")} |${diff}`);
}
lines.push("");

const report = lines.join("\n");
if (values.out === undefined) {
  process.stdout.write(report);
} else {
  mkdirSync(dirname(values.out), { recursive: true });
  writeFileSync(values.out, report, "utf8");
  console.log(`書き出した: ${values.out}`);
}
