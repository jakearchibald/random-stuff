import { signal } from '@preact/signals';

/** ID of the task currently being edited in the dialog */
export const editingTaskId = signal<string | null>(null);
