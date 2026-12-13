# 文字起こしの調査結果（2026-12）

確認日: 2026-12-13。前提: クラウドの API を使う。どの API を使うかは選べるようにし、出力形式は API によって変えない。

この文書は [docs/requirements.md](../requirements.md) の 15 節にある調査項目への答えである。出力形式の設計案は [docs/design/output-format-proposal.md](../design/output-format-proposal.md) にまとめた。

## 調査の限界

- Web 検索の要約で調べた。各社の料金ページやドキュメントの本文は、まだ全部は読み込んでいない。
- 料金と機能の情報は、出典によって食い違うことが多かった。とくに第三者の比較サイトと、競合する事業者が書いた比較ページは食い違いが大きい。下の表で「要確認」と書いたものは、採用を決める前に公式のページで確かめる。
- 日本語の精度は、独立した第三者による公平な比較が見つからなかった。事業者が自分で公表した数字は、テストのデータも正規化の方法もそろっていないので、比べられない。

## 1. 既存の文字起こしファイル形式と標準規格

| 形式 | 何のためのものか | このプロジェクトでの扱い |
|---|---|---|
| WebVTT（W3C） | Web 上の字幕。話者の指定（`<v>` タグ）ができる | 派生形式として出力する |
| SRT | 動画の字幕。事実上の標準で、正式な仕様はない | 派生形式として出力する |
| TTML / IMSC（W3C） | 放送や配信の字幕。XML | 当面は対象にしない |
| RTTM（NIST） | 話者ダイアライゼーションの評価。1 行に 1 つの話者区間 | 話者識別の評価に使う派生形式として出力できるようにする |
| CTM（NIST） | 単語単位の時刻の評価。話者の欄は RTTM と対応する | 精度評価で使う派生形式の候補 |
| STJ（Standard Transcription JSON） | コミュニティが書いた文字起こしの JSON 仕様。話者、時刻、信頼度、言語を持つ | 参考にとどめる。単語の配列を必須にしていること、時刻が秒の小数であることが、このプロジェクトの方針と合わない。管理の体制とライセンスは確かめていない |

- 文字起こしの JSON について、正式に決まった標準規格は見つからなかった。各社の API は独自の形式で、共通しているのは「セグメントごとに開始、終了、テキスト、話者を持つ」という形だけだった。
- そのため、共通形式は自分たちで決める。ただし、WebVTT、SRT、RTTM、CTM へ情報を落とさずに変換できることを、設計の条件にする。

## 2. 主要なクラウド API の出力形式

| サービス | 日本語 | 話者識別 | 細かい時刻 | 料金の目安（録音済みの音声） | 備考 |
|---|---|---|---|---|---|
| Soniox（非同期） | 対応 | 追加料金なし。トークンごとに話者が付く | トークンごと | $0.10/時間 | 料金は公式ページ。精度の数字は自社の公表のみ。最新のモデル名は要確認 |
| Google Cloud Speech-to-Text（Chirp 3） | 対応 | Recognize と BatchRecognize で対応。日本語が対象の言語に入るかは要確認 | 単語ごと（精度が少し下がる場合がある） | $0.016/分。dynamic batch は $0.003〜0.004/分（要確認） | 単語の時刻を付けると 1 回の長さに上限がかかるという情報あり（要確認） |
| Gemini API（gemini-3.5-transcribe） | 対応 | 最大 8 人。3 人以上は実験的 | 単語ごと（精度が下がる場合がある） | 要確認 | 話者識別か時刻を使うときは逐語（verbatim）モードが必須。1 回の長さの上限がページによって 15 分と 30 分で食い違う |
| Amazon Transcribe | 対応（`ja-JP`） | 料金に含まれる。上限は 30 人（10 人とする古い情報もある） | 単語ごと | バッチ $0.006/分（米国東部の例） | 1 秒単位の課金。日本語の話者識別の誤りが少なかったという 2026 年の比較記事あり |
| Azure AI Speech（fast transcription） | 対応 | 対応 | 要確認 | 要確認（料金ページの数値を取得できなかった） | 表示用の形式しか返さない（lexical 形式は返さない）。1 ファイル 2 時間、300MB まで |
| AssemblyAI | 対応するモデルを要確認 | $0.02/時間の追加料金 | 単語ごと | $0.15〜0.21/時間 | モデルによって対応言語の数が大きく違う |
| Deepgram（Nova-3 Multilingual） | 対応 | 録音済みでは料金に含まれるという情報と、追加料金とする情報がある | 単語ごと | 約 $0.0052/分 | 料金は要確認 |
| ElevenLabs（Scribe v2 / v3） | 対応 | バッチのみ対応 | 単語ごと（日本語は文字ごとという古い情報あり） | 要確認（$0.22〜0.60/時間で食い違う） | 笑い声などの音響イベントにタグを付ける。新しい v3 がある |
| Speechmatics（Melia 1） | 対応 | 全モデルで対応 | 単語ごと | $0.24/時間から | 料金の情報が古い可能性あり |
| OpenAI（gpt-4o-transcribe） | 対応 | 別モデル（gpt-4o-transcribe-diarize）が必要 | なし（`json` 形式のみ） | 約 $0.006/分 | diarize のモデルは単語の時刻を返さず、30 秒を超える入力は分割が必要。公式のモデルページで非推奨とされている。時刻が取れないため、このプロジェクトには向かない |

