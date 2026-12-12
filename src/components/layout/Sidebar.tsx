import {
  Boxes,
  CalendarDays,
  FileSignature,
  LayoutDashboard,
  LogOut,
  Settings,
  ShieldCheck,
  Truck,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { AdminSection } from '../../types/database';

export interface NavItem {
  id: AdminSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inventario', label: 'Inventário', icon: Boxes },
  { id: 'clientes', label: 'Clientes', icon: Users },
  { id: 'reservas', label: 'Reservas/Calendário', icon: CalendarDays },
  { id: 'contratos', label: 'Contratos', icon: FileSignature },
  { id: 'transporte', label: 'Transporte / Rotas', icon: Truck },
  { id: 'financeiro', label: 'Financeiro', icon: Wallet },
  { id: 'equipe', label: 'Equipe / Parceiros', icon: ShieldCheck },
  { id: 'configuracoes', label: 'Configurações', icon: Settings },
];

interface SidebarProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  companyName: string;
  unitName?: string | null;
  ceoName?: string | null;
  ceoRole?: string | null;
  ceoPhotoUrl?: string | null;
  logoUrl?: string | null;
  adminName?: string | null;
  adminEmail?: string | null;
  onSignOut?: () => void;
}

function BrandLogoMark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#2563eb" />
      <path
        d="M8 21V13.5C8 10.7386 10.2386 8.5 13 8.5H19C21.7614 8.5 24 10.7386 24 13.5V21"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="12.5" cy="17.5" r="2.5" fill="#f59e0b" />
      <circle cx="19.5" cy="17.5" r="2.5" fill="#ef4444" />
      <path
        d="M7 22.5H25"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Sidebar({
  activeSection,
  onSelectSection,
  mobileOpen,
  onCloseMobile,
  companyName,
  unitName,
  ceoName,
  ceoRole,
  ceoPhotoUrl,
  logoUrl,
  adminName,
  adminEmail,
  onSignOut,
}: SidebarProps) {
  const handleNavigate = (section: AdminSection) => {
    onSelectSection(section);
    onCloseMobile();
  };

  const displayName =
    adminName?.trim() || ceoName?.trim() || 'Responsável pela Unidade';
  const displayUnit = unitName?.trim() || companyName || 'LocaBrink';
  const displaySubtitle =
    adminEmail?.trim() ||
    [ceoRole?.trim(), displayUnit].filter(Boolean).join(' · ');

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Navegação principal"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="flex min-w-0 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]"
          >
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={companyName || 'LocaBrink'}
                referrerPolicy="no-referrer"
                className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
              />
            ) : (
              <BrandLogoMark />
            )}
            <div className="min-w-0">
              <span className="block truncate font-display text-base font-bold tracking-tight text-slate-900">
                {companyName || 'LocaBrink'}
              </span>
              {unitName?.trim() && (
                <span className="block truncate text-[11px] font-medium text-slate-500">
                  {unitName.trim()}
                </span>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fechar menu"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[42px] w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb] ${
                  isActive
                    ? 'bg-[#2563eb]/10 text-[#2563eb] font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 ${
                    isActive ? 'text-[#2563eb]' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <div className="flex items-center gap-3">
            {ceoPhotoUrl ? (
              <img
                src={ceoPhotoUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-lg object-cover border border-slate-200 bg-slate-100"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-500">
                <User className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">
                {displayName}
              </p>
              <p className="truncate text-xs text-slate-500">
                {displaySubtitle}
              </p>
            </div>
          </div>

          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sair do Painel</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
