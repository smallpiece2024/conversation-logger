/**
 * Gemini Transcribe（https://aistudio.google.com/docs/transcribe）。
 *
 * 流れ: Files API でアップロード → Interactions API で文字起こし → アップロードしたファイルを消す。
 * 話者識別と単語の時刻は逐語（verbatim）モードでだけ使える。話者識別は 1 回 15 分まで。
 * 環境変数 GEMINI_API_KEY が要る。
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { ProviderResult, TranscribeOptions, TranscriptionProvider } from "./provider.ts";
import { buildSegments, durationStringToMs, endsSentence, type SourceToken } from "./segmenter.ts";

const API_ROOT = "https://generativelanguage.googleapis.com";
export const GEMINI_DEFAULT_MODEL = "gemini-transcribe-1";
const POLL_INTERVAL_MS = 3000;

/**
 * gemini-transcribe-1 の有料枠の料金（USD / 100 万トークン）。2026-12-13 に料金ページで確かめた。
 * 無料枠で使ったときも、この料金で見積もる。
 */
const PRICE_PER_MILLION = { input: 1.25, output: 7.5 };

/** 応答の使用量から料金を見積もる。使用量がなければ undefined。 */
export function estimateGeminiCost(interaction: { usage?: { total_input_tokens?: number; total_output_tokens?: number } }) {
  const usage = interaction.usage;
  if (usage?.total_input_tokens === undefined || usage.total_output_tokens === undefined) return undefined;
  const amount =
    (usage.total_input_tokens * PRICE_PER_MILLION.input + usage.total_output_tokens * PRICE_PER_MILLION.output) /
    1_000_000;
  return { amount: Number(amount.toFixed(6)), currency: "USD", estimated: true };
}
const TIMEOUT_MS = 60 * 60 * 1000;

interface WordInfo {
  type: "word_info";
  text?: string;
  speaker?: string;
  language_code?: string;
  start_offset?: string;
  end_offset?: string;
  start_index?: number;
  end_index?: number;
}

/** Interactions API の応答のうち、使う部分。 */
export interface GeminiInteraction {
  id?: string;
  status?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
      annotations?: Array<WordInfo | { type: string }>;
    }>;
  }>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** UTF-8 のバイト位置で文字列を切り出す。 */
function sliceBytes(bytes: Uint8Array, start: number, end?: number): string {
  return decoder.decode(bytes.subarray(start, end));
}

/** Gemini の結果を共通形式のセグメントに変える。 */
export function convertGeminiInteraction(
  interaction: GeminiInteraction,
  options: { language?: string } = {},
): Pick<ProviderResult, "segments" | "speakers"> {
  const tokens: SourceToken[] = [];
  // まとまりのテキストを、元の content.text から切り出すための情報
  const origin = new Map<SourceToken, { bytes: Uint8Array; start?: number; nextStart?: number }>();

  for (const step of interaction.steps ?? []) {
    if (step.type !== undefined && step.type !== "model_output") continue;
    for (const content of step.content ?? []) {
      if (content.type !== undefined && content.type !== "text") continue;
      const bytes = encoder.encode(content.text ?? "");
      const words = (content.annotations ?? []).filter(
        (a): a is WordInfo => a.type === "word_info",
      );
      words.forEach((w, i) => {
        if (w.start_offset === undefined || w.end_offset === undefined) return;
        const next = words[i + 1];
        const text = w.text ?? (w.start_index !== undefined ? sliceBytes(bytes, w.start_index, w.end_index) : "");
        // 単語のあとから次の単語までの間（句読点や空白）に、文の終わりがあるかを見る
        const gap =
          w.end_index !== undefined
            ? sliceBytes(bytes, w.end_index, next?.start_index ?? bytes.length)
            : "";
        const token: SourceToken = {
          text,
          startMs: durationStringToMs(w.start_offset),
          endMs: durationStringToMs(w.end_offset),
          // 1 つの content の最後の単語でも区切る
          breakAfter: endsSentence(text) || /[。．？！?!.]/.test(gap) || next === undefined,
        };
        if (w.speaker !== undefined) token.speakerLabel = w.speaker;
        if (w.language_code !== undefined) token.language = w.language_code;
        tokens.push(token);
        const info: { bytes: Uint8Array; start?: number; nextStart?: number } = { bytes };
        if (w.start_index !== undefined) info.start = w.start_index;
        if (next?.start_index !== undefined) info.nextStart = next.start_index;
        origin.set(token, info);
      });
    }
  }

  const buildOptions: Parameters<typeof buildSegments>[1] = {
    // まとまりの最初の単語から、次のまとまりの最初の単語の手前までを切り出す（句読点を含めるため）
    textOf: (group) => {
      const first = origin.get(group[0]!);
      const last = origin.get(group.at(-1)!);
      if (first?.start === undefined || last === undefined || first.bytes !== last.bytes) {
        return group.map((t) => t.text).join("").trim();
      }
      return sliceBytes(first.bytes, first.start, last.nextStart ?? first.bytes.length).trim();
    },
  };
  if (options.language !== undefined) buildOptions.defaultLanguage = options.language;
  return buildSegments(tokens, buildOptions);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 混雑などで一時的に失敗したときに、もう一度試すまでの待ち時間（ミリ秒）。 */
export const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000];
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

interface RetryOptions {
  delaysMs: readonly number[];
  log: (message: string) => void;
}

