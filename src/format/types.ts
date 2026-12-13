/**
 * conversation-logger の共通出力形式（スキーマ 1.x）の型定義。
 *
 * 仕様: docs/spec/output-format.md
 * 検証用のスキーマ: schema/v1/
 */

/** スキーマの版。`メジャー.マイナー` の形。 */
export type SchemaVersion = `1.${number}`;

/** `transcript.jsonl` の 1 行。 */
export interface TranscriptSegment {
  /** 1 つの文字起こし結果の中で一意な ID。例 `seg-000001`。 */
  id: string;
  /** 音声の先頭を 0 としたミリ秒の整数。 */
  startMs: number;
  /** ミリ秒の整数。`startMs` 以上。 */
  endMs: number;
  /** API が返した表示用のテキスト。フィラーや相づちも消さずに残す。 */
  text: string;

  /** 話者の ID。例 `speaker-001`。話者を区別できないときは書かない。 */
  speakerId?: string;
  /** BCP 47 の言語タグ。例 `ja`、`en-US`。 */
  language?: string;
  /** 0〜1。API が 0〜1 の値を返すときだけ書く。異なる API の値は比べられない。 */
  confidence?: number;

  /** API が返した時刻付きの最小の単位。単語、文字、サブワードのいずれでもよい。 */
  tokens?: TranscriptToken[];

  /** API 固有の情報。キーはサービス名で始める（例 `elevenlabs.audioEvent`）。 */
  extensions?: Extensions;
}

export interface TranscriptToken {
  text: string;
  startMs: number;
  endMs: number;
  confidence?: number;
}

/** `transcripts/{transcriptId}/metadata.json`。 */
export interface TranscriptMetadata {
  schemaVersion: SchemaVersion;
  transcriptId: string;
  recordingId: string;
  /** 主な言語。BCP 47。 */
  language?: string;
  /** この結果を書いた日時。ISO 8601、タイムゾーン付き。 */
  createdAt: string;

  transcription: TranscriptionInfo;
  diarization?: DiarizationInfo;

  /** 話者の一覧。話者を区別できないときは空の配列。 */
  speakers: Speaker[];

  /** 手で直した版など、別の文字起こし結果から作ったときの元。 */
  derivedFrom?: DerivedFrom;

  /** `transcript.jsonl` の行数。 */
  segmentCount: number;
  /** `raw/` に置いたファイルの名前。 */
  rawFiles?: string[];

  extensions?: Extensions;
}

export interface TranscriptionInfo {
  /** サービスの名前。例 `soniox`、`google-cloud-speech`、`amazon-transcribe`。 */
  provider: string;
  model: string;
  modelVersion?: string;
  apiVersion?: string;
  /** リクエストに付けた設定。秘密の値は入れない。 */
  parameters?: Record<string, unknown>;
  startedAt: string;
  completedAt: string;
  processingMs?: number;
  cost?: Cost;
  /** 音声を分けて送ったか。 */
  chunked?: boolean;
}

export interface Cost {
  amount: number;
  /** ISO 4217 の通貨コード。例 `USD`。 */
  currency: string;
  /** 料金表から見積もった値なら true、請求の実績なら false。 */
  estimated: boolean;
}

export interface DiarizationInfo {
  /** `transcription`: 文字起こしの API の機能。`separate`: 別のサービス。 */
  source: "transcription" | "separate";
  provider?: string;
  model?: string;
}

export interface Speaker {
  /** 例 `speaker-001`。 */
  id: string;
  /** API が返した元のラベル。例 `A`、`spk_1`、`0`。 */
  sourceLabel?: string;
}

export interface DerivedFrom {
  transcriptId: string;
  method: "manual-edit" | "reformat" | "other";
  note?: string;
}

/** `{recordingId}/recording.json`。 */
export interface Recording {
  schemaVersion: SchemaVersion;
  recordingId: string;
  title?: string;
  /** 録音日時。ISO 8601、タイムゾーン付き。分からなければ null。処理日時で代用しない。 */
  recordedAt: string | null;
  durationMs?: number;
  source: RecordingSource;
  extensions?: Extensions;
}

export interface RecordingSource {
  type: "audio" | "video";
  fileName?: string;
  /** 例 `mp3`。 */
  format?: string;
  /** 元の音声の SHA-256。16 進数の小文字 64 文字。 */
  sha256?: string;
  /** 置き場所（パスや URL）。秘密の値を含めない。 */
  location?: string;
  /** 取得元（番組名、会議名など）。 */
  origin?: string;
  sampleRateHz?: number;
  channels?: number;
  /** 利用許諾やライセンス。 */
  license?: string;
}

export type Extensions = Record<string, unknown>;
