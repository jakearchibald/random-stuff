import { computed, effect, signal } from '@preact/signals';
import { createInitialState, type ScheduleState, type Task } from './types';
import { MINUTE, nextOccurrence } from './time';

const STORAGE_KEY = 'cooking-schedule-state';
const ZOOM_KEY = 'cooking-schedule-zoom';

/* ---------- Validation ---------- */

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** Turn untrusted data (from storage or a URL) into a valid state */
const sanitizeState = (data: unknown): ScheduleState => {
  const initial = createInitialState();
  if (!data || typeof data !== 'object') return initial;
  const d = data as Record<string, unknown>;

  const trackCount =
    isFiniteNumber(d.trackCount) && d.trackCount >= 1
      ? Math.floor(d.trackCount)
      : initial.trackCount;

  const tasks: Task[] = Array.isArray(d.tasks)
    ? d.tasks.flatMap((t): Task[] => {
        if (!t || typeof t !== 'object') return [];
        const { id, name, duration, track, start, notes } = t as Record<
          string,
          unknown
        >;
        if (typeof id !== 'string' || typeof name !== 'string') return [];
        if (!isFiniteNumber(duration) || duration < 1) return [];
        const validTrack =
          isFiniteNumber(track) && track >= 0 && track < trackCount
            ? Math.floor(track)
            : null;
        return [
          {
            id,
            name,
            duration: Math.round(duration),
            track: validTrack,
            start: isFiniteNumber(start) && start >= 0 ? Math.round(start) : 0,
            ...(typeof notes === 'string' && notes.trim() ? { notes } : {}),
          },
        ];
      })
    : [];

  const finishAt =
    typeof d.finishAt === 'string' && /^\d{2}:\d{2}$/.test(d.finishAt)
      ? d.finishAt
      : null;

  let run: ScheduleState['run'] = null;
  if (d.run && typeof d.run === 'object') {
    const r = d.run as Record<string, unknown>;
    if (isFiniteNumber(r.startedAt)) {
      run = {
        startedAt: r.startedAt,
        pausedAt: isFiniteNumber(r.pausedAt) ? r.pausedAt : null,
      };
    }
  }

  return { tasks, trackCount, finishAt, run };
};

const loadState = (): ScheduleState => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return sanitizeState(JSON.parse(stored));
  } catch (error) {
    console.error('Failed to load state:', error);
  }
  return createInitialState();
};

/* ---------- Signals ---------- */

export const state = signal<ScheduleState>(loadState());

/** Pixels per minute in the schedule view */
export const zoom = signal<number>(Number(localStorage.getItem(ZOOM_KEY)) || 6);
export const MIN_ZOOM = 2;
export const MAX_ZOOM = 20;

/** Current time, updated every second */
export const now = signal(Date.now());
setInterval(() => {
  now.value = Date.now();
}, 1000);

effect(() => {
  localStorage.setItem(ZOOM_KEY, String(zoom.value));
});

/* ---------- Derived ---------- */

export const scheduledTasks = computed(() =>
  state.value.tasks.filter((t) => t.track !== null)
);

export const poolTasks = computed(() =>
  state.value.tasks.filter((t) => t.track === null)
);

/** Total length of the schedule in minutes */
export const totalMinutes = computed(() =>
  scheduledTasks.value.reduce((max, t) => Math.max(max, t.start + t.duration), 0)
);

/**
 * The epoch ms that schedule offset 0 corresponds to,
 * or null if there's no way to show clock times yet.
 */
export const baseEpoch = computed((): number | null => {
  const { run, finishAt } = state.value;
  if (run) return run.startedAt;
  if (finishAt) {
    return (
      nextOccurrence(finishAt, now.value) - totalMinutes.value * MINUTE
    );
  }
  return null;
});

/** Minutes elapsed since starting, or null if not running */
export const elapsedMinutes = computed((): number | null => {
  const { run } = state.value;
  if (!run) return null;
  return ((run.pausedAt ?? now.value) - run.startedAt) / MINUTE;
});

/* ---------- Helpers ---------- */

const makeId = () => Math.random().toString(36).slice(2, 8);

/** Can a task with this duration be placed here without overlapping others? */
export const fits = (
  tasks: Task[],
  ignoreId: string | null,
  track: number,
  start: number,
  duration: number
): boolean =>
  start >= 0 &&
  !tasks.some(
    (t) =>
      t.id !== ignoreId &&
      t.track === track &&
      start < t.start + t.duration &&
      t.start < start + duration
  );

/**
 * Where a task would go if dropped at `start` in `track`, pushing later
 * tasks in that track down to make room.
 *
 * If `start` lands part-way through another task, the task goes after it.
 * Later tasks are only pushed as far as needed, so a gap absorbs the push.
 */
