import type { FunctionalComponent } from 'preact';
import { useSignal } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { baseEpoch, deleteTask, fits, state, updateTask } from '../../state';
import { editingTaskId } from '../../ui';
import {
  DURATION_HINT,
  formatClock,
  formatDuration,
  offsetToEpoch,
  parseDuration,
} from '../../time';
import type { Task } from '../../types';
import './styles.css';

const POOL = 'pool';

const TaskForm: FunctionalComponent<{ task: Task; onClose: () => void }> = ({
  task,
  onClose,
}) => {
  const name = useSignal(task.name);
  const duration = useSignal(formatDuration(task.duration));
  const track = useSignal(task.track === null ? POOL : String(task.track));
  const start = useSignal(String(task.start));
  const notes = useSignal(task.notes ?? '');
  const error = useSignal<string | null>(null);
  const base = baseEpoch.value;
  const { trackCount } = state.value;

  const save = (e: SubmitEvent) => {
    e.preventDefault();
    const newDuration = parseDuration(duration.value);
    const newTrack = track.value === POOL ? null : Number(track.value);
    const newStart = newTrack === null ? 0 : Math.round(Number(start.value));

    if (!name.value.trim()) return (error.value = 'Give the task a name');
    if (newDuration === null) return (error.value = `Invalid duration. ${DURATION_HINT}`);
    if (newTrack !== null) {
      if (!(newStart >= 0)) return (error.value = 'Start must be 0 or more');
      if (!fits(state.value.tasks, task.id, newTrack, newStart, newDuration)) {
        return (error.value = 'That overlaps another task in the same track');
      }
    }

    updateTask(task.id, {
      name: name.value.trim(),
      duration: newDuration,
      track: newTrack,
      start: newStart,
      notes: notes.value.trim() || undefined,
    });
    onClose();
  };

  const startMinutes = Number(start.value);

  return (
    <form method="dialog" class="task-form" onSubmit={save}>
      <h2>Edit task</h2>
      <label>
        Name
        <input
          value={name.value}
          required
          onInput={(e) => (name.value = (e.target as HTMLInputElement).value)}
        />
      </label>
      <label>
        Duration
        <input
          autocomplete="off"
          placeholder="e.g. 45 or 1h30"
          required
          value={duration.value}
          onInput={(e) =>
            (duration.value = (e.target as HTMLInputElement).value)
          }
        />
      </label>
      <label>
        Track
        <select
          value={track.value}
          onChange={(e) => (track.value = (e.target as HTMLSelectElement).value)}
        >
          <option value={POOL}>Unscheduled</option>
          {Array.from({ length: trackCount }, (_, i) => (
            <option value={String(i)} key={i}>
              Track {i + 1}
            </option>
          ))}
        </select>
      </label>
      {track.value !== POOL && (
        <label>
          Starts after (minutes)
          <input
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            required
            value={start.value}
            onInput={(e) => (start.value = (e.target as HTMLInputElement).value)}
          />
          {base !== null && Number.isFinite(startMinutes) && (
            <span class="hint">
              At {formatClock(offsetToEpoch(base, startMinutes))}
            </span>
          )}
        </label>
      )}
      <label>
        Notes
        <textarea
          rows={3}
          placeholder="e.g. 200°C fan, middle shelf"
          value={notes.value}
          onInput={(e) => (notes.value = (e.target as HTMLTextAreaElement).value)}
        />
      </label>
      {error.value && (
        <p class="form-error" role="alert">
          {error.value}
        </p>
      )}
      <div class="task-form-buttons">
        <button
          type="button"
          class="danger"
          onClick={() => {
            deleteTask(task.id);
            onClose();
          }}
        >
          Delete
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" class="primary">
          Save
        </button>
      </div>
    </form>
  );
};

const TaskDialog: FunctionalComponent = () => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const task = state.value.tasks.find((t) => t.id === editingTaskId.value);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    if (task && !dialog.open) dialog.showModal();
    else if (!task && dialog.open) dialog.close();
  }, [task]);

  const close = () => {
    editingTaskId.value = null;
  };

  return (
    <dialog
      ref={dialogRef}
      class="task-dialog"
      closedby="any"
      onClose={close}
    >
      {task && <TaskForm key={task.id} task={task} onClose={close} />}
    </dialog>
  );
};

export default TaskDialog;
