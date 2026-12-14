/**
 * 作業場所（recordings/）の文字起こし結果を、下流のリポジトリに渡す共有フォルダへ公開する。
 *
 * - 公開するのは recording.json と、選んだ文字起こし結果の metadata.json、transcript.jsonl だけ。
 *   音声、raw/、比較の報告などは出さない。
 * - 公開した文字起こし結果は書き換えない。同じ transcriptId がすでにあれば飛ばす。
 * - 一時フォルダに書いてから名前を変えるので、下流が書きかけのファイルを読むことはない。
 */
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import type { Recording, TranscriptMetadata } from "../format/types.ts";
import { validateOutputRoot } from "../validate/validate-output.ts";

export interface PublishInput {
  /** 作業場所のルート（recordings/）。 */
  recordingsRoot: string;
  /** 公開先のルート（shared/transcripts/）。 */
  sharedRoot: string;
  recordingId: string;
  /** 省けば、いちばん新しい文字起こし結果を公開する。 */
  transcriptId?: string;
}

export interface PublishOutput {
  /** 今回新しく公開した transcriptId。derivedFrom の元も含む。 */
  published: string[];
  /** すでに公開されていたので飛ばした transcriptId。 */
  skipped: string[];
  /** recording.json を書いた（新しく作ったか、変わっていたので更新した）か。 */
  recordingUpdated: boolean;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function toJson(data: unknown): string {
  return JSON.stringify(data, null, 2) + "\n";
}

/** 一時ファイルに書いてから名前を変える。 */
function writeFileAtomic(path: string, content: string): void {
  const tmp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(tmp, content, "utf8");
  renameSync(tmp, path);
}

/** transcripts/ にある transcriptId のうち、いちばん新しいもの。ID は UTC の日時で始まる。 */
export function latestTranscriptId(transcriptsDir: string): string | undefined {
  if (!existsSync(transcriptsDir)) return undefined;
  const ids = readdirSync(transcriptsDir).filter((name) =>
    statSync(join(transcriptsDir, name)).isDirectory(),
  );
  // 同じ秒の -2、-3 を正しく並べるため、末尾の連番を数として比べる
  const key = (id: string) => {
    const m = /^(.*?)(?:-(\d+))?$/.exec(id)!;
    return { base: m[1]!, n: m[2] === undefined ? 1 : Number(m[2]) };
  };
  ids.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka.base === kb.base ? ka.n - kb.n : ka.base < kb.base ? -1 : 1;
  });
  return ids.at(-1);
}

/** 公開用の recording.json。音声は公開しないので、録音のフォルダの中を指す location は外す。 */
function recordingForShared(recording: Recording): Recording {
  const copy = structuredClone(recording);
  const location = copy.source.location;
  if (location !== undefined && !/^[a-z][a-z0-9+.-]*:/i.test(location) && !location.startsWith("/")) {
    delete copy.source.location;
  }
  return copy;
}

/** 公開用の metadata.json。raw/ は公開しないので rawFiles を外す。 */
function metadataForShared(metadata: TranscriptMetadata): TranscriptMetadata {
  const copy = structuredClone(metadata);
  delete copy.rawFiles;
  return copy;
}

export function publishTranscript(input: PublishInput): PublishOutput {
  const recordingDir = join(input.recordingsRoot, input.recordingId);
  const recordingFile = join(recordingDir, "recording.json");
  if (!existsSync(recordingFile)) throw new Error(`録音がない: ${recordingFile}`);
  const transcriptsDir = join(recordingDir, "transcripts");

  const firstId = input.transcriptId ?? latestTranscriptId(transcriptsDir);
  if (firstId === undefined) throw new Error(`文字起こし結果がない: ${transcriptsDir}`);

  // derivedFrom の元も公開する（下流が元をたどれるように）
  const chain: string[] = [];
  for (let id: string | undefined = firstId; id !== undefined; ) {
    if (chain.includes(id)) throw new Error(`derivedFrom が循環している: ${id}`);
    if (!existsSync(join(transcriptsDir, id, "metadata.json"))) {
      throw new Error(`文字起こし結果がない: ${join(transcriptsDir, id)}`);
    }
    chain.push(id);
    id = readJson<TranscriptMetadata>(join(transcriptsDir, id, "metadata.json")).derivedFrom?.transcriptId;
  }

  // 作業場所の側で、公開するものが仕様に合っているかを確かめる
  const targets = [recordingFile, ...chain.map((id) => join(transcriptsDir, id) + sep)].map((p) => resolve(p));
  const issues = validateOutputRoot(input.recordingsRoot).filter((issue) => {
    const file = resolve(issue.file);
    return targets.some((t) => file === t || file.startsWith(t));
  });
  if (issues.length > 0) {
    const lines = issues.map((i) => `${i.file}${i.line === undefined ? "" : `:${i.line}`}: ${i.message}`);
    throw new Error(`仕様に合っていないので公開しない:\n${lines.join("\n")}`);
  }

  const sharedRecordingDir = join(input.sharedRoot, input.recordingId);
  const sharedTranscriptsDir = join(sharedRecordingDir, "transcripts");
  mkdirSync(sharedTranscriptsDir, { recursive: true });

  // recording.json は、録音日時を後から入れるなど直すことがあるので、変わっていれば更新する
  const recordingJson = toJson(recordingForShared(readJson<Recording>(recordingFile)));
  const sharedRecordingFile = join(sharedRecordingDir, "recording.json");
  const recordingUpdated =
    !existsSync(sharedRecordingFile) || readFileSync(sharedRecordingFile, "utf8") !== recordingJson;
  if (recordingUpdated) writeFileAtomic(sharedRecordingFile, recordingJson);

  // 公開先のルートの外（隣）に一時フォルダを作る。同じドライブなので名前の変更で移せる
  const stagingRoot = join(dirname(resolve(input.sharedRoot)), ".staging");
  const published: string[] = [];
  const skipped: string[] = [];
  // 元から順に公開する。下流が派生版を見つけたとき、元がすでにあるように
  for (const id of [...chain].reverse()) {
    const target = join(sharedTranscriptsDir, id);
    if (existsSync(target)) {
      skipped.push(id);
      continue;
    }
    const staging = join(stagingRoot, `${id}-${randomUUID()}`);
    mkdirSync(staging, { recursive: true });
    try {
      const source = join(transcriptsDir, id);
      const metadata = readJson<TranscriptMetadata>(join(source, "metadata.json"));
      writeFileSync(join(staging, "metadata.json"), toJson(metadataForShared(metadata)), "utf8");
      copyFileSync(join(source, "transcript.jsonl"), join(staging, "transcript.jsonl"));
      renameSync(staging, target);
      published.push(id);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  if (existsSync(stagingRoot) && readdirSync(stagingRoot).length === 0) rmSync(stagingRoot, { recursive: true });

  return { published, skipped, recordingUpdated };
}
