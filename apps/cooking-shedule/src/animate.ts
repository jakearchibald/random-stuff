import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

export const LAYOUT_DURATION = 250;
export const LAYOUT_EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Animations that change page layout are given this ID */
const LAYOUT_ANIMATION_ID = 'layout';

export const prefersReducedMotion = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Measure an element as it'll be once all layout animations have finished.
 */
export const finalRect = (el: Element): DOMRect => {
  const animations = document
    .getAnimations()
    .filter((a) => a.id === LAYOUT_ANIMATION_ID);
  const times = animations.map((a) => a.currentTime);
  // Jumping past the end (with no fill) removes the effect
  for (const a of animations) {
    a.currentTime = a.effect!.getComputedTiming().endTime!;
  }
  const rect = el.getBoundingClientRect();
  animations.forEach((a, i) => (a.currentTime = times[i]));
  return rect;
};

/**
 * Animate an element's height whenever it changes due to a render,
 * so the content below doesn't jump.
 */
export const useAnimatedHeight = <T extends HTMLElement>(): RefObject<T | null> => {
  const ref = useRef<T>(null);
  const lastHeight = useRef<number | null>(null);
  const animation = useRef<Animation | null>(null);
  const animationTarget = useRef<number | null>(null);

  // Keep the stored height fresh if it changes for other reasons (e.g. resize)
  useLayoutEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(() => {
      if (animation.current) return;
      lastHeight.current = el.getBoundingClientRect().height;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Runs after every render
  useLayoutEffect(() => {
    const el = ref.current!;

    // If an animation is running, and the target height hasn't changed,
    // let it continue.
    if (animation.current) {
      const anim = animation.current;
      const currentTime = anim.currentTime;
      anim.currentTime = anim.effect!.getComputedTiming().endTime!;
      const natural = el.getBoundingClientRect().height;
      anim.currentTime = currentTime;
      if (Math.abs(natural - animationTarget.current!) < 1) return;
    }

    // If mid-animation, start from the currently animated height
    const from = animation.current
      ? el.getBoundingClientRect().height
      : lastHeight.current;
    animation.current?.cancel();
    animation.current = null;

    const to = el.getBoundingClientRect().height;
    lastHeight.current = to;

    if (from === null || Math.abs(from - to) < 1 || prefersReducedMotion()) {
      return;
    }

    const anim = el.animate(
      [
        { height: `${from}px`, overflow: 'clip' },
        { height: `${to}px`, overflow: 'clip' },
      ],
      { duration: LAYOUT_DURATION, easing: LAYOUT_EASING }
    );
    anim.id = LAYOUT_ANIMATION_ID;
    animation.current = anim;
    animationTarget.current = to;
    anim.finished.then(
      () => {
        if (animation.current === anim) animation.current = null;
      },
      () => {}
    );
  });

  return ref;
};