### 追記: Soniox と GCP の公式資料で確かめたこと（2026-12-13）

AWS は使わず、Soniox と GCP を比べることにしたので、両者を公式の資料で確かめた。

- **Soniox**: 非同期の API は、ファイルをアップロードし、文字起こしのジョブを作り、終わるのを待って結果を取る流れ。結果は `tokens` の配列で、各トークンに `text`、`start_ms`、`end_ms`、`confidence` が付く。話者識別は `enable_speaker_diarization` で有効にする。現在のモデル名は `stt-async-v6`。処理のあと、アップロードしたファイルとジョブを消す必要がある。
- **Gemini Transcribe（`gemini-transcribe-1`）**: 調査の時点で `gemini-3.5-transcribe` と書いていたモデルの後継で、資料は移行元として扱っている。API キー（`x-goog-api-key`）で呼べ、ファイルは Files API でアップロードする。Cloud Storage は要らない。逐語（verbatim）モードが既定で、話者識別（`diarization_mode: "speaker"`）と単語の時刻（`timestamp_granularities: ["word"]`）は逐語モードでだけ使える。結果は単語ごとに `text`、`speaker`（例 `spk:0`）、`language_code`、`start_offset` / `end_offset`（例 `"0.100s"`）を持つ。信頼度は返さない。話者識別は 8 人まで、1 回 15 分までで、長い音声は分けて送る必要がある。日本語は対応言語の表にあるが、日本語で話者識別と時刻が使えるとまでは書いていない。料金は、有料枠で入力 $0.0019/分、出力 $0.0013/分で、合わせて約 $0.19/時間の目安（料金ページの注記）。無料枠もある。
- **Chirp 3（Speech-to-Text v2）**: 同期の Recognize は 1 分未満の音声向け。それより長い音声は BatchRecognize を使い、資料の例では Cloud Storage（`gs://`）に置いた音声を指定している。単語の時刻を付けると、目安は 20 分まで。`global` のエンドポイントでは使えず、`us` などの地域のエンドポイントを使う。話者識別に対応した言語に日本語が入るかは、モデルのページからは分からない（対応言語のページを見る必要がある）。GCP のプロジェクト、サービスアカウント、Cloud Storage のバケットの準備が要る。

### 各社の出力に共通する違い

共通形式への変換で吸収しなければならない違いは次のとおり。

- **時刻の単位**: 秒の小数（多くの API）、ミリ秒、100 ナノ秒（Azure）、文字列（Google の `"1.500s"`）がある。
- **細かい単位**: 単語、サブワードのトークン、文字がある。日本語では、同じ文でも区切り方が API ごとに違う。
- **話者のラベル**: `A`、`spk_1`、`0`、`speaker_0` など形がそろっていない。同じ番号でも、別の文字起こしの間では同じ人を指さない。
- **話者の付き方**: セグメントごとに付く API と、トークンごとに付く API（Soniox など）がある。トークンごとに付くと、1 つのセグメントの途中で話者が変わることがある。
- **テキストの形**: 表示用（句読点、数字の書き換えあり）と、読みに近い形（Azure の lexical など）がある。
- **信頼度**: 0〜1 の値、対数の値、なしがある。定義が違うので比べられない。
- **音声以外の出来事**: 笑い声、音楽、拍手などを返す API と返さない API がある。

## 3. 話者ダイアライゼーションの実現方法

次の 2 通りがある。

- **文字起こしの API に任せる**: 上の表のほとんどの API が対応している。処理が 1 回で済み、テキストと話者がずれない。ただし精度は API に左右され、API を変えると話者識別の質も変わる。
- **話者識別を別のサービスで行い、文字起こしと突き合わせる**: pyannoteAI の API（Precision-2 で €0.112/時間からという情報あり、要確認）などを使う。pyannoteAI は文字起こしのサービスではなく、話者区間（RTTM 相当）を返す。文字起こしの結果とは、時刻の重なりで対応づける。精度を上げやすく、文字起こしの API と独立に選べるが、処理が 2 回になり、突き合わせの実装が要る。

