# outbox

文字起こし結果を、このリポジトリの外へ持ち出すために書き出すフォルダ。誰がどう読むかは、このリポジトリでは扱わない。このファイル以外は git で管理しない。

作業場所の `recordings/` には、音声、サービスの生の応答、やり直した結果、比較の報告などが混ざっている。outbox/ には、選んだ結果だけを決まった形で置く。

## 構成

```text
outbox/
  {recordingId}/
    recording.json                   録音の情報（録音日時、題、長さなど）
    transcripts/
      {transcriptId}/
        metadata.json                文字起こしの情報（サービス、日時、話者の一覧）
        transcript.jsonl             発言。1 行に 1 セグメント
  .staging/                          書き出しの途中だけ現れる一時フォルダ
```

## 中身について決めていること

- 形式は [共通出力形式の仕様](../docs/spec/output-format.md) に従う。版は各ファイルの `schemaVersion` で分かり、[schema/v1/](../schema/v1/) の JSON Schema で検証できる。
- 書き出した文字起こし結果（`{transcriptId}/` の中）は書き換えない。直した版は、新しい `transcriptId` に `derivedFrom` を付けて書き出す。
- `recording.json` は、録音日時を後から入れたときなどに更新する。
- 文字起こし結果は `.staging/` に書いてから名前を変えて置く。`transcripts/{transcriptId}/` が見えた時点で、中身はそろっている。名前が `.` で始まるものは、仕様により読むときに無視する。
- 音声、サービスの生の応答（`raw/`）、比較の報告は書き出さない。そのため、`metadata.json` には `rawFiles` がない。`recording.json` の `source.location` も、作業場所の中を指していたものは外してある。

## 書き出し方

```sh
npm run outbox -- --recording-id <録音のID>                                 # いちばん新しい結果を書き出す
npm run outbox -- --recording-id <録音のID> --transcript-id <transcriptId>  # 結果を選んで書き出す
```

書き出す前に、仕様に合っているかを確かめる。合っていなければ書き出さない。派生版を選ぶと、`derivedFrom` の元も一緒に書き出す。
