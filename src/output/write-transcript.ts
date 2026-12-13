/**
 * サービスの結果を、仕様（docs/spec/output-format.md）のファイル構成で書き出す。
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Recording, TranscriptMetadata } from "../format/types.ts";
import type { ProviderResult } from "../providers/provider.ts";

export const SCHEMA_VERSION = "1.0";

export interface RecordingInput {
  recordingId: string;
  audioPath: string;
  title?: string;
  /** 録音日時。分からなければ null。 */
  recordedAt: string | null;
  durationMs?: number;
}

/** 録音のディレクトリ（`{root}/{recordingId}`）の下に置く音声のディレクトリ名。 */
export const AUDIO_DIR = "audio";

/**
 * 音声が録音のディレクトリの中にあれば、そこからの相対パスを `/` 区切りで返す。
 * 外にあれば undefined（置き場所は記録しない。手元の絶対パスを書き残さないため）。
 */
export function locationInRecordingDir(recordingDir: string, audioPath: string): string | undefined {
  const rel = relative(resolve(recordingDir), resolve(audioPath));
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return rel.split(sep).join("/");
}

export interface WriteInput {
  outputRoot: string;
  recording: RecordingInput;
  provider: string;
  language?: string;
  startedAt: Date;
  completedAt: Date;
  result: ProviderResult;
}

export interface WriteOutput {
  transcriptId: string;
  transcriptDir: string;
  recordingCreated: boolean;
}

/** 日時を、ローカルのタイムゾーン付きの ISO 8601 にする。 */
export function toIsoWithOffset(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const pad = (n: number) => String(n).padStart(2, "0");
  const local = new Date(date.getTime() + offsetMin * 60_000);
  return (
    local.toISOString().slice(0, 19) + `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** `20261213T060000Z` の形にする。 */
export function compactUtc(date: Date): string {
  return date.toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "") + "Z";
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function writeJson(path: string, data: unknown): void {
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n", "utf8");
}

/** recording.json がなければ作る。あれば、同じ音声かをハッシュ値で確かめる。 */
function ensureRecording(dir: string, input: RecordingInput): boolean {
  const file = join(dir, "recording.json");
  const sha256 = sha256File(input.audioPath);
  if (existsSync(file)) {
    const existing = JSON.parse(readFileSync(file, "utf8")) as Recording;
    if (existing.source.sha256 !== undefined && existing.source.sha256 !== sha256) {
      throw new Error(
        `${file} にある音声のハッシュ値と、指定した音声のハッシュ値が違う。recordingId を確かめる`,
      );
    }
    return false;
  }
  const ext = extname(input.audioPath).slice(1).toLowerCase();
  const recording: Recording = {
    schemaVersion: SCHEMA_VERSION,
    recordingId: input.recordingId,
    recordedAt: input.recordedAt,
    source: {
      type: "audio",
      fileName: basename(input.audioPath),
      sha256,
    },
  };
  if (input.title !== undefined) recording.title = input.title;
  if (input.durationMs !== undefined) recording.durationMs = input.durationMs;
  if (ext !== "") recording.source.format = ext;
  const location = locationInRecordingDir(dir, input.audioPath);
  if (location !== undefined) recording.source.location = location;
  mkdirSync(dir, { recursive: true });
  writeJson(file, recording);
  return true;
}

function nextTranscriptId(transcriptsDir: string, base: string): string {
  if (!existsSync(join(transcriptsDir, base))) return base;
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`;
    if (!existsSync(join(transcriptsDir, id))) return id;
  }
}

export function writeTranscript(input: WriteInput): WriteOutput {
  const recordingDir = join(input.outputRoot, input.recording.recordingId);
  const recordingInput: RecordingInput = { ...input.recording };
  if (recordingInput.durationMs === undefined && input.result.audioDurationMs !== undefined) {
    recordingInput.durationMs = input.result.audioDurationMs;
  }
  const recordingCreated = ensureRecording(recordingDir, recordingInput);

  const transcriptsDir = join(recordingDir, "transcripts");
  const transcriptId = nextTranscriptId(
    transcriptsDir,
    `${compactUtc(input.startedAt)}-${input.provider}`,
  );
  const dir = join(transcriptsDir, transcriptId);
  mkdirSync(dir, { recursive: true });

  const { result } = input;
  const metadata: TranscriptMetadata = {
    schemaVersion: SCHEMA_VERSION,
    transcriptId,
    recordingId: input.recording.recordingId,
    createdAt: toIsoWithOffset(new Date()),
    transcription: {
      provider: input.provider,
      model: result.model,
      parameters: result.parameters,
      startedAt: toIsoWithOffset(input.startedAt),
      completedAt: toIsoWithOffset(input.completedAt),
      processingMs: input.completedAt.getTime() - input.startedAt.getTime(),
      chunked: false,
    },
    speakers: result.speakers,
    segmentCount: result.segments.length,
  };
  if (input.language !== undefined) metadata.language = input.language;
  if (result.modelVersion !== undefined) metadata.transcription.modelVersion = result.modelVersion;
  if (result.apiVersion !== undefined) metadata.transcription.apiVersion = result.apiVersion;
  if (result.cost !== undefined) metadata.transcription.cost = result.cost;
  if (result.diarization !== undefined && result.speakers.length > 0) {
    metadata.diarization = result.diarization;
  }

  if (result.rawFiles.length > 0) {
    mkdirSync(join(dir, "raw"), { recursive: true });
    for (const raw of result.rawFiles) writeFileSync(join(dir, "raw", raw.name), raw.content, "utf8");
    metadata.rawFiles = result.rawFiles.map((r) => r.name);
  }

  writeJson(join(dir, "metadata.json"), metadata);
  writeFileSync(
    join(dir, "transcript.jsonl"),
    result.segments.map((s) => JSON.stringify(s) + "\n").join(""),
    "utf8",
  );
  return { transcriptId, transcriptDir: dir, recordingCreated };
}
