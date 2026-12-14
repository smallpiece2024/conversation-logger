/**
 * 文字起こし結果を、下流のリポジトリに渡す共有フォルダへ公開する。
 *
 * 使い方:
 *   npm run share -- --recording-id 20261212-ai-quest2
 *   npm run share -- --recording-id 20261212-ai-quest2 --transcript-id 20261213T134712Z-soniox
 *
 * オプション:
 *   --recording-id <ID>     録音の ID（必須）
 *   --transcript-id <ID>    公開する文字起こし結果。省けばいちばん新しいもの
 *   --from <パス>           作業場所のルート。既定は recordings
 *   --to <パス>             公開先のルート。既定は shared/transcripts
 */
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { publishTranscript } from "../output/publish.ts";

const { values } = parseArgs({
  options: {
    "recording-id": { type: "string" },
    "transcript-id": { type: "string" },
    from: { type: "string", default: "recordings" },
    to: { type: "string", default: "shared/transcripts" },
  },
});

const recordingId = values["recording-id"];
if (recordingId === undefined) {
  console.error("--recording-id を指定する");
  process.exit(2);
}

try {
  const result = publishTranscript({
    recordingsRoot: values.from,
    sharedRoot: values.to,
    recordingId,
    ...(values["transcript-id"] === undefined ? {} : { transcriptId: values["transcript-id"] }),
  });
  const where = relative(process.cwd(), join(values.to, recordingId));
  for (const id of result.published) console.log(`公開した: ${join(where, "transcripts", id)}`);
  for (const id of result.skipped) console.log(`公開済みなので飛ばした: ${id}`);
  if (result.recordingUpdated) console.log(`recording.json を書いた: ${join(where, "recording.json")}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
