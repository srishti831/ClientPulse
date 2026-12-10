import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppLink from "./AppLink.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest, getFriendlyError } from "../lib/api.js";
import { buildReminderNotifications, FOLLOW_UP_SOON_DAYS, UPCOMING_RENEWAL_DAYS } from "../lib/notifications.js";

const REFRESH_INTERVAL_MS = 60_000;

function formatDueDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(date);
}

function readStoredIds(key) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || "[]");
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none">
      <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function NotificationCenter() {
  const { token, user } = useAuth();
  const [followUps, setFollowUps] = useState([]);
  const [renewals, setRenewals] = useState([]);
  const [sourceErrors, setSourceErrors] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [dataKey, setDataKey] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const inFlight = useRef(false);
  const controllerRef = useRef(null);
  const panelRef = useRef(null);
  const hasLoaded = useRef(false);
  const readKey = `clientpulse:read-notifications:${user?.workspaceId || "workspace"}:${user?.id || "user"}`;
  const [readIds, setReadIds] = useState(() => readStoredIds(readKey));

  useEffect(() => {
    setReadIds(readStoredIds(readKey));
    setFollowUps([]);
    setRenewals([]);
    setSourceErrors([]);
    setIsLoading(true);
    setDataKey("");
    hasLoaded.current = false;
    controllerRef.current?.abort();
    controllerRef.current = null;
    inFlight.current = false;
  }, [readKey]);

  const refresh = useCallback(async () => {
    if (!token || inFlight.current) return;
    inFlight.current = true;
    if (!hasLoaded.current) setIsLoading(true);
    const controller = new AbortController();
    controllerRef.current = controller;
    const results = await Promise.allSettled([
      apiRequest("/api/follow-ups", { token, signal: controller.signal }),
      apiRequest(`/api/contracts/upcoming-renewals?days=${UPCOMING_RENEWAL_DAYS}`, { token, signal: controller.signal }),
    ]);

    if (!controller.signal.aborted) {
      const errors = [];
      if (results[0].status === "fulfilled") {
        setFollowUps(Array.isArray(results[0].value?.followUps) ? results[0].value.followUps : []);
      } else {
        errors.push(`Follow-ups: ${getFriendlyError(results[0].reason)}`);
      }
      if (results[1].status === "fulfilled") {
        setRenewals(Array.isArray(results[1].value?.renewals) ? results[1].value.renewals : []);
      } else {
        errors.push(`Contract renewals: ${getFriendlyError(results[1].reason)}`);
      }
      setSourceErrors(errors);
      setNow(new Date());
      setDataKey(readKey);
      hasLoaded.current = true;
      setIsLoading(false);
    }
    if (controllerRef.current === controller) {
      controllerRef.current = null;
      inFlight.current = false;
    }
  }, [token, readKey]);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_INTERVAL_MS);
    const onFocus = () => { void refresh(); };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      controllerRef.current?.abort();
      controllerRef.current = null;
      inFlight.current = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (!isOpen) return undefined;
    function onPointerDown(event) {
      if (!panelRef.current?.contains(event.target)) setIsOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  const notifications = useMemo(() => dataKey === readKey ? buildReminderNotifications(followUps, renewals, now) : [], [dataKey, readKey, followUps, renewals, now]);
  const unreadCount = notifications.reduce((count, item) => count + (readIds.has(item.id) ? 0 : 1), 0);

  function persistReadIds(next) {
    setReadIds(next);
    try {
      window.localStorage.setItem(readKey, JSON.stringify([...next].slice(-500)));
    } catch {
      // The read state remains available for the current session if browser storage is blocked.
    }
  }

  function markRead(id) {
    if (readIds.has(id)) return;
    persistReadIds(new Set([...readIds, id]));
  }

  function markAllRead() {
    persistReadIds(new Set([...readIds, ...notifications.map((item) => item.id)]));
  }

  function togglePanel() {
    const opening = !isOpen;
    setIsOpen(opening);
    if (opening) void refresh();
  }

  return (
    <div className="notification-center" ref={panelRef}>
      <button className={`notification-bell${isOpen ? " notification-bell-open" : ""}`} type="button" onClick={togglePanel} aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"} aria-expanded={isOpen} aria-controls="notification-panel">
        <BellIcon />
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {isOpen && (
        <section className="notification-panel" id="notification-panel" aria-label="Notifications">
          <header className="notification-panel-header">
            <div><span className="panel-eyebrow">WORKSPACE UPDATES</span><h2>Notifications {unreadCount > 0 && <span>{unreadCount}</span>}</h2></div>
            <div className="notification-panel-actions">
              {unreadCount > 0 && <button type="button" onClick={markAllRead}>Mark all read</button>}
              <button type="button" className="notification-refresh" onClick={() => void refresh()} aria-label="Refresh notifications" title="Refresh">↻</button>
            </div>
          </header>
          {sourceErrors.length > 0 && <div className="notification-error" role="alert">{sourceErrors.map((error) => <p key={error}>{error}</p>)}<button type="button" onClick={() => void refresh()}>Retry</button></div>}
          {isLoading ? (
            <div className="notification-loading" role="status"><span className="spinner spinner-dark" /> Checking for reminders…</div>
          ) : notifications.length === 0 ? (
            sourceErrors.length === 0 && <div className="notification-empty"><span aria-hidden="true">✓</span><strong>You’re all caught up</strong><p>Due follow-ups and upcoming renewals will appear here.</p></div>
          ) : (
            <div className="notification-list">
              {notifications.map((notification) => {
                const isRead = readIds.has(notification.id);
                return (
                  <article className={`notification-item${isRead ? " notification-read" : " notification-unread"} notification-${notification.source}`} key={notification.id}>
                    <span className="notification-type-icon" aria-hidden="true">{notification.source === "contract" ? "CT" : notification.priority === 0 ? "!" : "FU"}</span>
                    <div className="notification-copy">
                      <strong>{notification.title}</strong>
                      <p>{notification.message}</p>
                      <span className="notification-related">{notification.relatedType}: {notification.relatedLabel}</span>
                      <time dateTime={notification.dueDate}>{formatDueDate(notification.dueDate)}</time>
                      <div className="notification-item-actions">
                        <AppLink href={notification.href} onClick={() => { markRead(notification.id); setIsOpen(false); }}>Open record <span aria-hidden="true">→</span></AppLink>
                        {!isRead && <button type="button" onClick={() => markRead(notification.id)}>Mark read</button>}
                      </div>
                    </div>
                    {!isRead && <span className="notification-unread-dot" aria-label="Unread" />}
                  </article>
                );
              })}
            </div>
          )}
          <footer className="notification-panel-footer">In-app reminders · Follow-ups due soon use a {FOLLOW_UP_SOON_DAYS}-day window.</footer>
        </section>
      )}
    </div>
  );
}
