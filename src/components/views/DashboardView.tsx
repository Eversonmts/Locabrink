import {
  AlertCircle,
  ArrowRight,
  CalendarCheck2,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileSignature,
  FileWarning,
  Search,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatBRL,
  formatShortDate,
  formatTimeRange,
  getPublicCatalogToyUrl,
  isRentalDepositConfirmed,
  normalizePrimaryColor,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
  TOY_STATUS_META,
} from '../../lib/formatters';
import { isPartnerDirectRental } from '../../lib/partnerPayouts';
import {
  type AdminSection,
  type Customer,
  type Rental,
  type Settings,
  type Toy,
  type ToyCategoryRecord,
} from '../../types/database';
import { ToyMedia } from '../ui/ToyMedia';

interface DashboardViewProps {
  toys: Toy[];
  categories?: ToyCategoryRecord[];
  customers: Customer[];
  rentals: Rental[];
  settings?: Settings;
  onNavigate: (section: AdminSection) => void;
  onEditRentalContract?: (rentalId: string) => void;
  onOpenCatalog?: () => void;
}

type RentalFilterTab = 'all' | 'pending' | 'confirmed' | 'unsigned';
type AnalyticsTab = 'week' | 'categories';

function startOfDayLocal(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DashboardView({
  toys,
  categories,
  customers,
  rentals,
  settings,
  onNavigate,
  onEditRentalContract,
  onOpenCatalog,
}: DashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [rentalFilter, setRentalFilter] = useState<RentalFilterTab>('all');
  const [analyticsTab, setAnalyticsTab] = useState<AnalyticsTab>('week');
  const [copiedCatalogLink, setCopiedCatalogLink] = useState(false);
  const [copiedToyId, setCopiedToyId] = useState<string | null>(null);

  const brandColor = normalizePrimaryColor(settings?.primary_color);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const metrics = useMemo(() => {
    const activeRentals = rentals.filter(
      (r) =>
        r.status === 'confirmed' ||
        r.status === 'in_progress' ||
        r.status === 'pending' ||
        r.status === 'pendente_analise' ||
        r.status === 'approved_awaiting_payment',
    );
    const pendingAnalysisCount = rentals.filter(
      (r) =>
        r.status === 'pending' ||
        r.status === 'pendente_analise' ||
        r.status === 'approved_awaiting_payment',
    ).length;
    const confirmedCount = rentals.filter(
      (r) => r.status === 'confirmed' || r.status === 'in_progress',
    ).length;

    const nonCancelled = rentals.filter(
      (r) => r.status !== 'cancelled' && !isPartnerDirectRental(r),
    );
    const confirmedFinancialRentals = nonCancelled.filter((r) =>
      isRentalDepositConfirmed(r),
    );
    const expectedRevenue = confirmedFinancialRentals.reduce(
      (sum, r) => sum + r.total_price,
      0,
    );
    const receivedRevenue = confirmedFinancialRentals.reduce((sum, r) => {
      if (r.payment_status === 'paid') return sum + r.total_price;
      if (r.payment_status === 'deposit_paid' || r.payment_status === 'partial') {
        const { depositAmount } = resolveRentalDepositBreakdown(
          r,
          settings?.default_deposit_percentage,
        );
        return sum + depositAmount;
      }
      return sum;
    }, 0);
    const pendingRevenue = Math.max(0, expectedRevenue - receivedRevenue);

    const availableToysCount = toys.filter((t) => t.status === 'available').length;
    const rentedToysCount = toys.filter((t) => t.status === 'rented').length;
    const maintenanceToysCount = toys.filter((t) => t.status === 'maintenance').length;

    const unsignedRentals = nonCancelled.filter((r) => !r.signature_url);

    return {
      activeCount: activeRentals.length,
      pendingAnalysisCount,
      confirmedCount,
      expectedRevenue,
      receivedRevenue,
      pendingRevenue,
      availableToysCount,
      rentedToysCount,
      maintenanceToysCount,
      unsignedRentals,
    };
  }, [rentals, toys, settings?.default_deposit_percentage]);

  const upcomingSevenDays = useMemo(() => {
    const today = startOfDayLocal(new Date());
    const days: Array<{
      key: string;
      weekdayLabel: string;
      dateLabel: string;
      count: number;
      revenue: number;
      isToday: boolean;
    }> = [];

    for (let offset = 0; offset < 7; offset += 1) {
      const day = new Date(today);
      day.setDate(today.getDate() + offset);
      const key = toDayKey(day);

      const dayRentals = rentals.filter((r) => {
        if (r.status === 'cancelled') return false;
        const start = startOfDayLocal(new Date(r.start_date));
        const end = startOfDayLocal(new Date(r.end_date));
        return day >= start && day <= end;
      });

      const weekdayRaw = day.toLocaleDateString('pt-BR', { weekday: 'short' });
      const weekdayLabel = weekdayRaw.replace('.', '').slice(0, 3);
      const dateLabel = day.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
      });

      days.push({
        key,
        weekdayLabel: weekdayLabel.charAt(0).toUpperCase() + weekdayLabel.slice(1),
        dateLabel,
        count: dayRentals.length,
        revenue: dayRentals
          .filter(
            (r) => !isPartnerDirectRental(r) && isRentalDepositConfirmed(r),
          )
          .reduce((sum, r) => sum + r.total_price, 0),
        isToday: offset === 0,
      });
    }

    return days;
  }, [rentals]);

  const maxDayRentals = useMemo(
    () => Math.max(1, ...upcomingSevenDays.map((d) => d.count)),
    [upcomingSevenDays],
  );

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, { revenue: number; bookings: number; toyCount: number }>();
    const initialCats =
      categories && categories.length > 0
        ? categories.map((c) => c.name)
        : Array.from(new Set(toys.map((t) => t.category).filter(Boolean)));
    for (const cat of initialCats) {
      totals.set(cat, { revenue: 0, bookings: 0, toyCount: 0 });
    }

    for (const toy of toys) {
      const current = totals.get(toy.category) ?? {
        revenue: 0,
        bookings: 0,
        toyCount: 0,
      };
      current.toyCount += 1;
      totals.set(toy.category, current);
    }

    for (const rental of rentals) {
      if (
        rental.status === 'cancelled' ||
        isPartnerDirectRental(rental) ||
        !isRentalDepositConfirmed(rental)
      ) {
        continue;
      }
      const itemCount = Math.max(1, rental.toy_ids.length);
      const share = rental.total_price / itemCount;
      for (const toyId of rental.toy_ids) {
        const toy = toyMap.get(toyId);
        if (!toy) continue;
        const current = totals.get(toy.category) ?? {
          revenue: 0,
          bookings: 0,
          toyCount: 0,
        };
        current.revenue += share;
        current.bookings += 1;
        totals.set(toy.category, current);
      }
    }

    const list = Array.from(totals.entries()).map(([category, stats]) => ({
      category,
      ...stats,
    }));
    const maxRevenue = Math.max(1, ...list.map((item) => item.revenue));
    return { list, maxRevenue };
  }, [categories, toys, rentals, toyMap]);

  const actionQueue = useMemo(() => {
    const items: Array<{
      id: string;
      kind: 'analysis' | 'signature' | 'payment' | 'maintenance';
      title: string;
      meta: string;
      ctaLabel: string;
      onAction: () => void;
    }> = [];

    const awaitingReview = rentals
      .filter(
        (r) =>
          r.status === 'pendente_analise' ||
          r.status === 'approved_awaiting_payment' ||
          r.status === 'pending',
      )
      .slice(0, 2);

    for (const rental of awaitingReview) {
      const customer = customerMap.get(rental.customer_id);
      items.push({
        id: `review-${rental.id}`,
        kind: 'analysis',
        title:
          rental.status === 'pendente_analise'
            ? 'Pré-reserva aguardando revisão'
            : 'Reserva aguardando confirmação',
        meta: `${customer?.full_name ?? 'Cliente'} · ${formatShortDate(rental.start_date)}`,
        ctaLabel: 'Revisar',
        onAction: () => {
          if (onEditRentalContract) {
            onEditRentalContract(rental.id);
          } else {
            onNavigate('reservas');
          }
        },
      });
    }

    const unsignedItem = metrics.unsignedRentals[0];
    if (unsignedItem) {
      const customer = customerMap.get(unsignedItem.customer_id);
      items.push({
        id: `sign-${unsignedItem.id}`,
        kind: 'signature',
        title: `${metrics.unsignedRentals.length} contrato(s) sem assinatura`,
        meta: `Próximo: ${customer?.full_name ?? 'Cliente'} · ${formatShortDate(unsignedItem.start_date)}`,
        ctaLabel: 'Contratos',
        onAction: () => onNavigate('contratos'),
      });
    }

    if (metrics.pendingRevenue > 0) {
      items.push({
        id: 'pending-payments',
        kind: 'payment',
        title: `${formatBRL(metrics.pendingRevenue)} em recebimentos pendentes`,
        meta: `${rentals.filter((r) => r.status !== 'cancelled' && r.payment_status !== 'paid').length} locação(ões) com saldo aberto`,
        ctaLabel: 'Financeiro',
        onAction: () => onNavigate('financeiro'),
      });
    }

    if (metrics.maintenanceToysCount > 0) {
      items.push({
        id: 'maintenance-fleet',
        kind: 'maintenance',
        title: `${metrics.maintenanceToysCount} item(ns) em manutenção`,
        meta: 'Verifique checklist antes das próximas saídas',
        ctaLabel: 'Inventário',
        onAction: () => onNavigate('inventario'),
      });
    }

    return items.slice(0, 4);
  }, [
    rentals,
    customerMap,
    metrics.unsignedRentals,
    metrics.pendingRevenue,
    metrics.maintenanceToysCount,
    onEditRentalContract,
    onNavigate,
  ]);

  const filteredRentals = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const matches = rentals.filter((rental) => {
      if (
        rentalFilter === 'pending' &&
        rental.status !== 'pending' &&
        rental.status !== 'pendente_analise'
      ) {
        return false;
      }
      if (
        rentalFilter === 'confirmed' &&
        rental.status !== 'confirmed' &&
        rental.status !== 'in_progress'
      ) {
        return false;
      }
      if (
        rentalFilter === 'unsigned' &&
        (Boolean(rental.signature_url) || rental.status === 'cancelled')
      ) {
        return false;
      }

      if (!query) return true;
      const customer = customerMap.get(rental.customer_id);
      const toyNames = rental.toy_ids
        .map((id) => toyMap.get(id)?.name ?? '')
        .join(' ')
        .toLowerCase();

      return (
        (customer?.full_name.toLowerCase().includes(query) ?? false) ||
        toyNames.includes(query) ||
        rental.id.toLowerCase().includes(query)
      );
    });

    return [...matches].sort((a, b) => {
      const aActive = a.status !== 'completed' && a.status !== 'cancelled';
      const bActive = b.status !== 'completed' && b.status !== 'cancelled';
      if (aActive !== bActive) return aActive ? -1 : 1;
      return new Date(a.start_date).getTime() - new Date(b.start_date).getTime();
    });
  }, [rentals, rentalFilter, searchQuery, customerMap, toyMap]);

  const toyDemandMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rental of rentals) {
      if (rental.status === 'cancelled') continue;
      for (const toyId of rental.toy_ids) {
        counts.set(toyId, (counts.get(toyId) ?? 0) + 1);
      }
    }
    return counts;
  }, [rentals]);

  const featuredToys = useMemo(() => {
    return [...toys]
      .sort((a, b) => (toyDemandMap.get(b.id) ?? 0) - (toyDemandMap.get(a.id) ?? 0))
      .slice(0, 5);
  }, [toys, toyDemandMap]);

  const handleCopyCatalogUrl = async () => {
    const url = getPublicCatalogToyUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCatalogLink(true);
      window.setTimeout(() => setCopiedCatalogLink(false), 2000);
    } catch {
      setCopiedCatalogLink(false);
    }
  };

  const handleCopyToyUrl = async (toy: Toy) => {
    const url = getPublicCatalogToyUrl(toy.name);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToyId(toy.id);
      window.setTimeout(() => setCopiedToyId(null), 1800);
    } catch {
      setCopiedToyId(null);
    }
  };

  const handleOpenRental = (rentalId: string) => {
    if (onEditRentalContract) {
      onEditRentalContract(rentalId);
    } else {
      onNavigate('reservas');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Visão Geral da Operação
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Acompanhe disponibilidade da frota, receita prevista, agenda semanal e pendências de contrato.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void handleCopyCatalogUrl()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {copiedCatalogLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-emerald-700">Link Copiado</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-400" />
                <span>Copiar Link do Catálogo</span>
              </>
            )}
          </button>

          {onOpenCatalog && (
            <button
              type="button"
              onClick={onOpenCatalog}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <span>Ver Catálogo Público</span>
              <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('reservas')}
            className="inline-flex h-9 items-center gap-1.5 px-2 text-xs font-semibold text-[#2563eb] transition-colors hover:text-[#1d4ed8] whitespace-nowrap shrink-0"
          >
            <span>Abrir calendário</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <section
        aria-label="Indicadores operacionais"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <button
          type="button"
          onClick={() => onNavigate('reservas')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">Reservas na Agenda</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {metrics.activeCount}
          </p>
          <p className="mt-2 text-xs text-slate-600 tabular-nums">
            {metrics.confirmedCount} confirmada(s) · {metrics.pendingAnalysisCount} pendente(s)
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('financeiro')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">Receita Prevista</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {formatBRL(metrics.expectedRevenue)}
          </p>
          <p className="mt-2 text-xs text-slate-600 tabular-nums">
            <span className="font-medium text-emerald-700">
              {formatBRL(metrics.receivedRevenue)} recebido
            </span>
            <span aria-hidden="true" className="mx-1.5 text-slate-300">
              ·
            </span>
            <span>{formatBRL(metrics.pendingRevenue)} a receber</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventario')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">Frota Disponível</p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {metrics.availableToysCount}
            <span className="text-base font-normal text-slate-400">
              {' '}
              / {toys.length}
            </span>
          </p>
          <p className="mt-2 text-xs text-slate-600 tabular-nums">
            {metrics.rentedToysCount} em locação · {metrics.maintenanceToysCount} em manutenção
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('contratos')}
          className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">
            Contratos sem Assinatura
          </p>
          <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
            {metrics.unsignedRentals.length}
          </p>
          <p
            className={`mt-2 text-xs font-medium ${
              metrics.unsignedRentals.length > 0
                ? 'text-[#ef4444]'
                : 'text-emerald-700'
            }`}
          >
            {metrics.unsignedRentals.length > 0
              ? 'Enviar link de assinatura ao cliente'
              : 'Todos os contratos ativos assinados'}
          </p>
        </button>
      </section>

      {/* Analytical & Operational Queue Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2 rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                {analyticsTab === 'week'
                  ? 'Demanda dos Próximos 7 Dias'
                  : 'Receita por Categoria de Brinquedo'}
              </h2>
              <p className="text-xs text-slate-500">
                {analyticsTab === 'week'
                  ? 'Distribuição diária de locações ativas e volume financeiro previsto'
                  : 'Participação acumulada de locações não canceladas por categoria'}
              </p>
            </div>

            <div className="flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1 sm:self-auto">
              <button
                type="button"
                onClick={() => setAnalyticsTab('week')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  analyticsTab === 'week'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Próximos 7 dias
              </button>
              <button
                type="button"
                onClick={() => setAnalyticsTab('categories')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  analyticsTab === 'categories'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Por categoria
              </button>
            </div>
          </div>

          <div className="p-5">
            {analyticsTab === 'week' ? (
              <div className="grid grid-cols-7 gap-2 sm:gap-3">
                {upcomingSevenDays.map((day) => {
                  const heightPercent =
                    day.count === 0
                      ? 8
                      : Math.max(22, Math.round((day.count / maxDayRentals) * 100));
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => onNavigate('reservas')}
                      className="group flex flex-col items-center text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]"
                    >
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {day.count}
                      </span>
                      <div className="mt-2 flex h-32 w-full items-end justify-center rounded-lg bg-slate-50 px-2 pb-2">
                        <div
                          className="w-full max-w-[34px] rounded-t-md transition-opacity group-hover:opacity-85"
                          style={{
                            height: `${heightPercent}%`,
                            backgroundColor:
                              day.count > 0 ? brandColor : '#e2e8f0',
                          }}
                        />
                      </div>
                      <span
                        className={`mt-2 text-xs font-semibold ${
                          day.isToday ? 'text-[#2563eb]' : 'text-slate-700'
                        }`}
                      >
                        {day.isToday ? 'Hoje' : day.weekdayLabel}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {day.dateLabel}
                      </span>
                      <span className="mt-0.5 hidden font-mono text-[11px] text-slate-500 tabular-nums sm:block">
                        {day.revenue > 0 ? formatBRL(day.revenue) : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : categoryBreakdown.list.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Nenhum registro de categoria ou brinquedo encontrado no momento.
              </div>
            ) : (
              <div className="space-y-4">
                {categoryBreakdown.list.map((item) => {
                  const widthPercent =
                    item.revenue > 0
                      ? Math.max(
                          8,
                          Math.round(
                            (item.revenue / categoryBreakdown.maxRevenue) * 100,
                          ),
                        )
                      : 0;
                  return (
                    <div key={item.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {item.category}
                          </span>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {item.toyCount} no catálogo · {item.bookings} locação(ões)
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatBRL(item.revenue)}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${widthPercent}%`,
                            backgroundColor: brandColor,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Pendências Prioritárias
            </h2>
            <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
              {actionQueue.length} item(ns)
            </span>
          </div>

          {actionQueue.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <p className="mt-2 text-sm font-semibold text-slate-900">
                Operação em dia
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Nenhuma pendência crítica de análise, contrato ou manutenção no momento.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {actionQueue.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 shrink-0 text-slate-500">
                      {item.kind === 'analysis' && (
                        <CalendarDays className="h-4 w-4 text-amber-600" />
                      )}
                      {item.kind === 'signature' && (
                        <FileSignature className="h-4 w-4 text-[#ef4444]" />
                      )}
                      {item.kind === 'payment' && (
                        <Wallet className="h-4 w-4 text-[#2563eb]" />
                      )}
                      {item.kind === 'maintenance' && (
                        <Wrench className="h-4 w-4 text-amber-600" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {item.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {item.meta}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={item.onAction}
                    className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    {item.ctaLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Main Split: Upcoming Rentals Table + Quick Fleet Status */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2 rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Locações e Agenda
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reservas')}
                className="text-xs font-semibold text-[#2563eb] hover:text-[#1d4ed8] whitespace-nowrap"
              >
                Ver calendário completo
              </button>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar cliente ou brinquedo..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'pending', label: 'Em análise' },
                    { id: 'confirmed', label: 'Confirmadas' },
                    { id: 'unsigned', label: 'Sem assinatura' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRentalFilter(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      rentalFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredRentals.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
              <FileWarning className="h-7 w-7 text-slate-300" />
              <p className="mt-2 text-sm font-semibold text-slate-900">
                Nenhuma locação encontrada
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Ajuste a busca ou altere o filtro de status para visualizar outras reservas.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setRentalFilter('all');
                }}
                className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                Limpar filtros
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">Cliente e Brinquedos</th>
                    <th className="px-4 py-3">Data e Horário</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Pagamento</th>
                    <th className="px-5 py-3 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRentals.map((rental) => {
                    const customer = customerMap.get(rental.customer_id);
                    const statusMeta = RENTAL_STATUS_META[rental.status];
                    const payMeta = PAYMENT_STATUS_META[rental.payment_status];
                    const firstToy = toyMap.get(rental.toy_ids[0]);

                    return (
                      <tr
                        key={rental.id}
                        onClick={() => handleOpenRental(rental.id)}
                        className="h-11 cursor-pointer transition-colors hover:bg-slate-50"
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">
                            {customer?.full_name ?? 'Cliente não localizado'}
                          </div>
                          <div className="text-xs text-slate-500">
                            {firstToy?.name ?? 'Brinquedo'}
                            {rental.toy_ids.length > 1
                              ? ` +${rental.toy_ids.length - 1}`
                              : ''}
                            <span aria-hidden="true" className="mx-1.5 text-slate-300">
                              ·
                            </span>
                            <span
                              className={
                                rental.signature_url
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }
                            >
                              {rental.signature_url ? 'Assinado' : 'Sem assinatura'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-800">
                            {formatShortDate(rental.start_date)}
                          </div>
                          <div>
                            {formatTimeRange(rental.start_date, rental.end_date)}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusMeta.colorClass}`}
                          >
                            {rental.status === 'confirmed' && (
                              <CalendarCheck2 className="h-3.5 w-3.5" />
                            )}
                            {rental.status === 'in_progress' && (
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            )}
                            {(rental.status === 'pending' ||
                              rental.status === 'pendente_analise') && (
                              <Clock className="h-3.5 w-3.5" />
                            )}
                            {rental.status === 'cancelled' && (
                              <AlertCircle className="h-3.5 w-3.5" />
                            )}
                            {statusMeta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${payMeta.colorClass}`}
                          >
                            {payMeta.label}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatBRL(rental.total_price)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Brinquedos mais Procurados
              </h2>
              <p className="text-xs text-slate-500">
                {customers.length} cliente(s) cadastrado(s)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventario')}
              className="text-xs font-semibold text-[#2563eb] hover:text-[#1d4ed8] whitespace-nowrap"
            >
              Gerenciar
            </button>
          </div>

          {featuredToys.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              Nenhum brinquedo cadastrado no momento.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {featuredToys.map((toy) => {
                const statusMeta = TOY_STATUS_META[toy.status];
                const bookingCount = toyDemandMap.get(toy.id) ?? 0;
                const isCopied = copiedToyId === toy.id;

                return (
                  <div
                    key={toy.id}
                    className="flex items-center gap-3 px-5 py-3.5"
                  >
                    <ToyMedia
                      src={toy.photos[0]}
                      alt={toy.name}
                      category={toy.category}
                      className="h-12 w-16 shrink-0 rounded-lg border border-slate-200"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {toy.name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${statusMeta.colorClass}`}
                        >
                          {toy.status === 'maintenance' && (
                            <Wrench className="h-3 w-3" />
                          )}
                          {statusMeta.label}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {formatBRL(toy.price_weekend)} fds
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {bookingCount} loc. · {toy.default_duration_hours}h
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyToyUrl(toy)}
                      aria-label={`Copiar link público de ${toy.name}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {metrics.unsignedRentals.length > 0 && (
            <div className="border-t border-slate-200 px-5 py-4">
              <button
                type="button"
                onClick={() => onNavigate('contratos')}
                className="flex w-full items-center justify-between rounded-lg bg-[#f59e0b]/10 px-3.5 py-2.5 text-left text-xs font-medium text-amber-900 transition-colors hover:bg-[#f59e0b]/15"
              >
                <span className="flex items-center gap-2">
                  <FileWarning className="h-4 w-4 shrink-0 text-[#f59e0b]" />
                  <span>
                    {metrics.unsignedRentals.length} contrato(s) pendente(s) de
                    assinatura
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
