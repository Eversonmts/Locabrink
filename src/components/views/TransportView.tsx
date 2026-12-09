import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Download,
  ExternalLink,
  LogOut,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Search,
  Square,
  Truck,
  X,
} from 'lucide-react';
import {
  buildDeliveryInspectionItems,
  buildPickupInspectionItems,
  buildRentalKitChecklistItems,
} from '../../lib/documentTemplates';
import {
  buildWhatsAppHref,
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  RENTAL_STATUS_META,
} from '../../lib/formatters';
import { downloadRentalDocumentPdf } from '../../lib/pdfGenerator';
import type { AdminSessionUser } from '../../lib/supabase';
import type { Customer, Rental, Settings, Toy } from '../../types/database';

interface TransportViewProps {
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  settings: Settings;
  onUpdateRental: (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => Promise<void>;
  isStandalone?: boolean;
  teamUser?: AdminSessionUser | null;
  onSignOut?: () => void;
  onOpenAdmin?: () => void;
}

type TransportFilter = 'all' | 'delivery' | 'pickup' | 'completed';
type ChecklistMode = 'delivery' | 'pickup';

interface SavedChecklistState {
  checkedIds: string[];
  notes: string;
}

function getStorageKey(rentalId: string, mode: ChecklistMode): string {
  return `locabrink_transport_checklist_v1_${rentalId}_${mode}`;
}

function loadChecklistState(
  rentalId: string,
  mode: ChecklistMode,
): SavedChecklistState {
  if (typeof window === 'undefined') return { checkedIds: [], notes: '' };
  try {
    const raw = window.localStorage.getItem(getStorageKey(rentalId, mode));
    if (!raw) return { checkedIds: [], notes: '' };
    const parsed = JSON.parse(raw) as Partial<SavedChecklistState>;
    return {
      checkedIds: Array.isArray(parsed.checkedIds) ? parsed.checkedIds : [],
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
  } catch {
    return { checkedIds: [], notes: '' };
  }
}

function saveChecklistState(
  rentalId: string,
  mode: ChecklistMode,
  state: SavedChecklistState,
) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getStorageKey(rentalId, mode),
      JSON.stringify(state),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function TransportView({
  rentals,
  customers,
  toys,
  settings,
  onUpdateRental,
  isStandalone = false,
  teamUser,
  onSignOut,
  onOpenAdmin,
}: TransportViewProps) {
  const [filter, setFilter] = useState<TransportFilter>('all');
  const [search, setSearch] = useState('');

  const [activeChecklist, setActiveChecklist] = useState<{
    rentalId: string;
    mode: ChecklistMode;
  } | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [isSavingChecklist, setIsSavingChecklist] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const activeRentals = useMemo(
    () =>
      rentals
        .filter((r) => r.status !== 'cancelled')
        .sort(
          (a, b) =>
            new Date(a.start_date).getTime() - new Date(b.start_date).getTime(),
        ),
    [rentals],
  );

  const counts = useMemo(() => {
    let delivery = 0;
    let pickup = 0;
    let completed = 0;
    activeRentals.forEach((r) => {
      if (r.status === 'in_progress') {
        pickup += 1;
      } else if (r.status === 'completed') {
        completed += 1;
      } else {
        delivery += 1;
      }
    });
    return {
      all: activeRentals.length,
      delivery,
      pickup,
      completed,
    };
  }, [activeRentals]);

  const filteredRentals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRentals.filter((rental) => {
      if (
        filter === 'delivery' &&
        (rental.status === 'in_progress' || rental.status === 'completed')
      ) {
        return false;
      }
      if (filter === 'pickup' && rental.status !== 'in_progress') {
        return false;
      }
      if (filter === 'completed' && rental.status !== 'completed') {
        return false;
      }
      if (!q) return true;

      const customer = customerMap.get(rental.customer_id);
      const addr =
        rental.event_address ||
        customer?.event_address ||
        customer?.address ||
        '';
      const toyNames = rental.toy_ids
        .map((id) => toyMap.get(id)?.name ?? '')
        .join(' ')
        .toLowerCase();

      return (
        (customer?.full_name ?? '').toLowerCase().includes(q) ||
        addr.toLowerCase().includes(q) ||
        toyNames.includes(q) ||
        rental.id.toLowerCase().includes(q)
      );
    });
  }, [activeRentals, filter, search, customerMap, toyMap]);

