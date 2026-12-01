import { type FunctionalComponent } from 'preact';
import { useSignalRef } from '@preact/signals/utils';
import './styles.css';
import { useSignal, useSignalEffect } from '@preact/signals';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { findPosition, TAIL_LENGTH, toMatchWords } from './tracker';
import { getSpeechRecognition, tailWords } from './speech';

interface PrompterProps {
  lines: string[];
  /** Use speech recognition to scroll along with the speaker. */
  autoAdvance?: boolean;
}

interface ScriptWord {
  /** Index of the line this word is in. */
  line: number;
  /** Character offsets of the word within the line. */
  start: number;
  end: number;
  /** Index into the script's match words of the first word after this one. */
  endIndex: number;
}

const SPOKEN_HIGHLIGHT = 'prompter-spoken';

/** Where the current word sits, as a fraction of the viewport height. */
const READING_POSITION = 0.3;

type SpeechStatus =
  | { state: 'starting' }
  | { state: 'listening' }
  | { state: 'error'; message: string };

/** Errors that won't fix themselves by restarting. */
const fatalErrors = new Set([
  'not-allowed',
  'service-not-allowed',
  'language-not-supported',
  'audio-capture',
]);

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

const Prompter: FunctionalComponent<PrompterProps> = ({
  lines,
  autoAdvance = false,
}) => {
  const container = useSignalRef<HTMLDivElement | null>(null);
  const lastEnterTime = useRef(0);
  const elapsedSeconds = useSignal(0);
  const timerStart = useSignal<number | null>(null);
  /** Index (into matchWords) of the next word the speaker is expected to say. */
  const cursor = useSignal(0);
  const speechStatus = useSignal<SpeechStatus>({ state: 'starting' });
  const lastScrollTarget = useRef<number | null>(null);
  /** Discards what's been heard so far, so old speech can't move the cursor. */
  const clearHeardSpeech = useRef<(() => void) | null>(null);

  const { scriptWords, matchWords } = useMemo(() => {
    const matchWords: string[] = [];
    const scriptWords: ScriptWord[] = [];

    lines.forEach((line, lineIndex) => {
      for (const match of line.matchAll(/\S+/g)) {
        matchWords.push(...toMatchWords(match[0]));
        scriptWords.push({
          line: lineIndex,
          start: match.index,
          end: match.index + match[0].length,
          endIndex: matchWords.length,
        });
      }
    });

    return { scriptWords, matchWords };
  }, [lines]);

  const resetToTop = () => {
    cursor.value = 0;
    lastScrollTarget.current = null;
    clearHeardSpeech.current?.();
    container.value!.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Listen to the speaker and move the cursor along the script.
  useEffect(() => {
    if (!autoAdvance) return;

    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) {
      speechStatus.value = {
        state: 'error',
        message: 'Speech recognition not supported',
      };
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language;

    let stopped = false;
    let restartTimeout: ReturnType<typeof setTimeout> | undefined;

    recognition.onstart = () => {
      speechStatus.value = { state: 'listening' };
    };

    recognition.onresult = (event) => {
      const spoken = tailWords(event.results, TAIL_LENGTH);
      const next = findPosition(matchWords, spoken, cursor.peek());
      // Only move forwards. If the speaker repeats themselves, they'll pick
      // up again once they get back to where they were.
      if (next !== null && next > cursor.peek()) cursor.value = next;
    };

    recognition.onerror = (event) => {
      if (!fatalErrors.has(event.error)) return;
      stopped = true;
      speechStatus.value = {
        state: 'error',
        message: `Speech recognition error: ${event.error}`,
      };
    };

    // Recognition sessions end by themselves after a while, so restart.
    recognition.onend = () => {
      if (stopped) return;
      speechStatus.value = { state: 'starting' };
      restartTimeout = setTimeout(() => recognition.start(), 100);
    };

    recognition.start();

    // Aborting ends the session, and onend starts a fresh one with an empty
    // transcript.
    clearHeardSpeech.current = () => recognition.abort();

    return () => {
      clearHeardSpeech.current = null;
      stopped = true;
      clearTimeout(restartTimeout);
      recognition.abort();
    };
  }, [autoAdvance, matchWords]);

  // Dim the spoken words, and keep the next word at the reading position.
  // This works directly on the DOM so cursor changes don't re-render.
  useSignalEffect(() => {
    const scroller = container.value;
    const index = cursor.value;
    if (!autoAdvance || !scroller) return;

    const textNodeForLine = (line: number) =>
      scroller.children[line]?.firstChild as Text | null;

    // The first word that isn't fully spoken yet.
    let nextWord = scriptWords.findIndex((word) => word.endIndex > index);
    if (nextWord === -1) nextWord = scriptWords.length;
    const lastSpoken = scriptWords[nextWord - 1];

    if (lastSpoken && 'highlights' in CSS) {
      const startNode = textNodeForLine(0);
      const endNode = textNodeForLine(lastSpoken.line);
      if (startNode && endNode) {
        const range = new Range();
        range.setStart(startNode, 0);
        range.setEnd(endNode, lastSpoken.end);
        CSS.highlights.set(SPOKEN_HIGHLIGHT, new Highlight(range));
      }
    } else if ('highlights' in CSS) {
      CSS.highlights.delete(SPOKEN_HIGHLIGHT);
    }

    if (index === 0) return;

    const target = scriptWords[nextWord] ?? lastSpoken;
    const targetNode = target && textNodeForLine(target.line);
    if (!targetNode) return;

    const range = new Range();
    range.setStart(targetNode, target.start);
    range.setEnd(targetNode, target.end);
    const wordTop =
      range.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;

    const scrollTop = Math.max(
      0,
      wordTop - scroller.clientHeight * READING_POSITION,
    );
    // Only scroll when the word moves to a new visual line.
    if (
      lastScrollTarget.current !== null &&
      Math.abs(scrollTop - lastScrollTarget.current) < 1
    ) {
      return;
    }
    lastScrollTarget.current = scrollTop;
    scroller.scrollTo({ top: scrollTop, behavior: 'smooth' });
  });

  useEffect(() => {
    if (!('highlights' in CSS)) return;
    return () => CSS.highlights.delete(SPOKEN_HIGHLIGHT);
  }, []);

  useLayoutEffect(() => {
    if (container.value) {
      container.value.scrollTop = 0;
    }
  }, []);

  useSignalEffect(() => {
    if (!container.value) return;

    const controller = new AbortController();
    const { signal } = controller;

    addEventListener(
      'keydown',
      (event) => {
        if (event.key === 't') {
          event.preventDefault();
          if (timerStart.value !== null) {
            // Reset to 0 and stop
            timerStart.value = null;
            elapsedSeconds.value = 0;
          } else {
            // Start from 0
            elapsedSeconds.value = 0;
            timerStart.value = Date.now();
          }
        } else if (event.key === 'PageUp') {
          event.preventDefault();
          resetToTop();
        } else if (event.key === 'Enter') {
          event.preventDefault();

          const now = Date.now();
          const timeSinceLastEnter = now - lastEnterTime.current;

          // If Enter was pressed within 300ms, jump to top
          if (timeSinceLastEnter < 300) {
            resetToTop();
            lastEnterTime.current = 0; // Reset to prevent triple-press from scrolling
          } else {
            // Single press: scroll down
            container.value!.scrollBy({
              top: container.value!.clientHeight * 0.6,
              behavior: 'smooth',
            });
            lastEnterTime.current = now;
          }
        }
      },
      { signal },
    );

    return () => {
      controller.abort();
    };
  });

  useSignalEffect(() => {
    const start = timerStart.value;
    if (start === null) return;

    let timeout: ReturnType<typeof setTimeout>;

    const tick = () => {
      const now = Date.now();
      elapsedSeconds.value = Math.floor((now - start) / 1000);

      // Schedule the next tick for the next whole-second boundary relative
      // to `start`, correcting for any drift in when this tick actually ran.
      const nextBoundary = start + (elapsedSeconds.value + 1) * 1000;
      timeout = setTimeout(tick, nextBoundary - now);
    };
    tick();

    return () => {
      clearTimeout(timeout);
    };
  });

  return (
    <>
      <div class="prompter" ref={container}>
        {lines.map((line) => (
          <div class="prompter-line">{line}</div>
        ))}
      </div>
      {autoAdvance && (
        <div
          class={`prompter-speech-status prompter-speech-status-${speechStatus.value.state}`}
        >
          {speechStatus.value.state === 'error'
            ? speechStatus.value.message
            : speechStatus.value.state === 'listening'
              ? 'Listening'
              : 'Starting mic…'}
        </div>
      )}
      {timerStart.value !== null && (
        <div class="prompter-timer">{formatTime(elapsedSeconds.value)}</div>
      )}
    </>
  );
};

export default Prompter;
