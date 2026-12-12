import { render } from 'preact';
import { initPersistence } from './state';
import './alerts';
import App from './App';
import './styles.css';

await initPersistence();

render(<App />, document.getElementById('app')!);
