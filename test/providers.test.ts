import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  convertSonioxTranscript,
  estimateSonioxCost,
  sonioxApiBase,
  type SonioxTranscript,
} from "../src/providers/soniox.ts";
import {
  call as callGemini,
  convertGeminiInteraction,
  estimateGeminiCost,
  type GeminiInteraction,
} from "../src/providers/gemini.ts";
import { durationStringToMs } from "../src/providers/segmenter.ts";
import { locationInRecordingDir, writeTranscript } from "../src/output/write-transcript.ts";
import { validateOutputRoot } from "../src/validate/validate-output.ts";

// Soniox の transcript の形（docs.soniox.com の API reference に合わせた架空のデータ）
const soniox: SonioxTranscript = {
  id: "00000000-0000-0000-0000-000000000000",
  text: "えー、始めます。はい。今日は3.5時間です。",
  tokens: [
    { text: "えー", start_ms: 0, end_ms: 500, confidence: 0.7, speaker: "1", language: "ja" },
    { text: "、", start_ms: 500, end_ms: 520, confidence: 0.9, speaker: "1", language: "ja" },
    { text: "始め", start_ms: 600, end_ms: 900, confidence: 0.95, speaker: "1", language: "ja" },
    { text: "ます", start_ms: 900, end_ms: 1200, confidence: 0.97, speaker: "1", language: "ja" },
    { text: "。", start_ms: 1200, end_ms: 1250, confidence: 0.99, speaker: "1", language: "ja" },
    { text: "はい", start_ms: 1100, end_ms: 1500, confidence: 0.9, speaker: "2", language: "ja" },
    { text: "。", start_ms: 1500, end_ms: 1520, confidence: 0.9, speaker: "2", language: "ja" },
    { text: "今日は", start_ms: 1600, end_ms: 2000, confidence: 0.9, speaker: "1", language: "ja" },
    { text: "3", start_ms: 2000, end_ms: 2100, confidence: 0.9, speaker: "1", language: "ja" },
    { text: ".", start_ms: 2100, end_ms: 2150, confidence: 0.9, speaker: "1", language: "ja" },
    { text: "5", start_ms: 2150, end_ms: 2250, confidence: 0.9, speaker: "1", language: "ja" },
    { text: "時間です", start_ms: 2250, end_ms: 2800, confidence: 0.9, speaker: "1", language: "ja" },
    { text: "。", start_ms: 2800, end_ms: 2850, confidence: 0.9, speaker: "1", language: "ja" },
  ],
};

test("Soniox: 文の終わりと話者の変わり目でセグメントを分ける", () => {
  const { segments, speakers } = convertSonioxTranscript(soniox, { language: "ja" });
  assert.deepEqual(
    segments.map((s) => [s.id, s.startMs, s.endMs, s.text, s.speakerId]),
    [
      ["seg-000001", 0, 1250, "えー、始めます。", "speaker-001"],
      ["seg-000002", 1100, 1520, "はい。", "speaker-002"],
      ["seg-000003", 1600, 2850, "今日は3.5時間です。", "speaker-001"],
    ],
  );
  assert.deepEqual(speakers, [
    { id: "speaker-001", sourceLabel: "1" },
    { id: "speaker-002", sourceLabel: "2" },
  ]);
  assert.equal(segments[0]!.tokens!.length, 5);
  assert.equal(segments[0]!.tokens![0]!.confidence, 0.7);
  assert.equal(segments[0]!.language, "ja");
});

test("Soniox: 話者がないときは文の終わりだけで分け、speakerId を書かない", () => {
  const noSpeaker: SonioxTranscript = {
    tokens: soniox.tokens.map(({ speaker: _speaker, ...t }) => t),
  };
  const { segments, speakers } = convertSonioxTranscript(noSpeaker);
  assert.equal(segments.length, 3);
  assert.ok(segments.every((s) => s.speakerId === undefined));
  assert.deepEqual(speakers, []);
});

