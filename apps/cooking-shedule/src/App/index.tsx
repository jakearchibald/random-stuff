import type { FunctionalComponent } from 'preact';
import { useEffect } from 'preact/hooks';
import Controls from './Controls';
import Pool from './Pool';
import Schedule from './Schedule';
import TaskDialog from './TaskDialog';
import DragGhost from './DragGhost';
import AlertBanner from './AlertBanner';
import { redo, undo } from '../state';
import { drag } from '../drag';
import { axisDrag } from '../axis-drag';
import './styles.css';

/** Is the user typing somewhere that has its own undo? */
const isEditingText = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.matches('input, textarea, select'));

const App: FunctionalComponent = () => {
  useEffect(() => {
    const controller = new AbortController();
    window.addEventListener(
      'keydown',
      (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        if (isEditingText(event.target)) return;
        if (document.querySelector('dialog[open]')) return;
        if (drag.value || axisDrag.value) return;

        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) undo();
        else if ((key === 'z' && event.shiftKey) || key === 'y') redo();
        else return;
        event.preventDefault();
      },
      { signal: controller.signal }
    );
    return () => controller.abort();
  }, []);

  return (
    <div class="app">
      <Controls />
      <AlertBanner />
      <Schedule />
      <Pool />
      <TaskDialog />
      <DragGhost />
    </div>
  );
};

export default App;
