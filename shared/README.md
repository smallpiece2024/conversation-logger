# shared

conversation-logger から、下流のリポジトリ（conversation-research、conversation-graph など）へ結果を渡す共有フォルダ。このファイル以外は git で管理しない。

## 構成

```text
shared/
  transcripts/                       conversation-logger だけが書く。下流は読むだけ
    {recordingId}/
      recording.json                 録音の情報（録音日時、題、長さなど）
      transcripts/
        {transcriptId}/
          metadata.json              文字起こしの情報（サービス、日時、話者の一覧）
          transcript.jsonl           発言。1 行に 1 セグメント
  research/                          conversation-research が書く（中身はそちらで決める）
  graph/                             conversation-graph が書く（中身はそちらで決める）
```

各リポジトリは自分のフォルダにだけ書き、ほかのフォルダは読むだけにする。

## 下流のリポジトリとの約束

- 中身は [共通出力形式の仕様](../docs/spec/output-format.md) に従う。版は各ファイルの `schemaVersion` で分かる。検証には [schema/v1/](../schema/v1/) の JSON Schema を使える。
- 公開した文字起こし結果（`{transcriptId}/` の中）は書き換えない。直した版は、新しい `transcriptId` に `derivedFrom` を付けて公開する。処理済みの `transcriptId` を覚えておけば、新しいものだけを処理できる。
- `recording.json` は、録音日時を後から入れるなどで更新することがある。
- 文字起こし結果は一時フォルダに書いてから名前を変えて公開するので、`transcripts/{transcriptId}/` が見えた時点で中身はそろっている。
- 次のものは公開しない: 元の音声、サービスの生の応答（`raw/`）、比較の報告。そのため、公開した `metadata.json` には `rawFiles` がない。`recording.json` の `source.location` も、作業場所の中を指していたものは外してある。

## 公開のしかた

conversation-logger のリポジトリで実行する。

```sh
npm run share -- --recording-id <録音のID>                                 # いちばん新しい結果を公開する
npm run share -- --recording-id <録音のID> --transcript-id <transcriptId>  # 結果を選んで公開する
```

公開する前に、仕様に合っているかを確かめる。合っていなければ公開しない。派生版を選ぶと、`derivedFrom` の元も一緒に公開する。