要件の 8 節は、両者を別の技術にできる構成を求めている。初期の実装は前者で始め、共通形式と処理の流れを後者にも対応できる形にしておく。具体的には、話者識別の出どころ（API の機能か、別のサービスか）を metadata に記録する。

## 4. 日本語の文字起こし精度

- 独立した第三者による、クラウド API の日本語の比較は見つからなかった。
- 事業者が自社で公表した数字（Soniox の WER 1.25%、Qwen の技術報告にある各社の CER など）は、テストのデータ、正規化の方法、API の版がそろっていない。同じ Qwen の報告の 3.0 と 3.1 でも、Azure の数字が合わない。
- 日本語では、数字を漢数字にするかアラビア数字にするか、句読点、表記の揺れで、誤り率が大きく変わる。評価するときは正規化の規則を決めてから比べる必要がある。
- **結論**: 公表された数字では選べない。実際に扱う種類の音声（会議、ラジオなど）で小さな評価用データを作り、候補の API を同じ条件で比べる。評価には、文字の誤り率（CER）と、話者識別の誤り率（DER）を使う。

## 5. 単語やトークン単位の時刻の取り方

- 多くの API は、リクエストの設定で単語単位の時刻を返す（Google の `enableWordTimeOffsets`、Amazon の既定の出力、Gemini の word-level timestamps など）。
- Google と Gemini は、単語単位の時刻を付けると精度が少し下がることがある、とドキュメントに書いている。1 回に送れる音声の長さに上限がかかるという情報もある。
- 日本語の「単語」は、API によって形態素、サブワード、文字とばらばらである。共通形式では言語学的な単語であることを求めず、「API が返した最小の時刻付きの単位」として扱う。
- 時刻を返さない API（OpenAI の gpt-4o-transcribe）は、強制アラインメント（音声とテキストの対応づけ）を別に行えば時刻を補える。ただし処理が増えるので、初期の対象から外す。

## 6. ローカル処理とクラウド処理

クラウドの API を使うことに決まったので、比べた結果だけを記す。

- クラウドの利点: GPU が要らない。日本語の精度が高いモデルを、すぐ使える。話者識別が料金に含まれることが多い。
- クラウドの欠点: 料金がかかる。音声を外部に送る。モデルの更新や提供終了で結果が変わる（OpenAI の diarize モデルは非推奨になっている）。
- 最後の点への備えとして、使ったモデルの名前と版、リクエストのパラメータ、API の生の応答を必ず残す。

## 7. 処理速度とコスト

- 録音済みの音声の料金は、1 時間あたり $0.10（Soniox）から $1 前後まで、10 倍ほどの幅がある。バッチや非同期の処理は、ストリーミングより安い。
- 話者識別は、料金に含まれる API と、追加料金の API がある。
- 処理時間は、ほとんどの API が実時間より速い。Azure の fast transcription や Google の同期処理のように、すぐ結果を返すものもある。
- 1 回に送れる長さの上限（Google の Chirp 3 で単語の時刻を付けると 20 分、Gemini で 15〜30 分、OpenAI の diarize で 30 秒など）がある API では、長い音声を分けて送り、結果をつなぐ処理が要る。分けると、話者の番号が分割の前後でつながらない問題が起きる。
- 共通形式の metadata に、処理時間と、分かる範囲の料金を記録できるようにする。

## 8. 共通出力形式の妥当性と拡張性

設計案で詳しく述べる。要点は次のとおり。

- JSONL とミリ秒の整数による時刻は、どの API の出力からも変換でき、WebVTT、SRT、RTTM、CTM にも変換できる。初期案のままでよい。
- 初期案のファイル構成は、1 つの録音に 1 つの文字起こし結果しか置けない。11 節（同じ録音から複数の文字起こし結果を作り、上書きしない）と合わないので、構成を変える。
- `words` は、日本語では単語にならない API が多いので、名前と意味を見直す。
- 話者のラベルの付け替えの規則、トークンごとに話者が付く API の扱い、知らない項目を読み飛ばす規則を、仕様に書く必要がある。

## 評価の結果と決定（2026-12-13）

実際の日本語の音声 4 本（5〜8 分、話者 1〜2 人。うち 1 本は同じ録音を音質を上げて作り直したもの）で、Soniox と Gemini Transcribe を試した。

