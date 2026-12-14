# conversation-logger
会議などを文字起こしして、別のシステムが利用しやすい形にする

## サービス情報

| 項目 | 内容 |
|---|---|
| サービス名 | conversation-logger |
| 段階 | 開発中 |
| GitHub リポジトリ | https://github.com/smallpiece2024/conversation-logger |
| URL | 未定 |
| インフラ | Soniox、Gemini API |
| 説明 | 会議などを文字起こしして、別のシステムが利用しやすい形にする |
| 公開日 | 未公開 |
| UptimeRobot monitor ID | なし |

## 文書

- [プロジェクトの目的と設計方針](docs/requirements.md): 目的、設計思想、出力形式の初期案、開発の進め方
- [文字起こしの調査結果（2026-12）](docs/research/2026-12-transcription-research.md): 既存の形式、クラウド API の比較、話者識別、精度、コスト
- [共通出力形式の仕様（スキーマ 1.0）](docs/spec/output-format.md): 下流のシステムが読む出力の形式。[変更履歴](docs/spec/CHANGELOG.md)
- [共通出力形式の設計案](docs/design/output-format-proposal.md): 仕様を決めるまでの経緯

## インフラ

| サービス | 用途 | 設定の場所 |
|---|---|---|
| Soniox | 音声の文字起こしと話者識別（非同期 API） | 環境変数 `SONIOX_API_KEY`、`SONIOX_REGION`、`SONIOX_MODEL`（`.env`） |
| Gemini API（Gemini Transcribe） | 音声の文字起こしと話者識別（候補から外した。下を参照） | 環境変数 `GEMINI_API_KEY`、`GEMINI_MODEL`（`.env`） |

既定は Soniox で、`--provider` で選び直せる。どちらを使っても、出力は同じ形式になる。Gemini Transcribe は、混雑すると長い音声を受け付けなくなり（2026-12-13 の評価で 5〜8 分の音声が 4 本とも HTTP 503）、製品で当てにできないので候補から外した。呼び出しのコードは残しているが、使わないなら `GEMINI_API_KEY` は空のままでよい。音声はアップロードして処理し、処理が終わったらサービス側のファイルを消す。

## セットアップ

Node.js 24 以上が要る。

```sh
npm install
cp .env.example .env    # .env を開き、使うサービスの API キーを埋める
```

API キーの発行場所は `.env.example` に書いてある。

## 使い方

音声と文字起こしの結果は、録音ごとに `recordings/{recordingId}/` にまとめる。置き方は [recordings/README.md](recordings/README.md) に書いた。`recordings/` の中身は git で管理しない。

```sh
# recordings/meeting-2026-12-13/audio/ に音声ファイルを 1 つ置いてから
npm run transcribe -- --recording-id meeting-2026-12-13 --recorded-at 2026-12-13T10:00:00+09:00
```

- `--provider`: `soniox`（既定）か `gemini`
- `--recording-id`: 録音の ID。英小文字、数字、ハイフンで書く。同じ録音を別のサービスで文字起こしするときは、同じ ID を使う
- `--input`: 音声ファイル。省けば `recordings/{recordingId}/audio/` にある 1 つを使う。ほかの場所の音声を指定したときは、音声を複製せず、結果だけを `recordings/` に書く
- `--recorded-at`: 録音日時。分からなければ省く（不明として記録する）
- `--language`: 既定は `ja`。`auto` でサービスの自動判定に任せる
- `--no-diarization`: 話者識別を使わない
- `--output`: 出力のルート。既定は `recordings/`

Gemini で話者識別を使えるのは、1 回 15 分までの音声である。

### 下流のリポジトリに渡す

conversation-research や conversation-graph には、`recordings/` を直接読ませず、共有フォルダ `shared/transcripts/` に公開して渡す。公開するのは `recording.json`、`metadata.json`、`transcript.jsonl` だけで、音声やサービスの生の応答は出さない。

```sh
npm run share -- --recording-id 20261212-ai-quest2                                         # いちばん新しい結果を公開する
npm run share -- --recording-id 20261212-ai-quest2 --transcript-id 20261213T134712Z-soniox   # 結果を選んで公開する
```

- 公開する前に仕様に合っているかを確かめ、合っていなければ公開しない。
- 公開した結果は書き換えない。同じ結果をもう一度公開しようとしても飛ばす。
- 共有フォルダの構成と、下流のリポジトリとの約束は [shared/README.md](shared/README.md) に書いた。`shared/` の中身は git で管理しない。

### 結果を比べる

```sh
npm run compare -- recordings/<recordingId>/transcripts/<transcriptId> recordings/<recordingId>/transcripts/<transcriptId> --out recordings/<recordingId>/reports/compare.md
```

同じ録音の文字起こし結果を、時間の区切りごとに並べた Markdown を書く。`--reference <正解のテキストファイル>` を渡すと、各結果の文字の誤り率（CER）も出す。

### 派生形式に変える

```sh
npm run export -- --format txt recordings/<recordingId>/transcripts/<transcriptId> --out recordings/<recordingId>/reports/transcript.txt
npm run export -- --format vtt recordings/<recordingId>/transcripts/<transcriptId> --out recordings/<recordingId>/reports/transcript.vtt
```

## 開発

```sh
npm run check                          # 型検査、サンプルの検証、テスト
npm run validate -- <出力のルート>     # 出力が仕様に従っているかを確かめる
```

| 場所 | 内容 |
|---|---|
| `src/format/types.ts` | 共通出力形式の TypeScript の型定義 |
| `schema/v1/` | 検証用の JSON Schema |
| `recordings/` | 録音ごとの音声と文字起こしの結果。このリポジトリの作業場所（git で管理しない） |
| `shared/` | 下流のリポジトリに渡す共有フォルダ（git で管理しない） |
| `samples/output/` | サンプルデータ |
| `src/validate/` | 出力の検証 |
| `src/providers/` | サービスごとの呼び出しと、共通形式への変換 |
| `src/output/` | 共通形式での書き出し |
| `src/export/` | 派生形式（TXT、WebVTT）への変換 |
| `src/evaluate/` | 結果の比較と CER の計算 |
| `src/cli/` | コマンド |