export const planPlacement = (
  tasks: Task[],
  id: string,
  track: number,
  start: number,
  duration: number
): { start: number; pushes: Record<string, number> } => {
  const others = tasks
    .filter((t) => t.id !== id && t.track === track)
    .sort((a, b) => a.start - b.start);

  // Tasks in a track don't overlap, so at most one contains `start`
  for (const t of others) {
    if (t.start < start && t.start + t.duration > start) {
      start = t.start + t.duration;
    }
  }

  const pushes: Record<string, number> = {};
  let cursor = start + duration;
  for (const t of others) {
    if (t.start < start) continue;
    if (t.start >= cursor) break;
    pushes[t.id] = cursor;
    cursor += t.duration;
  }

  return { start, pushes };
};

/**
 * The most negative shift allowed for tasks starting at or after `at`,
 * without overlapping tasks before `at` or going below 0.
 */
export const shiftLimit = (tasks: Task[], at: number): number => {
  let room = Infinity;
  const tracks = new Set(tasks.map((t) => t.track));
  for (const track of tracks) {
    if (track === null) continue;
    const inTrack = tasks.filter((t) => t.track === track);
    const moved = inTrack.filter((t) => t.start >= at);
    if (moved.length === 0) continue;
    const firstMoved = Math.min(...moved.map((t) => t.start));
    const fixedEnd = Math.max(
      0,
      ...inTrack.filter((t) => t.start < at).map((t) => t.start + t.duration)
    );
    room = Math.min(room, firstMoved - fixedEnd);
  }
  return room === Infinity ? 0 : -room;
};

/* ---------- Undo / redo ---------- */

/** The parts of state that undo/redo applies to. Running state is excluded. */
type UndoableState = Pick<ScheduleState, 'tasks' | 'trackCount' | 'finishAt'>;

const MAX_UNDO = 100;
const COALESCE_MS = 1000;

const undoStack = signal<UndoableState[]>([]);
const redoStack = signal<UndoableState[]>([]);
export const canUndo = computed(() => undoStack.value.length > 0);
export const canRedo = computed(() => redoStack.value.length > 0);

const snapshot = ({ tasks, trackCount, finishAt }: ScheduleState) => ({
  tasks,
  trackCount,
  finishAt,
});

let lastCoalesceKey: string | null = null;
let lastChangeTime = 0;

/**
 * Update state, recording undo history if undoable parts change.
 * Consecutive changes with the same coalesceKey (within a second) are
 * merged into one undo step.
 */
const update = (
  fn: (s: ScheduleState) => ScheduleState,
  coalesceKey: string | null = null
) => {
  const prev = state.value;
  const next = fn(prev);
  if (next === prev) return;

  const undoableChanged =
    next.tasks !== prev.tasks ||
    next.trackCount !== prev.trackCount ||
    next.finishAt !== prev.finishAt;

  if (undoableChanged) {
    const time = Date.now();
    const coalesce =
      coalesceKey !== null &&
      coalesceKey === lastCoalesceKey &&
      time - lastChangeTime < COALESCE_MS;

    if (!coalesce) {
      undoStack.value = [...undoStack.value.slice(-(MAX_UNDO - 1)), snapshot(prev)];
    }
    redoStack.value = [];
    lastCoalesceKey = coalesceKey;
    lastChangeTime = time;
  }

  state.value = next;
};

const restore = (
  from: typeof undoStack,
  to: typeof undoStack
) => {
  const stack = from.value;
  if (stack.length === 0) return;
  to.value = [...to.value, snapshot(state.value)];
  from.value = stack.slice(0, -1);
  state.value = { ...state.value, ...stack.at(-1)! };
  lastCoalesceKey = null;
};

export const undo = () => restore(undoStack, redoStack);
export const redo = () => restore(redoStack, undoStack);

const updateTasks = (fn: (tasks: Task[]) => Task[]) =>
  update((s) => ({ ...s, tasks: fn(s.tasks) }));

/* ---------- Actions ---------- */

export const addTask = (name: string, duration: number): Task => {
  const task: Task = { id: makeId(), name, duration, track: null, start: 0 };
  updateTasks((tasks) => [...tasks, task]);
  return task;
};

export const updateTask = (id: string, patch: Partial<Omit<Task, 'id'>>) =>
  updateTasks((tasks) =>
    tasks.map((t) => (t.id === id ? { ...t, ...patch } : t))
  );

export const deleteTask = (id: string) =>
  updateTasks((tasks) => tasks.filter((t) => t.id !== id));

/** Move a task to the pool */
export const unscheduleTask = (id: string) =>
  updateTask(id, { track: null, start: 0 });

/** Place a task in a track, pushing later tasks down to make room */
export const placeTask = (id: string, track: number, start: number) =>
  updateTasks((tasks) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) return tasks;
    const plan = planPlacement(tasks, id, track, start, task.duration);
    return tasks.map((t) => {
      if (t.id === id) return { ...t, track, start: plan.start };
      if (t.id in plan.pushes) return { ...t, start: plan.pushes[t.id] };
      return t;
    });
  });

