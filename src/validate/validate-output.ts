/**
 * 出力ディレクトリが共通出力形式（スキーマ 1.x）に従っているかを確かめる。
 *
 * JSON Schema で表せる規則は schema/v1/ のスキーマで、表せない規則
 * （時刻の大小、並び順、話者の対応、改行コードなど）はこのファイルで確かめる。
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import type { ValidateFunction } from "ajv";
import type {
  Recording,
  TranscriptMetadata,
  TranscriptSegment,
} from "../format/types.ts";

const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => Ajv2020;

const SCHEMA_DIR = resolve(fileURLToPath(import.meta.url), "../../../schema/v1");

export interface ValidationIssue {
  file: string;
  line?: number;
  message: string;
}

interface Validators {
  recording: ValidateFunction;
  metadata: ValidateFunction;
  segment: ValidateFunction;
}

function loadValidators(): Validators {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const names = ["segment", "recording", "metadata"] as const;
  const schemas = Object.fromEntries(
    names.map((name) => [
      name,
      JSON.parse(readFileSync(join(SCHEMA_DIR, `${name}.schema.json`), "utf8")),
    ]),
  ) as Record<(typeof names)[number], { $id: string }>;
  for (const name of names) ajv.addSchema(schemas[name]);
  const get = (name: (typeof names)[number]) => {
    const fn = ajv.getSchema(schemas[name].$id);
    if (!fn) throw new Error(`スキーマを読み込めない: ${name}`);
    return fn;
  };
  return {
    recording: get("recording"),
    metadata: get("metadata"),
    segment: get("segment"),
  };
}

function schemaErrors(fn: ValidateFunction): string[] {
  return (fn.errors ?? []).map(
    (e) => `${e.instancePath || "(ルート)"} ${e.message ?? "が正しくない"}`,
  );
}

/** UTF-8（BOM なし）として読む。BOM があれば issue に足す。 */
function readText(file: string, issues: ValidationIssue[]): string {
  const buf = readFileSync(file);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    issues.push({ file, message: "BOM が付いている" });
  }
  const text = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(buf);
  if (text.includes("�")) {
    issues.push({ file, message: "UTF-8 として正しくないバイト列がある" });
  }
  return text;
}

function readJson<T>(file: string, issues: ValidationIssue[]): T | undefined {
  try {
    return JSON.parse(readText(file, issues)) as T;
  } catch (e) {
    issues.push({ file, message: `JSON として読めない: ${(e as Error).message}` });
    return undefined;
  }
}

function subdirectories(dir: string): string[] {
  if (!existsSync(dir)) return [];
  // 名前が「.」で始まるものは、書きかけなどの作業用として無視する（仕様の 2 節）
  return readdirSync(dir)
    .filter((name) => !name.startsWith(".") && statSync(join(dir, name)).isDirectory())
    .sort();
}

/** 出力のルート（`output/` に当たるディレクトリ）の下をすべて確かめる。 */
export function validateOutputRoot(root: string): ValidationIssue[] {
  const validators = loadValidators();
  const issues: ValidationIssue[] = [];
  const recordingDirs = subdirectories(root);
  if (recordingDirs.length === 0) {
    issues.push({ file: root, message: "録音のディレクトリが 1 つもない" });
  }
  for (const recordingId of recordingDirs) {
    validateRecordingDir(join(root, recordingId), recordingId, validators, issues);
  }
  return issues;
}

function validateRecordingDir(
  dir: string,
  dirName: string,
  v: Validators,
  issues: ValidationIssue[],
): void {
  const recordingFile = join(dir, "recording.json");
  if (!existsSync(recordingFile)) {
    issues.push({ file: recordingFile, message: "ファイルがない" });
  } else {
    const recording = readJson<Recording>(recordingFile, issues);
    if (recording !== undefined) {
      if (!v.recording(recording)) {
        for (const m of schemaErrors(v.recording)) issues.push({ file: recordingFile, message: m });
      } else if (recording.recordingId !== dirName) {
        issues.push({
          file: recordingFile,
          message: `recordingId（${recording.recordingId}）がディレクトリ名（${dirName}）と違う`,
        });
      }
    }
  }

  const transcriptsDir = join(dir, "transcripts");
  const transcriptIds = subdirectories(transcriptsDir);
  for (const transcriptId of transcriptIds) {
    validateTranscriptDir(
      join(transcriptsDir, transcriptId),
      transcriptId,
      dirName,
      new Set(transcriptIds),
      v,
      issues,
    );
  }
}

function validateTranscriptDir(
  dir: string,
  dirName: string,
  recordingId: string,
  siblingIds: Set<string>,
  v: Validators,
  issues: ValidationIssue[],
): void {
  const metadataFile = join(dir, "metadata.json");
  const transcriptFile = join(dir, "transcript.jsonl");

  let metadata: TranscriptMetadata | undefined;
  if (!existsSync(metadataFile)) {
    issues.push({ file: metadataFile, message: "ファイルがない" });
  } else {
    const data = readJson<TranscriptMetadata>(metadataFile, issues);
    if (data !== undefined) {
      if (!v.metadata(data)) {
        for (const m of schemaErrors(v.metadata)) issues.push({ file: metadataFile, message: m });
      } else {
        metadata = data;
        checkMetadata(metadataFile, metadata, dir, dirName, recordingId, siblingIds, issues);
      }
    }
  }

  if (!existsSync(transcriptFile)) {
    issues.push({ file: transcriptFile, message: "ファイルがない" });
    return;
  }
  const segments = readSegments(transcriptFile, v, issues);
  if (segments !== undefined && metadata !== undefined) {
    checkSegmentsAgainstMetadata(transcriptFile, segments, metadata, issues);
  }
}