  const modalRental = useMemo(
    () =>
      activeChecklist
        ? rentals.find((r) => r.id === activeChecklist.rentalId) ?? null
        : null,
    [activeChecklist, rentals],
  );
  const modalCustomer = modalRental
    ? customerMap.get(modalRental.customer_id) ?? null
    : null;
  const modalToys = useMemo(() => {
    if (!modalRental) return [];
    return modalRental.toy_ids
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [modalRental, toyMap]);

  const modalKitItems = useMemo(
    () => buildRentalKitChecklistItems(modalToys),
    [modalToys],
  );

  const modalSafetyItems = useMemo(() => {
    if (!activeChecklist) return [];
    const lines =
      activeChecklist.mode === 'delivery'
        ? buildDeliveryInspectionItems()
        : buildPickupInspectionItems();
    return lines.map((label, idx) => ({
      id: `safety-${activeChecklist.mode}-${idx}`,
      label,
    }));
  }, [activeChecklist]);

  const allModalCheckboxIds = useMemo(
    () => [
      ...modalKitItems.map((i) => i.id),
      ...modalSafetyItems.map((s) => s.id),
    ],
    [modalKitItems, modalSafetyItems],
  );

  useEffect(() => {
    if (!activeChecklist) return;
    const saved = loadChecklistState(
      activeChecklist.rentalId,
      activeChecklist.mode,
    );
    setCheckedIds(saved.checkedIds);
    setNotes(saved.notes || modalRental?.delivery_notes || '');
    setSaveFeedback(null);
    setSaveError(null);
  }, [activeChecklist?.rentalId, activeChecklist?.mode]);

  const handleToggleItem = (itemId: string) => {
    if (!activeChecklist) return;
    setCheckedIds((prev) => {
      const next = prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId];
      saveChecklistState(activeChecklist.rentalId, activeChecklist.mode, {
        checkedIds: next,
        notes,
      });
      return next;
    });
  };

  const handleMarkAll = () => {
    if (!activeChecklist) return;
    setCheckedIds(allModalCheckboxIds);
    saveChecklistState(activeChecklist.rentalId, activeChecklist.mode, {
      checkedIds: allModalCheckboxIds,
      notes,
    });
  };

  const handleClearAll = () => {
    if (!activeChecklist) return;
    setCheckedIds([]);
    saveChecklistState(activeChecklist.rentalId, activeChecklist.mode, {
      checkedIds: [],
      notes,
    });
  };

  const handleNotesChange = (nextNotes: string) => {
    setNotes(nextNotes);
    if (activeChecklist) {
      saveChecklistState(activeChecklist.rentalId, activeChecklist.mode, {
        checkedIds,
        notes: nextNotes,
      });
    }
  };

