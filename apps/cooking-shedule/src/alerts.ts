import { effect, signal } from '@preact/signals';
import { elapsedMinutes, scheduledTasks, state } from './state';

let audioContext: AudioContext | null = null;

/** Call from a user gesture so audio & notifications are allowed later */
export const primeAlerts = async () => {
  audioContext ??= new AudioContext();
  if (audioContext.state === 'suspended') await audioContext.resume();
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission();
  }
};

const beep = () => {
  if (!audioContext) return;
  const t0 = audioContext.currentTime;
  for (let i = 0; i < 3; i++) {
    const start = t0 + i * 0.25;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.3, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
    osc.connect(gain).connect(audioContext.destination);
    osc.start(start);
    osc.stop(start + 0.2);
  }
};

const notify = (body: string) => {
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return;
  }
  try {
    new Notification('Cooking schedule', { body, tag: 'cooking-schedule' });
  } catch {
    // Some platforms (e.g. Android) only allow notifications via a service worker
  }
};

/** The most recent alert, shown in-page */
export const latestAlert = signal<{ message: string; id: number } | null>(
  null
);

let lastChecked: number | null = null;
let lastStartedAt: number | null = null;

effect(() => {
  const run = state.value.run;
  const elapsed = elapsedMinutes.value;

  if (!run || elapsed === null) {
    lastChecked = null;
    lastStartedAt = null;
    return;
  }

  if (run.startedAt !== lastStartedAt || lastChecked === null) {
    // New run (or page reload). Don't alert for things already passed,
    // but do alert for things at 0 if we've only just started.
    lastStartedAt = run.startedAt;
    lastChecked = elapsed < 0.05 ? -1 : elapsed;
    if (lastChecked !== -1) return;
  }

  if (elapsed <= lastChecked) return;

  const from = lastChecked;
  const starting: string[] = [];
  const finishing: string[] = [];

  for (const task of scheduledTasks.peek()) {
    const end = task.start + task.duration;
    if (task.start > from && task.start <= elapsed) starting.push(task.name);
    if (end > from && end <= elapsed) finishing.push(task.name);
  }

  lastChecked = elapsed;

  if (starting.length === 0 && finishing.length === 0) return;

  const message = [
    finishing.length && `Done: ${finishing.join(', ')}`,
    starting.length && `Start: ${starting.join(', ')}`,
  ]
    .filter(Boolean)
    .join('. ');

  latestAlert.value = { message, id: Date.now() };
  beep();
  navigator.vibrate?.([200, 100, 200]);
  notify(message);
});

/* ---------- Wake lock ---------- */

export const wakeLockSupported = 'wakeLock' in navigator;

/** The user asked to keep the screen on (this tab only, not persisted) */
export const keepScreenOn = signal(false);

/** Whether a wake lock is actually held right now */
export const wakeLockActive = signal(false);

let wakeLock: WakeLockSentinel | null = null;
let requesting = false;

const isRunning = () => {
  const run = state.value.run;
  return !!run && run.pausedAt === null;
};

/** The screen is kept on while running, or if the user asked */
const shouldHoldWakeLock = () => keepScreenOn.value || isRunning();

const syncWakeLock = async () => {
  if (!wakeLockSupported || requesting) return;

  if (shouldHoldWakeLock() && document.visibilityState === 'visible') {
    if (wakeLock) return;
    requesting = true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLock = sentinel;
      wakeLockActive.value = true;
      // Fires when we release it, or the system does (e.g. tab hidden)
      sentinel.addEventListener('release', () => {
        if (wakeLock === sentinel) wakeLock = null;
        wakeLockActive.value = false;
      });
    } catch {
      // Might fail if e.g. battery saver is on. Don't pretend it's on.
      keepScreenOn.value = false;
    } finally {
      requesting = false;
    }
    // Things may have changed while waiting
    if (!shouldHoldWakeLock()) syncWakeLock();
  } else if (wakeLock) {
    const sentinel = wakeLock;
    wakeLock = null;
    await sentinel.release();
  }
};

effect(() => {
  shouldHoldWakeLock();
  syncWakeLock();
});

document.addEventListener('visibilitychange', syncWakeLock);
