/**
 * 文字起こし結果を比べるための計算。
 *
 * - 文字の誤り率（CER）: 正解と結果の編集距離を、正解の文字数で割った値
 * - 2 つの結果どうしの食い違いの割合: 片方を仮の正解とみなした CER
 *
 * 比べる前に正規化する。表記の揺れのうち、字幅（全角と半角）、空白、句読点と記号の
 * 違いは誤りとして数えない。漢数字とアラビア数字の違い、漢字とかなの違いは誤りとして数える。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { TranscriptMetadata, TranscriptSegment } from "../format/types.ts";

export interface LoadedTranscript {
  dir: string;
  metadata: TranscriptMetadata;
  segments: TranscriptSegment[];
}

export function loadTranscript(dir: string): LoadedTranscript {
  const metadataFile = join(dir, "metadata.json");
  const transcriptFile = join(dir, "transcript.jsonl");
  if (!existsSync(metadataFile) || !existsSync(transcriptFile)) {
    throw new Error(`文字起こし結果のディレクトリではない: ${dir}`);
  }
  const metadata = JSON.parse(readFileSync(metadataFile, "utf8")) as TranscriptMetadata;
  const segments = readFileSync(transcriptFile, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as TranscriptSegment);
  return { dir, metadata, segments };
}

/** 比べるための正規化。字幅をそろえ、空白、句読点、記号を除く。 */
export function normalizeForCer(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/[\s\p{P}\p{S}]/gu, "");
}

/** 文字単位の編集距離（置換、挿入、削除をそれぞれ 1 と数える）。 */
export function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  if (x.length === 0) return y.length;
  if (y.length === 0) return x.length;
  let prev = new Uint32Array(y.length + 1);
  let curr = new Uint32Array(y.length + 1);
  for (let j = 0; j <= y.length; j++) prev[j] = j;
  for (let i = 1; i <= x.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[y.length]!;
}

export interface CerResult {
  /** 正規化したあとの正解の文字数。 */
  referenceChars: number;
  hypothesisChars: number;
  distance: number;
  /** distance / referenceChars。正解が空なら null。 */
  cer: number | null;
}

export function characterErrorRate(reference: string, hypothesis: string): CerResult {
  const ref = normalizeForCer(reference);
  const hyp = normalizeForCer(hypothesis);
  const distance = editDistance(ref, hyp);
  const referenceChars = [...ref].length;
  return {
    referenceChars,
    hypothesisChars: [...hyp].length,
    distance,
    cer: referenceChars === 0 ? null : distance / referenceChars,
  };
}

export function fullText(segments: TranscriptSegment[]): string {
  return segments.map((s) => s.text).join("\n");
}

/** 時間の区切りごとに、その区切りで始まるセグメントのテキストを集める。 */
export function bucketByTime(
  segments: TranscriptSegment[],
  bucketMs: number,
): Map<number, TranscriptSegment[]> {
  const buckets = new Map<number, TranscriptSegment[]>();
  for (const s of segments) {
    const key = Math.floor(s.startMs / bucketMs);
    const list = buckets.get(key) ?? [];
    list.push(s);
    buckets.set(key, list);
  }
  return buckets;
}

export interface TranscriptSummary {
  provider: string;
  model: string;
  transcriptId: string;
  segments: number;
  speakers: number;
  chars: number;
  lastEndMs: number;
  hasTokens: boolean;
  processingMs?: number;
}

export function summarize(t: LoadedTranscript): TranscriptSummary {
  const summary: TranscriptSummary = {
    provider: t.metadata.transcription.provider,
    model: t.metadata.transcription.model,
    transcriptId: t.metadata.transcriptId,
    segments: t.segments.length,
    speakers: t.metadata.speakers.length,
    chars: [...normalizeForCer(fullText(t.segments))].length,
    lastEndMs: Math.max(0, ...t.segments.map((s) => s.endMs)),
    hasTokens: t.segments.some((s) => (s.tokens?.length ?? 0) > 0),
  };
  if (t.metadata.transcription.processingMs !== undefined) {
    summary.processingMs = t.metadata.transcription.processingMs;
  }
  return summary;
}
