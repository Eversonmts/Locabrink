import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_NOTIFICATIONS } from '../data/stage1Data';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type { AdminNotification, NotificationType } from '../types/database';

const NOTIFICATIONS_STORAGE_KEY = 'locabrink_notifications_v1';

function generateNotificationId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `notif-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function loadCachedNotifications(): AdminNotification[] {
  if (typeof window === 'undefined') return INITIAL_NOTIFICATIONS;
  try {
    const raw = window.localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return INITIAL_NOTIFICATIONS;
    const parsed = JSON.parse(raw) as AdminNotification[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return INITIAL_NOTIFICATIONS;
    }
    return parsed;
  } catch {
    return INITIAL_NOTIFICATIONS;
  }
}

function persistCachedNotifications(items: AdminNotification[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      NOTIFICATIONS_STORAGE_KEY,
      JSON.stringify(items.slice(0, 40)),
    );
  } catch {
    // ignore storage quota errors
  }
}

function normalizeNotificationRow(row: AdminNotification): AdminNotification {
  return {
    ...row,
    read: Boolean(row.read),
    link: row.link || '/admin/rentals',
  };
}

function playNotificationBeep(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playTone(880, 0, 0.14);
    playTone(1174.66, 0.11, 0.18);

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // ignore audio autoplay restriction
  }
}

export interface CreateNotificationPayload {
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  rental_id?: string | null;
}

export function useNotifications(options?: { enableRealtime?: boolean }) {
  const enableRealtime = options?.enableRealtime ?? true;
  const [notifications, setNotifications] = useState<AdminNotification[]>(
    loadCachedNotifications,
  );
  const [hasNewAlert, setHasNewAlert] = useState(false);
  const alertTimerRef = useRef<number | null>(null);

  const triggerAlertSignal = useCallback(() => {
    setHasNewAlert(true);
    playNotificationBeep();
    if (alertTimerRef.current) {
      window.clearTimeout(alertTimerRef.current);
    }
    alertTimerRef.current = window.setTimeout(() => {
      setHasNewAlert(false);
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (alertTimerRef.current) {
        window.clearTimeout(alertTimerRef.current);
      }
    };
  }, []);

  const refreshNotifications = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) return;

    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30)
        .returns<AdminNotification[]>();

      if (!error && Array.isArray(data)) {
        const normalized = data.map(normalizeNotificationRow);
        setNotifications(normalized);
        persistCachedNotifications(normalized);
      }
    } catch {
      // keep local cache on network failure
    }
  }, []);

  useEffect(() => {
    if (!enableRealtime) return;
    let active = true;
    let activeChannel: ReturnType<
      NonNullable<ReturnType<typeof getSupabaseClient>>['channel']
    > | null = null;
    let activeClient: ReturnType<typeof getSupabaseClient> = null;

    void (async () => {
      await refreshNotifications();
      const supabase = await ensureSupabaseClient();
      if (!active || !supabase) return;

      activeClient = supabase;
      activeChannel = supabase
        .channel('notifications')
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications' },
          (payload) => {
            const incoming = normalizeNotificationRow(
              payload.new as AdminNotification,
            );
            let insertedNew = false;
            setNotifications((prev) => {
              if (prev.some((item) => item.id === incoming.id)) {
                return prev;
              }
              insertedNew = true;
              const next = [incoming, ...prev].slice(0, 40);
              persistCachedNotifications(next);
              return next;
            });
            if (insertedNew && !incoming.read) {
              triggerAlertSignal();
            }
          },
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'notifications' },
          (payload) => {
            const updated = normalizeNotificationRow(
              payload.new as AdminNotification,
            );
            setNotifications((prev) => {
              const next = prev.map((item) =>
                item.id === updated.id ? updated : item,
              );
              persistCachedNotifications(next);
              return next;
            });
          },
        )
        .subscribe();
    })();

    return () => {
      active = false;
      if (activeClient && activeChannel) {
        void activeClient.removeChannel(activeChannel);
      }
    };
  }, [enableRealtime, refreshNotifications, triggerAlertSignal]);

  const emitNotification = useCallback(
    async (payload: CreateNotificationPayload) => {
      const targetId = generateNotificationId();
      const createdAt = new Date().toISOString();
      const newRecord: AdminNotification = {
        id: targetId,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        link: payload.link,
        rental_id: payload.rental_id ?? null,
        read: false,
        created_at: createdAt,
      };

      setNotifications((prev) => {
        if (prev.some((n) => n.id === targetId)) return prev;
        const next = [newRecord, ...prev].slice(0, 40);
        persistCachedNotifications(next);
        return next;
      });
      triggerAlertSignal();

      const supabase = getSupabaseClient();
      if (supabase) {
        try {
          await supabase.from('notifications').insert({
            id: targetId,
            type: payload.type,
            title: payload.title,
            message: payload.message,
            link: payload.link,
            rental_id: payload.rental_id ?? null,
            read: false,
          });
        } catch {
          // fallback already persisted locally
        }
      }
    },
    [triggerAlertSignal],
  );

  const markAsRead = useCallback(async (notificationId: string) => {
    setNotifications((prev) => {
      const next = prev.map((item) =>
        item.id === notificationId ? { ...item, read: true } : item,
      );
      persistCachedNotifications(next);
      return next;
    });

    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase
          .from('notifications')
          .update({ read: true })
          .eq('id', notificationId);
      } catch {
        // ignore network error; local state already marked read
      }
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    setNotifications((prev) => {
      const next = prev.map((item) => ({ ...item, read: true }));
      persistCachedNotifications(next);
      return next;
    });

    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase
          .from('notifications')
          .update({ read: true })
          .eq('read', false);
      } catch {
        // ignore network error; local state already marked read
      }
    }
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  return {
    notifications,
    unreadCount,
    hasNewAlert,
    refreshNotifications,
    emitNotification,
    markAsRead,
    markAllAsRead,
  };
}
