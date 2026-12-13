# conversation-logger
会議などを文字起こしして、別のシステムが利用しやすい形にする

## サービス情報

| 項目 | 内容 |
|---|---|
| サービス名 | conversation-logger |
| 段階 | 開発中 |
| GitHub リポジトリ | https://github.com/smallpiece2024/conversation-logger |
| URL | 未定 |
| インフラ | 未定 |
| 説明 | 会議などを文字起こしして、別のシステムが利用しやすい形にする |
| 公開日 | 未公開 |
| UptimeRobot monitor ID | なし |

## 文書

- [プロジェクトの目的と設計方針](docs/requirements.md): 目的、設計思想、出力形式の初期案、開発の進め方
- [文字起こしの調査結果（2026-12）](docs/research/2026-12-transcription-research.md): 既存の形式、クラウド API の比較、話者識別、精度、コスト
- [共通出力形式の仕様（スキーマ 1.0）](docs/spec/output-format.md): 下流のシステムが読む出力の形式。[変更履歴](docs/spec/CHANGELOG.md)
- [共通出力形式の設計案](docs/design/output-format-proposal.md): 仕様を決めるまでの経緯

## 開発

Node.js 24 以上が要る。

```sh
npm install
npm run check                          # 型検査、サンプルの検証、テスト
npm run validate -- <出力のルート>     # 出力が仕様に従っているかを確かめる
```

| 場所 | 内容 |
|---|---|
| `src/format/types.ts` | 共通出力形式の TypeScript の型定義 |
| `schema/v1/` | 検証用の JSON Schema |
| `samples/output/` | サンプルデータ |
| `src/validate/` | 出力の検証 |
