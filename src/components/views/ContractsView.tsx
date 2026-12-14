import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  FolderOpen,
  Receipt,
  Search,
} from 'lucide-react';
import type { SaveDeliveryChecklistInput } from '../../hooks/useDeliveries';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  isRentalStageA,
  isRentalStageB,
  RENTAL_STATUS_META,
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
import { ContractDossierModal } from '../contracts/ContractDossierModal';

interface ContractsViewProps {
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  settings: Settings;
  deliveries?: DeliveryRecord[];
  profiles?: TeamProfile[];
  partners?: TeamPartner[];
  transactions?: FinancialTransaction[];
  currentOperator?: AdminSessionUser | null;
  onOpenPublicSign: (rentalId: string) => void;
  onEditRentalContract?: (rentalId: string) => void;
  onUpdateRentalStatus?: (
    rentalId: string,
    status: RentalStatus,
  ) => Promise<void> | void;
  onAcceptRequest?: (rentalId: string) => Promise<void>;
  onSaveDeliveryChecklist?: (
    input: SaveDeliveryChecklistInput,
  ) => Promise<DeliveryRecord>;
  onUpdateRental?: (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => Promise<void>;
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
  onApproveDepositReceipt?: (
    rentalId: string,
    targetStatus?: 'deposit_paid' | 'paid',
  ) => Promise<void>;
  onMarkPartnerPayoutPaid?: (params: {
    rentalId: string;
    file?: File | null;
    existingReceiptUrl?: string | null;
  }) => Promise<void>;
  onDeleteRental?: (rentalId: string) => Promise<void>;
}

type ContractStatusTab =
  | 'all'
  | 'requests'
  | 'awaiting_payment'
  | 'active'
  | 'completed';

const STATUS_TABS: { id: ContractStatusTab; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'requests', label: 'Solicitações / Orçamentos Pendentes' },
  { id: 'awaiting_payment', label: 'Aguardando Sinal / Assinatura' },
  { id: 'active', label: 'Confirmados / Em Uso' },
  { id: 'completed', label: 'Finalizados' },
];

function matchesStatusTab(rental: Rental, tab: ContractStatusTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'requests') {
    return isRentalStageA(rental);
  }
  if (tab === 'awaiting_payment') {
    return isRentalStageB(rental);
  }
  if (tab === 'active') {
    return rental.status === 'confirmed' || rental.status === 'in_progress';
  }
  return rental.status === 'completed';
}

