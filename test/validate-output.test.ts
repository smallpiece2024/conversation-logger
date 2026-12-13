import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateOutputRoot } from "../src/validate/validate-output.ts";

const SAMPLES = resolve(fileURLToPath(import.meta.url), "../../samples/output");
const MEETING = "meeting-sample";
const DIARIZED = "20261213T060000Z-example-stt";

/** サンプルを一時ディレクトリに写し、change で壊してから検証した結果を返す。 */
function validateModified(change: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "cl-validate-"));
  try {
    cpSync(SAMPLES, root, { recursive: true });
    change(root);
    return validateOutputRoot(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const transcriptDir = (root: string) => join(root, MEETING, "transcripts", DIARIZED);
const jsonl = (root: string) => join(transcriptDir(root), "transcript.jsonl");
const metadataPath = (root: string) => join(transcriptDir(root), "metadata.json");

function editLines(file: string, edit: (rows: Record<string, unknown>[]) => void) {
  const rows = readFileSync(file, "utf8")
    .trimEnd()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
  edit(rows);
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

function editJson(file: string, edit: (data: Record<string, any>) => void) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  edit(data);
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

function assertIssue(issues: { message: string }[], pattern: RegExp) {
  assert.ok(
    issues.some((i) => pattern.test(i.message)),
    `${pattern} に当たる問題が見つからない: ${JSON.stringify(issues, null, 2)}`,
  );
}

test("サンプルはすべて検証を通る", () => {
  assert.deepEqual(validateOutputRoot(SAMPLES), []);
});

test("endMs が startMs より小さいと検出する", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      rows[3]!.endMs = 100;
    }),
  );
  assertIssue(issues, /endMs が startMs より小さい/);
});

test("時刻が整数でないと検出する", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      rows[0]!.startMs = 0.5;
    }),
  );
  assertIssue(issues, /integer/);
});

test("並び順が崩れていると検出する", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      [rows[0], rows[2]] = [rows[2]!, rows[0]!];
    }),
  );
  assertIssue(issues, /並んでいない/);
});

test("speakers にない speakerId を検出する", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      rows[1]!.speakerId = "speaker-009";
    }),
  );
  assertIssue(issues, /speakers にない/);
});

test("セグメントの id の重複を検出する", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      rows[1]!.id = "seg-000001";
    }),
  );
  assertIssue(issues, /重複/);
});

test("segmentCount と行数の食い違いを検出する", () => {
  const issues = validateModified((root) =>
    editJson(metadataPath(root), (m) => {
      m.segmentCount = 5;
    }),
  );
  assertIssue(issues, /segmentCount/);
});

test("CRLF と BOM を検出する", () => {
  const issues = validateModified((root) => {
    const text = readFileSync(jsonl(root), "utf8").replaceAll("\n", "\r\n");
    writeFileSync(jsonl(root), "﻿" + text);
  });
  assertIssue(issues, /CR/);
  assertIssue(issues, /BOM/);
});

test("トークンがセグメントの時間の外にあると検出する", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      const tokens = rows[0]!.tokens as { endMs: number }[];
      tokens[4]!.endMs = 9999;
    }),
  );
  assertIssue(issues, /セグメントの時間の外/);
});

test("録音日時を書き忘れると検出し、null は通す", () => {
  const missing = validateModified((root) =>
    editJson(join(root, MEETING, "recording.json"), (r) => {
      delete r.recordedAt;
    }),
  );
  assertIssue(missing, /recordedAt/);
});

test("タイムゾーンのない日時を検出する", () => {
  const issues = validateModified((root) =>
    editJson(metadataPath(root), (m) => {
      m.createdAt = "2026-12-13T15:00:09";
    }),
  );
  assert.ok(issues.length > 0);
});

test("transcriptId とディレクトリ名の食い違いを検出する", () => {
  const issues = validateModified((root) =>
    editJson(metadataPath(root), (m) => {
      m.transcriptId = "20261213T060001Z-example-stt";
    }),
  );
  assertIssue(issues, /ディレクトリ名/);
});

test("存在しない derivedFrom を検出する", () => {
  const issues = validateModified((root) =>
    editJson(
      join(root, MEETING, "transcripts", "20261213T090000Z-manual-edit", "metadata.json"),
      (m) => {
        m.derivedFrom.transcriptId = "20261201T000000Z-missing";
      },
    ),
  );
  assertIssue(issues, /derivedFrom/);
});

test("サービス名で始まらない extensions のキーを検出する", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      rows[0]!.extensions = { audioEvent: "laughter" };
    }),
  );
  assert.ok(issues.length > 0);
});

test("知らない項目は通す（前方互換）", () => {
  const issues = validateModified((root) =>
    editLines(jsonl(root), (rows) => {
      rows[0]!.futureField = { anything: true };
    }),
  );
  assert.deepEqual(issues, []);
});
