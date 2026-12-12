import type { FunctionalComponent } from 'preact';
import { useComputed, useSignal } from '@preact/signals';
import {
  baseEpoch,
  canRedo,
  canUndo,
  clearSchedule,
  createShareURL,
  elapsedMinutes,
  MAX_ZOOM,
  MIN_ZOOM,
  now,
  pauseRun,
  resumeRun,
  scheduledTasks,
  setFinishAt,
  shiftRemaining,
  startRun,
  state,
  stopRun,
  totalMinutes,
  redo,
  undo,
  zoom,
} from '../../state';
import {
  keepScreenOn,
  primeAlerts,
  wakeLockActive,
  wakeLockSupported,
} from '../../alerts';
import {
  formatClock,
  formatCountdown,
  formatDuration,
  MINUTE,
  offsetToEpoch,
} from '../../time';
import './styles.css';

const RunPanel: FunctionalComponent = () => {
  const run = state.value.run!;
  const elapsed = elapsedMinutes.value!;
  const base = baseEpoch.value!;
  const total = totalMinutes.value;
  const paused = run.pausedAt !== null;

  const active = scheduledTasks.value
    .filter((t) => t.start <= elapsed && t.start + t.duration > elapsed)
    .sort((a, b) => a.start + a.duration - (b.start + b.duration));

  const upcoming = scheduledTasks.value
    .filter((t) => t.start > elapsed)
    .sort((a, b) => a.start - b.start);
  const nextStart = upcoming[0]?.start;
  const next = upcoming.filter((t) => t.start === nextStart);

  const done = elapsed >= total;

  return (
    <section class="run-panel">
      <div class="run-status">
        <span class={`run-badge ${paused ? 'paused' : done ? 'done' : ''}`}>
          {paused ? 'Paused' : done ? 'All done!' : 'Running'}
        </span>
        <span>
          {formatCountdown(elapsed * MINUTE)} elapsed of {formatDuration(total)}
          {' · '}finishes {formatClock(offsetToEpoch(base, total))}
        </span>
      </div>

      {active.length > 0 && (
        <div class="run-group">
          <h2>Now</h2>
          <ul>
            {active.map((t) => (
              <li key={t.id}>
                <span class="run-task-name">{t.name}</span>
                <span class="run-task-time">
                  {formatCountdown((t.start + t.duration - elapsed) * MINUTE)}{' '}
                  left
                </span>
                {t.notes && <p class="run-task-notes">{t.notes}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {next.length > 0 && (
        <div class="run-group">
          <h2>Next</h2>
          <ul>
            {next.map((t) => (
              <li key={t.id}>
                <span class="run-task-name">{t.name}</span>
                <span class="run-task-time">
                  in {formatCountdown((t.start - elapsed) * MINUTE)} (
                  {formatClock(offsetToEpoch(base, t.start))})
                </span>
                {t.notes && <p class="run-task-notes">{t.notes}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div class="row">
        {paused ? (
          <button class="primary" onClick={resumeRun}>
            Resume
          </button>
        ) : (
          <button onClick={pauseRun} disabled={done}>
            Pause
          </button>
        )}
        <button
          onClick={() => shiftRemaining(1)}
          disabled={upcoming.length === 0}
          title="Push back everything that hasn't started yet"
        >
          +1 min
        </button>
        <button
          onClick={() => shiftRemaining(5)}
          disabled={upcoming.length === 0}
          title="Push back everything that hasn't started yet"
        >
          +5 min
        </button>
        <button
          class="danger"
          onClick={() => {
            if (done || confirm('Stop running the schedule?')) stopRun();
          }}
        >
          {done ? 'Finish' : 'Stop'}
        </button>
      </div>
    </section>
  );
};

const PlanPanel: FunctionalComponent = () => {
  const { finishAt } = state.value;
  const base = baseEpoch.value;
  const total = totalMinutes.value;
  const lateBy = base !== null ? now.value - base : 0;

  return (
    <section class="plan-panel">
      <div class="row">
        <label class="finish-at">
          Finish at
          <input
            type="time"
            value={finishAt ?? ''}
            onInput={(e) => {
              setFinishAt((e.target as HTMLInputElement).value || null);
            }}
          />
        </label>
        {finishAt && (
          <button class="small" onClick={() => setFinishAt(null)}>
            Clear
          </button>
        )}
        <button
          class="primary start-button"
          disabled={total === 0}
          onClick={() => {
            startRun();
            primeAlerts();
          }}
        >
          Start now
        </button>
      </div>
      {base !== null && total > 0 && (
        <p class={lateBy > 0 ? 'warning' : ''}>
          {lateBy > 0
            ? `You should have started ${formatDuration(lateBy / MINUTE)} ago (${formatClock(base)})`
            : `Start at ${formatClock(base)} to finish at ${finishAt}`}
        </p>
      )}
    </section>
  );
};

const Controls: FunctionalComponent = () => {
  const shareStatus = useSignal<string | null>(null);
  const total = totalMinutes.value;
  const base = baseEpoch.value;
  const running = useComputed(() => state.value.run !== null);
  const runningUnpaused =
    state.value.run !== null && state.value.run.pausedAt === null;

  const share = async () => {
    const url = await createShareURL();
    if ('share' in navigator) {
      try {
        await navigator.share({ url, title: 'Cooking schedule' });
        return;
      } catch (error) {
        if ((error as DOMException).name === 'AbortError') return;
      }
    }
    await navigator.clipboard.writeText(url);
    shareStatus.value = 'Link copied!';
    setTimeout(() => (shareStatus.value = null), 2000);
  };

  return (
    <header class="controls">
      <div class="controls-top">
        <h1>Cooking schedule</h1>
        <p class="total">
          Total <strong>{formatDuration(total)}</strong>
          {base !== null && total > 0 && (
            <span class="total-clock">
              {formatClock(base)} – {formatClock(offsetToEpoch(base, total))}
            </span>
          )}
        </p>
      </div>

      {running.value ? <RunPanel /> : <PlanPanel />}

      <div class="row secondary-controls">
        <span class="zoom">
          <button
            class="small"
            aria-label="Zoom out"
            disabled={zoom.value <= MIN_ZOOM}
            onClick={() => (zoom.value = Math.max(MIN_ZOOM, zoom.value / 1.5))}
          >
            −
          </button>
          <span>Zoom</span>
          <button
            class="small"
            aria-label="Zoom in"
            disabled={zoom.value >= MAX_ZOOM}
            onClick={() => (zoom.value = Math.min(MAX_ZOOM, zoom.value * 1.5))}
          >
            +
          </button>
        </span>
        <button
          class="small"
          disabled={!canUndo.value}
          onClick={undo}
          aria-keyshortcuts="Control+Z Meta+Z"
          title="Undo (Ctrl/⌘+Z)"
        >
          Undo
        </button>
        <button
          class="small"
          disabled={!canRedo.value}
          onClick={redo}
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
          title="Redo (Ctrl/⌘+Shift+Z)"
        >
          Redo
        </button>
        {wakeLockSupported && (
          <button
            class={`small screen-toggle ${wakeLockActive.value ? 'on' : ''}`}
            aria-pressed={wakeLockActive.value}
            // While running, the screen is kept on regardless
            disabled={runningUnpaused}
            title={
              runningUnpaused
                ? 'The screen stays on while the schedule is running'
                : 'Stop the screen dimming or locking'
            }
            onClick={() => (keepScreenOn.value = !wakeLockActive.value)}
          >
            {wakeLockActive.value ? 'Screen stays on' : 'Keep screen on'}
          </button>
        )}
        <button class="small" onClick={share}>
          {shareStatus.value ?? 'Share link'}
        </button>
        <button
          class="small"
          onClick={() => {
            if (confirm('Remove all tasks?')) clearSchedule();
          }}
        >
          Clear all
        </button>
      </div>
    </header>
  );
};

export default Controls;
