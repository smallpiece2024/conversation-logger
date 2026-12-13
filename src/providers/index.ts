import type { TranscriptionProvider } from "./provider.ts";
import { createGeminiProvider } from "./gemini.ts";
import { createSonioxProvider } from "./soniox.ts";

/** 選べるサービス。キーはコマンドの --provider に渡す名前。 */
export const providers: Record<string, () => TranscriptionProvider> = {
  soniox: () => createSonioxProvider(),
  gemini: () => createGeminiProvider(),
};

export function getProvider(name: string): TranscriptionProvider {
  const factory = providers[name];
  if (factory === undefined) {
    throw new Error(`知らないサービス: ${name}（選べるもの: ${Object.keys(providers).join(", ")}）`);
  }
  return factory();
}