test("Soniox: 英語の文の終わりの . で分ける", () => {
  const english: SonioxTranscript = {
    tokens: [
      { text: "Hel", start_ms: 0, end_ms: 100 },
      { text: "lo", start_ms: 100, end_ms: 200 },
      { text: ".", start_ms: 200, end_ms: 210 },
      { text: " Yes", start_ms: 300, end_ms: 500 },
      { text: ".", start_ms: 500, end_ms: 510 },
    ],
  };
  const { segments } = convertSonioxTranscript(english);
  assert.deepEqual(segments.map((s) => s.text), ["Hello.", "Yes."]);
});

// Gemini の Interactions API の応答の形（aistudio.google.com/docs/transcribe に合わせた架空のデータ）
function geminiInteraction(): GeminiInteraction {
  const text = "えー、始めます。はい。";
  const enc = new TextEncoder();
  const idx = (s: string) => enc.encode(text.slice(0, text.indexOf(s))).length;
  const word = (w: string, start: string, end: string, speaker: string) => ({
    type: "word_info" as const,
    text: w,
    speaker,
    language_code: "ja",
    start_offset: start,
    end_offset: end,
    start_index: idx(w),
    end_index: idx(w) + enc.encode(w).length,
  });
  return {
    id: "interactions/example",
    status: "completed",
    steps: [
      { type: "user_input" },
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text,
            annotations: [
              word("えー", "0s", "0.500s", "spk:0"),
              word("始めます", "0.600s", "1.200s", "spk:0"),
              word("はい", "1.100s", "1.500s", "spk:1"),
            ],
          },
        ],
      },
    ],
  };
}

test("Gemini: 元のテキストから句読点を含めてセグメントを切り出す", () => {
  const { segments, speakers } = convertGeminiInteraction(geminiInteraction(), { language: "ja" });
  assert.deepEqual(
    segments.map((s) => [s.startMs, s.endMs, s.text, s.speakerId]),
    [
      [0, 1200, "えー、始めます。", "speaker-001"],
      [1100, 1500, "はい。", "speaker-002"],
    ],
  );
  assert.deepEqual(segments[0]!.tokens!.map((t) => t.text), ["えー", "始めます"]);
  assert.ok(segments[0]!.tokens!.every((t) => t.confidence === undefined));
  assert.deepEqual(speakers, [
    { id: "speaker-001", sourceLabel: "spk:0" },
    { id: "speaker-002", sourceLabel: "spk:1" },
  ]);
});

test("Soniox: 地域に合わせて接続先を変える", () => {
  assert.equal(sonioxApiBase(undefined), "https://api.soniox.com/v1");
  assert.equal(sonioxApiBase("us"), "https://api.soniox.com/v1");
  assert.equal(sonioxApiBase("jp"), "https://api.jp.soniox.com/v1");
  assert.throws(() => sonioxApiBase("xx"), /SONIOX_REGION/);
});

test("Soniox: 音声の長さから料金を見積もる", () => {
  assert.deepEqual(estimateSonioxCost(3_600_000), { amount: 0.1, currency: "USD", estimated: true });
  assert.equal(estimateSonioxCost(28716).amount, 0.000798);
});

test("Gemini: 使用量から料金を見積もる", () => {
  assert.deepEqual(estimateGeminiCost({ usage: { total_input_tokens: 719, total_output_tokens: 67 } }), {
    amount: 0.001401,
    currency: "USD",
    estimated: true,
  });
  assert.equal(estimateGeminiCost({}), undefined);
});

test("Duration の文字列をミリ秒に直す", () => {
  assert.equal(durationStringToMs("0.100s"), 100);
  assert.equal(durationStringToMs("83.4564s"), 83456);
  assert.equal(durationStringToMs("2s"), 2000);
  assert.throws(() => durationStringToMs("2"));
});

