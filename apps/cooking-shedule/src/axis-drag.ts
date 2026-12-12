import { signal } from '@preact/signals';
import { scheduledTasks, shiftFrom, shiftLimit, zoom } from './state';
import { autoScroll, SNAP_GRID } from './drag';

export interface AxisDragState {
  /** Tasks starting at or after this time (minutes) are shifted */
  at: number;
  /** Shift in minutes */
  delta: number;
}

/** In-progress drag on the time axis, used to preview the shift */
export const axisDrag = signal<AxisDragState | null>(null);

/** Snap the grab point to a nearby task edge, so it's easy to pick a point */
const snapAt = (rawAt: number): number => {
  const threshold = 12 / zoom.value;
  let best = rawAt;
  let bestDistance = threshold;
  for (const t of scheduledTasks.value) {
    for (const edge of [t.start, t.start + t.duration]) {
      const distance = Math.abs(rawAt - edge);
      if (distance <= bestDistance) {
        best = edge;
        bestDistance = distance;
      }
    }
  }
  return Math.max(0, best);
};

const LONG_PRESS_MS = 350;
const TOUCH_SLOP = 8;

/**
 * Handle pointerdown on the time axis. Dragging down opens a gap at that
 * point (in all tracks), dragging up closes it.
 *
 * With touch, a long-press is needed first, so regular scrolling still works.
 */
export const startAxisDrag = (event: PointerEvent) => {
  if (event.button !== 0) return;

  const isTouch = event.pointerType === 'touch';
  if (!isTouch) event.preventDefault();

  const body = (event.currentTarget as HTMLElement).closest('.schedule-body')!;
  const pxPerMin = zoom.value;
  const pointerId = event.pointerId;
  const downY = event.clientY;
  let clientY = event.clientY;
  let active = false;
  let at = 0;
  let minDelta = 0;
  let startPageY = 0;
  let frame = 0;
  let longPressTimer = 0;

  const controller = new AbortController();
  const { signal: abortSignal } = controller;

  const updateDelta = () => {
    const deltaMinutes = (clientY + scrollY - startPageY) / pxPerMin;
    const delta = Math.max(
      minDelta,
      Math.round(deltaMinutes / SNAP_GRID) * SNAP_GRID
    );
    if (delta !== axisDrag.value?.delta) axisDrag.value = { at, delta };
  };

  const tick = () => {
    autoScroll(clientY);
    updateDelta();
    frame = requestAnimationFrame(tick);
  };

  const activate = () => {
    active = true;
    if (isTouch) navigator.vibrate?.(20);
    at = snapAt((clientY - body.getBoundingClientRect().top) / pxPerMin);
    minDelta = shiftLimit(scheduledTasks.value, at);
    startPageY = clientY + scrollY;
    axisDrag.value = { at, delta: 0 };
    frame = requestAnimationFrame(tick);
  };

  const finish = (commit: boolean) => {
    controller.abort();
    clearTimeout(longPressTimer);
    cancelAnimationFrame(frame);
    if (!active) return;
    const delta = axisDrag.value?.delta ?? 0;
    axisDrag.value = null;
    if (commit) shiftFrom(at, delta);
  };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== pointerId) return;
      clientY = e.clientY;
      if (active) updateDelta();
      // Moving before the long-press completes means the user is scrolling
      else if (Math.abs(clientY - downY) > TOUCH_SLOP) finish(false);
    },
    { signal: abortSignal }
  );

  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId === pointerId) finish(true);
    },
    { signal: abortSignal }
  );

  window.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerId === pointerId) finish(false);
    },
    { signal: abortSignal }
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && active) {
        e.preventDefault();
        finish(false);
      }
    },
    { signal: abortSignal }
  );

  // Prevent the page scrolling once the drag is active
  window.addEventListener(
    'touchmove',
    (e) => {
      if (active) e.preventDefault();
    },
    { passive: false, signal: abortSignal }
  );

  if (isTouch) longPressTimer = setTimeout(activate, LONG_PRESS_MS);
  else activate();
};
