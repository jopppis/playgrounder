import { effect } from '@preact/signals';
import { render } from 'preact';
import { App } from './app';
import { lang } from './i18n';
import './styles.css';

effect(() => {
  document.documentElement.lang = lang.value;
});

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app element');
render(<App />, root);

// The service worker keeps the app and its data for offline use (sw/sw.ts). It registers once
// the page has loaded, so that storing the app doesn't slow the first start.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => console.warn(error));
  });
}
