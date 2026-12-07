import { Menu, Plus } from 'lucide-react';
import type { AdminNotification, AdminSection } from '../../types/database';
import { NotificationBell } from './NotificationBell';
import { NAV_ITEMS } from './Sidebar';

interface TopHeaderProps {
  activeSection: AdminSection;
  onOpenMobileMenu: () => void;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
  notifications: AdminNotification[];
  unreadCount: number;
  hasNewAlert?: boolean;
  onMarkNotificationAsRead: (notificationId: string) => Promise<void> | void;
  onMarkAllNotificationsAsRead: () => Promise<void> | void;
  onNavigateNotificationLink: (link: string) => void;
}

export function TopHeader({
  activeSection,
  onOpenMobileMenu,
  primaryActionLabel,
  onPrimaryAction,
  notifications,
  unreadCount,
  hasNewAlert = false,
  onMarkNotificationAsRead,
  onMarkAllNotificationsAsRead,
  onNavigateNotificationLink,
}: TopHeaderProps) {
  const currentItem = NAV_ITEMS.find((item) => item.id === activeSection);
  const sectionLabel = currentItem?.label ?? 'Dashboard';

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Abrir menu lateral"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden text-slate-500 sm:inline whitespace-nowrap">
            LocaBrink
          </span>
          <span aria-hidden="true" className="hidden text-slate-300 sm:inline">
            /
          </span>
          <span className="truncate font-display font-semibold text-slate-900">
            {sectionLabel}
          </span>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <NotificationBell
          notifications={notifications}
          unreadCount={unreadCount}
          hasNewAlert={hasNewAlert}
          onMarkAsRead={onMarkNotificationAsRead}
          onMarkAllAsRead={onMarkAllNotificationsAsRead}
          onNavigateLink={onNavigateNotificationLink}
        />

        <button
          type="button"
          onClick={onPrimaryAction}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#1d4ed8] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>{primaryActionLabel}</span>
        </button>
      </div>
    </header>
  );
}

