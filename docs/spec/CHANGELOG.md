# 共通出力形式の変更履歴

仕様: [output-format.md](output-format.md)。版の上げ方は仕様の 9 節に従う。

## 1.0 の補足（2026-12-13）

スキーマは変えていない。`schemaVersion` は `1.0` のまま。

- 元の音声を、録音のディレクトリの `audio/` に置いてよいことにした。そのときの `source.location` は、録音のディレクトリからの相対パスにする。
- 録音のディレクトリに、`recording.json` と `transcripts/` 以外のものを置いてよいことにした。読む側はそれらを無視する。

## 1.0（2026-12-13）

最初の版。

- 1 つの録音の下に、文字起こし結果ごとのディレクトリを置く構成にした（`{recordingId}/transcripts/{transcriptId}/`）。
- 録音の情報を `recording.json` に、文字起こし結果の情報を `metadata.json` に分けた。
- セグメントは `transcript.jsonl` に 1 行ずつ書く。必須の項目は `id`、`startMs`、`endMs`、`text`。
- 細かい時刻の単位は `tokens` とした（要件の初期案の `words` から改名）。
- 話者の情報があるときは、セグメントの途中で話者が変わらないように分ける。話者を区別できないときは `speakerId` を書かない。
- サービス固有の情報は `extensions` に、サービス名で始まるキーで入れる。音響イベントもここに入れる。
- 録音日時が分からないときは `recordedAt` を `null` にする。
- 読む側は知らない項目を無視する。
