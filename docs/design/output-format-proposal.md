# 共通出力形式の設計案（スキーマ 1.0 の案）

状態: 合意済み（2026-12-13）。仕様は [docs/spec/output-format.md](../spec/output-format.md) が正で、この文書は経緯の記録として残す。作成日: 2026-12-13。

合意のときに受けた指摘: サービスによっては話者を区別できない。そのため、下の 4 の「セグメントの途中で話者が変わらないようにする」は、話者の情報があるときだけの規則とし、話者を区別できないときはサービスのセグメントをそのまま使う、と仕様に明記した。音響イベントは、1.0 では `extensions` に入れることにした。

[docs/requirements.md](../requirements.md) の初期案を出発点に、[調査結果](../research/2026-12-transcription-research.md) を踏まえて直した案である。合意したら、この文書を仕様書に書き直し、TypeScript の型定義、JSON Schema、サンプルデータを作る。

## 初期案から変えるところ

| # | 変更 | 理由 | 下流への影響 |
|---|---|---|---|
| 1 | 1 つの録音の下に、文字起こし結果ごとのディレクトリを作る | 初期案の構成では、同じ録音を 2 回文字起こしすると上書きになる。要件の 11 節と合わない | 下流は `transcripts/{transcriptId}/` を読む。どの文字起こしを使うかを選ぶ必要がある |
| 2 | 録音の情報（`recording.json`）と文字起こしの情報（`metadata.json`）を分ける | 録音日時や音声のハッシュ値は、文字起こしを何回しても変わらない。同じ値を毎回書くと食い違いが起きる | 録音日時は `recording.json` から読む |
| 3 | `words` を `tokens` に改める | 日本語では、API が返す細かい単位は単語ではなく、文字やサブワードであることが多い。`words` という名前は誤解を招く | 名前が変わるだけで、中身の構造は同じ |
| 4 | セグメントの途中で話者が変わらないことを保証する | トークンごとに話者が付く API がある。下流が毎回トークンを調べなくても、セグメントの `speakerId` だけで話者が分かるようにする | 下流はセグメント単位で話者を扱える |
| 5 | 知らない項目を読み飛ばす規則と、`extensions` を足す | API 固有の情報や将来の項目を足しても、下流を壊さないようにする | 下流は知らない項目を無視するように作る |
| 6 | 分からない録音日時を `null` で明示する | 「分からない」と「書き忘れ」を区別する（要件の 9 節） | 下流は `null` を「不明」として扱う |

変えないところ: JSON Lines、UTF-8（BOM なし）、LF、ミリ秒の整数による時刻、セグメントの時間の重なりを許すこと、`recordingId` と `transcriptId` を分けること、`schemaVersion` を持つこと、`raw/` に API の生の出力を残すこと。

## ファイル構成

```text
output/
  {recordingId}/
    recording.json                 録音の情報（文字起こしの回数によらず 1 つ）
    transcripts/
      {transcriptId}/
        metadata.json              この文字起こし結果の情報
        transcript.jsonl           共通形式のセグメント
        raw/                       API の生の応答（任意）
          response-0001.json
```

- 元の音声は複製しない。`recording.json` の `source` に、ハッシュ値と置き場所を書く。
- 1 つの文字起こし結果のファイルは、書き終えたあとに変えない。作り直すときは、新しい `transcriptId` で別のディレクトリを作る。手で直した版も、別の `transcriptId` にして `derivedFrom` で元の版を指す。

### 識別子

- `recordingId`: 利用者が付ける。英小文字、数字、ハイフンで書く（例: `radio-2026-12-13`）。ディレクトリ名に使う。
- `transcriptId`: システムが付ける。`{処理開始の UTC 日時}-{サービス名}` の形にする（例: `20261213T060000Z-soniox`）。並べると時系列になり、どのサービスの結果かが名前から分かる。同じ秒に同じサービスで 2 回動かしたときは、末尾に `-2` を足す。
- セグメントの `id`: 1 つの文字起こし結果の中で一意。`seg-000001` から順に振る。
- 下流からの参照: `recordingId`、`transcriptId`、セグメントの `id` の 3 つの組で 1 つのセグメントが決まる。時刻（`startMs`、`endMs`）は、別の文字起こし結果との間で対応づけるときに使う。

