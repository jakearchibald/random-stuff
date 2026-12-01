import { toMatchWords } from './tracker';

// TypeScript's DOM lib has the event types, but not the constructor.
export interface SpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  const win = globalThis as unknown as Record<
    string,
    SpeechRecognitionConstructor | undefined
  >;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export const speechRecognitionSupported = getSpeechRecognition() !== null;

/**
 * Get the last `count` normalised words from a recognition result list,
 * including interim results.
 */
export function tailWords(
  results: SpeechRecognitionResultList,
  count: number,
): string[] {
  let words: string[] = [];

  for (let i = results.length - 1; i >= 0 && words.length < count; i--) {
    words = [...toMatchWords(results[i][0].transcript), ...words];
  }

  return words.slice(-count);
}