/** Shift all scheduled tasks starting at or after `at` by `delta` minutes */
export const shiftFrom = (at: number, delta: number) => {
  if (delta === 0) return;
  updateTasks((tasks) =>
    tasks.map((t) =>
      t.track !== null && t.start >= at ? { ...t, start: t.start + delta } : t
    )
  );
};

export const addTrack = () =>
  update((s) => ({ ...s, trackCount: s.trackCount + 1 }));

/** Remove a track, moving its tasks back to the pool */
export const removeTrack = (index: number) =>
  update((s) => {
    if (s.trackCount <= 1) return s;
    return {
      ...s,
      trackCount: s.trackCount - 1,
      tasks: s.tasks.map((t) => {
        if (t.track === null || t.track < index) return t;
        if (t.track === index) return { ...t, track: null, start: 0 };
        return { ...t, track: t.track - 1 };
      }),
    };
  });

export const setFinishAt = (finishAt: string | null) =>
  update((s) => ({ ...s, finishAt }), 'finishAt');

export const startRun = () =>
  update((s) => ({ ...s, run: { startedAt: Date.now(), pausedAt: null } }));

export const pauseRun = () =>
  update((s) =>
    s.run && s.run.pausedAt === null
      ? { ...s, run: { ...s.run, pausedAt: Date.now() } }
      : s
  );

export const resumeRun = () =>
  update((s) => {
    if (!s.run || s.run.pausedAt === null) return s;
    const pausedFor = Date.now() - s.run.pausedAt;
    return {
      ...s,
      run: { startedAt: s.run.startedAt + pausedFor, pausedAt: null },
    };
  });

export const stopRun = () => update((s) => ({ ...s, run: null }));

/** Push back all scheduled tasks that haven't started yet */
export const shiftRemaining = (minutes: number) => {
  const elapsed = elapsedMinutes.value;
  if (elapsed === null) return;
  updateTasks((tasks) =>
    tasks.map((t) =>
      t.track !== null && t.start > elapsed
        ? { ...t, start: t.start + minutes }
        : t
    )
  );
};

export const clearSchedule = () =>
  update((s) => ({ ...createInitialState(), trackCount: s.trackCount }));

/* ---------- URL & storage persistence ---------- */

// The URL hash is the source of truth for each tab, so different tabs can
// hold different plans. localStorage holds the most recently changed plan,
// which is used when the page is opened without a hash.

interface Base64Uint8Array extends Uint8Array {
  toBase64(options: { alphabet: 'base64url'; omitPadding: boolean }): string;
}
interface Uint8ArrayWithBase64 {
  fromBase64(str: string, options: { alphabet: 'base64url' }): Uint8Array;
}

const HASH_PREFIX = '#s=';

const encodeState = async (value: ScheduleState): Promise<string> => {
  const stream = new Blob([JSON.stringify(value)])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(
    await new Response(stream).arrayBuffer()
  ) as Base64Uint8Array;
  return bytes.toBase64({ alphabet: 'base64url', omitPadding: true });
};

const decodeState = async (encoded: string): Promise<ScheduleState> => {
  const bytes = (Uint8Array as unknown as Uint8ArrayWithBase64).fromBase64(
    encoded,
    { alphabet: 'base64url' }
  );
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return sanitizeState(JSON.parse(await new Response(stream).text()));
};

export const createShareURL = async (): Promise<string> => {
  const url = new URL(location.href);
  url.hash = HASH_PREFIX + (await encodeState(state.value));
  return url.href;
};

/** If the URL contains a plan, load it into state */
export const loadStateFromURL = async (): Promise<void> => {
  if (!location.hash.startsWith(HASH_PREFIX)) return;
  try {
    const loaded = await decodeState(location.hash.slice(HASH_PREFIX.length));
    // Ignore our own hash writes
    if (JSON.stringify(loaded) === JSON.stringify(state.value)) return;
    state.value = loaded;
    // History belongs to the previous plan
    undoStack.value = [];
    redoStack.value = [];
  } catch (error) {
    console.error('Failed to load state from URL:', error);
  }
};

let hashWriteFrame = 0;
let hashWriteVersion = 0;

const writeHash = (value: ScheduleState) => {
  // Coalesce rapid changes into one write per frame
  cancelAnimationFrame(hashWriteFrame);
  hashWriteFrame = requestAnimationFrame(async () => {
    const version = ++hashWriteVersion;
    const encoded = await encodeState(value);
    // A newer write started while this one was compressing
    if (version !== hashWriteVersion) return;
    const hash = HASH_PREFIX + encoded;
    if (location.hash === hash) return;
    // replaceState so edits don't fill up the back button.
    // This doesn't fire hashchange.
    history.replaceState(history.state, '', hash);
  });
};

/**
 * Load state from the URL (if present), then keep the URL and localStorage
 * in sync with state.
 */
export const initPersistence = async () => {
  await loadStateFromURL();
  addEventListener('hashchange', () => loadStateFromURL());

  effect(() => {
    const value = state.value;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    writeHash(value);
  });
};
