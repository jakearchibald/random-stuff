export interface Task {
  id: string;
  name: string;
  /** Duration in minutes */
  duration: number;
  /** Track index, or null if the task is unscheduled (in the pool) */
  track: number | null;
  /** Start offset in minutes from the start of the schedule */
  start: number;
  /** Free-form notes, shown while running */
  notes?: string;
}

export interface Run {
  /** Epoch ms of when the schedule (effectively) started */
  startedAt: number;
  /** Epoch ms of when the schedule was paused, or null if running */
  pausedAt: number | null;
}

export interface ScheduleState {
  tasks: Task[];
  trackCount: number;
  /** Target finish time as "HH:MM", used to preview times before starting */
  finishAt: string | null;
  run: Run | null;
}

export const createInitialState = (): ScheduleState => ({
  tasks: [],
  trackCount: 2,
  finishAt: null,
  run: null,
});
