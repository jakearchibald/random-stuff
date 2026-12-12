import type { FunctionalComponent } from 'preact';
import { useSignal } from '@preact/signals';
import { addTask, poolTasks } from '../../state';
import { drag, startPointerDrag } from '../../drag';
import { useAnimatedHeight } from '../../animate';
import { editingTaskId, trayCollapsed } from '../../ui';
import { DURATION_HINT, formatDuration, parseDuration } from '../../time';
import './styles.css';

const Pool: FunctionalComponent = () => {
  const name = useSignal('');
  const duration = useSignal('');
  const d = drag.value;
  const dragging = d?.phase === 'dragging';
  const isDropTarget = dragging && d.target?.kind === 'pool';
  const tasks = poolTasks.value;
  const sectionRef = useAnimatedHeight<HTMLElement>();
  const collapsed = trayCollapsed.value;

  return (
    <section
      ref={sectionRef}
      class={`pool ${isDropTarget ? 'drop-active' : ''} ${dragging ? 'dragging' : ''}`}
      data-drop="pool"
      aria-label="Unscheduled tasks"
    >
      <button
        class="pool-toggle"
        aria-expanded={!collapsed}
        aria-controls="pool-content"
        onClick={() => (trayCollapsed.value = !collapsed)}
      >
        <span>
          Unscheduled
          {tasks.length > 0 && <span class="pool-count">{tasks.length}</span>}
        </span>
        <span class="pool-chevron" aria-hidden="true" />
      </button>

      <div id="pool-content" class="pool-content" hidden={collapsed}>
      <form
        class="add-task"
        onSubmit={(e) => {
          e.preventDefault();
          const minutes = parseDuration(duration.value);
          if (!name.value.trim() || minutes === null) return;
          addTask(name.value.trim(), minutes);
          name.value = '';
          duration.value = '';
          (e.currentTarget.elements.namedItem('name') as HTMLInputElement).focus();
        }}
      >
        <input
          name="name"
          class="add-task-name"
          placeholder="Task, e.g. Roast potatoes"
          required
          value={name.value}
          onInput={(e) => (name.value = (e.target as HTMLInputElement).value)}
        />
        <input
          class="add-task-duration"
          placeholder="Mins"
          aria-label="Duration, e.g. 45 or 1h30"
          title={DURATION_HINT}
          autocomplete="off"
          required
          value={duration.value}
          onInput={(e) => {
            const input = e.target as HTMLInputElement;
            duration.value = input.value;
            input.setCustomValidity(
              input.value.trim() && parseDuration(input.value) === null
                ? DURATION_HINT
                : ''
            );
          }}
        />
        <button class="primary" type="submit">
          Add
        </button>
      </form>

      {tasks.length > 0 ? (
        <ul class="pool-tasks">
          {tasks.map((task) => (
            <li key={task.id}>
              <button
                class={`pool-task ${d?.task.id === task.id ? `is-${d.phase}` : ''}`}
                data-task-id={task.id}
                onPointerDown={(e) => startPointerDrag(e, task)}
                onClick={() => (editingTaskId.value = task.id)}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={`${task.name}, ${formatDuration(task.duration)}. Unscheduled. Activate to edit or place.`}
              >
                <span class="pool-task-name">{task.name}</span>
                <span class="pool-task-duration">
                  {formatDuration(task.duration)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p class="pool-hint">
          {d
            ? 'Drop here to unschedule'
            : 'Add tasks, then drag them into the tracks above. Long-press to drag on touch screens.'}
        </p>
      )}
      </div>
    </section>
  );
};

export default Pool;
