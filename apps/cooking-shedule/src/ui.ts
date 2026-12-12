import { effect, signal } from '@preact/signals';

const TRAY_COLLAPSED_KEY = 'cooking-schedule-tray-collapsed';

/** ID of the task currently being edited in the dialog */
export const editingTaskId = signal<string | null>(null);

/** Whether the unscheduled tasks tray is collapsed */
export const trayCollapsed = signal(
  localStorage.getItem(TRAY_COLLAPSED_KEY) === 'true'
);

effect(() => {
  localStorage.setItem(TRAY_COLLAPSED_KEY, String(trayCollapsed.value));
});
