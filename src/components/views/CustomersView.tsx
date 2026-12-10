import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Edit3,
  ExternalLink,
  MapPin,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import {
  buildWhatsAppHref,
  formatBRL,
  formatShortDate,
  formatTimeRange,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
} from '../../lib/formatters';
import type {
  Customer,
  CustomerFormValues,
  Rental,
  Toy,
} from '../../types/database';
import { CustomerFormModal } from '../customers/CustomerFormModal';

interface CustomersViewProps {
  customers: Customer[];
  rentals: Rental[];
  toys: Toy[];
  isLoading?: boolean;
  isSaving?: boolean;
  error?: string | null;
  onClearError?: () => void;
  onCreateCustomer: (values: CustomerFormValues) => Promise<Customer>;
  onUpdateCustomer: (
    id: string,
    values: CustomerFormValues,
  ) => Promise<Customer>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onDeleteCustomerCascade?: (customer: Customer) => Promise<void>;
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
}

export function CustomersView({
  customers,
  rentals,
  toys,
  isLoading = false,
  isSaving = false,
  error = null,
  onClearError,
  onCreateCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onDeleteCustomerCascade,
  externalCreateOpen = false,
  onCloseExternalCreate,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(
    customers[0]?.id ?? null,
  );
  const [localFormOpen, setLocalFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteGuardMessage, setDeleteGuardMessage] = useState<string | null>(
    null,
  );
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isDeletingCascade, setIsDeletingCascade] = useState(false);

  const isFormOpen = localFormOpen || externalCreateOpen;

  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.full_name.toLowerCase().includes(q) ||
        c.cpf_cnpj.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.event_address ?? '').toLowerCase().includes(q),
    );
  }, [customers, search]);

  const selectedCustomer =
    customers.find((c) => c.id === selectedId) ?? filteredCustomers[0] ?? null;

  const rentalsByCustomer = useMemo(() => {
    const map = new Map<string, Rental[]>();
    rentals.forEach((r) => {
      const list = map.get(r.customer_id) ?? [];
      list.push(r);
      map.set(r.customer_id, list);
    });
    return map;
  }, [rentals]);

  const selectedCustomerRentals = useMemo(() => {
    if (!selectedCustomer) return [];
    return (rentalsByCustomer.get(selectedCustomer.id) ?? []).sort(
      (a, b) =>
        new Date(b.start_date).getTime() - new Date(a.start_date).getTime(),
    );
  }, [selectedCustomer, rentalsByCustomer]);

  const selectedCustomerTotalSpent = useMemo(() => {
    return selectedCustomerRentals
      .filter((r) => r.status !== 'cancelled')
      .reduce((acc, r) => acc + r.total_price, 0);
  }, [selectedCustomerRentals]);

  const openCreateModal = () => {
    setEditingCustomer(null);
    setLocalFormOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setLocalFormOpen(true);
  };

  const closeFormModal = () => {
    setLocalFormOpen(false);
    setEditingCustomer(null);
    onCloseExternalCreate?.();
  };

  const handleFormSubmit = async (values: CustomerFormValues) => {
    setSuccessMessage(null);
    if (editingCustomer) {
      const updated = await onUpdateCustomer(editingCustomer.id, values);
      setSelectedId(updated.id);
      setSuccessMessage(`Cadastro de ${updated.full_name} atualizado com sucesso.`);
      setTimeout(() => setSuccessMessage(null), 3500);
    } else {
      const created = await onCreateCustomer(values);
      setSelectedId(created.id);
      setSuccessMessage(`Cliente ${created.full_name} cadastrado com sucesso.`);
      setTimeout(() => setSuccessMessage(null), 3500);
    }
  };

  const handleExecuteCascadeDelete = async (customer: Customer) => {
    setIsDeletingCascade(true);
    setDeleteGuardMessage(null);
    setSuccessMessage(null);
    try {
      if (onDeleteCustomerCascade) {
        await onDeleteCustomerCascade(customer);
      } else {
        await onDeleteCustomer(customer.id);
      }
      setConfirmDeleteId(null);
      if (selectedId === customer.id) {
        setSelectedId(null);
      }
      setSuccessMessage(
        `Cadastro de ${customer.full_name}, contratos vinculados e lançamentos financeiros excluídos permanentemente.`,
      );
      setTimeout(() => setSuccessMessage(null), 5000);
    } finally {
      setIsDeletingCascade(false);
    }
  };

  const handleAttemptDelete = async (customer: Customer) => {
    const linkedRentals = rentalsByCustomer.get(customer.id) ?? [];
    if (onDeleteCustomerCascade) {
      await handleExecuteCascadeDelete(customer);
      return;
    }

    if (linkedRentals.length > 0) {
      setDeleteGuardMessage(
        `Não é possível excluir "${customer.full_name}" pois existem ${linkedRentals.length} locação(ões) vinculada(s) no histórico.`,
      );
      setConfirmDeleteId(null);
      return;
    }

    await onDeleteCustomer(customer.id);
    setConfirmDeleteId(null);
    setDeleteGuardMessage(null);
  };

  const editingCustomerRentals = useMemo(() => {
    if (!editingCustomer) return [];
    return rentalsByCustomer.get(editingCustomer.id) ?? [];
  }, [editingCustomer, rentalsByCustomer]);

  const selectedWhatsAppHref = selectedCustomer
    ? buildWhatsAppHref(selectedCustomer.phone)
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Gestão de Clientes
          </h1>
          <p className="mt-1 text-sm text-slate-600 tabular-nums">
            {customers.length} cliente(s) cadastrados · endereços de cobrança, entrega e histórico de locações.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome, CPF/CNPJ ou WhatsApp..."
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Cliente</span>
          </button>
        </div>
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{successMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="underline hover:no-underline"
          >
            Fechar
          </button>
        </div>
      )}

      {(error || deleteGuardMessage) && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
        >
          <span>{error ?? deleteGuardMessage}</span>
          <button
            type="button"
            onClick={() => {
              setDeleteGuardMessage(null);
              onClearError?.();
            }}
            className="underline hover:no-underline"
          >
            Fechar
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : filteredCustomers.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            Nenhum cliente encontrado
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Ajuste sua busca ou cadastre um novo cliente no CRM.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
          >
            Cadastrar Primeiro Cliente
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          {/* Tabela de Clientes */}
          <div className="xl:col-span-2 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="px-5 py-3">Cliente</th>
                    <th className="px-4 py-3">CPF / CNPJ</th>
                    <th className="px-4 py-3">WhatsApp</th>
                    <th className="px-4 py-3 text-right">Locações</th>
                    <th className="px-5 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCustomers.map((customer) => {
                    const isSelected = selectedCustomer?.id === customer.id;
                    const custRentals = rentalsByCustomer.get(customer.id) ?? [];

                    return (
                      <tr
                        key={customer.id}
                        onClick={() => {
                          setSelectedId(customer.id);
                          setConfirmDeleteId(null);
                          setDeleteGuardMessage(null);
                          openEditModal(customer);
                        }}
                        className={`h-12 cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#2563eb]/5' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">
                            {customer.full_name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {customer.email ?? 'Sem e-mail'}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {customer.cpf_cnpj}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {customer.phone}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {custRentals.length}
                        </td>
                        <td
                          className="px-5 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(customer)}
                              aria-label={`Editar ${customer.full_name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(customer.id);
                                setDeleteGuardMessage(null);
                                setConfirmDeleteId(customer.id);
                              }}
                              aria-label={`Excluir ${customer.full_name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-[#ef4444] hover:bg-[#ef4444]/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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

          {/* Ficha Detalhada + Histórico de Locações */}
          {selectedCustomer && (
            <aside className="flex flex-col rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                    <User className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-base font-semibold text-slate-900">
                      {selectedCustomer.full_name}
                    </h2>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {selectedCustomer.cpf_cnpj}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openEditModal(selectedCustomer)}
                  className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Editar
                </button>
              </div>

              {confirmDeleteId === selectedCustomer.id && (
                <div className="mt-3 space-y-2.5 rounded-lg border border-red-300 bg-red-50/80 p-3 text-xs">
                  <p className="font-semibold leading-relaxed text-red-900">
                    Tem certeza? Isso excluirá permanentemente o cadastro de{' '}
                    {selectedCustomer.full_name}, todos os contratos assinados por ele e removerá automaticamente os valores correspondentes do módulo financeiro.
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isDeletingCascade}
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:text-slate-900 disabled:opacity-60"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isDeletingCascade}
                      onClick={() => void handleAttemptDelete(selectedCustomer)}
                      className="rounded bg-[#ef4444] px-2.5 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {isDeletingCascade ? 'Excluindo...' : 'Confirmar Exclusão'}
                    </button>
                  </div>
                </div>
              )}

              <dl className="mt-4 space-y-3.5 text-sm">
                <div>
                  <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <Phone className="h-3.5 w-3.5" />
                    <span>WhatsApp e E-mail</span>
                  </dt>
                  <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-slate-900">
                    <span className="font-mono text-xs tabular-nums">
                      {selectedCustomer.phone}
                    </span>
                    {selectedWhatsAppHref && (
                      <a
                        href={selectedWhatsAppHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                      >
                        <span>WhatsApp</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {selectedCustomer.email && (
                      <span className="block w-full text-xs text-slate-600">
                        {selectedCustomer.email}
                      </span>
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>Endereço de Cobrança</span>
                  </dt>
                  <dd className="mt-0.5 text-xs leading-relaxed text-slate-700">
                    {selectedCustomer.address ?? 'Não informado'}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Endereço do Evento / Entrega
                  </dt>
                  <dd className="mt-0.5 text-xs leading-relaxed text-slate-700">
                    {selectedCustomer.event_address ?? 'Mesmo de cobrança'}
                  </dd>
                </div>

                {selectedCustomer.notes && (
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Observações
                    </dt>
                    <dd className="mt-1 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                      {selectedCustomer.notes}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Histórico de Locações do Cliente */}
              <div className="mt-5 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 font-display text-xs font-semibold text-slate-900">
                    <CalendarDays className="h-3.5 w-3.5 text-[#2563eb]" />
                    <span>
                      Histórico de Locações ({selectedCustomerRentals.length})
                    </span>
                  </h3>
                  <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {formatBRL(selectedCustomerTotalSpent)}
                  </span>
                </div>

                {selectedCustomerRentals.length === 0 ? (
                  <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                    Nenhuma locação registrada para este cliente ainda.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {selectedCustomerRentals.map((rental) => {
                      const statusMeta = RENTAL_STATUS_META[rental.status];
                      const payMeta =
                        PAYMENT_STATUS_META[rental.payment_status];
                      const toyNames = rental.toy_ids
                        .map((tid) => toyMap.get(tid)?.name ?? 'Brinquedo')
                        .join(', ');

                      return (
                        <div
                          key={rental.id}
                          className="rounded-lg border border-slate-200 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-medium text-slate-800 tabular-nums">
                              {formatShortDate(rental.start_date)} ·{' '}
                              {formatTimeRange(
                                rental.start_date,
                                rental.end_date,
                              )}
                            </span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {formatBRL(rental.total_price)}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600">{toyNames}</p>
                          <div className="mt-1.5 flex items-center gap-2">
                            <span className={`font-medium ${statusMeta.colorClass}`}>
                              {statusMeta.label}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className={`font-medium ${payMeta.colorClass}`}>
                              {payMeta.label}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}

      <CustomerFormModal
        isOpen={isFormOpen}
        editingCustomer={editingCustomer}
        customerRentals={editingCustomerRentals}
        toys={toys}
        isSaving={isSaving}
        isDeletingCascade={isDeletingCascade}
        onClose={closeFormModal}
        onSubmit={handleFormSubmit}
        onDeleteCustomerCascade={
          onDeleteCustomerCascade ? handleExecuteCascadeDelete : undefined
        }
      />
    </div>
  );
}
