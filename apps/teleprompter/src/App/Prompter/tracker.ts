/**
 * Works out where the speaker is in the script, given a (possibly imperfect)
 * transcript of the last few words they said.
 *
 * Rather than requiring an exact match, this runs a small local alignment
 * (Smith–Waterman) of the spoken words against a window of the script around
 * the current position, with fuzzy word comparison. That copes with misheard
 * words, dropped/added words, and minor paraphrasing. Ad-libbed speech simply
 * fails to match, leaving the position where it was.
 *
 * A word on one side can also match several consecutive words on the other
 * side joined together. This handles compound words and identifiers, such as
 * "customElementRegistry" in the script being heard as "custom element
 * registry", or "java script" in the script being heard as "javascript".
 */

/** Number of recent spoken words to align against the script. */
export const TAIL_LENGTH = 6;
/** How far behind the cursor to search (the spoken tail is mostly behind it). */
const WINDOW_BEHIND = TAIL_LENGTH + 10;
/** How far ahead of the cursor to search, allowing for skipped sentences. */
const WINDOW_AHEAD = 50;
/** Words at least this similar count as a match. */
const SIMILARITY_THRESHOLD = 0.7;
const MATCH_SCORE = 2;
const MISMATCH_PENALTY = -1;
const GAP_PENALTY = -1;
/** Minimum matched words before moving, so common words alone can't cause jumps. */
const MIN_MATCHES = 3;
const MIN_SCORE = 5;
/** Small penalty per word of distance, preferring nearby matches on ties. */
const DISTANCE_PENALTY = 0.02;
/**
 * Maximum number of words that can be joined to match a single word. Spoken
 * joins can't be longer than the tail anyway.
 */
const MAX_JOIN = TAIL_LENGTH;
/**
 * Joined words are long, so a ratio-based similarity is lenient with them
 * (e.g. an extra 9-letter word on a 31-letter identifier still scores 0.78).
 * Use a stricter threshold so joins don't swallow neighbouring words.
 */
const JOIN_SIMILARITY_THRESHOLD = 0.85;

const symbolWords: Record<string, string> = {
  '&': ' and ',
  '%': ' percent ',
  '+': ' plus ',
  '@': ' at ',
};

/**
 * Turn arbitrary text into a list of normalised words for matching.
 * Hyphens and slashes split words, since recognisers tend to output
 * "twenty six" for "twenty-six".
 */
export function toMatchWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[&%+@]/g, (char) => symbolWords[char])
    .replaceAll(/[-–—/_]/g, ' ')
    .replaceAll(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }

  return prev[b.length];
}

export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

/**
 * @param script Normalised script words.
 * @param spoken Normalised recent spoken words (the last few are used).
 * @param cursor Index of the next script word the speaker is expected to say.
 * @returns The new cursor (index of the word after the best match), or null
 *   if there's no confident match.
 */
export function findPosition(
  script: readonly string[],
  spoken: readonly string[],
  cursor: number,
): number | null {
  const tail = spoken.slice(-TAIL_LENGTH);
  if (tail.length < MIN_MATCHES) return null;

  const start = Math.max(0, cursor - WINDOW_BEHIND);
  const end = Math.min(script.length, cursor + WINDOW_AHEAD);
  const width = end - start;
  if (width <= 0) return null;

  const rows = tail.length + 1;
  const cols = width + 1;
  // Alignment score, and number of matched words along the best path.
  const score = new Float64Array(rows * cols);
  const matches = new Uint16Array(rows * cols);

  let best: { score: number; matches: number; end: number } | null = null;

  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const index = i * cols + j;
      let value = 0;
      let valueMatches = 0;
      let endsInMatch = false;

      const consider = (from: number, add: number, addMatches: number) => {
        const candidate = score[from] + add;
        if (candidate > value) {
          value = candidate;
          valueMatches = matches[from] + addMatches;
          endsInMatch = addMatches > 0;
        }
      };

      // Gaps: an extra spoken word, or a skipped script word.
      consider((i - 1) * cols + j, GAP_PENALTY, 0);
      consider(i * cols + (j - 1), GAP_PENALTY, 0);

      // One-to-one word comparison.
      const isMatch =
        wordSimilarity(tail[i - 1], script[start + j - 1]) >=
        SIMILARITY_THRESHOLD;
      consider(
        (i - 1) * cols + (j - 1),
        isMatch ? MATCH_SCORE : MISMATCH_PENALTY,
        isMatch ? 1 : 0,
      );

      // Several spoken words joined, against one script word, and vice versa.
      // These score as if both sides had been split the same way, so
      // "customElementRegistry" is as good a match for "custom element
      // registry" as the spaced-out version.
      for (let k = 2; k <= MAX_JOIN; k++) {
        if (i - k >= 0) {
          const joined = tail.slice(i - k, i).join('');
          if (
            wordSimilarity(joined, script[start + j - 1]) >=
            JOIN_SIMILARITY_THRESHOLD
          ) {
            consider((i - k) * cols + (j - 1), MATCH_SCORE * k, k);
          }
        }
        if (j - k >= 0) {
          const joined = script.slice(start + j - k, start + j).join('');
          if (
            wordSimilarity(tail[i - 1], joined) >= JOIN_SIMILARITY_THRESHOLD
          ) {
            consider((i - 1) * cols + (j - k), MATCH_SCORE * k, k);
          }
        }
      }

      score[index] = value;
      matches[index] = valueMatches;

      // Only consider alignments that reach (nearly) the most recent spoken
      // word, since that's where the speaker is now.
      if (i < rows - 2 || !endsInMatch) continue;

      const position = start + j;
      const adjusted = value - Math.abs(position - cursor) * DISTANCE_PENALTY;
      if (!best || adjusted > best.score) {
        best = { score: adjusted, matches: valueMatches, end: position };
      }
    }
  }

  if (!best || best.matches < MIN_MATCHES || best.score < MIN_SCORE) {
    return null;
  }
  return best.end;
}
