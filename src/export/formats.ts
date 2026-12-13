/**
 * 共通形式から派生形式を作る（仕様の 11 節）。
 */
import type { TranscriptSegment } from "../format/types.ts";

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

/** ミリ秒を `HH:MM:SS.mmm` にする。 */
export function formatTimestamp(ms: number, separator = "."): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(ms % 1000, 3)}`;
}

/** 人が読むための TXT。1 セグメントを 1 行にする。 */
export function toTxt(segments: TranscriptSegment[]): string {
  return segments
    .map((s) => {
      const speaker = s.speakerId === undefined ? "" : ` ${s.speakerId}:`;
      return `[${formatTimestamp(s.startMs)}]${speaker} ${s.text}`;
    })
    .map((line) => line + "\n")
    .join("");
}

/** WebVTT の cue の本文で特別な意味を持つ文字を書き換える。 */
function escapeVtt(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("-->", "--&gt;");
}

/** WebVTT。1 セグメントを 1 つの cue にし、話者を `<v>` タグで書く。 */
export function toWebVtt(segments: TranscriptSegment[]): string {
  const cues = segments.map((s) => {
    const body = escapeVtt(s.text.replaceAll(/\r?\n/g, " "));
    const text = s.speakerId === undefined ? body : `<v ${s.speakerId}>${body}`;
    return `${s.id}\n${formatTimestamp(s.startMs)} --> ${formatTimestamp(s.endMs)}\n${text}\n`;
  });
  return ["WEBVTT\n", ...cues].join("\n");
}
