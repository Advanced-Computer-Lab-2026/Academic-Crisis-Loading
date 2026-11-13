import {useCallback, useEffect, useRef, useState} from 'react';

// Display the count supplied by the existing notifications endpoint.
export default function useUnreadNotificationCount({base, token, user}) {
  const [unreadCount, setUnreadCount] = useState(null);
  const generation = useRef(0);
  const pending = useRef(null);
  const refreshCount = useRef(null);
  const id = user?.id || user?._id || user?.studentId || user?.email || '';

  const updateUnreadCount = useCallback((count, refresh = false) => {
    generation.current += 1;
    pending.current?.abort();
    setUnreadCount(count);
    if (refresh) refreshCount.current?.();
  }, []);

  useEffect(() => {
    let disposed = false;
    setUnreadCount(null);
    if (!id || !token) return;

    async function refresh() {
      if (document.visibilityState === 'hidden') return;
      pending.current?.abort();
      const controller = new AbortController();
      pending.current = controller;
      const current = ++generation.current;
      try {
        const query = new URLSearchParams({userId: id, unread: 'true'});
        const response = await fetch(`${base.replace(/\/$/, '')}/api/notifications?${query}`, {
          headers: {Authorization: `Bearer ${token}`},
          signal: controller.signal
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!disposed && current === generation.current && Number.isSafeInteger(data.unreadCount) && data.unreadCount >= 0) {
          setUnreadCount(data.unreadCount);
        }
      } catch {
        // Leave the last known count in place until the next refresh succeeds.
      }
    }

    refreshCount.current = refresh;
    refresh();
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      refreshCount.current = null;
      generation.current += 1;
      pending.current?.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [base, id, token]);

  return {unreadCount, updateUnreadCount};
}