## transcript.jsonl

1 行に 1 つのセグメントを、`startMs` の小さい順に書く。`startMs` が同じなら、`endMs` の小さい順、次に `id` の順にする。

```typescript
interface TranscriptSegment {
  id: string;            // 例 "seg-000001"
  startMs: number;       // 整数。音声の先頭を 0 とする
  endMs: number;         // 整数。startMs 以上
  text: string;          // API が返した表示用のテキスト

  speakerId?: string;    // 例 "speaker-001"。metadata.json の speakers にある ID
  language?: string;     // BCP 47 の言語タグ。例 "ja"、"en-US"
  confidence?: number;   // 0〜1。API が 0〜1 の値を返すときだけ書く

  tokens?: TranscriptToken[];

  extensions?: Record<string, unknown>;  // API 固有の情報。キーはサービス名で始める
}

interface TranscriptToken {
  text: string;          // API が返した最小の時刻付きの単位。単語、文字、サブワードのいずれでもよい
  startMs: number;
  endMs: number;
  confidence?: number;
}
```

### 例

```jsonl
{"id":"seg-000001","startMs":0,"endMs":2350,"text":"えー、それでは始めます。","speakerId":"speaker-001","language":"ja","tokens":[{"text":"えー","startMs":0,"endMs":620},{"text":"、","startMs":620,"endMs":620},{"text":"それでは","startMs":700,"endMs":1400},{"text":"始めます","startMs":1400,"endMs":2200},{"text":"。","startMs":2200,"endMs":2350}]}
{"id":"seg-000002","startMs":2100,"endMs":2900,"text":"はい。","speakerId":"speaker-002","language":"ja"}
```

2 行目は 1 行目と時間が重なっている（相づち）。重なりは許す。

### 変換の規則

各 API の出力を共通形式に変えるときは、次の規則に従う。

- **時刻**: 秒の小数などは、ミリ秒に直して四捨五入する。`endMs` が `startMs` より小さくなったら、`endMs` を `startMs` にそろえる。
- **セグメントの区切り**: API が返したセグメントをそのまま使う。ただし、セグメントの途中で話者が変わるときは、話者が変わるところで分ける。API がセグメントを返さずトークンだけを返すときは、話者が変わるところと、API が文の終わりとして返した区切りで分ける。
- **テキスト**: API が返した表示用のテキストを、そのまま `text` に入れる。フィラー、言い直し、相づちを消さない。API に逐語（verbatim）のモードがあれば使う。整形した版を作るときは、別の文字起こし結果にする。
- **トークン**: API が時刻付きの細かい単位を返すときだけ書く。返さないときは `tokens` を省く。トークンの `text` をつなげたものが、セグメントの `text` と一致するとは限らない（空白や句読点の扱いが API によって違う）。
- **話者**: API のラベル（`A`、`spk_1`、`0` など）を、最初に現れた順に `speaker-001`、`speaker-002` と付け替える。元のラベルは `metadata.json` の `speakers[].sourceLabel` に残す。話者識別をしないときは、`speakerId` を省き、`speakers` を空の配列にする。
- **信頼度**: API が 0〜1 の値を返すときだけ書く。それ以外の形（対数など）は、`extensions` に入れる。異なる API の値は比べられない。
- **API 固有の情報**: 共通の項目にない情報（音響イベント、読みに近い形のテキストなど）は、`extensions` にサービス名で始まるキーで入れる（例: `"elevenlabs.audioEvent"`）。すべての情報は `raw/` にも残る。

## metadata.json

