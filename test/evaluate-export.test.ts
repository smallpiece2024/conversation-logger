import { test } from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  characterErrorRate,
  editDistance,
  loadTranscript,
  normalizeForCer,
} from "../src/evaluate/compare.ts";
import { formatTimestamp, toTxt, toWebVtt } from "../src/export/formats.ts";

const SAMPLE = resolve(
  fileURLToPath(import.meta.url),
  "../../samples/output/meeting-sample/transcripts/20261213T060000Z-example-stt",
);

test("正規化で字幅、空白、句読点の違いを消す", () => {
  assert.equal(normalizeForCer("えー、 それでは　始めます。"), "えーそれでは始めます");
  assert.equal(normalizeForCer("ＡＢＣ１２３！"), "abc123");
});

test("編集距離を数える", () => {
  assert.equal(editDistance("", "abc"), 3);
  assert.equal(editDistance("市民ホール", "市民会館"), 3);
  assert.equal(editDistance("同じ", "同じ"), 0);
});

test("CER は正解の文字数で割る", () => {
  const r = characterErrorRate("市民ホールです。", "市民会館です");
  assert.equal(r.referenceChars, 7);
  assert.equal(r.distance, 3);
  assert.equal(r.cer, 3 / 7);
  assert.equal(characterErrorRate("。", "a").cer, null);
});

test("時刻を HH:MM:SS.mmm にする", () => {
  assert.equal(formatTimestamp(83456), "00:01:23.456");
  assert.equal(formatTimestamp(3_723_004), "01:02:03.004");
});

test("TXT と WebVTT に変える", () => {
  const { segments } = loadTranscript(SAMPLE);
  const txt = toTxt(segments);
  assert.ok(txt.startsWith("[00:00:00.000] speaker-001: えー、それでは始めます。\n"));
  assert.equal(txt.split("\n").filter(Boolean).length, segments.length);

  const vtt = toWebVtt(segments);
  assert.ok(vtt.startsWith("WEBVTT\n\nseg-000001\n00:00:00.000 --> 00:00:02.350\n<v speaker-001>えー、それでは始めます。\n"));
  assert.ok(!vtt.includes("\r"));
});

test("WebVTT で特別な文字を書き換える", () => {
  const vtt = toWebVtt([{ id: "seg-000001", startMs: 0, endMs: 1000, text: "a<b> & c --> d" }]);
  assert.ok(vtt.includes("a&lt;b&gt; &amp; c --&gt; d"));
});

test("文字起こし結果でないディレクトリは断る", () => {
  assert.throws(() => loadTranscript(join(SAMPLE, "raw")), /ディレクトリではない/);
});
