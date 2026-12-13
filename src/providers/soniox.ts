/**
 * Soniox の非同期文字起こし（https://docs.soniox.com/）。
 *
 * 流れ: ファイルをアップロード → 文字起こしのジョブを作る → 終わるまで待つ
 * → 結果を取る → アップロードしたファイルとジョブを消す。
 * 環境変数 SONIOX_API_KEY が要る。
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { ProviderResult, TranscribeOptions, TranscriptionProvider } from "./provider.ts";
import { buildSegments, endsSentence, type SourceToken } from "./segmenter.ts";

const REGIONS = ["eu", "jp", "in"] as const;

/** プロジェクトの地域に合わせた API の接続先。地域を指定しなければ US。 */
export function sonioxApiBase(region: string | undefined): string {
  if (region === undefined || region === "" || region === "us") return "https://api.soniox.com/v1";
  if (!(REGIONS as readonly string[]).includes(region)) {
    throw new Error(`SONIOX_REGION は us、${REGIONS.join("、")} のいずれか: ${region}`);
  }
  return `https://api.${region}.soniox.com/v1`;
}

export const SONIOX_DEFAULT_MODEL = "stt-async-v6";
const POLL_INTERVAL_MS = 2000;

/** 非同期の文字起こしの料金（USD / 時間）。2026-12-13 に料金ページで確かめた。話者識別は追加料金なし。 */
const PRICE_PER_HOUR = 0.1;

export function estimateSonioxCost(audioDurationMs: number) {
  const amount = (audioDurationMs / 3_600_000) * PRICE_PER_HOUR;
  return { amount: Number(amount.toFixed(6)), currency: "USD", estimated: true };
}
const TIMEOUT_MS = 60 * 60 * 1000;

/** GET /v1/transcriptions/{id}/transcript の応答のうち、使う部分。 */
export interface SonioxTranscript {
  id?: string;
  text?: string;
  tokens: Array<{
    text: string;
    start_ms: number;
    end_ms: number;
    confidence?: number;
    speaker?: string | number;
    language?: string;
  }>;
}

/** Soniox の結果を共通形式のセグメントに変える。 */
export function convertSonioxTranscript(
  transcript: SonioxTranscript,
  options: { language?: string } = {},
): Pick<ProviderResult, "segments" | "speakers"> {
  const tokens = transcript.tokens;
  const source: SourceToken[] = tokens.map((t, i) => {
    const next = tokens[i + 1];
    const text = t.text;
    // 英語などの "." は、次のトークンが空白で始まるか最後のときだけ文の終わりとみなす（小数点と区別する）
    const periodEnds =
      /\.$/.test(text) && (next === undefined || /^\s/.test(next.text));
    const token: SourceToken = {
      text,
      startMs: Math.round(t.start_ms),
      endMs: Math.round(t.end_ms),
      breakAfter: endsSentence(text) || periodEnds,
    };
    if (t.confidence !== undefined) token.confidence = t.confidence;
    if (t.speaker !== undefined && t.speaker !== null) token.speakerLabel = String(t.speaker);
    if (t.language !== undefined) token.language = t.language;
    return token;
  });
  const buildOptions = options.language === undefined ? {} : { defaultLanguage: options.language };
  return buildSegments(source, buildOptions);
}

class SonioxClient {
  private readonly apiKey: string;
  private readonly apiBase: string;

  constructor(apiKey: string, apiBase: string) {
    this.apiKey = apiKey;
    this.apiBase = apiBase;
  }

  async request(method: string, path: string, body?: BodyInit, json?: unknown): Promise<unknown> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.apiKey}` };
    let payload = body;
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(json);
    }
    const init: RequestInit = { method, headers };
    if (payload !== undefined) init.body = payload;
    const res = await fetch(`${this.apiBase}${path}`, init);
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Soniox ${method} ${path} が失敗した（HTTP ${res.status}）: ${text.slice(0, 500)}`);
    }
    return text === "" ? undefined : JSON.parse(text);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createSonioxProvider(env: NodeJS.ProcessEnv = process.env): TranscriptionProvider {
  return {
    name: "soniox",
    async transcribe(options: TranscribeOptions): Promise<ProviderResult> {
      const apiKey = env.SONIOX_API_KEY;
      if (!apiKey) throw new Error("SONIOX_API_KEY が設定されていない（.env を確かめる）");
      const model = env.SONIOX_MODEL || SONIOX_DEFAULT_MODEL;
      const client = new SonioxClient(apiKey, sonioxApiBase(env.SONIOX_REGION));
      const log = options.log ?? (() => {});

      log("Soniox: ファイルをアップロードしている");
      const form = new FormData();
      const bytes = readFileSync(options.audioPath);
      form.append("file", new Blob([bytes], { type: options.mimeType }), basename(options.audioPath));
      const file = (await client.request("POST", "/files", form)) as { id: string };

      const parameters: Record<string, unknown> = {
        model,
        enable_speaker_diarization: options.diarization,
        enable_language_identification: true,
      };
      if (options.language !== undefined) parameters.language_hints = [options.language];

      let transcriptionId: string | undefined;
      try {
        log("Soniox: 文字起こしのジョブを作っている");
        const created = (await client.request("POST", "/transcriptions", undefined, {
          ...parameters,
          file_id: file.id,
        })) as { id: string };
        transcriptionId = created.id;

        const started = Date.now();
        let job: Record<string, unknown>;
        for (;;) {
          job = (await client.request("GET", `/transcriptions/${transcriptionId}`)) as Record<string, unknown>;
          const status = job.status;
          if (status === "completed") break;
          if (status === "failed" || status === "error") {
            throw new Error(`Soniox の文字起こしが失敗した: ${String(job.error_type ?? "")} ${String(job.error_message ?? "")}`);
          }
          if (Date.now() - started > TIMEOUT_MS) throw new Error("Soniox の文字起こしが時間内に終わらなかった");
          log(`Soniox: 処理を待っている（${String(status)}）`);
          await sleep(POLL_INTERVAL_MS);
        }

        const transcript = (await client.request(
          "GET",
          `/transcriptions/${transcriptionId}/transcript`,
        )) as SonioxTranscript;
        const converted = convertSonioxTranscript(
          transcript,
          options.language === undefined ? {} : { language: options.language },
        );
        const result: ProviderResult = {
          model,
          parameters,
          ...converted,
          rawFiles: [
            { name: "transcription.json", content: JSON.stringify(job, null, 2) + "\n" },
            { name: "transcript.json", content: JSON.stringify(transcript, null, 2) + "\n" },
          ],
        };
        if (options.diarization) result.diarization = { source: "transcription" };
        if (typeof job.audio_duration_ms === "number") {
          result.audioDurationMs = job.audio_duration_ms;
          result.cost = estimateSonioxCost(job.audio_duration_ms);
        }
        return result;
      } finally {
        // 結果は raw/ に残すので、Soniox 側のデータは消す
        if (transcriptionId !== undefined) {
          await client.request("DELETE", `/transcriptions/${transcriptionId}`).catch((e: Error) =>
            log(`Soniox: ジョブを消せなかった: ${e.message}`),
          );
        }
        await client.request("DELETE", `/files/${file.id}`).catch((e: Error) =>
          log(`Soniox: ファイルを消せなかった: ${e.message}`),
        );
      }
    },
  };
}