```typescript
interface TranscriptMetadata {
  schemaVersion: string;           // "1.0"
  transcriptId: string;
  recordingId: string;
  language?: string;               // 主な言語。BCP 47
  createdAt: string;               // この結果を書いた日時。ISO 8601、タイムゾーン付き

  transcription: {
    provider: string;              // 例 "soniox"、"google-cloud-speech"、"amazon-transcribe"
    model: string;                 // 例 "stt-async-v3"
    modelVersion?: string;         // API が版を返すとき
    apiVersion?: string;
    parameters?: Record<string, unknown>;  // リクエストに付けた設定。秘密の値は入れない
    startedAt: string;
    completedAt: string;
    processingMs?: number;
    cost?: { amount: number; currency: string; estimated: boolean };
    chunked?: boolean;             // 音声を分けて送ったか
  };

  diarization?: {
    source: "transcription" | "separate";  // 文字起こしの API の機能か、別のサービスか
    provider?: string;             // source が separate のとき
    model?: string;
  };

  speakers: Array<{
    id: string;                    // "speaker-001"
    sourceLabel?: string;          // API が返した元のラベル
  }>;

  derivedFrom?: {
    transcriptId: string;          // 手で直した版などの元
    method: "manual-edit" | "reformat" | "other";
    note?: string;
  };

  segmentCount: number;
  rawFiles?: string[];             // raw/ に置いたファイルの名前

  extensions?: Record<string, unknown>;
}
```

## recording.json

```typescript
interface Recording {
  schemaVersion: string;           // "1.0"
  recordingId: string;
  title?: string;
  recordedAt: string | null;       // 録音日時。分からなければ null。処理日時で代用しない
  durationMs?: number;

  source: {
    type: "audio" | "video";
    fileName?: string;
    format?: string;               // 例 "mp3"
    sha256?: string;               // 元の音声のハッシュ値。同じ音声かどうかの確認に使う
    location?: string;             // 置き場所（パスや URL）。秘密の値を含めない
    origin?: string;               // 取得元（番組名、会議名など）
    sampleRateHz?: number;
    channels?: number;
    license?: string;              // 利用許諾やライセンス
  };

  extensions?: Record<string, unknown>;
}
```

## 版の管理と互換性

- `schemaVersion` は `メジャー.マイナー` の形にする。
  - 項目を足すだけの変更はマイナーを上げる（`1.0` から `1.1`）。古い下流もそのまま読める。
  - 項目の削除、名前や意味の変更はメジャーを上げる（`1.x` から `2.0`）。下流の改修が要る。
- 読む側は、知らない項目を無視する。書く側は、マイナーの変更で既存の項目の意味を変えない。
- 変更履歴は `docs/spec/CHANGELOG.md` に残す。

## 派生形式

共通形式から次を作れるようにする。初期の実装では、TXT と WebVTT から始める案とする。

| 形式 | 作り方 |
|---|---|
| TXT | セグメントを時刻の順に、話者と一緒に 1 行ずつ書く |
| WebVTT | 1 セグメントを 1 つの cue にし、話者を `<v speaker-001>` で書く |
| SRT | 1 セグメントを 1 つの字幕にする。話者は本文の先頭に書く |
| RTTM | 話者ごとの区間を書く。話者識別の評価に使う |
| CTM | トークンを 1 行ずつ書く。精度の評価に使う |
| CSV、Markdown、JSON | 必要になったら作る |

## リアルタイムへの拡張

初期の対象にしないが、上の形式を壊さずに足せることを確かめた。

- 確定した結果は、同じ `transcript.jsonl` の形で書く。
- 暫定の結果、訂正、更新、結果の届いた時刻は、別のファイル（例: `events.jsonl`）に、イベントを起きた順に書く。セグメントの `id` で `transcript.jsonl` の行と対応づける。

## 残っている論点

- 音響イベント（笑い声、拍手、音楽）を、`extensions` ではなく共通の項目として持つか。下流の会話の分析で使うなら、共通の項目にする価値がある。
- 長い音声を分けて送ったとき、分割の前後で話者の番号をどうつなぐか。初期の実装では、分割せずに送れる API を優先する案とする。

## 次の段階

合意したら、次を作る。

1. `docs/spec/output-format.md`: この案を仕様書として書き直したもの
2. TypeScript の型定義
3. JSON Schema（`recording.json`、`metadata.json`、`transcript.jsonl` の 1 行）
4. サンプルデータ（話者あり、話者なし、時間の重なりあり）
5. `docs/spec/CHANGELOG.md`

あわせて、候補の API（Soniox、Google の Chirp 3 か Gemini、Amazon Transcribe など）を、実際の日本語の音声で比べる評価を行う。
