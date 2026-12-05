import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Prevent Chromium's benign ResizeObserver loop notification when third-party
// map canvases (Google Maps / Leaflet) or camera/preview containers resize mid-frame.
if (typeof window !== 'undefined' && !(window as unknown as { __gtRoPatched?: boolean }).__gtRoPatched) {
  (window as unknown as { __gtRoPatched?: boolean }).__gtRoPatched = true;
  window.addEventListener(
    'error',
    (event) => {
      if (
        event.message?.includes('ResizeObserver loop completed with undelivered notifications') ||
        event.message?.includes('ResizeObserver loop limit exceeded')
      ) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true
  );

  const NativeResizeObserver = window.ResizeObserver;
  if (typeof NativeResizeObserver === 'function') {
    window.ResizeObserver = class DeferredResizeObserver extends NativeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        let timerId: number | null = null;
        const pendingByTarget = new Map<Element, ResizeObserverEntry>();
        super((entries, observer) => {
          for (const entry of entries) {
            pendingByTarget.set(entry.target, entry);
          }
          if (timerId !== null) window.clearTimeout(timerId);
          timerId = window.setTimeout(() => {
            timerId = null;
            if (pendingByTarget.size === 0) return;
            const batch = Array.from(pendingByTarget.values());
            pendingByTarget.clear();
            callback(batch, observer);
          }, 0);
        });
        const origUnobserve = this.unobserve.bind(this);
        this.unobserve = (target: Element) => {
          pendingByTarget.delete(target);
          origUnobserve(target);
        };
        const origDisconnect = this.disconnect.bind(this);
        this.disconnect = () => {
          if (timerId !== null) {
            window.clearTimeout(timerId);
            timerId = null;
          }
          pendingByTarget.clear();
          origDisconnect();
        };
      }
    };
  }
}

// Register lightweight offline Service Worker (caches stations.json + static UI assets)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

// Tier 1 Google Maps Platform quota & auth failure listener
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const origError = console.error;
console.error = (...args: unknown[]) => {
  origError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

createRoot(document.getElementById('root')!).render(<App />);

