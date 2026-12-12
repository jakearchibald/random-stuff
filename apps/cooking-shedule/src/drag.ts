import { signal } from '@preact/signals';
import {
  placeTask,
  planPlacement,
  scheduledTasks,
  state,
  unscheduleTask,
  zoom,
} from './state';
import type { Task } from './types';
import {
  finalRect,
  LAYOUT_DURATION,
  LAYOUT_EASING,
  prefersReducedMotion,
} from './animate';

export type DropTarget =
  | {
      kind: 'track';
      track: number;
      start: number;
      /** Other tasks that would be pushed down: id -> new start */
      pushes: Record<string, number>;
    }
  | { kind: 'pool' };

export interface DragState {
  /** Unique per drag session */
  id: number;
  /** 'dropping' while the ghost animates into its final position */
  phase: 'dragging' | 'dropping';
  task: Task;
  /** Appearance of the picked-up element, so the ghost can animate from it */
  sourceStyle: Keyframe;
  pointerX: number;
  pointerY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  width: number;
  height: number;
  target: DropTarget | null;
}

export const drag = signal<DragState | null>(null);

const MOUSE_THRESHOLD = 4;
const TOUCH_SLOP = 8;
const LONG_PRESS_MS = 350;
export const SNAP_GRID = 5;
const AUTO_SCROLL_EDGE = 60;

/** Scroll the track area horizontally if the pointer is near its edges */
const autoScrollTracks = (x: number, y: number) => {
  const scroller = document.querySelector('.schedule-scroller');
  const axis = document.querySelector('.axis');
  if (!scroller || !axis) return;
  const rect = scroller.getBoundingClientRect();
  if (y < rect.top || y > rect.bottom) return;
  const left = axis.getBoundingClientRect().right;
  const edge = 40;
  if (x < left + edge && x > rect.left) {
    scroller.scrollLeft -= Math.ceil((left + edge - x) / 4);
  } else if (x > rect.right - edge) {
    scroller.scrollLeft += Math.ceil((x - (rect.right - edge)) / 4);
  }
};

/**
 * Scroll the page if the pointer is near the top or bottom of the visible
 * schedule. The bottom is the top of the tray, if it's on screen, so hovering
 * over the tray doesn't scroll.
 */
export const autoScroll = (pointerY: number, pointerX?: number) => {
  if (pointerX !== undefined) autoScrollTracks(pointerX, pointerY);

  const tray = document.querySelector('[data-drop="pool"]');
  const bottom = Math.min(
    innerHeight,
    tray?.getBoundingClientRect().top ?? innerHeight
  );
  if (pointerY < AUTO_SCROLL_EDGE) {
    scrollBy(0, -Math.ceil((AUTO_SCROLL_EDGE - pointerY) / 4));
  } else if (pointerY > bottom - AUTO_SCROLL_EDGE && pointerY < bottom) {
    scrollBy(0, Math.ceil((pointerY - (bottom - AUTO_SCROLL_EDGE)) / 4));
  }
};

let dragId = 0;

/** The parts of an element's appearance the ghost animates to/from */
const appearanceOf = (el: HTMLElement): Keyframe => {
  const style = getComputedStyle(el);
  return {
    backgroundColor: style.backgroundColor,
    borderColor: style.borderTopColor,
    borderRadius: style.borderRadius,
  };
};

let currentDropAnimation: Animation | null = null;

/** Jump any running drop animation to its end */
const finishDropAnimation = () => currentDropAnimation?.finish();

/**
 * Animate into the task's (possibly new) position, then end the drag.
 * State should already be updated when this is called.
 *
 * Rather than animating the ghost, this flies a clone of the destination
 * element, so the content is in its final form from the start. The clone
 * starts with the ghost's box & appearance, and animates to the destination's.
 */
