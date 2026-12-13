import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Search,
  User,
  X,
} from 'lucide-react';
import {
  formatBRL,
  PAYMENT_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import {
  calculateRentalPricing,
  checkToyAvailabilityLocal,
  checkToyAvailabilitySupabase,
  combineDateAndTimeToIso,
  extractLocalDateInput,
  extractLocalTimeInput,
  getTodayLocalDateStr,
  getToyStockAvailability,
} from '../../lib/rentalScheduling';
import type {
  Customer,
  PaymentStatus,
  Rental,
  RentalStatus,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';
import { ToyMedia } from '../ui/ToyMedia';

interface RentalBookingModalProps {
  isOpen: boolean;
  editingRental: Rental | null;
  initialDate?: string | null;
  customers: Customer[];
  toys: Toy[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  defaultDepositPercentage?: number | null;
  onClose: () => void;
  onSaveRental: (
    payload: Omit<Rental, 'id' | 'created_at'>,
    editingId?: string,
  ) => Promise<void>;
}

const STEPS = [
  { id: 1, label: '1. Cliente' },
  { id: 2, label: '2. Datas' },
  { id: 3, label: '3. Brinquedos' },
  { id: 4, label: '4. Valor & Status' },
] as const;

export function RentalBookingModal({
  isOpen,
  editingRental,
  initialDate,
  customers,
  toys,
  rentals,
  unavailableDates = [],
  defaultDepositPercentage = 30,
  onClose,
  onSaveRental,
}: RentalBookingModalProps) {
  const [step, setStep] = useState<number>(1);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [startDate, setStartDate] = useState(() => getTodayLocalDateStr());
  const [startTime, setStartTime] = useState('13:00');
  const [endDate, setEndDate] = useState(() => getTodayLocalDateStr());
  const [endTime, setEndTime] = useState('19:00');
  const [selectedToyIds, setSelectedToyIds] = useState<string[]>([]);
  const [itemsQuantities, setItemsQuantities] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<RentalStatus>('pending');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('unpaid');
  const [customPriceEnabled, setCustomPriceEnabled] = useState(false);
  const [customPrice, setCustomPrice] = useState('');
  const [isCheckingRemote, setIsCheckingRemote] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    if (editingRental) {
      setCustomerId(editingRental.customer_id);
      setStartDate(extractLocalDateInput(editingRental.start_date));
      setStartTime(extractLocalTimeInput(editingRental.start_date));
      setEndDate(extractLocalDateInput(editingRental.end_date));
      setEndTime(extractLocalTimeInput(editingRental.end_date));
      setSelectedToyIds(editingRental.toy_ids);
      setItemsQuantities(editingRental.items_quantities ?? {});
      setStatus(editingRental.status);
      setPaymentStatus(editingRental.payment_status);
      setCustomPriceEnabled(true);
      setCustomPrice(String(editingRental.total_price));
      setStep(1);
    } else {
      const defaultDate = initialDate || getTodayLocalDateStr();
      setCustomerId(customers[0]?.id ?? '');
      setStartDate(defaultDate);
      setStartTime('13:00');
      setEndDate(defaultDate);
      setEndTime('19:00');
      setSelectedToyIds([]);
      setItemsQuantities({});
      setStatus('pending');
      setPaymentStatus('unpaid');
      setCustomPriceEnabled(false);
      setCustomPrice('');
      setStep(1);
    }

    setCustomerSearch('');
    setSubmitError(null);
  }, [isOpen, editingRental, initialDate, customers]);

  const startIso = useMemo(
    () => combineDateAndTimeToIso(startDate, startTime),
    [startDate, startTime],
  );
  const endIso = useMemo(
    () => combineDateAndTimeToIso(endDate, endTime),
    [endDate, endTime],
  );

  const isDateRangeValid = useMemo(() => {
    const s = new Date(startIso).getTime();
    const e = new Date(endIso).getTime();
    return !Number.isNaN(s) && !Number.isNaN(e) && e > s;
  }, [startIso, endIso]);

  const normalizedSelectedQuantities = useMemo(() => {
    const result: Record<string, number> = {};
    for (const toyId of selectedToyIds) {
      const raw = Number(itemsQuantities[toyId] ?? 1);
      result[toyId] = Number.isFinite(raw) && raw >= 1 ? Math.round(raw) : 1;
    }
    return result;
  }, [selectedToyIds, itemsQuantities]);

  const stockAvailabilityMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getToyStockAvailability>>();
    if (!isDateRangeValid) return map;
    for (const toy of toys) {
      map.set(
        toy.id,
        getToyStockAvailability({
          toy,
          startIso,
          endIso,
          rentals,
          unavailableDates,
          excludeRentalId: editingRental?.id ?? null,
        }),
      );
    }
    return map;
  }, [
    toys,
    rentals,
    unavailableDates,
    startIso,
    endIso,
    isDateRangeValid,
    editingRental,
  ]);

  const toyAvailabilityMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof checkToyAvailabilityLocal>[number] | null>();
    if (!isDateRangeValid) {
      toys.forEach((t) => map.set(t.id, null));
      return map;
    }

    const allConflicts = checkToyAvailabilityLocal({
      toyIds: toys.map((t) => t.id),
      requestedQuantities: normalizedSelectedQuantities,
      startIso,
      endIso,
      toys,
      rentals,
      unavailableDates,
      customers,
      excludeRentalId: editingRental?.id ?? null,
    });

    const conflictByToy = new Map(allConflicts.map((c) => [c.toyId, c]));
    toys.forEach((t) => {
      map.set(t.id, conflictByToy.get(t.id) ?? null);
    });
    return map;
  }, [
    toys,
    rentals,
    unavailableDates,
    customers,
    startIso,
    endIso,
    isDateRangeValid,
    editingRental,
    normalizedSelectedQuantities,
  ]);

  const selectedConflicts = useMemo(() => {
    return selectedToyIds
      .map((id) => toyAvailabilityMap.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));
  }, [selectedToyIds, toyAvailabilityMap]);

  const selectedToys = useMemo(() => {
    const idSet = new Set(selectedToyIds);
    return toys.filter((t) => idSet.has(t.id));
  }, [toys, selectedToyIds]);

  const pricingSummary = useMemo(
    () =>
      calculateRentalPricing(
        selectedToys,
        startDate,
        endDate,
        normalizedSelectedQuantities,
      ),
    [selectedToys, startDate, endDate, normalizedSelectedQuantities],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.full_name.toLowerCase().includes(q) ||
        c.cpf_cnpj.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q),
    );
  }, [customers, customerSearch]);

  if (!isOpen) return null;

  const selectedCustomer = customers.find((c) => c.id === customerId) ?? null;

  const toggleToy = (toyId: string) => {
    const conflict = toyAvailabilityMap.get(toyId);
    const alreadySelected = selectedToyIds.includes(toyId);
    if (!alreadySelected && conflict) {
      return;
    }
    setSelectedToyIds((prev) =>
      alreadySelected ? prev.filter((id) => id !== toyId) : [...prev, toyId],
    );
    if (!alreadySelected) {
      setItemsQuantities((prev) => ({
        ...prev,
        [toyId]: Math.max(1, prev[toyId] ?? 1),
      }));
    }
  };

  const updateToyQuantity = (toyId: string, nextQty: number) => {
    const maxAvail = stockAvailabilityMap.get(toyId)?.availableQuantity ?? 1;
    const clamped = Math.max(1, Math.min(Math.max(1, maxAvail), Math.round(nextQty)));
    setItemsQuantities((prev) => ({ ...prev, [toyId]: clamped }));
  };

  const handleRemoveConflictingToys = () => {
    const conflictIds = new Set(selectedConflicts.map((c) => c.toyId));
    setSelectedToyIds((prev) => prev.filter((id) => !conflictIds.has(id)));
  };

  const canAdvanceFromStep = (currentStep: number): boolean => {
    if (currentStep === 1) return Boolean(customerId);
    if (currentStep === 2) return isDateRangeValid;
    if (currentStep === 3) {
      return selectedToyIds.length > 0 && selectedConflicts.length === 0;
    }
    return true;
  };

  const finalPrice = customPriceEnabled
    ? Math.max(0, Number(customPrice) || 0)
    : pricingSummary.totalPrice;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!customerId) {
      setSubmitError('Selecione um cliente antes de concluir a reserva.');
      setStep(1);
      return;
    }
    if (!isDateRangeValid) {
      setSubmitError('A data/hora de término deve ser posterior ao início.');
      setStep(2);
      return;
    }
    if (selectedToyIds.length === 0) {
      setSubmitError('Selecione pelo menos um brinquedo disponível.');
      setStep(3);
      return;
    }

    setIsCheckingRemote(true);
    try {
      const conflicts = await checkToyAvailabilitySupabase({
        toyIds: selectedToyIds,
        requestedQuantities: normalizedSelectedQuantities,
        startIso,
        endIso,
        toys,
        rentals,
        unavailableDates,
        customers,
        excludeRentalId: editingRental?.id ?? null,
      });

      if (conflicts.length > 0) {
        setSubmitError(conflicts.map((c) => c.message).join(' '));
        setStep(3);
        return;
      }

      const depositBreakdown = resolveRentalDepositBreakdown(
        {
          total_price: finalPrice,
          deposit_percentage:
            editingRental?.deposit_percentage ?? defaultDepositPercentage ?? 30,
        },
        defaultDepositPercentage ?? 30,
      );

      const derivedPartnerId =
        editingRental?.partner_id ??
        selectedToys.find((t) => Boolean(t.owner_partner_id))?.owner_partner_id ??
        null;

      setIsSaving(true);
      await onSaveRental(
        {
          customer_id: customerId,
          toy_ids: selectedToyIds,
          items_quantities: normalizedSelectedQuantities,
          start_date: startIso,
          end_date: endIso,
          total_price: finalPrice,
          deposit_percentage: depositBreakdown.depositPercentage,
          deposit_amount: depositBreakdown.depositAmount,
          down_payment: depositBreakdown.depositAmount,
          extra_hours: editingRental?.extra_hours ?? 0,
          extra_hour_rate: editingRental?.extra_hour_rate ?? 0,
          discount_amount: editingRental?.discount_amount ?? 0,
          status,
          payment_status: paymentStatus,
          signature_url: editingRental?.signature_url ?? null,
          partner_id: derivedPartnerId,
          seller_id: editingRental?.seller_id ?? null,
          driver_id: editingRental?.driver_id ?? null,
          sale_origin: editingRental?.sale_origin ?? 'matrix',
        },
        editingRental?.id,
      );
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Não foi possível salvar a reserva.',
      );
    } finally {
      setIsCheckingRemote(false);
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rental-booking-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="rental-booking-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              {editingRental ? 'Editar Reserva' : 'Nova Reserva de Brinquedos'}
            </h2>
            <p className="text-xs text-slate-500">
              Agendamento com checagem de conflitos e cálculo automático de diárias.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de reserva"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper Header */}
        <div className="grid grid-cols-4 border-b border-slate-200 bg-[#f8fafc] px-4 py-2.5 sm:px-6">
          {STEPS.map((s) => {
            const isActive = step === s.id;
            const isCompleted = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#2563eb] text-white'
                    : isCompleted
                      ? 'text-[#2563eb] hover:bg-white'
                      : 'text-slate-500 hover:bg-white'
                }`}
              >
                {isCompleted && <Check className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-4 text-xs font-medium text-[#ef4444]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Passo 1: Seleção de Cliente */}
            {step === 1 && (
              <div className="space-y-4">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Buscar cliente por nome, CPF/CNPJ ou WhatsApp..."
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                  {filteredCustomers.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Nenhum cliente encontrado para "{customerSearch}".
                    </div>
                  ) : (
                    filteredCustomers.map((cust) => {
                      const isSelected = customerId === cust.id;
                      return (
                        <button
                          key={cust.id}
                          type="button"
                          onClick={() => setCustomerId(cust.id)}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                            isSelected ? 'bg-[#2563eb]/5' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                                isSelected
                                  ? 'bg-[#2563eb] text-white'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              <User className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900">
                                {cust.full_name}
                              </p>
                              <p className="truncate font-mono text-xs text-slate-500 tabular-nums">
                                {cust.cpf_cnpj} · {cust.phone}
                              </p>
                            </div>
                          </div>

                          {isSelected && (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2563eb]" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>

                {selectedCustomer && (
                  <div className="rounded-lg bg-[#f8fafc] p-3.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">
                      Local do evento:{' '}
                    </span>
                    {selectedCustomer.event_address ??
                      selectedCustomer.address ??
                      'A definir'}
                  </div>
                )}
              </div>
            )}

            {/* Passo 2: Seleção de Datas e Horários */}
            {step === 2 && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                      <span>Início da Locação (Entrega)</span>
                    </h3>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500">
                          Data Inicial
                        </label>
                        <input
                          type="date"
                          required
                          value={startDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStartDate(val);
                            if (val > endDate) setEndDate(val);
                          }}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500">
                          Horário
                        </label>
                        <input
                          type="time"
                          required
                          value={startTime}
                          onChange={(e) => setStartTime(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-4">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Calendar className="h-3.5 w-3.5 text-[#f59e0b]" />
                      <span>Término da Locação (Retirada)</span>
                    </h3>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500">
                          Data Final
                        </label>
                        <input
                          type="date"
                          required
                          min={startDate}
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-500">
                          Horário
                        </label>
                        <input
                          type="time"
                          required
                          value={endTime}
                          onChange={(e) => setEndTime(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {!isDateRangeValid ? (
                  <div className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-4 text-xs font-medium text-[#ef4444]">
                    A data e horário de término devem ser posteriores ao início da locação.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                    <div>
                      <span className="block text-xs text-slate-500">
                        Total de Diárias
                      </span>
                      <span className="mt-1 block font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {pricingSummary.totalDays} dia(s)
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-slate-500">
                        Dias Úteis (Seg–Qui)
                      </span>
                      <span className="mt-1 block font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {pricingSummary.weekdayCount}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-slate-500">
                        Fim de Semana (Sex–Dom)
                      </span>
                      <span className="mt-1 block font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                        {pricingSummary.weekendCount}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Passo 3: Seleção de Brinquedos com Bloqueio Automático de Conflitos */}
            {step === 3 && (
              <div className="space-y-4">
                {selectedConflicts.length > 0 && (
                  <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/5 p-4 text-xs text-[#ef4444] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-semibold">
                          Conflito de agenda detectado para este período
                        </p>
                        <p className="mt-0.5">
                          {selectedConflicts.map((c) => c.message).join(' ')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveConflictingToys}
                      className="shrink-0 rounded-lg bg-[#ef4444] px-3 py-1.5 font-semibold text-white hover:bg-red-600 whitespace-nowrap"
                    >
                      Remover conflitantes
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {toys.map((toy) => {
                    const conflict = toyAvailabilityMap.get(toy.id);
                    const stockInfo = stockAvailabilityMap.get(toy.id);
                    const availableQty = stockInfo?.availableQuantity ?? Math.max(1, toy.stock_quantity ?? 1);
                    const isSelected = selectedToyIds.includes(toy.id);
                    const currentQty = normalizedSelectedQuantities[toy.id] ?? 1;
                    const isBlocked = Boolean(conflict) && !isSelected;

                    return (
                      <div
                        key={toy.id}
                        className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition-colors ${
                          conflict && isSelected
                            ? 'border-[#ef4444] bg-[#ef4444]/5'
                            : isSelected
                              ? 'border-[#2563eb] bg-[#2563eb]/5'
                              : conflict
                                ? 'border-slate-200 bg-slate-50 opacity-75'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={isBlocked}
                          onClick={() => toggleToy(toy.id)}
                          className={`flex w-full items-start gap-3 text-left ${
                            isBlocked ? 'cursor-not-allowed' : ''
                          }`}
                        >
                          <ToyMedia
                            src={toy.photos[0]}
                            alt={toy.name}
                            category={toy.category}
                            className="h-14 w-16 shrink-0 rounded-lg border border-slate-200"
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="truncate text-sm font-semibold text-slate-900">
                                {toy.name}
                              </p>
                              {isSelected && !conflict && (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2563eb]" />
                              )}
                            </div>

                            <p className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">
                              Útil: {formatBRL(toy.price_weekday)} · FDS:{' '}
                              {formatBRL(toy.price_weekend)}
                            </p>

                            {conflict ? (
                              <p className="mt-1 text-[11px] font-medium text-[#ef4444]">
                                {conflict.reason === 'conflict'
                                  ? `Bloqueado · Reservado em ${conflict.periodLabel}`
                                  : conflict.reason === 'manual_block'
                                    ? conflict.manualBlockReason
                                      ? `Bloqueio manual · ${conflict.manualBlockReason}`
                                      : `Bloqueado manualmente (${conflict.periodLabel})`
                                    : conflict.reason === 'maintenance'
                                      ? 'Indisponível · Em manutenção'
                                      : 'Indisponível · Inativo'}
                              </p>
                            ) : (
                              <p className="mt-1 text-[11px] font-medium text-emerald-700 tabular-nums">
                                {availableQty > 1
                                  ? `Disponível: ${availableQty} unidades`
                                  : 'Disponível no período'}
                              </p>
                            )}
                          </div>
                        </button>

                        {isSelected && availableQty > 1 && (
                          <div className="flex items-center justify-between border-t border-slate-200/80 pt-2">
                            <span className="text-[11px] font-semibold text-slate-600">
                              Quantidade:
                            </span>
                            <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white">
                              <button
                                type="button"
                                onClick={() => updateToyQuantity(toy.id, currentQty - 1)}
                                disabled={currentQty <= 1}
                                aria-label="Diminuir quantidade"
                                className="flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="w-7 text-center font-mono text-xs font-bold text-slate-900 tabular-nums">
                                {currentQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateToyQuantity(toy.id, currentQty + 1)}
                                disabled={currentQty >= availableQty}
                                aria-label="Aumentar quantidade"
                                className="flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Passo 4: Cálculo Automático de Valor e Status */}
            {step === 4 && (
              <div className="space-y-5">
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="border-b border-slate-200 bg-[#f8fafc] px-4 py-3">
                    <h3 className="font-display text-xs font-semibold text-slate-800">
                      Memória de Cálculo ({pricingSummary.weekdayCount} dia(s) útil(eis) ·{' '}
                      {pricingSummary.weekendCount} dia(s) de fim de semana)
                    </h3>
                  </div>

                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="px-4 py-2.5">Brinquedo</th>
                        <th className="px-3 py-2.5 text-right">Seg–Qui</th>
                        <th className="px-3 py-2.5 text-right">Sex–Dom</th>
                        <th className="px-4 py-2.5 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pricingSummary.perToy.map((item) => (
                        <tr key={item.toyId}>
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            {item.quantity > 1 ? `${item.quantity}x ` : ''}
                            {item.toyName}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                            {item.weekdayCount} × {formatBRL(item.weekdayRate)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                            {item.weekendCount} × {formatBRL(item.weekendRate)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatBRL(item.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-[#f8fafc] px-4 py-3">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={customPriceEnabled}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCustomPriceEnabled(checked);
                          if (checked && !customPrice) {
                            setCustomPrice(String(pricingSummary.totalPrice));
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                      />
                      <span>Ajustar valor negociado manualmente</span>
                    </label>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">Total Final:</span>
                      {customPriceEnabled ? (
                        <input
                          type="number"
                          min="0"
                          step="10"
                          value={customPrice}
                          onChange={(e) => setCustomPrice(e.target.value)}
                          className="h-9 w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-right font-mono text-sm font-bold text-[#2563eb] tabular-nums focus:border-[#2563eb] focus:outline-none"
                        />
                      ) : (
                        <span className="font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                          {formatBRL(pricingSummary.totalPrice)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="rental-status-select"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Status da Reserva
                    </label>
                    <select
                      id="rental-status-select"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as RentalStatus)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    >
                      <option value="pendente_analise">Em análise</option>
                      <option value="approved_awaiting_payment">
                        Aprovado · Aguardando Sinal
                      </option>
                      <option value="pending">Contrato liberado</option>
                      <option value="confirmed">Confirmado</option>
                      <option value="in_progress">Em andamento</option>
                      <option value="completed">Concluído</option>
                      <option value="cancelled">Cancelado</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="rental-payment-select"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Situação do Pagamento
                    </label>
                    <select
                      id="rental-payment-select"
                      value={paymentStatus}
                      onChange={(e) =>
                        setPaymentStatus(e.target.value as PaymentStatus)
                      }
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    >
                      {Object.entries(PAYMENT_STATUS_META).map(([key, meta]) => (
                        <option key={key} value={key}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer Controls */}
          <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4">
            <div className="text-xs text-slate-500 tabular-nums">
              {selectedToyIds.length > 0 && (
                <span>
                  {selectedToyIds.length} brinquedo(s) ·{' '}
                  <strong className="font-mono text-slate-900">
                    {formatBRL(finalPrice)}
                  </strong>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Voltar</span>
                </button>
              )}

              {step < 4 ? (
                <button
                  type="button"
                  disabled={!canAdvanceFromStep(step)}
                  onClick={() => setStep((s) => Math.min(4, s + 1))}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>Avançar</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={
                    isSaving ||
                    isCheckingRemote ||
                    selectedConflicts.length > 0 ||
                    selectedToyIds.length === 0
                  }
                  className="rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isCheckingRemote
                    ? 'Validando agenda...'
                    : isSaving
                      ? 'Salvando...'
                      : editingRental
                        ? 'Salvar Alterações'
                        : 'Confirmar Reserva'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
