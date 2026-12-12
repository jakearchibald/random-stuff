const MINUTE = 60_000;

export const formatDuration = (minutes: number): string => {
  const m = Math.round(minutes);
  const sign = m < 0 ? '-' : '';
  const abs = Math.abs(m);
  const h = Math.floor(abs / 60);
  const rest = abs % 60;
  if (h === 0) return `${sign}${rest}m`;
  if (rest === 0) return `${sign}${h}h`;
  return `${sign}${h}h ${rest}m`;
};

const DURATION_RE =
  /^(?:(\d+(?:\.\d+)?)h(?:ours?|rs?)?)?(?:(\d+)(?:m(?:ins?|inutes?)?)?)?$/;

/**
 * Parse a duration like "90", "1h", "1hr30", "1hr30m", "1 h 30 min" or "1.5h"
 * into whole minutes. A bare number is minutes. Returns null if invalid.
 */
export const parseDuration = (input: string): number | null => {
  const match = DURATION_RE.exec(input.replace(/\s+/g, '').toLowerCase());
  if (!match) return null;
  const [, hours, minutes] = match;
  if (hours === undefined && minutes === undefined) return null;
  const total = Math.round(Number(hours ?? 0) * 60 + Number(minutes ?? 0));
  return total >= 1 ? total : null;
};

export const DURATION_HINT = 'Use e.g. 45, 1h30 or 1hr 30m';

/** Format a countdown in ms as m:ss or h:mm:ss */
export const formatCountdown = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
};

const clockFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

export const formatClock = (epochMs: number): string =>
  clockFormat.format(epochMs);

/** Epoch ms for a schedule offset (in minutes), given a base epoch */
export const offsetToEpoch = (base: number, minutes: number): number =>
  base + minutes * MINUTE;

/**
 * Get the epoch ms of the next occurrence of "HH:MM".
 * If that time today has already passed, it's assumed to be tomorrow.
 */
export const nextOccurrence = (hhmm: string, now: number): number => {
  const [h, m] = hhmm.split(':').map(Number);
  const date = new Date(now);
  date.setHours(h, m, 0, 0);
  if (date.getTime() < now) date.setDate(date.getDate() + 1);
  return date.getTime();
};

export { MINUTE };
