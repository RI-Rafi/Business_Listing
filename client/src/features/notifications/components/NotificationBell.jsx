import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { io } from 'socket.io-client';
import { API_URL, apiRequest } from '../../../api/http.js';
import NotificationPanel from './NotificationPanel.jsx';

export default function NotificationBell({ user, onFeatureChange }) {
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const wrapper = useRef(null);
  const bell = useRef(null);
  const location = useLocation();
  const socket = useRef(null);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => setOpen(false), [location, user.id]);
  useEffect(() => {
    if (!open) return;
    function dismissOutside(event) {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key === 'Escape') {
        setOpen(false);
        bell.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  useEffect(() => {
    const connection = io(new URL(API_URL, window.location.origin).origin, {
      transports: ['websocket'],
      auth: { token: localStorage.getItem('local-listing-token') },
      autoConnect: false,
    });
    socket.current = connection;
    connection.on('connect', refresh);
    connection.on('inbox-changed', () => {
      refresh();
      window.dispatchEvent(new Event('appointments-changed'));
    });
    connection.on('verification-changed', () => window.dispatchEvent(new Event('verification-changed')));
    connection.io.on('reconnect', () => window.dispatchEvent(new Event('verification-changed')));
    if (onFeatureChange) {
      connection.on('connect', onFeatureChange);
      connection.on('feature-requests-changed', onFeatureChange);
      window.addEventListener('focus', onFeatureChange);
    }
    function renew() {
      connection.auth = { token: localStorage.getItem('local-listing-token') };
      connection.disconnect().connect();
    }
    window.addEventListener('session-renewed', renew);
    connection.connect();
    return () => {
      window.removeEventListener('session-renewed', renew);
      if (onFeatureChange) window.removeEventListener('focus', onFeatureChange);
      connection.disconnect();
      socket.current = null;
    };
  }, [user.id, refresh, onFeatureChange]);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/notifications/unread-count', { signal: controller.signal })
      .then(({ count: unread }) => { if (!controller.signal.aborted) setCount(unread); })
      .catch(() => {});
    return () => controller.abort();
  }, [revision, user.id]);

  function refreshIfOffline() {
    if (!socket.current?.connected) refresh();
  }

  return (
    <div className="notification-bell-wrap" ref={wrapper}>
      <button ref={bell} className="notification-bell" type="button" aria-expanded={open}
        aria-controls={open ? 'notification-panel' : undefined} aria-label={`Notifications, ${count} unread`} onClick={() => {
        if (!open) refreshIfOffline();
        setOpen((value) => !value);
      }}>
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18.5 10a6.5 6.5 0 0 0-13 0c0 4-1.5 5.5-2.5 7h18c-1-1.5-2.5-3-2.5-7ZM10 20a2.3 2.3 0 0 0 4 0M12 2v1.5" />
        </svg>
        {count > 0 && <span aria-live="polite">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && <NotificationPanel revision={revision} onClose={() => setOpen(false)} onChanged={refreshIfOffline} />}
    </div>
  );
}
