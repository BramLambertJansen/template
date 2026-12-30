import { useEffect, useState } from 'react';
import { cn } from './cn.ts';
import { noticeVariants } from './notice.tsx';
import { useUiTexts } from './ui-language.tsx';

// How long "Weer online." stays visible; the same as a success toast (SUCCESS_MS in toast.tsx).
const BACK_ONLINE_MS = 5000;

type Connection = 'online' | 'offline' | 'restored';

// Only navigator.onLine and the online/offline events of window: no ping, no global store (spec offline-en-print).
function useConnection(): Connection {
  const [connection, setConnection] = useState<Connection>(() => (navigator.onLine ? 'online' : 'offline'));

  useEffect(() => {
    const handleOffline = () => {
      setConnection('offline');
    };
    const handleOnline = () => {
      setConnection((previous) => (previous === 'offline' ? 'restored' : previous));
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    // A change between the first render and the subscription above fired no event: read the state once more.
    if (navigator.onLine) handleOnline();
    else handleOffline();
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // The timer belongs to the restored state: a new offline state or unmount clears it.
  useEffect(() => {
    if (connection !== 'restored') return;
    const timer = setTimeout(() => {
      setConnection('online');
    }, BACK_ONLINE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [connection]);

  return connection;
}

// Non-blocking notice that the network is gone and, briefly, that it is back. Announced politely via role="status", no
// Tab stop, does not move the focus; hidden when printing. Every shell already renders it (ShellFrame); place it
// yourself only on a screen without a shell.
/** @purpose Warns that the internet connection dropped, and says when it is back; every shell has it already. Also: offline, network lost, disconnected. */
export function OfflineNotice() {
  const connection = useConnection();
  const uiTexts = useUiTexts();
  if (connection === 'online') return null;
  const offline = connection === 'offline';
  return (
    <p role="status" className={cn(noticeVariants({ tone: offline ? 'warning' : 'success' }), 'print:hidden')}>
      {offline ? uiTexts.offline : uiTexts.backOnline}
    </p>
  );
}
