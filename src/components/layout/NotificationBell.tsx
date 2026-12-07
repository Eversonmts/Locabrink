import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CalendarDays,
  CheckCheck,
  CircleDollarSign,
  FileSignature,
} from 'lucide-react';
import { formatRelativeTimePtBR } from '../../lib/formatters';
import type { AdminNotification, NotificationType } from '../../types/database';

interface NotificationBellProps {
  notifications: AdminNotification[];
  unreadCount: number;
  hasNewAlert?: boolean;
  onMarkAsRead: (notificationId: string) => Promise<void> | void;
  onMarkAllAsRead: () => Promise<void> | void;
  onNavigateLink: (link: string) => void;
}

const NOTIFICATION_TYPE_VISUAL: Record<
  NotificationType,
  {
    icon: React.ComponentType<{ className?: string }>;
    containerClass: string;
  }
> = {
  pre_booking: {
    icon: CalendarDays,
    containerClass: 'bg-[#2563eb]/10 text-[#2563eb]',
  },
  contract_signed: {
    icon: FileSignature,
    containerClass: 'bg-emerald-50 text-emerald-700',
  },
  pix_paid: {
    icon: CircleDollarSign,
    containerClass: 'bg-amber-50 text-amber-700',
  },
  rental_updated: {
    icon: BellRing,
    containerClass: 'bg-slate-100 text-slate-700',
  },
  system: {
    icon: BellRing,
    containerClass: 'bg-slate-100 text-slate-700',
  },
};

export function NotificationBell({
  notifications,
  unreadCount,
  hasNewAlert = false,
  onMarkAsRead,
  onMarkAllAsRead,
  onNavigateLink,
}: NotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [, setRelativeTick] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const interval = window.setInterval(() => {
      setRelativeTick((t) => t + 1);
    }, 60_000);

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleNotificationClick = (item: AdminNotification) => {
    if (!item.read) {
      void onMarkAsRead(item.id);
    }
    setIsOpen(false);
    if (item.link) {
      onNavigateLink(item.link);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={
          unreadCount > 0
            ? `Notificações (${unreadCount} não lidas)`
            : 'Notificações'
        }
        aria-expanded={isOpen}
        aria-haspopup="menu"
        className={`relative flex h-10 w-10 items-center justify-center rounded-lg border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb] ${
          hasNewAlert
            ? 'border-[#ef4444]/50 bg-[#ef4444]/5 text-[#ef4444] ring-2 ring-[#ef4444]/20'
            : isOpen
              ? 'border-[#2563eb]/40 bg-[#2563eb]/5 text-[#2563eb]'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        <Bell
          className={`h-[18px] w-[18px] ${
            hasNewAlert ? 'motion-safe:animate-bounce' : ''
          }`}
        />

        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ef4444] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums ring-2 ring-white"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="menu"
          aria-label="Central de notificações"
          className="absolute right-0 z-50 mt-2 w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl sm:w-96"
        >
          {/* Cabeçalho do Dropdown */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-[#f8fafc] px-4 py-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Notificações
              </h2>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {unreadCount > 0
                  ? `${unreadCount} não lida(s)`
                  : 'Tudo atualizado'}
              </p>
            </div>

            <button
              type="button"
              disabled={unreadCount === 0}
              onClick={() => void onMarkAllAsRead()}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-[#2563eb] transition-colors hover:bg-[#2563eb]/10 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent whitespace-nowrap"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>Marcar todas como lidas</span>
            </button>
          </div>

          {/* Lista de Notificações */}
          <div className="max-h-[380px] divide-y divide-slate-100 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Bell className="mx-auto h-6 w-6 text-slate-300" />
                <p className="mt-2 text-xs font-semibold text-slate-700">
                  Nenhuma notificação por aqui
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Novas pré-reservas, assinaturas e pagamentos Pix aparecerão em tempo real.
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const visual =
                  NOTIFICATION_TYPE_VISUAL[item.type] ??
                  NOTIFICATION_TYPE_VISUAL.system;
                const Icon = visual.icon;

                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleNotificationClick(item)}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none ${
                      !item.read ? 'bg-[#2563eb]/[0.04]' : 'bg-white'
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${visual.containerClass}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`truncate text-xs ${
                            !item.read
                              ? 'font-bold text-slate-900'
                              : 'font-semibold text-slate-700'
                          }`}
                        >
                          {item.title}
                        </p>
                        {!item.read && (
                          <span
                            aria-label="Não lida"
                            className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#2563eb]"
                          />
                        )}
                      </div>

                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                        {item.message}
                      </p>

                      <span className="mt-1.5 block text-[11px] text-slate-400 tabular-nums">
                        {formatRelativeTimePtBR(item.created_at)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
