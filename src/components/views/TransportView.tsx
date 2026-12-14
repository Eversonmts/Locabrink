import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FolderOpen,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Search,
  Truck,
  Unlock,
} from 'lucide-react';
import type { SaveDeliveryChecklistInput } from '../../hooks/useDeliveries';
import { buildRentalKitChecklistItems } from '../../lib/documentTemplates';
import {
  buildWhatsAppHref,
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import type { AdminSessionUser } from '../../lib/supabase';
import type {
  Customer,
  DeliveryRecord,
  FinancialTransaction,
  Rental,
  RentalStatus,
  Settings,
  TeamPartner,
  TeamProfile,
  Toy,
} from '../../types/database';
import {
  ContractDossierModal,
  type ContractDossierStep,
} from '../contracts/ContractDossierModal';

interface TransportViewProps {
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  settings: Settings;
  deliveries?: DeliveryRecord[];
  profiles?: TeamProfile[];
  partners?: TeamPartner[];
  transactions?: FinancialTransaction[];
  currentOperator?: AdminSessionUser | null;
  onSaveDeliveryChecklist?: (
    input: SaveDeliveryChecklistInput,
  ) => Promise<DeliveryRecord>;
  onUpdateRental: (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => Promise<void>;
  onUpdateRentalStatus?: (
    rentalId: string,
    status: RentalStatus,
  ) => Promise<void> | void;
  onUpdateOperationalFields?: (
    rentalId: string,
    fields: Partial<Rental>,
  ) => Promise<Rental | null>;
  onConfirmDeliverySettlement?: (params: {
    rentalId: string;
    paymentMethod: 'pix' | 'cash';
    receiptFile?: File | null;
    driverName: string;
    driverId?: string | null;
  }) => Promise<Rental | null | void>;
  onOpenPublicSign?: (rentalId: string) => void;
  isStandalone?: boolean;
  teamUser?: AdminSessionUser | null;
  onSignOut?: () => void;
  onOpenAdmin?: () => void;
}

type TransportFilter = 'all' | 'delivery' | 'pickup' | 'completed';

export function TransportView({
  rentals,
  customers,
  toys,
  settings,
  deliveries = [],
  profiles = [],
  partners = [],
  transactions = [],
  currentOperator = null,
  onSaveDeliveryChecklist,
  onUpdateRental,
  onUpdateRentalStatus,
  onUpdateOperationalFields,
  onConfirmDeliverySettlement,
  onOpenPublicSign,
  isStandalone = false,
  teamUser,
  onSignOut,
  onOpenAdmin,
}: TransportViewProps) {
  const [filter, setFilter] = useState<TransportFilter>('all');
  const [search, setSearch] = useState('');
  const [openDossier, setOpenDossier] = useState<{
    rentalId: string;
    step: ContractDossierStep;
  } | null>(null);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const deliveryMap = useMemo(() => {
    const map = new Map<string, DeliveryRecord>();
    for (const row of deliveries) {
      const key = `${row.rental_id}:${row.type}`;
      const existing = map.get(key);
      if (
        !existing ||
        new Date(row.signed_at).getTime() >
          new Date(existing.signed_at).getTime()
      ) {
        map.set(key, row);
      }
    }
    return map;
  }, [deliveries]);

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

  const dossierRental = useMemo(
    () =>
      openDossier
        ? rentals.find((r) => r.id === openDossier.rentalId) ?? null
        : null,
    [openDossier, rentals],
  );
  const dossierCustomer = dossierRental
    ? customerMap.get(dossierRental.customer_id) ?? null
    : null;
  const dossierToys = useMemo(() => {
    if (!dossierRental) return [];
    return dossierRental.toy_ids
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [dossierRental, toyMap]);

  const computePendingBalance = (rental: Rental): number => {
    if (rental.payment_status === 'paid') return 0;
    const total = Math.max(0, Number(rental.total_price ?? 0));
    const paidFromTx = transactions
      .filter(
        (tx) =>
          tx.rental_id === rental.id &&
          tx.type === 'income' &&
          tx.status === 'paid',
      )
      .reduce((acc, tx) => acc + Math.max(0, Number(tx.gross_amount ?? 0)), 0);

    if (paidFromTx > 0) {
      return Number(Math.max(0, total - paidFromTx).toFixed(2));
    }
    if (
      rental.payment_status === 'deposit_paid' ||
      rental.payment_status === 'partial'
    ) {
      const breakdown = resolveRentalDepositBreakdown(
        rental,
        settings.default_deposit_percentage,
      );
      return Number(Math.max(0, total - breakdown.depositAmount).toFixed(2));
    }
    return Number(total.toFixed(2));
  };

  const content = (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Equipe de Transporte · Esteira em 4 Etapas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Separação no galpão, entrega com trava de pagamento, vistoria de retirada com dupla assinatura e comprovante no WhatsApp.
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
            Nenhum registro encontrado
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Ajuste o filtro ou aguarde novas reservas para acompanhar a esteira operacional.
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

            const prepDone = Boolean(
              (rental.warehouse_signed_at && rental.warehouse_signature) ||
                deliveryMap.get(`${rental.id}:preparation`),
            );
            const deliveryDone = Boolean(
              (rental.delivery_signed_at && rental.delivery_client_signature) ||
                deliveryMap.get(`${rental.id}:delivery`)?.client_signature_url,
            );
            const pickupDone = Boolean(
              (rental.pickup_signed_at &&
                rental.pickup_staff_signature &&
                rental.pickup_client_signature) ||
                (rental.status === 'completed' &&
                  deliveryMap.get(`${rental.id}:pickup`)?.client_signature_url),
            );
            const pendingBalance = computePendingBalance(rental);
            const isPaid = rental.payment_status === 'paid';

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
                          {rental.contract_number || `#${rental.id.slice(0, 8)}`}
                        </span>
                        <span className={`text-xs font-semibold ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                        {isPaid ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <Unlock className="h-3 w-3" />
                            Quitado 100%
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                            <Lock className="h-3 w-3" />
                            Saldo {formatBRL(pendingBalance)}
                          </span>
                        )}
                      </div>
                      <h2 className="mt-1 truncate font-display text-base font-bold text-slate-900">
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
                    <div className="flex flex-wrap items-center gap-2">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
                      <span className="font-mono font-semibold tabular-nums">
                        {formatRentalDatesLabel(rental)} ·{' '}
                        {formatTimeRange(rental.start_date, rental.end_date)}
                      </span>
                      {rental.scheduled_pickup_time && (
                        <span className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#2563eb] border border-slate-200">
                          <Clock className="h-3 w-3" />
                          Retirada: {rental.scheduled_pickup_time}
                        </span>
                      )}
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
                      Brinquedos ({rentalToys.length}) · Kit ({totalKitOnly} itens):
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {rentalToys.map((toy) => (
                        <li
                          key={toy.id}
                          className="rounded-lg border border-slate-100 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                        >
                          {toy.name}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Mini Indicador das 4 Etapas */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px] font-semibold">
                    <div
                      className={`flex items-center gap-1 rounded-md border px-2 py-1 ${
                        prepDone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">Galpão</span>
                    </div>
                    <div
                      className={`flex items-center gap-1 rounded-md border px-2 py-1 ${
                        deliveryDone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">Entrega</span>
                    </div>
                    <div
                      className={`flex items-center gap-1 rounded-md border px-2 py-1 ${
                        pickupDone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">Retirada</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenDossier({ rentalId: rental.id, step: 2 })
                      }
                      className={`inline-flex h-9 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                        prepDone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <ClipboardList className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
                      <span className="truncate">Separação</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setOpenDossier({ rentalId: rental.id, step: 3 })
                      }
                      className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-[#2563eb] px-2 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                    >
                      <Truck className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        Entrega{deliveryDone ? ' ✓' : ''}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setOpenDossier({ rentalId: rental.id, step: 4 })
                      }
                      className={`inline-flex h-9 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                        pickupDone
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <PackageCheck className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span className="truncate">Retirada</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setOpenDossier({ rentalId: rental.id, step: 1 })
                    }
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-[#f8fafc] text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[#2563eb]" />
                    <span>Abrir Dossiê Completo (4 Etapas)</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Dossiê em 4 Etapas compartilhado com /admin e Entregador/Equipe */}
      {openDossier && dossierRental && (
        <ContractDossierModal
          rental={dossierRental}
          customer={dossierCustomer}
          toys={dossierToys}
          settings={settings}
          deliveries={deliveries}
          profiles={profiles}
          partners={partners}
          transactions={transactions}
          currentOperator={currentOperator}
          initialStep={openDossier.step}
          isDriverView={isStandalone && teamUser?.role !== 'admin'}
          onClose={() => setOpenDossier(null)}
          onOpenPublicSign={
            onOpenPublicSign ??
            ((rid) => {
              window.open(`/sign/${encodeURIComponent(rid)}`, '_blank');
            })
          }
          onUpdateRentalStatus={onUpdateRentalStatus ?? (async () => {})}
          onSaveDeliveryChecklist={onSaveDeliveryChecklist}
          onUpdateRental={onUpdateRental}
          onUpdateOperationalFields={onUpdateOperationalFields}
          onConfirmDeliverySettlement={onConfirmDeliverySettlement}
        />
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
                {settings.unit_name || settings.company_name || 'LocaBrink'} · Transporte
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
