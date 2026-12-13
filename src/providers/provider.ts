/**
 * 文字起こしのサービスを共通の形で扱うための型。
 * サービスごとの実装は、応答を共通形式（docs/spec/output-format.md）に変換して返す。
 */
import type {
  Cost,
  DiarizationInfo,
  Speaker,
  TranscriptSegment,
} from "../format/types.ts";

export interface TranscribeOptions {
  /** 音声ファイルのパス。 */
  audioPath: string;
  /** 音声の MIME タイプ。例 `audio/mpeg`。 */
  mimeType: string;
  /** 言語の指定（BCP 47）。例 `ja`。省けばサービスの自動判定に任せる。 */
  language?: string;
  /** 話者識別を使うか。 */
  diarization: boolean;
  /** 進み具合を知らせる。 */
  log?: (message: string) => void;
}

export interface RawFile {
  /** `raw/` の下に置くファイル名。 */
  name: string;
  /** そのまま書く内容。秘密の値を含めない。 */
  content: string;
}

export interface ProviderResult {
  model: string;
  modelVersion?: string;
  apiVersion?: string;
  /** リクエストに付けた設定。秘密の値を含めない。 */
  parameters: Record<string, unknown>;
  segments: TranscriptSegment[];
  speakers: Speaker[];
  diarization?: DiarizationInfo;
  cost?: Cost;
  /** サービスが返した音声の長さ。recording.json の durationMs に使う。 */
  audioDurationMs?: number;
  rawFiles: RawFile[];
}

export interface TranscriptionProvider {
  /** `metadata.json` の `transcription.provider` と `transcriptId` に使う名前。 */
  name: string;
  transcribe(options: TranscribeOptions): Promise<ProviderResult>;
}
