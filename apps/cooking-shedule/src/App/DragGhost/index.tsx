import type { FunctionalComponent } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { drag, type DragState } from '../../drag';
import { prefersReducedMotion } from '../../animate';
import { formatDuration } from '../../time';
import './styles.css';

const PICKUP_DURATION = 150;

const Ghost: FunctionalComponent<{ d: DragState }> = ({ d }) => {
  const ref = useRef<HTMLDivElement>(null);

  // Animate from the look of the picked-up element to the 'lifted' look
  useLayoutEffect(() => {
    if (prefersReducedMotion()) return;
    ref.current!.animate(
      [
        {
          offset: 0,
          rotate: '0deg',
          scale: '1',
          boxShadow: '0 0 0 rgb(0 0 0 / 0)',
          ...d.sourceStyle,
        },
      ],
      { duration: PICKUP_DURATION, easing: 'ease-out' }
    );
  }, []);

  return (
    <div
      ref={ref}
      class="drag-ghost"
      aria-hidden="true"
      style={{
        left: `${d.pointerX - d.grabOffsetX}px`,
        top: `${d.pointerY - d.grabOffsetY}px`,
        width: `${d.width}px`,
        height: `${d.height}px`,
      }}
    >
      <span class="drag-ghost-name">{d.task.name}</span>
      <span>{formatDuration(d.task.duration)}</span>
    </div>
  );
};

const DragGhost: FunctionalComponent = () => {
  const d = drag.value;
  if (!d) return null;
  return <Ghost key={d.id} d={d} />;
};

export default DragGhost;
