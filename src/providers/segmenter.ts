/**
 * トークン（単語や文字）だけを返すサービスの結果を、共通形式のセグメントに組み立てる。
 *
 * 仕様の 5 節に従い、次のところで区切る。
 * - サービスが文の終わりとして返した区切り（`breakAfter`）
 * - 話者の情報があるときは、話者が変わるところ
 */
import type { Speaker, TranscriptSegment, TranscriptToken } from "../format/types.ts";

export interface SourceToken {
  text: string;
  startMs: number;
  endMs: number;
  confidence?: number;
  /** サービスが返した話者のラベル。話者識別をしていなければ undefined。 */
  speakerLabel?: string;
  language?: string;
  /** このトークンのあとで文が終わるか。 */
  breakAfter: boolean;
}

/** 秒の小数をミリ秒の整数にする（四捨五入）。 */
export function secondsToMs(seconds: number): number {
  return Math.round(seconds * 1000);
}

/** `"1.500s"` の形の Duration をミリ秒の整数にする。 */
export function durationStringToMs(value: string): number {
  const match = /^(-?\d+(?:\.\d+)?)s$/.exec(value.trim());
  if (match === null) throw new Error(`Duration の形が正しくない: ${value}`);
  return secondsToMs(Number(match[1]));
}

/** 文の終わりを表す記号で終わるか。 */
export function endsSentence(text: string): boolean {
  return /[。．？！?!]$/.test(text.trimEnd());
}

/** サービスの話者ラベルを、最初に現れた順に speaker-001 からの ID に付け替える。 */
export class SpeakerMapper {
  private readonly map = new Map<string, string>();

  idFor(label: string): string {
    let id = this.map.get(label);
    if (id === undefined) {
      id = `speaker-${String(this.map.size + 1).padStart(3, "0")}`;
      this.map.set(label, id);
    }
    return id;
  }

  speakers(): Speaker[] {
    return [...this.map].map(([sourceLabel, id]) => ({ id, sourceLabel }));
  }
}

/** トークンをセグメントの単位にまとめる。各まとまりは 1 つ以上のトークンを持つ。 */
export function groupTokens(tokens: SourceToken[]): SourceToken[][] {
  const groups: SourceToken[][] = [];
  let current: SourceToken[] = [];
  for (const token of tokens) {
    const prev = current.at(-1);
    const speakerChanged =
      prev !== undefined &&
      prev.speakerLabel !== undefined &&
      token.speakerLabel !== undefined &&
      prev.speakerLabel !== token.speakerLabel;
    if (speakerChanged) {
      groups.push(current);
      current = [];
    }
    current.push(token);
    if (token.breakAfter) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

export interface BuildSegmentsOptions {
  /** まとまりのテキストを作る。省けばトークンのテキストをつなげる。 */
  textOf?: (group: SourceToken[], index: number) => string;
  /** トークンに言語がないときの言語。 */
  defaultLanguage?: string;
}

/** トークンからセグメントを作り、話者の一覧と一緒に返す。 */
export function buildSegments(
  tokens: SourceToken[],
  options: BuildSegmentsOptions = {},
): { segments: TranscriptSegment[]; speakers: Speaker[] } {
  const mapper = new SpeakerMapper();
  const groups = groupTokens(tokens.filter((t) => t.text !== ""));
  const segments = groups.map((group, index): TranscriptSegment => {
    const first = group[0]!;
    const startMs = Math.min(...group.map((t) => t.startMs));
    const endMs = Math.max(startMs, ...group.map((t) => t.endMs));
    const text = options.textOf?.(group, index) ?? group.map((t) => t.text).join("").trim();
    const segment: TranscriptSegment = {
      id: `seg-${String(index + 1).padStart(6, "0")}`,
      startMs,
      endMs,
      text,
    };
    const label = group.find((t) => t.speakerLabel !== undefined)?.speakerLabel;
    if (label !== undefined) segment.speakerId = mapper.idFor(label);
    const language = first.language ?? options.defaultLanguage;
    if (language !== undefined) segment.language = language;
    segment.tokens = group.map((t): TranscriptToken => {
      const token: TranscriptToken = {
        text: t.text,
        startMs: t.startMs,
        endMs: Math.max(t.startMs, t.endMs),
      };
      if (t.confidence !== undefined && t.confidence >= 0 && t.confidence <= 1) {
        token.confidence = t.confidence;
      }
      return token;
    });
    return segment;
  });
  return { segments: sortSegments(segments), speakers: mapper.speakers() };
}

/** 仕様の並び順（startMs、endMs、id）に並べ、id を振り直す。 */
export function sortSegments(segments: TranscriptSegment[]): TranscriptSegment[] {
  const sorted = [...segments].sort(
    (a, b) => a.startMs - b.startMs || a.endMs - b.endMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return sorted.map((s, i) => ({ ...s, id: `seg-${String(i + 1).padStart(6, "0")}` }));
}