  const handleSaveAndCompleteStep = async (advanceStatus: boolean) => {
    if (!modalRental || !activeChecklist) return;
    setIsSavingChecklist(true);
    setSaveFeedback(null);
    setSaveError(null);

    const checkedCount = allModalCheckboxIds.filter((id) =>
      checkedIds.includes(id),
    ).length;
    const totalCount = allModalCheckboxIds.length;
    const modeLabel =
      activeChecklist.mode === 'delivery' ? 'Entrega' : 'Retirada';
    const stamp = new Date().toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const summaryLine = `[${modeLabel} ${stamp}] ${checkedCount}/${totalCount} itens conferidos${notes.trim() ? ` — Obs: ${notes.trim()}` : ''}`;

    const nextStatus = advanceStatus
      ? activeChecklist.mode === 'delivery'
        ? 'in_progress'
        : 'completed'
      : modalRental.status;

    try {
      await onUpdateRental(modalRental.id, {
        customer_id: modalRental.customer_id,
        toy_ids: modalRental.toy_ids,
        start_date: modalRental.start_date,
        end_date: modalRental.end_date,
        event_dates: modalRental.event_dates ?? null,
        total_price: modalRental.total_price,
        extra_hours: modalRental.extra_hours ?? 0,
        extra_hour_rate: modalRental.extra_hour_rate ?? 0,
        discount_amount: modalRental.discount_amount ?? 0,
        status: nextStatus,
        payment_status: modalRental.payment_status,
        signature_url: modalRental.signature_url,
        delivery_notes: summaryLine,
      });
      setSaveFeedback(
        advanceStatus
          ? activeChecklist.mode === 'delivery'
            ? 'Entrega concluída e locação marcada como Em Andamento.'
            : 'Retirada concluída e locação finalizada!'
          : 'Conferência salva nas observações da locação.',
      );
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a conferência.',
      );
    } finally {
      setIsSavingChecklist(false);
    }
  };

  const checkedCount = allModalCheckboxIds.filter((id) =>
    checkedIds.includes(id),
  ).length;
  const totalCount = Math.max(1, allModalCheckboxIds.length);
  const progressPercent = Math.round((checkedCount / totalCount) * 100);

  const content = (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Equipe de Transporte e Conferência de Kits
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Roteiro de entregas e retiradas com checklist individual de cada brinquedo e todos os componentes do kit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 tabular-nums">
            <Truck className="h-4 w-4 text-[#2563eb]" />
            <span>{counts.delivery} para entrega</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-medium text-amber-800 tabular-nums">
            <PackageCheck className="h-4 w-4 text-amber-600" />
            <span>{counts.pickup} para retirada</span>
          </span>
        </div>
      </div>

      {/* Filtros e Busca */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Filtrar rotas de transporte"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
        >
          {(
            [
              { id: 'all', label: `Todas (${counts.all})` },
              { id: 'delivery', label: `Para Entrega (${counts.delivery})` },
              { id: 'pickup', label: `Em Evento / Retirada (${counts.pickup})` },
              { id: 'completed', label: `Concluídas (${counts.completed})` },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                  active
                    ? 'bg-[#2563eb] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente, endereço ou brinquedo..."
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
          />
        </div>
      </div>

      {/* Lista de Entregas / Retiradas */}
      {filteredRentals.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <Truck className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 font-display text-base font-semibold text-slate-900">
            Nenhuma rota encontrada
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Ajuste o filtro ou a busca para visualizar outras reservas agendadas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredRentals.map((rental) => {
            const customer = customerMap.get(rental.customer_id);
            const rentalToys = rental.toy_ids
              .map((id) => toyMap.get(id))
              .filter((t): t is Toy => Boolean(t));
            const kitItems = buildRentalKitChecklistItems(rentalToys);
            const totalKitOnly = kitItems.filter((i) => i.isKitComponent).length;
            const statusMeta = RENTAL_STATUS_META[rental.status];
            const eventAddress =
              rental.event_address ||
              customer?.event_address ||
              customer?.address ||
              'Endereço a confirmar';
            const waHref = customer?.phone
              ? buildWhatsAppHref(customer.phone)
              : null;

            const deliverySaved = loadChecklistState(rental.id, 'delivery');
            const pickupSaved = loadChecklistState(rental.id, 'pickup');

            return (
              <article
                key={rental.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-slate-400">
                          #{rental.id.slice(0, 8)}
                        </span>
                        <span className={`text-xs font-semibold ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                      </div>
                      <h2 className="mt-0.5 truncate font-display text-base font-bold text-slate-900">
                        {customer?.full_name ?? 'Cliente não localizado'}
                      </h2>
                    </div>

                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                        <ExternalLink className="h-3 w-3 opacity-70" />
                      </a>
                    )}
                  </div>

                  <div className="space-y-1.5 rounded-lg bg-[#f8fafc] p-3 text-xs text-slate-700">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
                      <span className="font-mono font-semibold tabular-nums">
                        {formatRentalDatesLabel(rental)} ·{' '}
                        {formatTimeRange(rental.start_date, rental.end_date)}
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ef4444]" />
                      <span>{eventAddress}</span>
                    </div>
                    {customer?.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="font-mono">{customer.phone}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-slate-700">
                      Brinquedos e Kit para Conferência ({rentalToys.length} brinquedo(s) · {totalKitOnly} componente(s)):
                    </p>
                    <ul className="mt-1.5 space-y-1.5">
                      {rentalToys.map((toy) => (
                        <li
                          key={toy.id}
                          className="rounded-lg border border-slate-100 bg-white px-3 py-2 text-xs"
                        >
                          <div className="font-semibold text-slate-900">
                            {toy.name}
                          </div>
                          {(toy.included_items?.length ?? 0) > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {toy.included_items!.map((item, idx) => (
                                <span
                                  key={`${toy.id}-c-${idx}`}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700"
                                >
                                  <strong className="font-mono text-[#2563eb] tabular-nums">
                                    {item.quantity}x
                                  </strong>{' '}
                                  {item.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {rental.delivery_notes && (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                      <strong>Último registro:</strong> {rental.delivery_notes}
                    </p>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-100 pt-4 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveChecklist({
                        rentalId: rental.id,
                        mode: 'delivery',
                      })
                    }
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-3 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    <span>
                      Checklist de Entrega
                      {deliverySaved.checkedIds.length > 0
                        ? ` (${deliverySaved.checkedIds.length})`
                        : ''}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveChecklist({
                        rentalId: rental.id,
                        mode: 'pickup',
                      })
                    }
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <PackageCheck className="h-3.5 w-3.5 text-amber-600" />
                    <span>
                      Checklist de Retirada
                      {pickupSaved.checkedIds.length > 0
                        ? ` (${pickupSaved.checkedIds.length})`
                        : ''}
                    </span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Interativo de Checklist de Entrega ou Retirada */}
      {activeChecklist && modalRental && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="transport-checklist-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
        >
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                      activeChecklist.mode === 'delivery'
                        ? 'bg-blue-50 text-[#2563eb]'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {activeChecklist.mode === 'delivery' ? (
                      <Truck className="h-3 w-3" />
                    ) : (
                      <PackageCheck className="h-3 w-3" />
                    )}
                    <span>
                      {activeChecklist.mode === 'delivery'
                        ? 'Entrega e Montagem'
                        : 'Retirada e Devolução'}
                    </span>
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    #{modalRental.id.slice(0, 8)}
                  </span>
                </div>
                <h2
                  id="transport-checklist-title"
                  className="mt-1 font-display text-lg font-bold text-slate-900"
                >
                  {modalCustomer?.full_name ?? 'Cliente'}
                </h2>
                <p className="text-xs text-slate-500">
                  {modalRental.event_address ||
                    modalCustomer?.event_address ||
                    modalCustomer?.address ||
                    'Endereço a confirmar'}{' '}
                  · Saldo:{' '}
                  <strong className="font-mono text-slate-700 tabular-nums">
                    {modalRental.payment_status === 'paid'
                      ? 'Quitado'
                      : formatBRL(modalRental.total_price)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveChecklist(null)}
                aria-label="Fechar checklist"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {/* Progresso da Conferência */}
              <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 tabular-nums">
                    Conferência: {checkedCount} de {allModalCheckboxIds.length} itens ({progressPercent}%)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleMarkAll}
                      className="font-semibold text-[#2563eb] hover:underline"
                    >
                      Marcar todos
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="font-medium text-slate-500 hover:text-slate-800"
                    >
                      Limpar
                    </button>
                  </div>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* Brinquedos e Componentes do Kit */}
              <div className="space-y-2.5">
                <h3 className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wide text-slate-600">
                  <ClipboardCheck className="h-4 w-4 text-[#2563eb]" />
                  <span>Brinquedos e Componentes do Kit</span>
                </h3>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                  {modalKitItems.map((item) => {
                    const isChecked = checkedIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleToggleItem(item.id)}
                        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 ${
                          item.isKitComponent ? 'pl-9 bg-slate-50/40' : ''
                        }`}
                      >
                        {isChecked ? (
                          <CheckSquare className="h-5 w-5 shrink-0 text-emerald-600" />
                        ) : (
                          <Square className="h-5 w-5 shrink-0 text-slate-300" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm ${
                              isChecked
                                ? 'line-through text-slate-400'
                                : item.isKitComponent
                                  ? 'font-medium text-slate-800'
                                  : 'font-bold text-slate-900'
                            }`}
                          >
                            {item.label}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {item.detail}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Itens Gerais de Vistoria */}
              <div className="space-y-2.5">
                <h3 className="font-display text-xs font-bold uppercase tracking-wide text-slate-600">
                  {activeChecklist.mode === 'delivery'
                    ? 'Checklist Técnico de Montagem'
                    : 'Checklist Técnico de Devolução'}
                </h3>

                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                  {modalSafetyItems.map((item) => {
                    const isChecked = checkedIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleToggleItem(item.id)}
                        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                      >
                        {isChecked ? (
                          <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                        ) : (
                          <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
                        )}
                        <span
                          className={`text-xs leading-relaxed ${
                            isChecked
                              ? 'line-through text-slate-400'
                              : 'text-slate-700'
                          }`}
                        >
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Observações da Equipe */}
              <div>
                <label
                  htmlFor="transport-notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Observações da Equipe (opcional)
                </label>
                <textarea
                  id="transport-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => handleNotesChange(e.target.value)}
                  placeholder="Ex: Voltagem confirmada 220V, entregue ao responsável no local..."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              {saveFeedback && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{saveFeedback}</span>
                </div>
              )}

              {saveError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-3.5 py-2.5 text-xs font-medium text-[#ef4444]"
                >
                  {saveError}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-[#f8fafc] px-6 py-4">
              {modalCustomer && (
                <button
                  type="button"
                  onClick={() =>
                    downloadRentalDocumentPdf({
                      docType:
                        activeChecklist.mode === 'delivery'
                          ? 'delivery_receipt'
                          : 'pickup_receipt',
                      rental: modalRental,
                      customer: modalCustomer,
                      toys: modalToys,
                      settings,
                    })
                  }
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar Comprovante PDF</span>
                </button>
              )}

              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={isSavingChecklist}
                  onClick={() => void handleSaveAndCompleteStep(false)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Salvar Conferência
                </button>
                <button
                  type="button"
                  disabled={isSavingChecklist}
                  onClick={() => void handleSaveAndCompleteStep(true)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {isSavingChecklist
                      ? 'Salvando...'
                      : activeChecklist.mode === 'delivery'
                        ? 'Concluir Entrega'
                        : 'Concluir Retirada'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (!isStandalone) {
    return content;
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="h-1 w-full bg-[#2563eb]" />
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2563eb] text-white">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <span className="font-display block text-base font-bold text-slate-900">
                {settings.company_name || 'LocaBrink'} · Transporte
              </span>
              {teamUser && (
                <span className="block text-[11px] text-slate-500">
                  {teamUser.full_name} ({teamUser.role})
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {teamUser?.role === 'admin' && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Painel Admin
              </button>
            )}
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sair</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        {content}
      </main>
    </div>
  );
}