- Soniox は 4 本とも 12〜19 秒で終わった。話者の人数は 4 本とも合っていた。
- 同じ録音の元の音声と作り直した音声を比べると、元の音声では固有名詞を聞き違えた（「クラスイブ」「クラウド」「今井小太」）。作り直した音声では正しく書けた（「クロスディグ」「Claude」「今井翔太」）。精度は、サービスの違いより先に音声の品質で大きく変わる。
- Gemini Transcribe は、4 本とも HTTP 503（`gemini-transcribe-1 is currently experiencing high demand`）を返し続けた。間隔を広げながら 4 回やり直す実行を、4 本で 2 回ずつ行い、すべて失敗した。30 秒に切り出した音声は、やり直しのすえ通った（236 秒）。
- **決定（ユーザーの判断）**: 混雑したときに使えないサービスは、品質に関係なく製品で使えないので、Gemini Transcribe を候補から外す。既定は Soniox にする。Gemini を呼び出すコードは、共通の出力形式に合わせる例として残す。


## 出典

- [GPT-4o Transcribe Diarize Model（OpenAI）](https://developers.openai.com/api/docs/models/gpt-4o-transcribe-diarize)
- [Create transcription（OpenAI API reference）](https://developers.openai.com/api/reference/python/resources/audio/subresources/transcriptions/methods/create)
- [Introducing GPT-4o Transcribe Diarize（OpenAI Developer Community）](https://community.openai.com/t/introducing-gpt-4o-transcribe-diarize-now-available-in-the-audio-api/1362933)
- [Chirp 3 Transcription（Google Cloud）](https://docs.cloud.google.com/speech-to-text/docs/models/chirp-3)
- [Speech-to-Text API Pricing Comparison（Speech is Cheap）](https://speechischeap.com/compare/speech-to-text-api-pricing-comparison/)
- [Audio transcription（Gemini API）](https://ai.google.dev/gemini-api/docs/transcribe)（2026-12-13 の時点で https://aistudio.google.com/docs/transcribe へ転送される）
- [Get transcription transcript（Soniox API reference）](https://docs.soniox.com/api-reference/stt/transcriptions/get_transcription_transcript)
- [Async transcription（Soniox SDK）](https://docs.soniox.com/sdk/python-SDK/stt/async-transcription)
- [RecognitionFeatures、WordInfo（Speech-to-Text v2 REST reference）](https://docs.cloud.google.com/speech-to-text/docs/reference/rest/v2/projects.locations.recognizers)
- [Gemini 3.5 Transcribe（Google Cloud）](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-transcribe)
- [Amazon Transcribe Pricing](https://aws.amazon.com/transcribe/pricing/)
- [Amazon Transcribe の比較記事（DevelopersIO）](https://dev.classmethod.jp/en/articles/summer-project-2026-transcribe-faster-whisper-diff/)
- [Fast transcription（Azure AI Speech）](https://learn.microsoft.com/ja-jp/azure/ai-services/speech-service/fast-transcription-create)
- [Azure Speech Speech to text（Azure AI Foundry）](https://ai.azure.com/catalog/models/Azure-Speech-Speech-to-text)
- [AssemblyAI Review 2026（bitdoze）](https://www.bitdoze.com/assemblyai-review/)
- [Best Speech-to-Text APIs Compared on Published Rates（layer3labs）](https://www.layer3labs.io/comparisons/best-speech-to-text-apis)
- [Deepgram Pricing](https://deepgram.com/pricing)
- [Speech to text（ElevenLabs docs）](https://elevenlabs.io/docs/capabilities/speech-to-text)
- [Soniox API pricing](https://soniox.com/pricing)
- [Speaker diarization（Soniox）](https://soniox.com/speech-to-text/features/diarization)
- [Speechmatics pricing](https://www.speechmatics.com/pricing.md)
- [pyannoteAI models](https://docs.pyannote.ai/models)
- [Speech-to-text with diarization（pyannoteAI）](https://docs.pyannote.ai/tutorials/speech-to-text-diarization)
- [Speaker diarization datasets（NVIDIA NeMo、RTTM と CTM）](https://docs.nvidia.com/nemo/speech/latest/asr/speaker_diarization/datasets.html)
- [dscore（RTTM の採点）](https://www.github.com/nryant/dscore)
- [STJ Specification](https://yaniv-golan.github.io/STJ/spec/latest/)
- [Qwen-Audio-3.1-ASR Technical Report](https://arxiv.org/pdf/2610.28711)
- [Public Japanese ASR benchmark（FLEURS ja_jp）](https://github.com/zkaelxz/U00/pull/743)
