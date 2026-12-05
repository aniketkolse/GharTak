import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-[var(--color-rose-whisper)] border-b border-[var(--color-magenta-pop)] px-4 py-2 text-xs sm:text-sm gt-text-primary"
    >
      <div className="gt-container flex items-center justify-center gap-2 font-medium text-center">
        <WifiOff className="w-4 h-4 gt-text-pink shrink-0" aria-hidden="true" />
        <span>
          Offline Mode — Cached Pune Metro (Blue, Purple &amp; Pink Lines) stations, closed-station alerts &amp; RTA meter fare calculator remain available.
        </span>
      </div>
    </div>
  );
}
