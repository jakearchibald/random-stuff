import type { FunctionalComponent } from 'preact';
import { latestAlert } from '../../alerts';
import { now } from '../../state';
import './styles.css';

const SHOW_FOR_MS = 30_000;

const AlertBanner: FunctionalComponent = () => {
  const alert = latestAlert.value;
  const visible = alert && now.value - alert.id < SHOW_FOR_MS;

  return (
    <div class="alert-region" aria-live="assertive">
      {visible && (
        <div class="alert-banner" key={alert.id}>
          <span>{alert.message}</span>
          <button
            class="small"
            aria-label="Dismiss"
            onClick={() => (latestAlert.value = null)}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
};

export default AlertBanner;
