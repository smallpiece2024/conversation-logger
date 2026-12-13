/**
 * 音声ファイルを文字起こしし、共通形式で書き出す。
 *
 * 使い方:
 *   recordings/meeting-2026-12-13/audio/ に音声を 1 つ置いてから
 *   npm run transcribe -- --provider soniox --recording-id meeting-2026-12-13
 *
 * オプション:
 *   --provider <名前>       soniox か gemini（必須）
 *   --recording-id <ID>     録音の ID。英小文字、数字、ハイフン（必須）
 *   --input <パス>          音声ファイル。省けば {出力のルート}/{録音の ID}/audio/ にある 1 つを使う
 *   --output <パス>         出力のルート。既定は recordings
 *   --language <タグ>       言語。既定は ja。auto ならサービスの自動判定に任せる
 *   --no-diarization        話者識別を使わない
 *   --title <題>            録音の題（recording.json を新しく作るときだけ使う）
 *   --recorded-at <日時>    録音日時。ISO 8601、タイムゾーン付き。省けば不明（null）
 */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { getProvider, providers } from "../providers/index.ts";
import { AUDIO_DIR, writeTranscript } from "../output/write-transcript.ts";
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
    output: { type: "string", default: "recordings" },
    language: { type: "string", default: "ja" },
    "no-diarization": { type: "boolean", default: false },
    title: { type: "string" },
    "recorded-at": { type: "string" },
  },
});

const providerName = values.provider ?? fail(`--provider を指定する（${Object.keys(providers).join(", ")}）`);
const recordingId = values["recording-id"] ?? fail("--recording-id を指定する");
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(recordingId)) {
  fail("--recording-id は英小文字、数字、ハイフンで書く");
}

/** --input がなければ、録音のディレクトリの audio/ にある音声を探す。 */
function findAudio(): string {
  const audioDir = join(values.output, recordingId, AUDIO_DIR);
  if (!existsSync(audioDir)) {
    mkdirSync(audioDir, { recursive: true });
    return fail(`${audioDir} を作った。ここに音声ファイルを 1 つ置いてから、もう一度実行する`);
  }
  const found = readdirSync(audioDir).filter((name) => MIME_TYPES[extname(name).toLowerCase()] !== undefined);
  if (found.length === 0) fail(`${audioDir} に音声ファイルがない（対応する拡張子: ${Object.keys(MIME_TYPES).join(" ")}）`);
  if (found.length > 1) fail(`${audioDir} に音声ファイルが複数ある。--input で 1 つを指定する: ${found.join(", ")}`);
  return join(audioDir, found[0]!);
}
const input = values.input ?? findAudio();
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
