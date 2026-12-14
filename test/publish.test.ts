import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { latestTranscriptId, publishTranscript } from "../src/output/publish.ts";
import { validateOutputRoot } from "../src/validate/validate-output.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "cl-publish-"));
  const recordingsRoot = join(root, "recordings");
  cpSync("samples/output", recordingsRoot, { recursive: true });
  return { root, recordingsRoot, sharedRoot: join(root, "shared", "transcripts") };
}

test("公開: 派生版を選ぶと元も公開し、raw と rawFiles は出さない", () => {
  const { root, recordingsRoot, sharedRoot } = setup();
  try {
    // 録音のフォルダの中を指す location は、公開先では外す
    const recFile = join(recordingsRoot, "meeting-sample", "recording.json");
    const rec = JSON.parse(readFileSync(recFile, "utf8"));
    rec.source.location = "audio/meeting.m4a";
    writeFileSync(recFile, JSON.stringify(rec, null, 2) + "\n");

    const result = publishTranscript({
      recordingsRoot,
      sharedRoot,
      recordingId: "meeting-sample",
      transcriptId: "20261213T090000Z-manual-edit",
    });
    assert.deepEqual(result.published, ["20261213T060000Z-example-stt", "20261213T090000Z-manual-edit"]);
    assert.equal(result.recordingUpdated, true);

    const shared = join(sharedRoot, "meeting-sample");
    const original = join(shared, "transcripts", "20261213T060000Z-example-stt");
    assert.equal(existsSync(join(original, "raw")), false);
    assert.equal(JSON.parse(readFileSync(join(original, "metadata.json"), "utf8")).rawFiles, undefined);
    assert.equal(JSON.parse(readFileSync(join(shared, "recording.json"), "utf8")).source.location, undefined);
    assert.equal(existsSync(join(shared, "transcripts", "20261213T061500Z-other-stt")), false);
    assert.equal(existsSync(join(root, "shared", ".staging")), false);
    assert.deepEqual(validateOutputRoot(sharedRoot), []);

    // もう一度公開しても、公開済みのものは書き換えない
    const again = publishTranscript({
      recordingsRoot,
      sharedRoot,
      recordingId: "meeting-sample",
      transcriptId: "20261213T090000Z-manual-edit",
    });
    assert.deepEqual(again.published, []);
    assert.equal(again.skipped.length, 2);
    assert.equal(again.recordingUpdated, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("公開: transcriptId を省くと、いちばん新しいものを公開する", () => {
  const { root, recordingsRoot, sharedRoot } = setup();
  try {
    const result = publishTranscript({ recordingsRoot, sharedRoot, recordingId: "radio-sample" });
    assert.equal(result.published.length, 1);
    assert.deepEqual(validateOutputRoot(sharedRoot), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("公開: 仕様に合っていなければ公開しない", () => {
  const { root, recordingsRoot, sharedRoot } = setup();
  try {
    const file = join(recordingsRoot, "meeting-sample", "transcripts", "20261213T061500Z-other-stt", "transcript.jsonl");
    writeFileSync(file, readFileSync(file, "utf8") + "\n");
    assert.throws(
      () =>
        publishTranscript({
          recordingsRoot,
          sharedRoot,
          recordingId: "meeting-sample",
          transcriptId: "20261213T061500Z-other-stt",
        }),
      /仕様に合っていない/,
    );
    assert.equal(existsSync(join(sharedRoot, "meeting-sample", "transcripts", "20261213T061500Z-other-stt")), false);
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
