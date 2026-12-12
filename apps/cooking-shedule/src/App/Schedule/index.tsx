import type { FunctionalComponent } from 'preact';
import { useRef } from 'preact/hooks';
import {
  addTrack,
  baseEpoch,
  elapsedMinutes,
  removeTrack,
  scheduledTasks,
  state,
  totalMinutes,
  zoom,
} from '../../state';
import { drag, startPointerDrag } from '../../drag';
import { axisDrag, startAxisDrag } from '../../axis-drag';
import { editingTaskId } from '../../ui';
import { formatClock, formatDuration, offsetToEpoch } from '../../time';
import type { Task } from '../../types';
import './styles.css';

const LABEL_INTERVALS = [5, 10, 15, 30, 60, 120];
const MIN_LABEL_GAP_PX = 36;

const formatOffset = (minutes: number, base: number | null) =>
  base === null
    ? `+${formatDuration(minutes)}`
    : formatClock(offsetToEpoch(base, minutes));

const TaskBlock: FunctionalComponent<{
  task: Task;
  base: number | null;
  elapsed: number | null;
}> = ({ task, base, elapsed }) => {
  const end = task.start + task.duration;
  let status = '';
  let progress = 0;
  if (elapsed !== null) {
    if (elapsed >= end) status = 'done';
    else if (elapsed >= task.start) {
      status = 'active';
      progress = (elapsed - task.start) / task.duration;
    }
  }
  const d = drag.value;
  const dragClass = d?.task.id === task.id ? `is-${d.phase}` : '';

  return (
    <button
      class={`task ${status} ${dragClass}`}
      data-task-id={task.id}
      style={{
        top: `${task.start * zoom.value}px`,
        height: `${task.duration * zoom.value}px`,
        '--progress': progress,
      }}
      onPointerDown={(e) => startPointerDrag(e, task)}
      onClick={() => (editingTaskId.value = task.id)}
      onContextMenu={(e) => e.preventDefault()}
      title={task.notes}
      aria-label={`${task.name}, starts ${formatOffset(task.start, base)}, lasts ${formatDuration(task.duration)}.${task.notes ? ` Notes: ${task.notes}.` : ''} Activate to edit or move.`}
    >
      <span class="task-name">
        {task.name}
        {task.notes && <span class="task-has-notes" aria-hidden="true"> ✎</span>}
      </span>
      <span class="task-meta">
        {formatOffset(task.start, base)} · {formatDuration(task.duration)}
      </span>
    </button>
  );
};

/** Keep the header and body horizontal scroll positions in sync */
const syncScroll = (
  from: { current: HTMLElement | null },
  to: { current: HTMLElement | null }
) => {
  if (!from.current || !to.current) return;
  if (to.current.scrollLeft !== from.current.scrollLeft) {
    to.current.scrollLeft = from.current.scrollLeft;
  }
};