function checkMetadata(
  file: string,
  m: TranscriptMetadata,
  dir: string,
  dirName: string,
  recordingId: string,
  siblingIds: Set<string>,
  issues: ValidationIssue[],
): void {
  if (m.transcriptId !== dirName) {
    issues.push({ file, message: `transcriptId（${m.transcriptId}）がディレクトリ名（${dirName}）と違う` });
  }
  if (m.recordingId !== recordingId) {
    issues.push({ file, message: `recordingId（${m.recordingId}）が録音のディレクトリ名（${recordingId}）と違う` });
  }
  if (Date.parse(m.transcription.completedAt) < Date.parse(m.transcription.startedAt)) {
    issues.push({ file, message: "transcription.completedAt が startedAt より前" });
  }
  const speakerIds = m.speakers.map((s) => s.id);
  if (new Set(speakerIds).size !== speakerIds.length) {
    issues.push({ file, message: "speakers の id が重複している" });
  }
  if (m.diarization?.source === "separate" && m.diarization.provider === undefined) {
    issues.push({ file, message: "diarization.source が separate なのに provider がない" });
  }
  if (m.derivedFrom !== undefined) {
    if (m.derivedFrom.transcriptId === m.transcriptId) {
      issues.push({ file, message: "derivedFrom が自分自身を指している" });
    } else if (!siblingIds.has(m.derivedFrom.transcriptId)) {
      issues.push({ file, message: `derivedFrom の文字起こし結果（${m.derivedFrom.transcriptId}）が同じ録音の下にない` });
    }
  }
  for (const name of m.rawFiles ?? []) {
    if (!existsSync(join(dir, "raw", name))) {
      issues.push({ file, message: `rawFiles にある raw/${name} がない` });
    }
  }
}

function readSegments(
  file: string,
  v: Validators,
  issues: ValidationIssue[],
): TranscriptSegment[] | undefined {
  const text = readText(file, issues);
  if (text.includes("\r")) {
    issues.push({ file, message: "改行コードに CR が含まれている（LF だけにする）" });
  }
  if (text.length > 0 && !text.endsWith("\n")) {
    issues.push({ file, message: "最後の行が LF で終わっていない" });
  }
  const lines = text.replace(/^﻿/, "").split("\n");
  if (lines.at(-1) === "") lines.pop();

  const segments: TranscriptSegment[] = [];
  let ok = true;
  lines.forEach((raw, index) => {
    const line = index + 1;
    const content = raw.replace(/\r$/, "");
    if (content.trim() === "") {
      issues.push({ file, line, message: "空の行がある" });
      ok = false;
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch (e) {
      issues.push({ file, line, message: `JSON として読めない: ${(e as Error).message}` });
      ok = false;
      return;
    }
    if (!v.segment(data)) {
      for (const m of schemaErrors(v.segment)) issues.push({ file, line, message: m });
      ok = false;
      return;
    }
    segments.push(data as TranscriptSegment);
  });
  if (!ok) return undefined;

  checkSegments(file, segments, issues);
  return segments;
}

function compareSegments(a: TranscriptSegment, b: TranscriptSegment): number {
  return a.startMs - b.startMs || a.endMs - b.endMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function checkSegments(file: string, segments: TranscriptSegment[], issues: ValidationIssue[]): void {
  const seen = new Set<string>();
  segments.forEach((s, index) => {
    const line = index + 1;
    if (seen.has(s.id)) issues.push({ file, line, message: `id（${s.id}）が重複している` });
    seen.add(s.id);
    if (s.endMs < s.startMs) issues.push({ file, line, message: "endMs が startMs より小さい" });
    s.tokens?.forEach((t, ti) => {
      if (t.endMs < t.startMs) {
        issues.push({ file, line, message: `tokens[${ti}] の endMs が startMs より小さい` });
      }
      if (t.startMs < s.startMs || t.endMs > s.endMs) {
        issues.push({ file, line, message: `tokens[${ti}] がセグメントの時間の外にある` });
      }
      const prev = s.tokens?.[ti - 1];
      if (prev !== undefined && t.startMs < prev.startMs) {
        issues.push({ file, line, message: `tokens[${ti}] が時刻の順に並んでいない` });
      }
    });
    const prev = segments[index - 1];
    if (prev !== undefined && compareSegments(prev, s) > 0) {
      issues.push({ file, line, message: "セグメントが startMs、endMs、id の順に並んでいない" });
    }
  });
}

function checkSegmentsAgainstMetadata(
  file: string,
  segments: TranscriptSegment[],
  m: TranscriptMetadata,
  issues: ValidationIssue[],
): void {
  if (segments.length !== m.segmentCount) {
    issues.push({ file, message: `行数（${segments.length}）が metadata.json の segmentCount（${m.segmentCount}）と違う` });
  }
  const speakerIds = new Set(m.speakers.map((s) => s.id));
  segments.forEach((s, index) => {
    if (s.speakerId !== undefined && !speakerIds.has(s.speakerId)) {
      issues.push({ file, line: index + 1, message: `speakerId（${s.speakerId}）が metadata.json の speakers にない` });
    }
  });
}
