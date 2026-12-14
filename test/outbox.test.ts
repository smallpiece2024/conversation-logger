import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { latestTranscriptId, writeToOutbox } from "../src/output/outbox.ts";
import { validateOutputRoot } from "../src/validate/validate-output.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "cl-outbox-"));
  const recordingsRoot = join(root, "recordings");
  cpSync("samples/output", recordingsRoot, { recursive: true });
  return { root, recordingsRoot, outboxRoot: join(root, "outbox") };
}

test("書き出し: 派生版を選ぶと元も書き出し、raw と rawFiles は出さない", () => {
  const { root, recordingsRoot, outboxRoot } = setup();
  try {
    // 録音のフォルダの中を指す location は、書き出し先では外す
    const recFile = join(recordingsRoot, "meeting-sample", "recording.json");
    const rec = JSON.parse(readFileSync(recFile, "utf8"));
    rec.source.location = "audio/meeting.m4a";
    writeFileSync(recFile, JSON.stringify(rec, null, 2) + "\n");

    const result = writeToOutbox({
      recordingsRoot,
      outboxRoot,
      recordingId: "meeting-sample",
      transcriptId: "20261213T090000Z-manual-edit",
    });
    assert.deepEqual(result.written, ["20261213T060000Z-example-stt", "20261213T090000Z-manual-edit"]);
    assert.equal(result.recordingUpdated, true);

    const out = join(outboxRoot, "meeting-sample");
    const original = join(out, "transcripts", "20261213T060000Z-example-stt");
    assert.equal(existsSync(join(original, "raw")), false);
    assert.equal(JSON.parse(readFileSync(join(original, "metadata.json"), "utf8")).rawFiles, undefined);
    assert.equal(JSON.parse(readFileSync(join(out, "recording.json"), "utf8")).source.location, undefined);
    assert.equal(existsSync(join(out, "transcripts", "20261213T061500Z-other-stt")), false);
    assert.equal(existsSync(join(root, "outbox", ".staging")), false);
    assert.deepEqual(validateOutputRoot(outboxRoot), []);

    // 名前が「.」で始まる書きかけのフォルダは、検証で無視する
    mkdirSync(join(outboxRoot, ".staging", "half-written"), { recursive: true });
    mkdirSync(join(out, "transcripts", ".tmp-half-written"), { recursive: true });
    assert.deepEqual(validateOutputRoot(outboxRoot), []);

    // もう一度書き出しても、書き出し済みのものは書き換えない
    const again = writeToOutbox({
      recordingsRoot,
      outboxRoot,
      recordingId: "meeting-sample",
      transcriptId: "20261213T090000Z-manual-edit",
    });
    assert.deepEqual(again.written, []);
    assert.equal(again.skipped.length, 2);
    assert.equal(again.recordingUpdated, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("書き出し: transcriptId を省くと、いちばん新しいものを書き出す", () => {
  const { root, recordingsRoot, outboxRoot } = setup();
  try {
    const result = writeToOutbox({ recordingsRoot, outboxRoot, recordingId: "radio-sample" });
    assert.equal(result.written.length, 1);
    assert.deepEqual(validateOutputRoot(outboxRoot), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("書き出し: 仕様に合っていなければ書き出さない", () => {
  const { root, recordingsRoot, outboxRoot } = setup();
  try {
    const file = join(recordingsRoot, "meeting-sample", "transcripts", "20261213T061500Z-other-stt", "transcript.jsonl");
    writeFileSync(file, readFileSync(file, "utf8") + "\n");
    assert.throws(
      () =>
        writeToOutbox({
          recordingsRoot,
          outboxRoot,
          recordingId: "meeting-sample",
          transcriptId: "20261213T061500Z-other-stt",
        }),
      /仕様に合っていない/,
    );
    assert.equal(existsSync(join(outboxRoot, "meeting-sample", "transcripts", "20261213T061500Z-other-stt")), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("いちばん新しい transcriptId は、同じ秒の連番も数として比べる", () => {
  const root = mkdtempSync(join(tmpdir(), "cl-latest-"));
  try {
    for (const id of ["20261213T060000Z-soniox", "20261213T060000Z-soniox-2", "20261213T060000Z-soniox-10"]) {
      cpSync("samples/output/meeting-sample/transcripts/20261213T061500Z-other-stt", join(root, id), {
        recursive: true,
      });
    }
    assert.equal(latestTranscriptId(root), "20261213T060000Z-soniox-10");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
