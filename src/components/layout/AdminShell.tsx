import { useEffect, useState, type ReactNode } from 'react';
import type { AdminNotification, AdminSection } from '../../types/database';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';

interface AdminShellProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  companyName: string;
  unitName?: string | null;
  ceoName?: string | null;
  ceoRole?: string | null;
  ceoPhotoUrl?: string | null;
  logoUrl?: string | null;
  adminName?: string | null;
  adminEmail?: string | null;
  onSignOut?: () => void;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
  notifications: AdminNotification[];
  unreadCount: number;
  hasNewAlert?: boolean;
  onMarkNotificationAsRead: (notificationId: string) => Promise<void> | void;
  onMarkAllNotificationsAsRead: () => Promise<void> | void;
  onNavigateNotificationLink: (link: string) => void;
  children: ReactNode;
}

export function AdminShell({
  activeSection,
  onSelectSection,
  companyName,
  unitName,
  ceoName,
  ceoRole,
  ceoPhotoUrl,
  logoUrl,
  adminName,
  adminEmail,
  onSignOut,
  primaryActionLabel,
  onPrimaryAction,
  notifications,
  unreadCount,
  hasNewAlert = false,
  onMarkNotificationAsRead,
  onMarkAllNotificationsAsRead,
  onNavigateNotificationLink,
  children,
}: AdminShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  return (
    <div className="flex min-h-screen bg-[#f8fafc] text-slate-900">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={onSelectSection}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        companyName={companyName}
        unitName={unitName}
        ceoName={ceoName}
        ceoRole={ceoRole}
        ceoPhotoUrl={ceoPhotoUrl}
        logoUrl={logoUrl}
        adminName={adminName}
        adminEmail={adminEmail}
        onSignOut={onSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader
          activeSection={activeSection}
          unitName={unitName || companyName}
          ceoName={ceoName}
          ceoRole={ceoRole}
          ceoPhotoUrl={ceoPhotoUrl}
          onOpenMobileMenu={() => setMobileOpen(true)}
          primaryActionLabel={primaryActionLabel}
          onPrimaryAction={onPrimaryAction}
          notifications={notifications}
          unreadCount={unreadCount}
          hasNewAlert={hasNewAlert}
          onMarkNotificationAsRead={onMarkNotificationAsRead}
          onMarkAllNotificationsAsRead={onMarkAllNotificationsAsRead}
          onNavigateNotificationLink={onNavigateNotificationLink}
        />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-[1280px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