export async function call(
  url: string,
  init: RequestInit,
  what: string,
  retry?: RetryOptions,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if (res.ok) return res;
    const text = await res.text();
    const delay = retry?.delaysMs[attempt];
    if (delay !== undefined && RETRYABLE_STATUS.has(res.status)) {
      retry!.log(`Gemini の${what}が一時的に失敗した（HTTP ${res.status}）。${delay / 1000} 秒後にもう一度試す`);
      await sleep(delay);
      continue;
    }
    throw new Error(`Gemini の${what}が失敗した（HTTP ${res.status}）: ${text.slice(0, 500)}`);
  }
}

export function createGeminiProvider(
  env: NodeJS.ProcessEnv = process.env,
  retryDelaysMs: readonly number[] = RETRY_DELAYS_MS,
): TranscriptionProvider {
  return {
    name: "gemini",
    async transcribe(options: TranscribeOptions): Promise<ProviderResult> {
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("GEMINI_API_KEY が設定されていない（.env を確かめる）");
      const model = env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
      const log = options.log ?? (() => {});
      const auth = { "x-goog-api-key": apiKey };
      // 同じ要求を繰り返しても害のない呼び出しだけ、一時的な失敗をやり直す
      const retry: RetryOptions = { delaysMs: retryDelaysMs, log };

      log("Gemini: ファイルをアップロードしている");
      const bytes = readFileSync(options.audioPath);
      const start = await call(
        `${API_ROOT}/upload/v1beta/files`,
        {
          method: "POST",
          headers: {
            ...auth,
            "X-Goog-Upload-Protocol": "resumable",
            "X-Goog-Upload-Command": "start",
            "X-Goog-Upload-Header-Content-Length": String(bytes.length),
            "X-Goog-Upload-Header-Content-Type": options.mimeType,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ file: { display_name: basename(options.audioPath) } }),
        },
        "アップロードの開始",
      );
      const uploadUrl = start.headers.get("x-goog-upload-url");
      if (!uploadUrl) throw new Error("Gemini のアップロード先の URL が返ってこなかった");
      const uploaded = (await (
        await call(
          uploadUrl,
          {
            method: "POST",
            headers: {
              "X-Goog-Upload-Offset": "0",
              "X-Goog-Upload-Command": "upload, finalize",
              "Content-Length": String(bytes.length),
            },
            body: bytes,
          },
          "アップロード",
        )
      ).json()) as { file: { name: string; uri: string; state?: string } };
      const file = uploaded.file;

      try {
        // 処理中の状態が返ったときだけ、使えるようになるまで待つ
        let state = file.state;
        const waitStarted = Date.now();
        while (state === "PROCESSING") {
          if (Date.now() - waitStarted > TIMEOUT_MS) throw new Error("Gemini のファイルの処理が終わらなかった");
          await sleep(POLL_INTERVAL_MS);
          const info = (await (
            await call(`${API_ROOT}/v1beta/${file.name}`, { headers: auth }, "ファイルの確認", retry)
          ).json()) as { state?: string };
          state = info.state;
        }
        if (state === "FAILED") throw new Error("Gemini がファイルを処理できなかった");

        const mode: Record<string, unknown> = { type: "verbatim", timestamp_granularities: ["word"] };
        if (options.diarization) mode.diarization_mode = "speaker";
        const transcriptionConfig: Record<string, unknown> = { mode };
        if (options.language !== undefined) transcriptionConfig.language_codes = [options.language];
        const parameters: Record<string, unknown> = {
          model,
          generation_config: { transcription_config: transcriptionConfig },
        };

        log("Gemini: 文字起こししている");
        let interaction = (await (
          await call(
            `${API_ROOT}/v1beta/interactions`,
            {
              method: "POST",
              headers: { ...auth, "Content-Type": "application/json" },
              body: JSON.stringify({
                ...parameters,
                input: [{ type: "audio", uri: file.uri, mime_type: options.mimeType }],
              }),
            },
            "文字起こし",
            retry,
          )
        ).json()) as GeminiInteraction;

        const started = Date.now();
        while (interaction.status !== undefined && interaction.status !== "completed") {
          if (interaction.status === "failed" || interaction.status === "cancelled") {
            throw new Error(`Gemini の文字起こしが ${interaction.status} で終わった`);
          }
          if (interaction.id === undefined) throw new Error("Gemini の応答に id がない");
          if (Date.now() - started > TIMEOUT_MS) throw new Error("Gemini の文字起こしが時間内に終わらなかった");
          log(`Gemini: 処理を待っている（${interaction.status}）`);
          await sleep(POLL_INTERVAL_MS);
          interaction = (await (
            await call(`${API_ROOT}/v1beta/${interaction.id}`, { headers: auth }, "状態の確認", retry)
          ).json()) as GeminiInteraction;
        }

        const converted = convertGeminiInteraction(
          interaction,
          options.language === undefined ? {} : { language: options.language },
        );
        const result: ProviderResult = {
          model,
          parameters,
          ...converted,
          rawFiles: [
            { name: "interaction.json", content: JSON.stringify(interaction, null, 2) + "\n" },
          ],
        };
        if (options.diarization) result.diarization = { source: "transcription" };
        const cost = estimateGeminiCost(interaction as { usage?: { total_input_tokens?: number; total_output_tokens?: number } });
        if (cost !== undefined) result.cost = cost;
        return result;
      } finally {
        await call(`${API_ROOT}/v1beta/${file.name}`, { method: "DELETE", headers: auth }, "ファイルの削除").catch(
          (e: Error) => log(e.message),
        );
      }
    },
  };
}