const animateDrop = async (d: DragState) => {
  const dropping: DragState = { ...d, phase: 'dropping' };
  drag.value = dropping;

  // Wait for the task to render in its final position
  await new Promise(requestAnimationFrame);

  const ghost = document.querySelector<HTMLElement>('.drag-ghost');
  const dest = document.querySelector<HTMLElement>(
    `[data-task-id="${d.task.id}"]`
  );

  if (ghost && dest && drag.value === dropping && !prefersReducedMotion()) {
    const ghostStyle = getComputedStyle(ghost);
    // The drop may cause layout animations (e.g. the pool changing height).
    // Fly to where the destination will be once those finish.
    // If the destination is hidden (e.g. the tray is collapsed), fly to the
    // tray's header and fade out.
    const destVisible = dest.checkVisibility();
    const to = finalRect(
      destVisible ? dest : (document.querySelector('.pool-toggle') ?? dest)
    );
    const from: Keyframe = {
      left: `${d.pointerX - d.grabOffsetX}px`,
      top: `${d.pointerY - d.grabOffsetY}px`,
      width: ghostStyle.width,
      height: ghostStyle.height,
      rotate: ghostStyle.rotate,
      scale: ghostStyle.scale,
      boxShadow: ghostStyle.boxShadow,
      ...appearanceOf(ghost),
    };

    const clone = dest.cloneNode(true) as HTMLElement;
    clone.classList.remove('is-dropping');
    clone.removeAttribute('data-task-id');
    clone.setAttribute('aria-hidden', 'true');
    clone.inert = true;
    Object.assign(clone.style, {
      position: 'fixed',
      margin: '0',
      right: 'auto',
      bottom: 'auto',
      zIndex: '10',
      pointerEvents: 'none',
      transition: 'none',
      boxSizing: 'border-box',
    });
    document.body.append(clone);
    ghost.style.visibility = 'hidden';

    currentDropAnimation = clone.animate(
      [
        from,
        {
          left: `${to.left}px`,
          top: `${to.top}px`,
          width: `${to.width}px`,
          height: `${to.height}px`,
          rotate: '0deg',
          scale: '1',
          boxShadow: '0 0 0 rgb(0 0 0 / 0)',
          ...appearanceOf(dest),
          ...(destVisible ? {} : { opacity: 0, height: `${Math.min(to.height, 40)}px` }),
        },
      ],
      { duration: LAYOUT_DURATION, easing: LAYOUT_EASING, fill: 'forwards' }
    );
    await currentDropAnimation.finished.catch(() => {});
    currentDropAnimation = null;
    clone.remove();
  }

  // A new drag may have started in the meantime
  if (drag.value === dropping) drag.value = null;
};

/** Pick a start time, snapping to other tasks' edges, or the grid */
const snapStart = (task: Task, rawStart: number): number => {
  const threshold = Math.max(2, 12 / zoom.value);
  const edges = new Set<number>([0]);
  for (const t of scheduledTasks.value) {
    if (t.id === task.id) continue;
    edges.add(t.start);
    edges.add(t.start + t.duration);
  }

  let best: number | null = null;
  let bestDistance = Infinity;
  for (const edge of edges) {
    for (const candidate of [edge, edge - task.duration]) {
      const distance = Math.abs(rawStart - candidate);
      if (candidate >= 0 && distance <= threshold && distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }

  if (best !== null) return best;
  return Math.max(0, Math.round(rawStart / SNAP_GRID) * SNAP_GRID);
};

const findTarget = (d: DragState): DropTarget | null => {
  const { pointerX: x, pointerY: y } = d;

  const pool = document.querySelector('[data-drop="pool"]');
  if (pool) {
    const r = pool.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      return { kind: 'pool' };
    }
  }

  // Ignore parts of tracks scrolled out of view horizontally
  const scroller = document.querySelector('.schedule-scroller');
  const axis = document.querySelector('.axis');
  if (scroller && axis) {
    const visibleLeft = axis.getBoundingClientRect().right;
    const visibleRight = scroller.getBoundingClientRect().right;
    if (x < visibleLeft || x > visibleRight) return null;
  }

  for (const el of document.querySelectorAll<HTMLElement>('[data-track]')) {
    const r = el.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top - 40 || y > r.bottom + 40) {
      continue;
    }
    const track = Number(el.dataset.track);
    const grabY = Math.min(d.grabOffsetY, d.task.duration * zoom.value);
    const rawStart = (y - grabY - r.top) / zoom.value;
    const plan = planPlacement(
      state.value.tasks,
      d.task.id,
      track,
      snapStart(d.task, rawStart),
      d.task.duration
    );
    return { kind: 'track', track, ...plan };
  }

  return null;
};

