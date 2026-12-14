/**
 * 文字起こし結果を、取り出し用のフォルダ（outbox/）に書き出す。
 *
 * 使い方:
 *   npm run outbox -- --recording-id 20261212-ai-quest2
 *   npm run outbox -- --recording-id 20261212-ai-quest2 --transcript-id 20261213T134712Z-soniox
 *
 * オプション:
 *   --recording-id <ID>     録音の ID（必須）
 *   --transcript-id <ID>    書き出す文字起こし結果。省けばいちばん新しいもの
 *   --from <パス>           作業場所のルート。既定は recordings
 *   --to <パス>             書き出し先のルート。既定は outbox
 */
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { writeToOutbox } from "../output/outbox.ts";

const { values } = parseArgs({
  options: {
    "recording-id": { type: "string" },
    "transcript-id": { type: "string" },
    from: { type: "string", default: "recordings" },
    to: { type: "string", default: "outbox" },
  },
});

const recordingId = values["recording-id"];
if (recordingId === undefined) {
  console.error("--recording-id を指定する");
  process.exit(2);
}

try {
  const result = writeToOutbox({
    recordingsRoot: values.from,
    outboxRoot: values.to,
    recordingId,
    ...(values["transcript-id"] === undefined ? {} : { transcriptId: values["transcript-id"] }),
  });
  const where = relative(process.cwd(), join(values.to, recordingId));
  for (const id of result.written) console.log(`書き出した: ${join(where, "transcripts", id)}`);
  for (const id of result.skipped) console.log(`書き出し済みなので飛ばした: ${id}`);
  if (result.recordingUpdated) console.log(`recording.json を書いた: ${join(where, "recording.json")}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