const Schedule: FunctionalComponent = () => {
  const { trackCount } = state.value;
  const d = drag.value;
  const axis = axisDrag.value;
  const pushes =
    d?.phase === 'dragging' && d.target?.kind === 'track' ? d.target.pushes : {};

  // Tasks as they'd be after the in-progress drag / axis drag
  const tasks = scheduledTasks.value.map((t) => {
    if (axis && t.start >= axis.at) return { ...t, start: t.start + axis.delta };
    if (t.id in pushes) return { ...t, start: pushes[t.id] };
    return t;
  });
  const total = axis
    ? tasks.reduce((max, t) => Math.max(max, t.start + t.duration), 0)
    : totalMinutes.value;
  const elapsed = elapsedMinutes.value;
  const base = baseEpoch.value;
  const pxPerMin = zoom.value;
  const headerScrollerRef = useRef<HTMLDivElement>(null);
  const bodyScrollerRef = useRef<HTMLDivElement>(null);

  const visibleMinutes = Math.max(total + 60, (elapsed ?? 0) + 30, 120);
  const labelInterval =
    LABEL_INTERVALS.find((i) => i * pxPerMin >= MIN_LABEL_GAP_PX) ?? 240;

  // When showing clock times, align labels to round times (e.g. 18:00, 18:15)
  let firstLabel = 0;
  if (base !== null) {
    const date = new Date(base);
    const minuteOfDay =
      date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
    firstLabel =
      Math.ceil(minuteOfDay / labelInterval) * labelInterval - minuteOfDay;
  }
  const labels: number[] = [];
  for (let m = firstLabel; m <= visibleMinutes; m += labelInterval) {
    labels.push(m);
  }

  return (
    <section
      class={`schedule ${axis ? 'axis-dragging' : ''}`}
      style={{
        '--track-count': trackCount,
        '--grid-size': `${labelInterval * pxPerMin}px`,
        '--grid-offset': `${firstLabel * pxPerMin}px`,
      }}
    >
      <div class="schedule-header">
        <div
          class="schedule-header-scroller"
          ref={headerScrollerRef}
          onScroll={() => syncScroll(headerScrollerRef, bodyScrollerRef)}
        >
        <div class="schedule-header-grid">
        <div class="axis-header">
          <button class="small add-track" onClick={addTrack}>
            + Track
          </button>
        </div>
        {Array.from({ length: trackCount }, (_, i) => (
          <div class="track-header" key={i}>
            <span>Track {i + 1}</span>
            {trackCount > 1 && (
              <button
                class="small track-remove"
                aria-label={`Remove track ${i + 1}`}
                title="Remove track (its tasks go back to the list)"
                onClick={() => removeTrack(i)}
              >
                ×
              </button>
            )}
          </div>
        ))}
        </div>
        </div>
      </div>

      <div
        class="schedule-scroller"
        ref={bodyScrollerRef}
        onScroll={() => syncScroll(bodyScrollerRef, headerScrollerRef)}
      >
      <div
        class="schedule-body"
        style={{ height: `${visibleMinutes * pxPerMin}px` }}
      >
        <div
          class="axis"
          aria-hidden="true"
          title="Drag down to add time from this point, or up to remove it. Long-press first on touch screens."
          onPointerDown={startAxisDrag}
          onContextMenu={(e) => e.preventDefault()}
        >
          {labels.map((m) => (
            <span key={m} class="axis-label" style={{ top: `${m * pxPerMin}px` }}>
              {formatOffset(m, base)}
            </span>
          ))}
        </div>

        {Array.from({ length: trackCount }, (_, i) => (
          <div class="track" data-track={i} key={i}>
            {tasks
              .filter((t) => t.track === i)
              .map((task) => (
                <TaskBlock key={task.id} task={task} base={base} elapsed={elapsed} />
              ))}
            {d?.phase === 'dragging' &&
              d.target?.kind === 'track' &&
              d.target.track === i && (
              <div
                class="drop-preview"
                style={{
                  top: `${d.target.start * pxPerMin}px`,
                  height: `${d.task.duration * pxPerMin}px`,
                }}
              >
                {formatOffset(d.target.start, base)}
              </div>
            )}
          </div>
        ))}

        {total > 0 && (
          <div class="end-line" style={{ top: `${total * pxPerMin}px` }}>
            <span>
              End {formatOffset(total, base)}
            </span>
          </div>
        )}

        {axis && (
          <div
            class={`axis-gap ${axis.delta < 0 ? 'removing' : ''}`}
            style={{
              top: `${Math.min(axis.at, axis.at + axis.delta) * pxPerMin}px`,
              height: `${Math.abs(axis.delta) * pxPerMin}px`,
            }}
          >
            <span>
              {axis.delta > 0 ? '+' : axis.delta < 0 ? '−' : '±'}
              {formatDuration(Math.abs(axis.delta))}
            </span>
          </div>
        )}

        {elapsed !== null && (
          <div class="now-line" style={{ top: `${elapsed * pxPerMin}px` }} />
        )}
      </div>
      </div>
    </section>
  );
};

export default Schedule;