/** Swallow the click that follows a drag, so it isn't treated as a tap */
const suppressNextClick = () => {
  const controller = new AbortController();
  window.addEventListener(
    'click',
    (e) => {
      e.stopPropagation();
      e.preventDefault();
      controller.abort();
    },
    { capture: true, signal: controller.signal }
  );
  setTimeout(() => controller.abort(), 0);
};

/** Handle pointerdown on a task. Taps are left to the regular click event. */
export const startPointerDrag = (event: PointerEvent, task: Task) => {
  if (event.button !== 0) return;

  // Cut short any drop animation that's still running
  if (drag.value?.phase === 'dropping') {
    finishDropAnimation();
    drag.value = null;
  }

  const element = event.currentTarget as HTMLElement;
  const rect = element.getBoundingClientRect();
  const startX = event.clientX;
  const startY = event.clientY;
  const isTouch = event.pointerType === 'touch';
  const pointerId = event.pointerId;
  const controller = new AbortController();
  const { signal: abortSignal } = controller;

  let active = false;
  let lastX = startX;
  let lastY = startY;
  let longPressTimer = 0;
  let frame = 0;

  const activate = () => {
    active = true;
    navigator.vibrate?.(20);
    const d: DragState = {
      id: ++dragId,
      phase: 'dragging',
      task,
      sourceStyle: appearanceOf(element),
      pointerX: lastX,
      pointerY: lastY,
      grabOffsetX: startX - rect.left,
      grabOffsetY: startY - rect.top,
      width: rect.width,
      height: rect.height,
      target: null,
    };
    d.target = findTarget(d);
    drag.value = d;
    frame = requestAnimationFrame(tick);
  };

  // Auto-scroll near the viewport edges, and keep the target up to date
  const tick = () => {
    const d = drag.value;
    if (!d) return;
    autoScroll(d.pointerY, d.pointerX);
    const target = findTarget(d);
    if (JSON.stringify(target) !== JSON.stringify(d.target)) {
      drag.value = { ...d, target };
    }
    frame = requestAnimationFrame(tick);
  };

  const finish = (commit: boolean) => {
    controller.abort();
    clearTimeout(longPressTimer);
    cancelAnimationFrame(frame);

    if (!active) return;

    suppressNextClick();
    const d = drag.value;
    if (!d) return;
    const { target } = d;
    if (commit && target?.kind === 'pool') unscheduleTask(task.id);
    else if (commit && target?.kind === 'track') {
      placeTask(task.id, target.track, target.start);
    }
    // Animates to the new position, or back to the original if not moved
    animateDrop(d);
  };

  if (isTouch) {
    longPressTimer = setTimeout(activate, LONG_PRESS_MS);
  }

  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== pointerId) return;
      lastX = e.clientX;
      lastY = e.clientY;
      const distance = Math.hypot(lastX - startX, lastY - startY);

      if (!active) {
        if (isTouch) {
          // Moving before the long-press completes means the user is scrolling
          if (distance > TOUCH_SLOP) {
            clearTimeout(longPressTimer);
          }
        } else if (distance > MOUSE_THRESHOLD) {
          activate();
        }
        return;
      }

      const d = drag.value;
      if (!d) return;
      const next = { ...d, pointerX: lastX, pointerY: lastY };
      next.target = findTarget(next);
      drag.value = next;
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

  // Prevent the page scrolling while dragging with touch
  window.addEventListener(
    'touchmove',
    (e) => {
      if (active) e.preventDefault();
    },
    { passive: false, signal: abortSignal }
  );
};
