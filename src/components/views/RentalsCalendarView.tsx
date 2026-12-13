import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  List,
  Plus,
  Receipt,
} from 'lucide-react';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatShortDate,
  formatTimeRange,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
} from '../../lib/formatters';
import {
  doesRentalOccupyYmd,
  getTodayLocalDateStr,
} from '../../lib/rentalScheduling';
import type {
  Customer,
  Rental,
  RentalStatus,
  TeamPartner,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';
import { PartnerPayoutModal } from '../finance/PartnerPayoutModal';
import { RentalBookingModal } from '../rentals/RentalBookingModal';

interface RentalsCalendarViewProps {
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  partners?: TeamPartner[];
  unavailableDates?: ToyUnavailableDate[];
  onCreateRental: (payload: Omit<Rental, 'id' | 'created_at'>) => Promise<void>;
  onUpdateRental: (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => Promise<void>;
  onUpdateRentalStatus: (rentalId: string, status: RentalStatus) => void;
  onAcceptRequest?: (rentalId: string) => Promise<void>;
  onApproveDepositReceipt?: (
    rentalId: string,
    targetStatus?: 'deposit_paid' | 'paid',
  ) => Promise<void>;
  onEditRentalContract?: (rentalId: string) => void;
  onMarkPartnerPayoutPaid?: (params: {
    rentalId: string;
    file?: File | null;
    existingReceiptUrl?: string | null;
  }) => Promise<void>;
  defaultDepositPercentage?: number | null;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

type CalendarViewMode = 'month' | 'week' | 'list';

const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

function toYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function rentalCoversDay(rental: Rental, dayDate: Date): boolean {
  return doesRentalOccupyYmd(rental, toYmd(dayDate));
}

export function RentalsCalendarView({
  rentals,
  customers,
  toys,
  partners = [],
  unavailableDates = [],
  onCreateRental,
  onUpdateRental,
  onUpdateRentalStatus,
  onAcceptRequest,
  onApproveDepositReceipt,
  onEditRentalContract,
  onMarkPartnerPayoutPaid,
  defaultDepositPercentage = 30,
  externalCreateOpen = false,
  onCloseExternalCreate,
}: RentalsCalendarViewProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [statusFilter, setStatusFilter] = useState<'all' | RentalStatus>('all');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [selectedDayYmd, setSelectedDayYmd] = useState<string>(() =>
    getTodayLocalDateStr(),
  );

  const [localModalOpen, setLocalModalOpen] = useState(false);
  const [editingRental, setEditingRental] = useState<Rental | null>(null);
  const [prefillDate, setPrefillDate] = useState<string | null>(null);
  const [payoutModalRentalId, setPayoutModalRentalId] = useState<string | null>(
    null,
  );

  const isBookingModalOpen = localModalOpen || externalCreateOpen;

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);
  const partnerMap = useMemo(
    () => new Map(partners.map((p) => [p.id, p])),
    [partners],
  );
  const payoutModalRental = useMemo(
    () =>
      payoutModalRentalId
        ? rentals.find((r) => r.id === payoutModalRentalId) ?? null
        : null,
    [payoutModalRentalId, rentals],
  );

  const filteredRentals = useMemo(() => {
    return rentals.filter(
      (r) => statusFilter === 'all' || r.status === statusFilter,
    );
  }, [rentals, statusFilter]);

  const monthDays = useMemo(() => {
    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = new Date(year, month, 1 - startOffset);

    return Array.from({ length: 42 }).map((_, index) => {
      const cellDate = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + index,
      );
      return {
        date: cellDate,
        ymd: toYmd(cellDate),
        inCurrentMonth: cellDate.getMonth() === month,
      };
    });
  }, [anchorDate]);

  const weekDays = useMemo(() => {
    const startOfWeek = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      anchorDate.getDate() - anchorDate.getDay(),
    );
    return Array.from({ length: 7 }).map((_, idx) => {
      const d = new Date(
        startOfWeek.getFullYear(),
        startOfWeek.getMonth(),
        startOfWeek.getDate() + idx,
      );
      return { date: d, ymd: toYmd(d) };
    });
  }, [anchorDate]);

  const selectedDayDate = useMemo(() => {
    const [y, m, d] = selectedDayYmd.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }, [selectedDayYmd]);

  const selectedDayRentals = useMemo(() => {
    return filteredRentals.filter((r) => rentalCoversDay(r, selectedDayDate));
  }, [filteredRentals, selectedDayDate]);

  const navigatePeriod = (direction: -1 | 1) => {
    setAnchorDate((prev) => {
      if (viewMode === 'week') {
        return new Date(
          prev.getFullYear(),
          prev.getMonth(),
          prev.getDate() + direction * 7,
        );
      }
      return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
    });
  };

  const openNewRentalForDate = (ymd?: string) => {
    setEditingRental(null);
    setPrefillDate(ymd ?? selectedDayYmd);
    setLocalModalOpen(true);
  };

  const openEditRental = (rental: Rental) => {
    setEditingRental(rental);
    setPrefillDate(null);
    setLocalModalOpen(true);
  };

  const closeBookingModal = () => {
    setLocalModalOpen(false);
    setEditingRental(null);
    setPrefillDate(null);
    onCloseExternalCreate?.();
  };

  const handleSaveBooking = async (
    payload: Omit<Rental, 'id' | 'created_at'>,
    editingId?: string,
  ) => {
    if (editingId) {
      await onUpdateRental(editingId, payload);
    } else {
      await onCreateRental(payload);
    }
  };

  const periodTitle =
    viewMode === 'week'
      ? `${formatShortDate(weekDays[0].date.toISOString())} – ${formatShortDate(
          weekDays[6].date.toISOString(),
        )}`
      : `${MONTH_NAMES[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Agenda e Calendário de Reservas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Visualização mensal/semanal dos brinquedos alocados, checagem de conflitos e cálculo de diárias.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'month'
                  ? 'bg-[#2563eb] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              <span>Mensal</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'week'
                  ? 'bg-[#2563eb] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Semanal</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-[#2563eb] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Lista</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openNewRentalForDate()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Agendar</span>
          </button>
        </div>
      </div>

      {/* Filtro de Status + Navegação do Período */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {(
            [
              { id: 'all', label: 'Todas' },
              { id: 'pendente_analise', label: 'Em Análise' },
              { id: 'approved_awaiting_payment', label: 'Aguardando Sinal' },
              { id: 'pending', label: 'Contrato Liberado' },
              { id: 'confirmed', label: 'Confirmadas' },
              { id: 'in_progress', label: 'Em andamento' },
              { id: 'completed', label: 'Concluídas' },
              { id: 'cancelled', label: 'Canceladas' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {viewMode !== 'list' && (
          <div className="flex items-center gap-2 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => navigatePeriod(-1)}
              aria-label="Período anterior"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <span className="min-w-44 text-center font-display text-sm font-semibold text-slate-900 tabular-nums">
              {periodTitle}
            </span>

            <button
              type="button"
              onClick={() => navigatePeriod(1)}
              aria-label="Próximo período"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setAnchorDate(new Date());
                setSelectedDayYmd(getTodayLocalDateStr());
              }}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Hoje
            </button>
          </div>
        )}
      </div>

      {/* Visão Mensal + Painel do Dia Selecionado */}
      {viewMode === 'month' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-4">
          <div className="xl:col-span-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="grid grid-cols-7 border-b border-slate-200 bg-[#f8fafc]">
              {WEEKDAY_LABELS.map((dayName) => (
                <div
                  key={dayName}
                  className="px-2 py-2.5 text-center text-xs font-semibold text-slate-500"
                >
                  {dayName}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
              {monthDays.map((cell) => {
                const dayRentals = filteredRentals.filter((r) =>
                  rentalCoversDay(r, cell.date),
                );
                const isSelected = cell.ymd === selectedDayYmd;

                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    onClick={() => setSelectedDayYmd(cell.ymd)}
                    className={`flex min-h-[104px] flex-col p-2 text-left transition-colors ${
                      !cell.inCurrentMonth ? 'bg-slate-50/70 text-slate-400' : 'bg-white'
                    } ${
                      isSelected
                        ? 'ring-2 ring-inset ring-[#2563eb] bg-[#2563eb]/[0.03]'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          isSelected ? 'text-[#2563eb]' : ''
                        }`}
                      >
                        {cell.date.getDate()}
                      </span>
                      {dayRentals.length > 0 && (
                        <span className="font-mono text-[10px] font-medium text-slate-400 tabular-nums">
                          {dayRentals.length}
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 w-full space-y-1">
                      {dayRentals.slice(0, 2).map((rental) => {
                        const firstToy =
                          toyMap.get(rental.toy_ids[0])?.name ?? 'Brinquedo';
                        const stripeClass =
                          rental.status === 'confirmed'
                            ? 'bg-[#2563eb]/10 text-[#2563eb]'
                            : rental.status === 'in_progress'
                              ? 'bg-emerald-50 text-emerald-700'
                              : rental.status === 'pending' ||
                                  rental.status === 'pendente_analise' ||
                                  rental.status === 'approved_awaiting_payment'
                                ? 'bg-[#f59e0b]/15 text-amber-800'
                                : rental.status === 'cancelled'
                                  ? 'bg-[#ef4444]/10 text-[#ef4444] line-through'
                                  : 'bg-slate-100 text-slate-600';

                        return (
                          <div
                            key={rental.id}
                            className={`truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${stripeClass}`}
                          >
                            {firstToy}
                          </div>
                        );
                      })}
                      {dayRentals.length > 2 && (
                        <div className="px-1 text-[10px] font-medium text-slate-500">
                          +{dayRentals.length - 2} mais
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Agenda do Dia Selecionado */}
          <aside className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 tabular-nums">
                  {formatShortDate(selectedDayDate.toISOString())}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedDayRentals.length} locação(ões) na data
                </p>
              </div>
              <button
                type="button"
                onClick={() => openNewRentalForDate(selectedDayYmd)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb]/10 px-2.5 py-1.5 text-xs font-semibold text-[#2563eb] hover:bg-[#2563eb]/15"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Reservar</span>
              </button>
            </div>

            {selectedDayRentals.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-xs text-slate-500">
                  Todos os brinquedos estão livres nesta data.
                </p>
                <button
                  type="button"
                  onClick={() => openNewRentalForDate(selectedDayYmd)}
                  className="mt-3 inline-flex items-center rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Agendar para {formatShortDate(selectedDayDate.toISOString())}
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {selectedDayRentals.map((rental) => {
                  const customer = customerMap.get(rental.customer_id);
                  const statusMeta = RENTAL_STATUS_META[rental.status];
                  const toyNames = rental.toy_ids
                    .map((id) => toyMap.get(id)?.name ?? 'Item')
                    .join(', ');

                  return (
                    <div
                      key={rental.id}
                      className="rounded-lg border border-slate-200 p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-600 tabular-nums">
                          {formatTimeRange(rental.start_date, rental.end_date)}
                        </span>
                        <span className={`font-semibold ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm font-semibold text-slate-900">
                        {customer?.full_name ?? 'Cliente'}
                      </p>
                      <p className="mt-0.5 text-slate-600">{toyNames}</p>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatBRL(rental.total_price)}
                        </span>
                        <div className="flex flex-wrap items-center gap-2.5">
                          {rental.sale_origin !== 'partner_direct' &&
                            Number(rental.partner_payout_amount ?? 0) > 0 &&
                            onMarkPartnerPayoutPaid && (
                              <button
                                type="button"
                                onClick={() => setPayoutModalRentalId(rental.id)}
                                className={`inline-flex items-center gap-1 font-semibold hover:underline ${
                                  rental.partner_payout_status === 'paid'
                                    ? 'text-emerald-700'
                                    : 'text-[#2563eb]'
                                }`}
                              >
                                <Receipt className="h-3 w-3" />
                                <span>
                                  {rental.partner_payout_status === 'paid'
                                    ? 'Editar Comprovante'
                                    : 'Marcar Repasse como Pago'}
                                </span>
                              </button>
                            )}
                          {onEditRentalContract && (
                            <button
                              type="button"
                              onClick={() => onEditRentalContract(rental.id)}
                              className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-[#2563eb] hover:underline"
                            >
                              <span>Ajustar Contrato</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditRental(rental)}
                            className="inline-flex items-center gap-1 font-medium text-[#2563eb] hover:underline"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Editar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Visão Semanal */}
      {viewMode === 'week' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-7">
          {weekDays.map((day) => {
            const dayRentals = filteredRentals.filter((r) =>
              rentalCoversDay(r, day.date),
            );
            const isWeekend =
              day.date.getDay() === 0 ||
              day.date.getDay() === 5 ||
              day.date.getDay() === 6;

            return (
              <section
                key={day.ymd}
                className="flex min-h-[260px] flex-col rounded-xl border border-slate-200 bg-white p-3.5"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500">
                      {WEEKDAY_LABELS[day.date.getDay()]}
                      {isWeekend ? ' · FDS' : ''}
                    </span>
                    <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatShortDate(day.date.toISOString()).slice(0, 5)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNewRentalForDate(day.ymd)}
                    aria-label={`Nova reserva em ${day.ymd}`}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-3 flex-1 space-y-2.5">
                  {dayRentals.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Sem reservas</p>
                  ) : (
                    dayRentals.map((rental) => {
                      const customer = customerMap.get(rental.customer_id);
                      const statusMeta = RENTAL_STATUS_META[rental.status];
                      return (
                        <button
                          key={rental.id}
                          type="button"
                          onClick={() => openEditRental(rental)}
                          className="w-full rounded-lg border border-slate-200 p-2.5 text-left transition-colors hover:border-[#2563eb]"
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span className="font-mono text-slate-500 tabular-nums">
                              {formatTimeRange(
                                rental.start_date,
                                rental.end_date,
                              )}
                            </span>
                            <span
                              className={`font-semibold ${statusMeta.colorClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-slate-900">
                            {customer?.full_name ?? 'Cliente'}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-600">
                            {rental.toy_ids
                              .map((id) => toyMap.get(id)?.name ?? 'Item')
                              .join(' · ')}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Visão Lista */}
      {viewMode === 'list' && (
        <>
          {filteredRentals.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
              <p className="font-display text-base font-semibold text-slate-900">
                Nenhuma reserva para este filtro
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Selecione outro status ou crie uma nova reserva com validação automática.
              </p>
              <button
                type="button"
                onClick={() => openNewRentalForDate()}
                className="mt-4 inline-flex items-center rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
              >
                Nova Reserva
              </button>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="px-5 py-3">Cliente e Local</th>
                      <th className="px-4 py-3">Brinquedos</th>
                      <th className="px-4 py-3">Período</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Pagamento</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-5 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRentals.map((rental) => {
                      const customer = customerMap.get(rental.customer_id);
                      const toyNames = rental.toy_ids
                        .map((id) => toyMap.get(id)?.name ?? 'Item')
                        .join(', ');
                      const statusMeta = RENTAL_STATUS_META[rental.status];
                      const payMeta =
                        PAYMENT_STATUS_META[rental.payment_status];

                      return (
                        <tr key={rental.id} className="hover:bg-slate-50">
                          <td className="px-5 py-3.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-900">
                                {customer?.full_name ?? 'Cliente'}
                              </span>
                              {rental.sale_origin === 'partner_direct' && (
                                <span className="inline-flex items-center rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  Direta do Parceiro (Taxa 0%)
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              {customer?.event_address ??
                                customer?.address ??
                                'Endereço a definir'}
                            </div>
                          </td>
                          <td className="max-w-xs px-4 py-3.5 text-xs text-slate-700">
                            {toyNames}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                            <div className="font-medium text-slate-900">
                              {formatRentalDatesLabel(rental)}
                            </div>
                            <div className="whitespace-nowrap">
                              {formatTimeRange(
                                rental.start_date,
                                rental.end_date,
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${statusMeta.colorClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${payMeta.colorClass}`}
                            >
                              {payMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {rental.sale_origin === 'partner_direct' ? (
                              <span className="text-slate-400" title="Locação direta do parceiro não soma no faturamento da matriz">
                                — (Parceiro)
                              </span>
                            ) : (
                              <div>
                                <div>{formatBRL(rental.total_price)}</div>
                                {Number(rental.partner_payout_amount ?? 0) > 0 && (
                                  <div className="text-[10px] font-medium text-[#2563eb]">
                                    Repasse {rental.partner_payout_percentage ?? 0}%:{' '}
                                    {formatBRL(Number(rental.partner_payout_amount ?? 0))}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {rental.status === 'pendente_analise' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onAcceptRequest) {
                                      void onAcceptRequest(rental.id);
                                    } else {
                                      onUpdateRentalStatus(
                                        rental.id,
                                        'approved_awaiting_payment',
                                      );
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Aceitar Solicitação e Enviar Contrato</span>
                                </button>
                              )}
                              {(rental.status === 'pending' ||
                                rental.status === 'approved_awaiting_payment') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onApproveDepositReceipt) {
                                      void onApproveDepositReceipt(
                                        rental.id,
                                        'deposit_paid',
                                      );
                                    } else {
                                      onUpdateRentalStatus(
                                        rental.id,
                                        'confirmed',
                                      );
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>
                                    {onApproveDepositReceipt
                                      ? 'Confirmar Sinal'
                                      : 'Confirmar'}
                                  </span>
                                </button>
                              )}
                              {rental.status === 'confirmed' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateRentalStatus(
                                      rental.id,
                                      'in_progress',
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  <Clock className="h-3.5 w-3.5" />
                                  <span>Iniciar</span>
                                </button>
                              )}
                              {rental.status === 'in_progress' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateRentalStatus(rental.id, 'completed')
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                >
                                  <span>Concluir</span>
                                </button>
                              )}
                              {rental.sale_origin !== 'partner_direct' &&
                                Number(rental.partner_payout_amount ?? 0) > 0 &&
                                onMarkPartnerPayoutPaid && (
                                  <button
                                    type="button"
                                    onClick={() => setPayoutModalRentalId(rental.id)}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-semibold ${
                                      rental.partner_payout_status === 'paid'
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                        : 'border-blue-200 bg-blue-50 text-[#2563eb] hover:bg-blue-100'
                                    }`}
                                  >
                                    <Receipt className="h-3.5 w-3.5" />
                                    <span>
                                      {rental.partner_payout_status === 'paid'
                                        ? 'Editar Comprovante'
                                        : 'Marcar Repasse como Pago'}
                                    </span>
                                  </button>
                                )}
                              {onEditRentalContract && (
                                <button
                                  type="button"
                                  onClick={() => onEditRentalContract(rental.id)}
                                  className="rounded-md border border-[#2563eb]/30 bg-[#2563eb]/5 px-2.5 py-1 text-xs font-semibold text-[#2563eb] hover:bg-[#2563eb]/10"
                                >
                                  Ajustar Contrato
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditRental(rental)}
                                className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Editar
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <RentalBookingModal
        isOpen={isBookingModalOpen}
        editingRental={editingRental}
        initialDate={prefillDate}
        customers={customers}
        toys={toys}
        rentals={rentals}
        unavailableDates={unavailableDates}
        defaultDepositPercentage={defaultDepositPercentage}
        onClose={closeBookingModal}
        onSaveRental={handleSaveBooking}
      />

      {onMarkPartnerPayoutPaid && (
        <PartnerPayoutModal
          isOpen={Boolean(payoutModalRental)}
          rental={payoutModalRental}
          toys={toys}
          partner={
            payoutModalRental?.partner_id
              ? partnerMap.get(payoutModalRental.partner_id) ?? null
              : null
          }
          onClose={() => setPayoutModalRentalId(null)}
          onConfirm={onMarkPartnerPayoutPaid}
        />
      )}
    </div>
  );
}
