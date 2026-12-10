import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatStructuredCustomerAddress,
  isValidCpfCnpjLength,
  isValidWhatsAppPhone,
  maskCep,
  maskCpfCnpj,
  maskWhatsAppPhone,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
} from '../../lib/formatters';
import type {
  Customer,
  CustomerFormValues,
  Rental,
  Toy,
} from '../../types/database';

interface CustomerFormModalProps {
  isOpen: boolean;
  editingCustomer: Customer | null;
  customerRentals?: Rental[];
  toys?: Toy[];
  isSaving: boolean;
  isDeletingCascade?: boolean;
  onClose: () => void;
  onSubmit: (values: CustomerFormValues) => Promise<void>;
  onDeleteCustomerCascade?: (customer: Customer) => Promise<void>;
}

export function CustomerFormModal({
  isOpen,
  editingCustomer,
  customerRentals = [],
  toys = [],
  isSaving,
  isDeletingCascade = false,
  onClose,
  onSubmit,
  onDeleteCustomerCascade,
}: CustomerFormModalProps) {
  const [fullName, setFullName] = useState('');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('');

  const [eventAddress, setEventAddress] = useState('');
  const [sameAsBilling, setSameAsBilling] = useState(false);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmCascadeDelete, setConfirmCascadeDelete] = useState(false);
  const [cascadeDeleteError, setCascadeDeleteError] = useState<string | null>(
    null,
  );
  const [isFetchingCep, setIsFetchingCep] = useState(false);
  const lastLookedUpCepRef = useRef<string>('');

  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);
  const sortedCustomerRentals = useMemo(
    () =>
      [...customerRentals].sort(
        (a, b) =>
          new Date(b.start_date).getTime() - new Date(a.start_date).getTime(),
      ),
    [customerRentals],
  );
  const customerRentalsTotal = useMemo(
    () =>
      sortedCustomerRentals
        .filter((r) => r.status !== 'cancelled')
        .reduce((sum, r) => sum + r.total_price, 0),
    [sortedCustomerRentals],
  );

  useEffect(() => {
    if (!isOpen) return;
    if (editingCustomer) {
      setFullName(editingCustomer.full_name);
      setCpfCnpj(maskCpfCnpj(editingCustomer.cpf || editingCustomer.cpf_cnpj));
      setPhone(maskWhatsAppPhone(editingCustomer.phone));
      setEmail(editingCustomer.email ?? '');
      setCep(editingCustomer.cep ? maskCep(editingCustomer.cep) : '');
      setStreet(editingCustomer.street ?? editingCustomer.address ?? '');
      setNumber(editingCustomer.number ?? '');
      setComplement(editingCustomer.complement ?? '');
      setNeighborhood(editingCustomer.neighborhood ?? '');
      setCity(editingCustomer.city ?? '');
      setStateUf(editingCustomer.state ?? '');
      setEventAddress(editingCustomer.event_address ?? '');
      setSameAsBilling(
        Boolean(
          editingCustomer.address &&
            editingCustomer.address === editingCustomer.event_address,
        ),
      );
      setNotes(editingCustomer.notes ?? '');
      lastLookedUpCepRef.current = (editingCustomer.cep ?? '').replace(/\D/g, '');
    } else {
      setFullName('');
      setCpfCnpj('');
      setPhone('');
      setEmail('');
      setCep('');
      setStreet('');
      setNumber('');
      setComplement('');
      setNeighborhood('');
      setCity('');
      setStateUf('');
      setEventAddress('');
      setSameAsBilling(false);
      setNotes('');
      lastLookedUpCepRef.current = '';
    }
    setErrors({});
    setSubmitError(null);
    setConfirmCascadeDelete(false);
    setCascadeDeleteError(null);
  }, [isOpen, editingCustomer]);

  const handleLookupCep = useCallback(async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8 || lastLookedUpCepRef.current === digits) return;
    lastLookedUpCepRef.current = digits;
    setIsFetchingCep(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (data.erro) return;
      if (data.logradouro) setStreet(data.logradouro);
      if (data.bairro) setNeighborhood(data.bairro);
      if (data.localidade) setCity(data.localidade);
      if (data.uf) setStateUf(data.uf);
    } catch {
      // Não bloqueia preenchimento manual caso o ViaCEP esteja indisponível.
    } finally {
      setIsFetchingCep(false);
    }
  }, []);

  const formattedAddress = useMemo(
    () =>
      formatStructuredCustomerAddress({
        street,
        number,
        complement,
        neighborhood,
        city,
        state: stateUf,
        cep,
      }),
    [street, number, complement, neighborhood, city, stateUf, cep],
  );

  if (!isOpen) return null;

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};

    if (fullName.trim().length < 3) {
      nextErrors.fullName = 'Informe o nome completo ou razão social.';
    }
    if (!isValidCpfCnpjLength(cpfCnpj)) {
      nextErrors.cpfCnpj =
        'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.';
    }
    if (!isValidWhatsAppPhone(phone)) {
      nextErrors.phone =
        'Informe um WhatsApp/telefone válido com DDD (10 ou 11 dígitos).';
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Formato de e-mail inválido.';
    }
    if (!street.trim()) {
      nextErrors.street = 'Informe a rua/logradouro do cliente.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    const finalAddress = formattedAddress || street.trim();
    const finalEventAddress = sameAsBilling
      ? finalAddress
      : eventAddress.trim() || finalAddress;

    try {
      await onSubmit({
        full_name: fullName.trim(),
        cpf: cpfCnpj.trim(),
        cpf_cnpj: cpfCnpj.trim(),
        phone: phone.trim(),
        email: email.trim(),
        cep: cep.trim(),
        street: street.trim(),
        number: number.trim(),
        complement: complement.trim(),
        neighborhood: neighborhood.trim(),
        city: city.trim(),
        state: stateUf.trim().toUpperCase(),
        address: finalAddress,
        event_address: finalEventAddress,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Erro ao salvar cliente.',
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="customer-form-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              {editingCustomer
                ? 'Editar Cadastro do Cliente'
                : 'Cadastrar Novo Cliente'}
            </h2>
            <p className="text-xs text-slate-500">
              Dados fiscais, contato via WhatsApp, endereço estruturado e histórico de contratos.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar formulário de cliente"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6">
          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {submitError}
            </div>
          )}

          <div>
            <label
              htmlFor="cust-full-name"
              className="block text-xs font-semibold text-slate-700"
            >
              Nome Completo / Razão Social *
            </label>
            <input
              id="cust-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ex: Mariana Oliveira Santos ou Buffet Alegria Ltda"
              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm text-slate-900 focus:outline-none ${
                errors.fullName
                  ? 'border-[#ef4444]'
                  : 'border-slate-200 focus:border-[#2563eb]'
              }`}
            />
            {errors.fullName && (
              <p className="mt-1 text-xs text-[#ef4444]">{errors.fullName}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cust-cpf-cnpj"
                className="block text-xs font-semibold text-slate-700"
              >
                CPF / CNPJ *
              </label>
              <input
                id="cust-cpf-cnpj"
                type="text"
                inputMode="numeric"
                value={cpfCnpj}
                onChange={(e) => setCpfCnpj(maskCpfCnpj(e.target.value))}
                placeholder="000.000.000-00"
                className={`mt-1.5 h-10 w-full rounded-lg border px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                  errors.cpfCnpj
                    ? 'border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.cpfCnpj && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.cpfCnpj}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="cust-phone"
                className="block text-xs font-semibold text-slate-700"
              >
                Telefone / WhatsApp *
              </label>
              <input
                id="cust-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(maskWhatsAppPhone(e.target.value))}
                placeholder="(11) 99999-9999"
                className={`mt-1.5 h-10 w-full rounded-lg border px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                  errors.phone
                    ? 'border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.phone && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.phone}</p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="cust-email"
              className="block text-xs font-semibold text-slate-700"
            >
              E-mail
            </label>
            <input
              id="cust-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cliente@email.com"
              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm text-slate-900 focus:outline-none ${
                errors.email
                  ? 'border-[#ef4444]'
                  : 'border-slate-200 focus:border-[#2563eb]'
              }`}
            />
            {errors.email && (
              <p className="mt-1 text-xs text-[#ef4444]">{errors.email}</p>
            )}
          </div>

          {/* Endereço Estruturado (CEP, Rua, Número, Complemento, Bairro, Cidade, UF) */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Endereço Principal *
              </span>
              {isFetchingCep && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563eb]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Consultando CEP...
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cust-cep"
                  className="block text-xs font-semibold text-slate-700"
                >
                  CEP
                </label>
                <input
                  id="cust-cep"
                  type="text"
                  inputMode="numeric"
                  value={cep}
                  onChange={(e) => {
                    const masked = maskCep(e.target.value);
                    setCep(masked);
                    const digits = masked.replace(/\D/g, '');
                    if (digits.length === 8) {
                      void handleLookupCep(masked);
                    } else {
                      lastLookedUpCepRef.current = '';
                    }
                  }}
                  placeholder="00000-000"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="cust-street"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Rua / Logradouro *
                </label>
                <input
                  id="cust-street"
                  type="text"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder="Rua, avenida ou estrada..."
                  className={`mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 focus:outline-none ${
                    errors.street
                      ? 'border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                {errors.street && (
                  <p className="mt-1 text-xs text-[#ef4444]">{errors.street}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cust-number"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Número
                </label>
                <input
                  id="cust-number"
                  type="text"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  placeholder="123"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cust-complement"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Complemento
                </label>
                <input
                  id="cust-complement"
                  type="text"
                  value={complement}
                  onChange={(e) => setComplement(e.target.value)}
                  placeholder="Casa, Sala..."
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label
                  htmlFor="cust-neighborhood"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Bairro
                </label>
                <input
                  id="cust-neighborhood"
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  placeholder="Bairro"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label
                  htmlFor="cust-city"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Cidade
                </label>
                <input
                  id="cust-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Cidade"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cust-state"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Estado (UF)
                </label>
                <input
                  id="cust-state"
                  type="text"
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) =>
                    setStateUf(e.target.value.toUpperCase().slice(0, 2))
                  }
                  placeholder="PR"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm uppercase text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="cust-event-address"
                className="block text-xs font-semibold text-slate-700"
              >
                Endereço Padrão de Evento / Entrega
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={sameAsBilling}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSameAsBilling(checked);
                    if (checked) setEventAddress(formattedAddress);
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563eb]"
                />
                <span>Mesmo endereço principal</span>
              </label>
            </div>
            <input
              id="cust-event-address"
              type="text"
              disabled={sameAsBilling}
              value={sameAsBilling ? formattedAddress : eventAddress}
              onChange={(e) => setEventAddress(e.target.value)}
              placeholder="Salão, chácara, condomínio ou endereço onde será montado"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label
              htmlFor="cust-notes"
              className="block text-xs font-semibold text-slate-700"
            >
              Observações Operacionais
            </label>
            <textarea
              id="cust-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Regras de portaria, horário de montagem, ponto de energia ou observações..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving || isDeletingCascade}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving || isDeletingCascade}
              className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
            >
              {isSaving
                ? 'Salvando...'
                : editingCustomer
                  ? 'Salvar Alterações'
                  : 'Cadastrar Cliente'}
            </button>
          </div>

          {editingCustomer && (
            <div className="space-y-4 border-t border-slate-200 pt-5">
              {/* Lista de Contratos/Reservas vinculados ao cliente */}
              <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 font-display text-xs font-bold text-slate-900">
                    <CalendarDays className="h-4 w-4 text-[#2563eb]" />
                    <span>
                      Contratos / Reservas Vinculados ({sortedCustomerRentals.length})
                    </span>
                  </h3>
                  <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                    Total ativo: {formatBRL(customerRentalsTotal)}
                  </span>
                </div>

                {sortedCustomerRentals.length === 0 ? (
                  <p className="mt-2.5 text-xs text-slate-500">
                    Nenhum contrato ou reserva vinculado a este cliente.
                  </p>
                ) : (
                  <ul className="mt-3 max-h-48 space-y-2 overflow-y-auto pr-1">
                    {sortedCustomerRentals.map((rental) => {
                      const rentalMeta = RENTAL_STATUS_META[rental.status];
                      const payMeta = PAYMENT_STATUS_META[rental.payment_status];
                      const toyNames = rental.toy_ids
                        .map((tid) => toyMap.get(tid)?.name ?? 'Brinquedo')
                        .join(', ');

                      return (
                        <li
                          key={rental.id}
                          className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {rental.contract_number?.trim() ||
                                  `#${rental.id.slice(0, 8)}`}
                              </span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono text-slate-700 tabular-nums">
                                {formatRentalDatesLabel(rental)}
                              </span>
                              <span className={`font-semibold ${rentalMeta.colorClass}`}>
                                · {rentalMeta.label}
                              </span>
                              <span className={`font-medium ${payMeta.colorClass}`}>
                                · {payMeta.label}
                              </span>
                            </div>
                            {toyNames && (
                              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                {toyNames}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-xs font-bold text-slate-900 tabular-nums">
                            {formatBRL(rental.total_price)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Zona de Perigo — Excluir Cliente e Histórico */}
              {onDeleteCustomerCascade && (
                <div className="rounded-xl border border-red-300 bg-red-50/70 p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div>
                        <h3 className="font-display text-xs font-bold text-red-800">
                          Zona de Perigo — Excluir Cliente e Histórico
                        </h3>
                        <p className="mt-0.5 text-xs leading-relaxed text-red-700">
                          A exclusão em cascata remove definitivamente o cadastro do cliente, todos os seus contratos/reservas e os lançamentos vinculados no fluxo financeiro.
                        </p>
                      </div>

                      {cascadeDeleteError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-medium text-[#ef4444]"
                        >
                          {cascadeDeleteError}
                        </div>
                      )}

                      {confirmCascadeDelete ? (
                        <div
                          role="alertdialog"
                          aria-label="Confirmar exclusão em cascata do cliente"
                          className="space-y-3 rounded-lg border border-red-400 bg-white p-3.5"
                        >
                          <p className="text-xs font-semibold leading-relaxed text-red-900">
                            Tem certeza? Isso excluirá permanentemente o cadastro de{' '}
                            {editingCustomer.full_name}, todos os contratos assinados por ele e removerá automaticamente os valores correspondentes do módulo financeiro.
                          </p>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={isDeletingCascade}
                              onClick={() => {
                                setConfirmCascadeDelete(false);
                                setCascadeDeleteError(null);
                              }}
                              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={isDeletingCascade}
                              onClick={async () => {
                                setCascadeDeleteError(null);
                                try {
                                  await onDeleteCustomerCascade(editingCustomer);
                                  onClose();
                                } catch (err) {
                                  setCascadeDeleteError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Erro ao executar exclusão em cascata.',
                                  );
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ef4444] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>
                                {isDeletingCascade
                                  ? 'Excluindo tudo...'
                                  : 'Confirmar Exclusão Permanente'}
                              </span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isSaving || isDeletingCascade}
                          onClick={() => setConfirmCascadeDelete(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-[#ef4444] px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>
                            Excluir Cliente, Contratos e Lançamentos Financeiros
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
