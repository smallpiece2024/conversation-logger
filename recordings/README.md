# recordings

録音ごとに、音声ファイルと文字起こしの結果をまとめて置くディレクトリ。このファイル以外は git で管理しない（`.gitignore` で外している）。

## 置き方

```text
recordings/
  {recordingId}/                 録音の ID。英小文字、数字、ハイフン（例 meeting-2026-12-13）
    audio/                       元の音声。ここに 1 つ置く
      meeting.m4a
    recording.json               録音の情報（文字起こしを実行すると作られる）
    transcripts/                 文字起こしの結果（サービスごと、実行ごとに 1 つ）
      {transcriptId}/
    reports/                     比較の報告など、人が読むもの（任意）
    reference.txt                正しい書き起こし（任意。あれば比較で文字誤り率を出せる）
```

`recording.json` と `transcripts/` の形は [共通出力形式の仕様](../docs/spec/output-format.md) に従う。

## 手順

1. `recordings/{recordingId}/audio/` を作り、音声ファイルを 1 つ置く。
2. 文字起こしする。`--input` を省くと `audio/` の音声を使う。

   ```bash
   npm run transcribe -- --recording-id meeting-2026-12-13    # 既定は Soniox。--provider で選び直せる
   ```

3. 必要なら、同じ録音の文字起こし結果どうしを比べる。

   ```bash
   npm run compare -- recordings/meeting-2026-12-13/transcripts/<transcriptId> recordings/meeting-2026-12-13/transcripts/<transcriptId> --reference recordings/meeting-2026-12-13/reference.txt --out recordings/meeting-2026-12-13/reports/compare.md
   ```

4. 下流のリポジトリに渡す結果を、共有フォルダ `shared/transcripts/` に公開する。下流は `recordings/` を読まない（[shared/README.md](../shared/README.md)）。

   ```bash
   npm run share -- --recording-id meeting-2026-12-13
   ```