test("書き出した結果は仕様の検証を通る", () => {
  const root = mkdtempSync(join(tmpdir(), "cl-write-"));
  try {
    const audio = join(root, "audio.m4a");
    writeFileSync(audio, "dummy audio");
    const converted = convertSonioxTranscript(soniox, { language: "ja" });
    const startedAt = new Date("2026-12-13T06:00:00Z");
    const write = () =>
      writeTranscript({
        outputRoot: join(root, "output"),
        recording: { recordingId: "test-recording", audioPath: audio, recordedAt: null },
        provider: "soniox",
        language: "ja",
        startedAt,
        completedAt: new Date("2026-12-13T06:00:05Z"),
        result: {
          model: "stt-async-v6",
          parameters: { model: "stt-async-v6" },
          ...converted,
          diarization: { source: "transcription" },
          rawFiles: [{ name: "transcript.json", content: JSON.stringify(soniox) }],
        },
      });
    const first = write();
    const second = write();
    assert.equal(first.transcriptId, "20261213T060000Z-soniox");
    assert.equal(second.transcriptId, "20261213T060000Z-soniox-2");
    assert.equal(first.recordingCreated, true);
    assert.equal(second.recordingCreated, false);
    assert.deepEqual(validateOutputRoot(join(root, "output")), []);

    // 別の音声を同じ recordingId に書こうとすると止める
    writeFileSync(audio, "another audio");
    assert.throws(write, /ハッシュ値/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("音声が録音のディレクトリの中にあれば、相対パスを location に書く", () => {
  const root = mkdtempSync(join(tmpdir(), "cl-location-"));
  try {
    const recordingDir = join(root, "recordings", "test-recording");
    const audioDir = join(recordingDir, "audio");
    mkdirSync(audioDir, { recursive: true });
    const audio = join(audioDir, "meeting.m4a");
    writeFileSync(audio, "dummy audio");
    assert.equal(locationInRecordingDir(recordingDir, audio), "audio/meeting.m4a");
    assert.equal(locationInRecordingDir(recordingDir, join(root, "other.m4a")), undefined);

    writeTranscript({
      outputRoot: join(root, "recordings"),
      recording: { recordingId: "test-recording", audioPath: audio, recordedAt: null },
      provider: "soniox",
      startedAt: new Date("2026-12-13T06:00:00Z"),
      completedAt: new Date("2026-12-13T06:00:05Z"),
      result: { model: "stt-async-v6", parameters: {}, segments: [], speakers: [], rawFiles: [] },
    });
    const recording = JSON.parse(readFileSync(join(recordingDir, "recording.json"), "utf8"));
    assert.equal(recording.source.location, "audio/meeting.m4a");
    // audio/ があっても検証を通る
    assert.deepEqual(validateOutputRoot(join(root, "recordings")), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Gemini: 混雑で 503 が返ったら、待ってからやり直す", async (t) => {
  const statuses = [503, 503, 200];
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    const status = statuses.shift()!;
    return new Response(status === 200 ? "{}" : "busy", { status });
  });
  const logs: string[] = [];
  const res = await callGemini("https://example.invalid", {}, "文字起こし", {
    delaysMs: [0, 0],
    log: (m) => logs.push(m),
  });
  assert.equal(res.status, 200);
  assert.equal(fetchMock.mock.callCount(), 3);
  assert.equal(logs.length, 2);

  // やり直しの回数を使い切ったら、エラーにする
  statuses.push(503, 503);
  await assert.rejects(
    callGemini("https://example.invalid", {}, "文字起こし", { delaysMs: [0], log: () => {} }),
    /HTTP 503/,
  );
  // 400 はやり直さない
  statuses.push(400);
  const before = fetchMock.mock.callCount();
  await assert.rejects(
    callGemini("https://example.invalid", {}, "文字起こし", { delaysMs: [0, 0], log: () => {} }),
    /HTTP 400/,
  );
  assert.equal(fetchMock.mock.callCount(), before + 1);
});
