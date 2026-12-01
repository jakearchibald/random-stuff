import { useComputed, useSignal } from '@preact/signals';
import { type FunctionalComponent } from 'preact';
import Prompter from './Prompter';
import { speechRecognitionSupported } from './Prompter/speech';
import './styles.css';
import { useEffect } from 'preact/hooks';

const App: FunctionalComponent = () => {
  const prompterText = useSignal('');
  const prompterMode = useSignal<'edit' | 'view'>('edit');
  const autoAdvance = useSignal(false);
  const prompterLines = useComputed(() => {
    return prompterText.value
      .trim()
      .replaceAll(/```[\s\S]*?```/g, '')
      .split('\n')
      .filter((line) => line.trim() !== '');
  });

  useEffect(() => {
    const controller = new AbortController();

    addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          prompterMode.value = 'edit';
        }
      },
      { signal: controller.signal }
    );

    return () => {
      controller.abort();
    };
  }, []);

  return (
    <div>
      {prompterMode.value === 'edit' ? (
        <div class="edit">
          <textarea
            class="prompter-textarea"
            value={prompterText}
            onInput={(e) => {
              prompterText.value = (e.target as HTMLTextAreaElement).value;
            }}
            placeholder="Enter your prompter text..."
          />
          <label class="edit-option">
            <input
              type="checkbox"
              checked={autoAdvance.value && speechRecognitionSupported}
              disabled={!speechRecognitionSupported}
              onChange={(e) => {
                autoAdvance.value = (e.target as HTMLInputElement).checked;
              }}
            />
            Auto-advance using speech recognition
            {!speechRecognitionSupported && ' (not supported in this browser)'}
          </label>
          <div>
            <button onClick={() => (prompterMode.value = 'view')}>
              Start Prompter
            </button>
          </div>
        </div>
      ) : (
        <Prompter
          lines={prompterLines.value}
          autoAdvance={autoAdvance.value && speechRecognitionSupported}
        />
      )}
    </div>
  );
};

export default App;
