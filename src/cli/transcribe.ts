/**
 * 音声ファイルを文字起こしし、共通形式で書き出す。
 *
 * 使い方:
 *   npm run transcribe -- --provider soniox --input audio.m4a --recording-id meeting-2026-12-13
 *
 * オプション:
 *   --provider <名前>       soniox か gemini（必須）
 *   --input <パス>          音声ファイル（必須）
 *   --recording-id <ID>     録音の ID。英小文字、数字、ハイフン（必須）
 *   --output <パス>         出力のルート。既定は output
 *   --language <タグ>       言語。既定は ja。auto ならサービスの自動判定に任せる
 *   --no-diarization        話者識別を使わない
 *   --title <題>            録音の題（recording.json を新しく作るときだけ使う）
 *   --recorded-at <日時>    録音日時。ISO 8601、タイムゾーン付き。省けば不明（null）
 */
import { existsSync } from "node:fs";
import { extname, relative } from "node:path";
import { parseArgs } from "node:util";
import { getProvider, providers } from "../providers/index.ts";
import { writeTranscript } from "../output/write-transcript.ts";
import { validateOutputRoot } from "../validate/validate-output.ts";

const MIME_TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".webm": "audio/webm",
  ".aiff": "audio/aiff",
};

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

const { values } = parseArgs({
  options: {
    provider: { type: "string" },
    input: { type: "string" },
    "recording-id": { type: "string" },
    output: { type: "string", default: "output" },
    language: { type: "string", default: "ja" },
    "no-diarization": { type: "boolean", default: false },
    title: { type: "string" },
    "recorded-at": { type: "string" },
  },
});

const providerName = values.provider ?? fail(`--provider を指定する（${Object.keys(providers).join(", ")}）`);
const input = values.input ?? fail("--input に音声ファイルを指定する");
const recordingId = values["recording-id"] ?? fail("--recording-id を指定する");
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(recordingId)) {
  fail("--recording-id は英小文字、数字、ハイフンで書く");
}
if (!existsSync(input)) fail(`音声ファイルがない: ${input}`);
const mimeType = MIME_TYPES[extname(input).toLowerCase()] ?? fail(`対応していない拡張子: ${extname(input)}`);
const recordedAt = values["recorded-at"] ?? null;
if (recordedAt !== null && !/(Z|[+-]\d{2}:\d{2})$/.test(recordedAt)) {
  fail("--recorded-at はタイムゾーン付きで書く（例 2026-12-13T10:00:00+09:00）");
}
const language = values.language === "auto" ? undefined : values.language;

const provider = (() => {
  try {
    return getProvider(providerName);
  } catch (e) {
    return fail((e as Error).message);
  }
})();
const startedAt = new Date();
let result: Awaited<ReturnType<typeof provider.transcribe>>;
try {
  result = await provider.transcribe({
    audioPath: input,
    mimeType,
    ...(language === undefined ? {} : { language }),
    diarization: !values["no-diarization"],
    log: (m) => console.log(m),
  });
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const completedAt = new Date();

const written = writeTranscript({
  outputRoot: values.output,
  recording: {
    recordingId,
    audioPath: input,
    recordedAt,
    ...(values.title === undefined ? {} : { title: values.title }),
  },
  provider: provider.name,
  ...(language === undefined ? {} : { language }),
  startedAt,
  completedAt,
  result,
});

console.log(`書き出した: ${relative(process.cwd(), written.transcriptDir)}`);
console.log(`セグメント ${result.segments.length} 件、話者 ${result.speakers.length} 人、処理 ${completedAt.getTime() - startedAt.getTime()} ms`);
if (written.recordingCreated && recordedAt === null) {
  console.log("録音日時は不明（null）として記録した。分かっていれば --recorded-at で指定できる");
}

const issues = validateOutputRoot(values.output).filter((i) => i.file.includes(recordingId));
if (issues.length > 0) {
  for (const issue of issues) console.error(`${issue.file}${issue.line === undefined ? "" : `:${issue.line}`}: ${issue.message}`);
  console.error("書き出した結果が仕様に合っていない");
  process.exit(1);
}