export function ContractsView({
  rentals,
  customers,
  toys,
  settings,
  deliveries = [],
  profiles = [],
  partners = [],
  transactions = [],
  currentOperator = null,
  onOpenPublicSign,
  onEditRentalContract,
  onUpdateRentalStatus,
  onAcceptRequest,
  onSaveDeliveryChecklist,
  onUpdateRental,
  onUpdateOperationalFields,
  onConfirmDeliverySettlement,
  onApproveDepositReceipt,
  onMarkPartnerPayoutPaid,
  onDeleteRental,
}: ContractsViewProps) {
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<ContractStatusTab>('all');
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [openDossierRentalId, setOpenDossierRentalId] = useState<string | null>(
    null,
  );
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const handleDeleteRentalFromDossier = async (rentalId: string) => {
    if (!onDeleteRental) return;
    await onDeleteRental(rentalId);
    setOpenDossierRentalId(null);
    setSuccessNotice(
      'Contrato / reserva excluído e lançamentos financeiros correspondentes removidos com sucesso.',
    );
    setTimeout(() => setSuccessNotice(null), 5000);
  };

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const tabCounts = useMemo(() => {
    return {
      all: rentals.length,
      requests: rentals.filter((r) => matchesStatusTab(r, 'requests')).length,
      awaiting_payment: rentals.filter((r) =>
        matchesStatusTab(r, 'awaiting_payment'),
      ).length,
      active: rentals.filter((r) => matchesStatusTab(r, 'active')).length,
      completed: rentals.filter((r) => matchesStatusTab(r, 'completed')).length,
    };
  }, [rentals]);

  const filteredRentals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rentals.filter((rental) => {
      if (!matchesStatusTab(rental, activeTab)) return false;
      if (!q) return true;

      const customer = customerMap.get(rental.customer_id);
      const toyNames = rental.toy_ids
        .map((id) => toyMap.get(id)?.name ?? '')
        .join(' ')
        .toLowerCase();
      const datesLabel = formatRentalDatesLabel(rental).toLowerCase();

      return (
        (customer?.full_name ?? '').toLowerCase().includes(q) ||
        (customer?.cpf_cnpj ?? '').toLowerCase().includes(q) ||
        (customer?.phone ?? '').toLowerCase().includes(q) ||
        toyNames.includes(q) ||
        datesLabel.includes(q) ||
        (rental.contract_number ?? '').toLowerCase().includes(q) ||
        rental.id.toLowerCase().includes(q)
      );
    });
  }, [rentals, activeTab, search, customerMap, toyMap]);

  const dossierRental = useMemo(
    () =>
      openDossierRentalId
        ? rentals.find((r) => r.id === openDossierRentalId) ?? null
        : null,
    [openDossierRentalId, rentals],
  );

  const dossierCustomer = dossierRental
    ? customerMap.get(dossierRental.customer_id) ?? null
    : null;

  const dossierToys = useMemo(() => {
    if (!dossierRental) return [];
    return dossierRental.toy_ids
      .map((tid) => toyMap.get(tid))
      .filter((t): t is Toy => Boolean(t));
  }, [dossierRental, toyMap]);

  return (
    <div className="space-y-5">
      {/* Cabeçalho da Tela Principal */}
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Gestão de Contratos e Reservas
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Pesquise, filtre por etapa da locação e abra o dossiê completo de cada contrato.
        </p>
      </div>

      {successNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successNotice}</span>
        </div>
      )}

      {/* Barra de Pesquisa e Abas de Filtro por Status */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por cliente, WhatsApp, brinquedo ou data..."
            className="h-10 w-full rounded-lg border border-slate-200 bg-[#f8fafc] pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:bg-white focus:outline-none"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filtrar contratos por status"
          className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
        >
          {STATUS_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            const count = tabCounts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Lista Filtrável de Reservas / Contratos */}
      {filteredRentals.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-display text-sm font-semibold text-slate-900">
            Nenhum contrato encontrado
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {rentals.length === 0
              ? 'As reservas criadas no painel ou pelo catálogo público aparecerão aqui.'
              : 'Tente ajustar o termo de pesquisa ou selecionar outra aba de status.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {filteredRentals.map((rental) => {
            const customer = customerMap.get(rental.customer_id);
            const rentalToys = rental.toy_ids
              .map((tid) => toyMap.get(tid))
              .filter((t): t is Toy => Boolean(t));
            const toysSummary =
              rentalToys.length > 0
                ? rentalToys
                    .map((t) => {
                      const qty = Math.max(
                        1,
                        Math.round(Number(rental.items_quantities?.[t.id] ?? 1)),
                      );
                      return qty > 1 ? `${qty}x ${t.name}` : t.name;
                    })
                    .join(', ')
                : 'Brinquedos não vinculados';
            const isSigned = Boolean(rental.signature_url);
            const statusMeta = RENTAL_STATUS_META[rental.status];

            return (
              <article
                key={rental.id}
                onClick={() => setOpenDossierRentalId(rental.id)}
                className="flex cursor-pointer flex-col gap-4 px-5 py-4 transition-colors hover:bg-slate-50/80 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="truncate font-display text-sm font-bold text-slate-900 sm:text-base">
                      {customer?.full_name ?? 'Cliente'}
                    </h2>

                    <span
                      className={`text-xs font-semibold ${statusMeta.colorClass}`}
                    >
                      · {statusMeta.label}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                        isSigned
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {isSigned ? (
                        <>
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Assinado</span>
                        </>
                      ) : (
                        <>
                          <Clock className="h-3 w-3" />
                          <span>Pendente</span>
                        </>
                      )}
                    </span>

                    {rental.payment_status === 'receipt_submitted' && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 whitespace-nowrap">
                        <Receipt className="h-3 w-3" />
                        <span>Comprovante p/ Conferir</span>
                      </span>
                    )}

                    {(rental.payment_status === 'deposit_paid' ||
                      rental.payment_status === 'partial') && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 whitespace-nowrap">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Sinal Pago</span>
                      </span>
                    )}

                    {rental.payment_status === 'paid' && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Pago</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5 font-mono font-medium text-slate-800 tabular-nums">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      {formatRentalDatesLabel(rental)} (
                      {formatTimeRange(rental.start_date, rental.end_date)})
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="truncate text-slate-600">{toysSummary}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end shrink-0">
                  <div className="text-left lg:text-right">
                    <span className="block text-[11px] text-slate-500">
                      Valor Total
                    </span>
                    <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatBRL(rental.total_price)}
                    </span>
                  </div>

                  {isRentalStageA(rental) && onAcceptRequest && (
                    <button
                      type="button"
                      disabled={actionBusyId === rental.id}
                      onClick={async (e) => {
                        e.stopPropagation();
                        setActionBusyId(rental.id);
                        try {
                          await onAcceptRequest(rental.id);
                          setSuccessNotice(
                            'Solicitação aceita e contrato liberado para assinatura e pagamento do sinal.',
                          );
                          setTimeout(() => setSuccessNotice(null), 5000);
                        } finally {
                          setActionBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-amber-700" />
                      <span>
                        {actionBusyId === rental.id
                          ? 'Liberando...'
                          : 'Aceitar Solicitação e Enviar Contrato'}
                      </span>
                    </button>
                  )}

                  {isRentalStageB(rental) && onApproveDepositReceipt && (
                    <button
                      type="button"
                      disabled={actionBusyId === rental.id}
                      onClick={async (e) => {
                        e.stopPropagation();
                        setActionBusyId(rental.id);
                        try {
                          await onApproveDepositReceipt(
                            rental.id,
                            'deposit_paid',
                          );
                          setSuccessNotice(
                            'Recebimento do caução/sinal confirmado! Data bloqueada no catálogo e lançamentos financeiros gerados.',
                          );
                          setTimeout(() => setSuccessNotice(null), 5000);
                        } finally {
                          setActionBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>
                        {actionBusyId === rental.id
                          ? 'Confirmando...'
                          : 'Confirmar Recebimento do Caução / Sinal'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenDossierRentalId(rental.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] whitespace-nowrap shrink-0"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Gerenciar Contrato / Abrir Dossiê</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Dossiê Individual do Contrato (Esteira Operacional em 4 Etapas) */}
      {dossierRental && (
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
          onClose={() => setOpenDossierRentalId(null)}
          onOpenPublicSign={onOpenPublicSign}
          onEditRentalContract={onEditRentalContract}
          onUpdateRentalStatus={
            onUpdateRentalStatus ?? (async () => {})
          }
          onAcceptRequest={onAcceptRequest}
          onSaveDeliveryChecklist={onSaveDeliveryChecklist}
          onUpdateRental={onUpdateRental}
          onUpdateOperationalFields={onUpdateOperationalFields}
          onConfirmDeliverySettlement={onConfirmDeliverySettlement}
          onApproveDepositReceipt={onApproveDepositReceipt}
          onMarkPartnerPayoutPaid={onMarkPartnerPayoutPaid}
          onDeleteRental={
            onDeleteRental ? handleDeleteRentalFromDossier : undefined
          }
        />
      )}
    </div>
  );
}
