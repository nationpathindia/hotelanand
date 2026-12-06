import React, { useEffect, useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import type { LanguageCode } from '../types/hospitality';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: !!deferredPrompt, isInstalled, isIOS, install };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return isOnline;
}

const PWA_LABELS: Record<LanguageCode, { btn: string; title: string; ios1: string; ios2: string; browserHint: string; close: string }> = {
  en: {
    btn: 'Install App',
    title: 'Download Hotel Ananda App',
    ios1: '1. Tap the Share button in Safari bottom/top bar.',
    ios2: '2. Scroll down and tap "Add to Home Screen".',
    browserHint: 'Open your browser menu (⋮ or address bar Install icon) and choose "Install app" or "Add to Home Screen" for instant 1-tap room booking, Wi-Fi & QR Concierge.',
    close: 'Got it',
  },
  ne: {
    btn: 'एप डाउनलोड',
    title: 'होटल आनन्द एप डाउनलोड गर्नुहोस्',
    ios1: '१. Safari को Share आइकनमा ट्याप गर्नुहोस्।',
    ios2: '२. तल स्क्रोल गरी "Add to Home Screen" छान्नुहोस्।',
    browserHint: 'तुरुन्त कोठा बुकिङ, Wi-Fi र QR सेवाको लागि ब्राउजर मेनु (⋮) बाट "Install App" वा "Add to Home Screen" छान्नुहोस्।',
    close: 'ठिक छ',
  },
  hi: {
    btn: 'ऐप इंस्टॉल करें',
    title: 'होटल आनंद ऐप इंस्टॉल करें',
    ios1: '1. Safari में Share बटन पर टैप करें।',
    ios2: '2. नीचे स्क्रॉल करें और "Add to Home Screen" चुनें।',
    browserHint: 'तुरंत बुकिंग, Wi-Fi और QR सेवाओं के लिए ब्राउज़र मेनू (⋮) से "Install App" या "Add to Home Screen" चुनें।',
    close: 'ठीक है',
  },
};

export const PWAInstallButton: React.FC<{
  variant?: 'light' | 'subtle' | 'accent';
  lang?: LanguageCode;
  compact?: boolean;
  alwaysShowGuideFallback?: boolean;
}> = ({ variant = 'subtle', lang = 'en', compact = false, alwaysShowGuideFallback = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const copy = PWA_LABELS[lang] || PWA_LABELS.en;

  if (isInstalled) return null;

  const btnStyle =
    variant === 'light'
      ? 'bg-[#1B6BB0] text-white hover:bg-[#124C80]'
      : variant === 'accent'
        ? 'bg-[#EEF7EE] border border-[#38A333]/35 text-[#257521] hover:bg-[#E1F1E1]'
        : 'border border-[#E2E0D6] text-[#18201B] hover:bg-[#F3F1EA] bg-white';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  if (!isInstallable && !isIOS && !alwaysShowGuideFallback) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={copy.title}
        className={`inline-flex items-center justify-center gap-1.5 ${compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'} font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${btnStyle}`}
      >
        {isIOS ? <Smartphone className="w-3.5 h-3.5 shrink-0" /> : <Download className="w-3.5 h-3.5 shrink-0" />}
        <span>{copy.btn}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-xl bg-white border border-[#E2E0D6] p-6 shadow-xl text-left">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <img src="/pwa-192x192.png" alt="Hotel Ananda" className="w-8 h-8 rounded-lg border border-[#E2E0D6]" />
                <h3 className="text-base font-semibold text-[#18201B]">{copy.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close"
                className="p-1.5 text-[#525C56] hover:text-[#18201B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <p className="text-sm text-[#525C56] leading-relaxed space-y-1">
                <span className="block">{copy.ios1}</span>
                <span className="block">{copy.ios2}</span>
              </p>
            ) : (
              <p className="text-sm text-[#525C56] leading-relaxed">{copy.browserHint}</p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full py-2.5 px-4 text-sm font-medium rounded-md bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer"
            >
              {copy.close}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-md bg-[#18201B] px-3.5 py-2 text-xs font-medium text-white border border-white/15 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-amber-400" />
      <span>Offline Mode — Cached hotel information available</span>
    </div>
  );
};
