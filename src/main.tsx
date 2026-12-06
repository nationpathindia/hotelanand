import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register installable PWA service worker ONLY in production builds.
// In dev mode, proactively clean up any stale dev-sw.js registration/caches so preview always loads fresh modules.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({ immediate: true });
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then(async (regs) => {
        const hadController = Boolean(navigator.serviceWorker.controller);
        if (regs.length > 0) {
          await Promise.all(regs.map((r) => r.unregister()));
        }
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(
            keys
              .filter((k) => /workbox|ananda|vite-pwa/i.test(k))
              .map((k) => caches.delete(k))
          );
        }
        if (hadController && !sessionStorage.getItem('ananda_sw_cleaned')) {
          sessionStorage.setItem('ananda_sw_cleaned', '1');
          window.location.reload();
        }
      })
      .catch(() => {
        // Ignore service worker cleanup errors in restricted frames
      });
  }
}

// Google Maps Demo Key quota / auth failure detector (Section 8 Case A)
if (typeof window !== 'undefined') {
  const emitQuotaExceeded = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };

  const w = window as unknown as { gm_authFailure?: () => void };
  const prevAuthFail = w.gm_authFailure;
  w.gm_authFailure = () => {
    emitQuotaExceeded();
    if (typeof prevAuthFail === 'function') prevAuthFail();
  };

  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const joined = args.map((a) => String(a ?? '')).join(' ');
    if (/OverQuotaMapError|QuotaExceededError|ApiTargetBlockedMapError/i.test(joined)) {
      emitQuotaExceeded();
    }
    origConsoleError(...args);
  };
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAFAF7] text-[#18201B] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 text-center shadow-sm">
            <img src="/ananda-logo.png" alt="Hotel Ananda Pashupati" className="h-10 w-auto mx-auto object-contain" />
            <h1 className="text-lg font-semibold">Unable to render this view</h1>
            <p className="text-xs text-[#525C56] break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium rounded-md bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
