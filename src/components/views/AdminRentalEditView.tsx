import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSignature,
  FileText,
  Lock,
  Percent,
  Receipt,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatShortDate,
  formatTimeRange,
  normalizeDepositPercentage,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import {
  addHoursToDateAndTime,
  calculateContractAdjustedTotal,
  calculateMultiDateRentalPricing,
  calculateRentalPricing,
  checkToyAvailabilitySupabase,
  combineDateAndTimeToIso,
  extractLocalDateInput,
  extractLocalTimeInput,
  getTodayLocalDateStr,
  resolveDefaultDurationHours,
} from '../../lib/rentalScheduling';
import type {
  Customer,
  PaymentStatus,
  Rental,
  RentalStatus,
  Settings,
  TeamPartner,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';
import { PartnerPayoutModal } from '../finance/PartnerPayoutModal';
import { ToyMedia } from '../ui/ToyMedia';

interface AdminRentalEditViewProps {
  rentalId: string;
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  unavailableDates?: ToyUnavailableDate[];
  settings?: Settings;
  partners?: TeamPartner[];
  onUpdateRental: (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => Promise<void>;
  onAcceptRequest?: (rentalId: string) => Promise<void>;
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
  onBackToRentals: () => void;
  onOpenContracts: () => void;
}

function isSafeHttpOrHttpsUrl(rawUrl?: string | null): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function AdminRentalEditView({
  rentalId,
  rentals,
  customers,
  toys,
  unavailableDates = [],
  settings,
  partners = [],
  onUpdateRental,
  onAcceptRequest,
  onApproveDepositReceipt,
  onMarkPartnerPayoutPaid,
  onDeleteRental,
  onBackToRentals,
  onOpenContracts,
}: AdminRentalEditViewProps) {
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [isAcceptingRequest, setIsAcceptingRequest] = useState(false);
  const rental = useMemo(
    () => rentals.find((r) => r.id === rentalId) ?? null,
    [rentals, rentalId],
  );
  const customer = useMemo(
    () =>
      rental
        ? customers.find((c) => c.id === rental.customer_id) ?? null
        : null,
    [rental, customers],
  );
  const rentalToys = useMemo(() => {
    if (!rental) return [];
    const toyMap = new Map(toys.map((t) => [t.id, t]));
    return rental.toy_ids
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [rental, toys]);

  const defaultDurationHours = useMemo(
    () => resolveDefaultDurationHours(rentalToys),
    [rentalToys],
  );

  const [startDate, setStartDate] = useState(() => getTodayLocalDateStr());
  const [startTime, setStartTime] = useState('14:00');
  const [endDate, setEndDate] = useState(() => getTodayLocalDateStr());
  const [endTime, setEndTime] = useState('18:00');
  const [manualEndOverride, setManualEndOverride] = useState(false);

  const [extraHoursInput, setExtraHoursInput] = useState('');
  const [extraHourRateInput, setExtraHourRateInput] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [depositPctInput, setDepositPctInput] = useState('30');

  const [status, setStatus] = useState<RentalStatus>('pending');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('unpaid');

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isValidatingReceipt, setIsValidatingReceipt] = useState(false);
  const [receiptFeedback, setReceiptFeedback] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!rental) return;
    const sDate = extractLocalDateInput(rental.start_date);
    const sTime = extractLocalTimeInput(rental.start_date);
    const eDate = extractLocalDateInput(rental.end_date);
    const eTime = extractLocalTimeInput(rental.end_date);
    const autoEnd = addHoursToDateAndTime(sDate, sTime, defaultDurationHours);

    setStartDate(sDate);
    setStartTime(sTime);
    setEndDate(eDate);
    setEndTime(eTime);
    setManualEndOverride(
      eDate !== autoEnd.endDate || eTime !== autoEnd.endTime,
    );

    const eh = Number(rental.extra_hours ?? 0);
    const ehr = Number(rental.extra_hour_rate ?? 0);
    const disc = Number(rental.discount_amount ?? 0);
    const depBreakdown = resolveRentalDepositBreakdown(
      rental,
      settings?.default_deposit_percentage,
    );
    setExtraHoursInput(eh > 0 ? String(eh) : '');
    setExtraHourRateInput(ehr > 0 ? String(ehr) : '');
    setDiscountInput(disc > 0 ? String(disc) : '');
    setDepositPctInput(String(depBreakdown.depositPercentage));

    setStatus(rental.status);
    setPaymentStatus(rental.payment_status);
    setSaveError(null);
    setSavedSuccess(false);
    setReceiptFeedback(null);
    setConfirmDelete(false);
    setDeleteError(null);
  }, [rental?.id, defaultDurationHours, settings?.default_deposit_percentage]);

  const handleStartDateChange = (nextDate: string) => {
    setStartDate(nextDate);
    setSavedSuccess(false);
    if (!manualEndOverride) {
      const computed = addHoursToDateAndTime(
        nextDate,
        startTime,
        defaultDurationHours,
      );
      setEndDate(computed.endDate);
      setEndTime(computed.endTime);
    } else if (nextDate > endDate) {
      setEndDate(nextDate);
    }
  };

  const handleStartTimeChange = (nextTime: string) => {
    setStartTime(nextTime);
    setSavedSuccess(false);
    if (!manualEndOverride) {
      const computed = addHoursToDateAndTime(
        startDate,
        nextTime,
        defaultDurationHours,
      );
      setEndDate(computed.endDate);
      setEndTime(computed.endTime);
    }
  };

  const handleResetEndTimeToDefault = () => {
    const computed = addHoursToDateAndTime(
      startDate,
      startTime,
      defaultDurationHours,
    );
    setEndDate(computed.endDate);
    setEndTime(computed.endTime);
    setManualEndOverride(false);
    setSavedSuccess(false);
  };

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

  const hasMultiEventDates =
    Array.isArray(rental?.event_dates) && rental.event_dates.length > 1;

  const basePricing = useMemo(() => {
    if (hasMultiEventDates && rental?.event_dates) {
      return calculateMultiDateRentalPricing(
        rentalToys,
        rental.event_dates,
        rental.items_quantities,
      );
    }
    return calculateRentalPricing(
      rentalToys,
      startDate,
      endDate,
      rental?.items_quantities,
    );
  }, [
    hasMultiEventDates,
    rental?.event_dates,
    rental?.items_quantities,
    rentalToys,
    startDate,
    endDate,
  ]);

  const adjustedBreakdown = useMemo(
    () =>
      calculateContractAdjustedTotal({
        baseTotal: basePricing.totalPrice,
        extraHours: Number(extraHoursInput) || 0,
        extraHourRate: Number(extraHourRateInput) || 0,
        discountAmount: Number(discountInput) || 0,
      }),
    [basePricing.totalPrice, extraHoursInput, extraHourRateInput, discountInput],
  );

  const depositPercentageValue = normalizeDepositPercentage(
    Number(depositPctInput),
    normalizeDepositPercentage(settings?.default_deposit_percentage, 30),
  );
  const depositAmountValue = Number(
    ((adjustedBreakdown.finalTotal * depositPercentageValue) / 100).toFixed(2),
  );
  const remainingAmountValue = Number(
    Math.max(0, adjustedBreakdown.finalTotal - depositAmountValue).toFixed(2),
  );

  if (!rental) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBackToRentals}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Voltar para Agenda de Reservas</span>
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="font-display text-lg font-bold text-slate-900">
            Contrato não encontrado
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            A reserva solicitada não foi localizada ou foi removida.
          </p>
        </div>
      </div>
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSavedSuccess(false);

    if (!isDateRangeValid) {
      setSaveError(
        'O horário de término deve ser posterior ao horário de início do evento.',
      );
      return;
    }

    const extraHoursVal = Math.max(0, Number(extraHoursInput) || 0);
    const extraHourRateVal = Math.max(0, Number(extraHourRateInput) || 0);
    const discountVal = Math.max(0, Number(discountInput) || 0);

    if (extraHoursVal > 0 && extraHourRateVal <= 0) {
      setSaveError(
        'Informe o Valor por Hora Extra (R$) para calcular o acréscimo das horas extras.',
      );
      return;
    }

    setIsSaving(true);
    try {
      if (status !== 'cancelled' && status !== 'completed') {
        const conflicts = await checkToyAvailabilitySupabase({
          toyIds: rental.toy_ids,
          requestedQuantities: rental.items_quantities ?? undefined,
          startIso,
          endIso,
          eventDates: rental.event_dates ?? undefined,
          toys,
          rentals,
          unavailableDates,
          customers,
          excludeRentalId: rental.id,
        });
        if (conflicts.length > 0) {
          setSaveError(conflicts.map((c) => c.message).join(' '));
          return;
        }
      }

      await onUpdateRental(rental.id, {
        customer_id: rental.customer_id,
        toy_ids: rental.toy_ids,
        items_quantities: rental.items_quantities ?? null,
        start_date: startIso,
        end_date: endIso,
        event_dates: rental.event_dates ?? null,
        event_address: rental.event_address ?? null,
        delivery_notes: rental.delivery_notes ?? null,
        contract_number: rental.contract_number ?? null,
        total_price: adjustedBreakdown.finalTotal,
        extra_hours: extraHoursVal,
        extra_hour_rate: extraHourRateVal,
        discount_amount: discountVal,
        down_payment: depositAmountValue,
        deposit_percentage: depositPercentageValue,
        deposit_amount: depositAmountValue,
        status,
        payment_status: paymentStatus,
        signature_url: rental.signature_url ?? null,
        signed_at: rental.signed_at ?? null,
        contract_signed_at: rental.contract_signed_at ?? null,
        payment_receipt_url: rental.payment_receipt_url ?? null,
        payment_informed_at: rental.payment_informed_at ?? null,
        partner_id: rental.partner_id ?? null,
        seller_id: rental.seller_id ?? null,
        driver_id: rental.driver_id ?? null,
        sale_origin: rental.sale_origin ?? 'matrix',
      });

      setSavedSuccess(true);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar os ajustes do contrato.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleValidateReceipt = async () => {
    if (!onApproveDepositReceipt) return;
    setIsValidatingReceipt(true);
    setSaveError(null);
    setReceiptFeedback(null);
    try {
      await onApproveDepositReceipt(rental.id, 'deposit_paid');
      setPaymentStatus('deposit_paid');
      if (status === 'pending' || status === 'pendente_analise') {
        setStatus('confirmed');
      }
      setReceiptFeedback('Comprovante validado e sinal pago confirmado!');
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar o comprovante.',
      );
    } finally {
      setIsValidatingReceipt(false);
    }
  };

  const handleConfirmDeleteRental = async () => {
    if (!onDeleteRental || !rental) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteRental(rental.id);
      onOpenContracts();
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir este contrato.',
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Restrito */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBackToRentals}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar para Reservas</span>
            </button>
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
              <Lock className="h-3 w-3" />
              <span>Edição Restrita ao Painel Administrativo</span>
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Ajuste de Contrato #{rental.id.slice(0, 8)}
          </h1>
          <p className="text-sm text-slate-600">
            Horário automático pela duração padrão dos brinquedos ({defaultDurationHours}h), horas extras e desconto comercial.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenContracts}
          className="inline-flex h-10 items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:self-auto"
        >
          <FileSignature className="h-4 w-4 text-[#2563eb]" />
          <span>Central de Contratos & PDF</span>
        </button>
      </div>

      {saveError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-4 text-xs font-medium text-[#ef4444]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {savedSuccess && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Contrato atualizado com sucesso! Novo total de{' '}
              <strong className="font-mono tabular-nums">
                {formatBRL(adjustedBreakdown.finalTotal)}
              </strong>{' '}
              já sincronizado com o PDF e Portal do Cliente.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenContracts}
            className="font-semibold text-emerald-900 underline hover:no-underline"
          >
            Gerar PDF atualizado
          </button>
        </div>
      )}

      <form onSubmit={handleSave} className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Coluna Esquerda / Principal: Horários, Horas Extras e Desconto */}
        <div className="space-y-6 xl:col-span-2">
          {/* 1. Horário do Evento / Início e Término Automático */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                  <CalendarClock className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Horário do Evento e Duração Padrão
                  </h2>
                  <p className="text-xs text-slate-500">
                    Ao definir o início, o término é calculado automaticamente (+{defaultDurationHours}h). Ajustes manuais não alteram a diária base.
                  </p>
                </div>
              </div>

              {manualEndOverride && (
                <button
                  type="button"
                  onClick={handleResetEndTimeToDefault}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-[#2563eb]" />
                  <span>Aplicar +{defaultDurationHours}h padrão</span>
                </button>
              )}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                <span className="block text-xs font-semibold text-slate-800">
                  Início do Evento
                </span>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="edit-start-date"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Data Inicial
                    </label>
                    <input
                      id="edit-start-date"
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => handleStartDateChange(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-start-time"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Horário do Evento / Início
                    </label>
                    <input
                      id="edit-start-time"
                      type="time"
                      required
                      value={startTime}
                      onChange={(e) => handleStartTimeChange(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="block text-xs font-semibold text-slate-800">
                    Término do Evento
                  </span>
                  <span className="font-mono text-[11px] font-medium text-slate-500">
                    {manualEndOverride
                      ? 'Ajuste manual'
                      : `Automático (+${defaultDurationHours}h)`}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="edit-end-date"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Data Final
                    </label>
                    <input
                      id="edit-end-date"
                      type="date"
                      required
                      min={startDate}
                      value={endDate}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        setManualEndOverride(true);
                        setSavedSuccess(false);
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-end-time"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Horário de Término
                    </label>
                    <input
                      id="edit-end-time"
                      type="time"
                      required
                      value={endTime}
                      onChange={(e) => {
                        setEndTime(e.target.value);
                        setManualEndOverride(true);
                        setSavedSuccess(false);
                      }}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {!isDateRangeValid && (
              <p className="mt-3 text-xs font-medium text-[#ef4444]">
                O horário de término precisa ser posterior ao início do evento.
              </p>
            )}
          </section>

          {/* 2. Acréscimo de Horas Extras e Desconto (Exclusivo Admin) */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <Clock className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Horas Extras Adicionais e Desconto Comercial
                </h2>
                <p className="text-xs text-slate-500">
                  Valores somados ou abatidos somente após preenchimento manual pela administração.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="extra-hours-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Horas Extras Adicionais
                </label>
                <input
                  id="extra-hours-input"
                  type="number"
                  min="0"
                  step="0.5"
                  placeholder="0"
                  value={extraHoursInput}
                  onChange={(e) => {
                    setExtraHoursInput(e.target.value);
                    setSavedSuccess(false);
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Quantidade de horas excedentes
                </p>
              </div>

              <div>
                <label
                  htmlFor="extra-hour-rate-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Valor por Hora Extra (R$)
                </label>
                <input
                  id="extra-hour-rate-input"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0,00"
                  value={extraHourRateInput}
                  onChange={(e) => {
                    setExtraHourRateInput(e.target.value);
                    setSavedSuccess(false);
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Somado apenas quando preenchido
                </p>
              </div>

              <div>
                <label
                  htmlFor="discount-amount-input"
                  className="flex items-center gap-1 text-xs font-semibold text-slate-700"
                >
                  <Percent className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Desconto do Contrato (R$)</span>
                </label>
                <input
                  id="discount-amount-input"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0,00"
                  value={discountInput}
                  onChange={(e) => {
                    setDiscountInput(e.target.value);
                    setSavedSuccess(false);
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Abatido do valor total final
                </p>
              </div>
            </div>

            {/* Brinquedos da Locação e Preço Base */}
            <div className="mt-6 overflow-hidden rounded-xl border border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-200 bg-[#f8fafc] px-4 py-2.5">
                <span className="text-xs font-semibold text-slate-800">
                  Brinquedos Inclusos no Contrato ({rentalToys.length})
                </span>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {basePricing.weekdayCount} dia(s) útil · {basePricing.weekendCount} FDS
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {rentalToys.map((toy) => {
                  const rowBreakdown = basePricing.perToy.find(
                    (b) => b.toyId === toy.id,
                  );
                  return (
                    <div
                      key={toy.id}
                      className="px-4 py-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <ToyMedia
                            src={toy.photos[0]}
                            alt={toy.name}
                            category={toy.category}
                            className="h-10 w-12 shrink-0 rounded-md border border-slate-200"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {rowBreakdown && rowBreakdown.quantity > 1
                                ? `${rowBreakdown.quantity}x `
                                : ''}
                              {toy.name}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {toy.category}
                              {toy.subcategory ? ` · ${toy.subcategory}` : ''} · Duração padrão: {toy.default_duration_hours ?? 4}h
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-xs font-semibold text-slate-800 tabular-nums">
                          {formatBRL(rowBreakdown?.subtotal ?? 0)}
                        </span>
                      </div>

                      {(toy.included_items?.length ?? 0) > 0 && (
                        <div className="pl-[60px] flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-slate-500">
                            Kit do galpão:
                          </span>
                          {toy.included_items!.map((item, idx) => (
                            <span
                              key={`${toy.id}-kit-${idx}`}
                              className="rounded border border-slate-200 bg-[#f8fafc] px-2 py-0.5 text-[11px] text-slate-700"
                            >
                              <strong className="font-mono text-[#2563eb] tabular-nums">
                                {item.quantity}x
                              </strong>{' '}
                              {item.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 3. Sinal de Entrada (%) e Conferência do Comprovante */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                <Receipt className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Sinal de Entrada (%) e Conferência do Comprovante
                </h2>
                <p className="text-xs text-slate-500">
                  Edite a porcentagem do sinal deste contrato ou valide o comprovante enviado pelo cliente.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="edit-deposit-pct"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Percentual de Sinal (%)
                </label>
                <input
                  id="edit-deposit-pct"
                  type="number"
                  min={1}
                  max={100}
                  step={0.5}
                  value={depositPctInput}
                  onChange={(e) => {
                    setDepositPctInput(e.target.value);
                    setSavedSuccess(false);
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Valor do Sinal ({depositPercentageValue}%)
                </span>
                <span className="mt-0.5 block font-mono text-sm font-bold text-[#2563eb] tabular-nums">
                  {formatBRL(depositAmountValue)}
                </span>
              </div>

              <div className="rounded-lg border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5">
                <span className="block text-[11px] font-medium text-slate-500">
                  Saldo Restante na Entrega
                </span>
                <span className="mt-0.5 block font-mono text-sm font-bold text-slate-800 tabular-nums">
                  {formatBRL(remainingAmountValue)}
                </span>
              </div>
            </div>

            <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
              {isSafeHttpOrHttpsUrl(rental.payment_receipt_url) ? (
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-3.5 sm:flex-row sm:items-center">
                  {/\.pdf($|\?)/i.test(rental.payment_receipt_url) ? (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#2563eb]">
                      <FileText className="h-6 w-6" />
                    </div>
                  ) : (
                    <a
                      href={rental.payment_receipt_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white"
                    >
                      <img
                        src={rental.payment_receipt_url}
                        alt="Comprovante do cliente"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </a>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-xs font-semibold text-slate-900">
                      Comprovante anexado pelo cliente
                    </p>
                    {rental.payment_informed_at && (
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Enviado em{' '}
                        {new Date(rental.payment_informed_at).toLocaleString(
                          'pt-BR',
                        )}
                      </p>
                    )}
                    <a
                      href={rental.payment_receipt_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] hover:underline"
                    >
                      <span>Abrir / Baixar Comprovante</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Nenhum comprovante de pagamento anexado pelo cliente até o momento.
                </p>
              )}

              {receiptFeedback && (
                <p className="text-xs font-semibold text-emerald-700">
                  {receiptFeedback}
                </p>
              )}

              {onApproveDepositReceipt &&
                paymentStatus !== 'deposit_paid' &&
                paymentStatus !== 'paid' && (
                  <button
                    type="button"
                    disabled={isValidatingReceipt}
                    onClick={() => void handleValidateReceipt()}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {isValidatingReceipt
                        ? 'Confirmando...'
                        : 'Confirmar Recebimento do Caução / Sinal'}
                    </span>
                  </button>
                )}

              {rental.sale_origin !== 'partner_direct' &&
                Number(rental.partner_payout_amount ?? 0) > 0 && (
                  <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Repasse ao Parceiro ({rental.partner_payout_percentage ?? 0}%)
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            rental.partner_payout_status === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {rental.partner_payout_status === 'paid'
                            ? 'Pago'
                            : 'Pendente'}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-xs font-semibold text-[#2563eb] tabular-nums">
                        {formatBRL(Number(rental.partner_payout_amount ?? 0))}
                        {rental.partner_id
                          ? ` · ${partners.find((p) => p.id === rental.partner_id)?.name ?? 'Parceiro'}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {isSafeHttpOrHttpsUrl(rental.partner_payout_receipt_url) && (
                        <a
                          href={rental.partner_payout_receipt_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Ver Recibo</span>
                        </a>
                      )}
                      {onMarkPartnerPayoutPaid && (
                        <button
                          type="button"
                          onClick={() => setPayoutModalOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          <span>
                            {rental.partner_payout_status === 'paid'
                              ? 'Editar Comprovante'
                              : 'Marcar Repasse como Pago'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
            </div>
          </section>
        </div>

        {/* Coluna Direita: Resumo Financeiro e Ação de Salvar */}
        <aside className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Dados do Cliente e Status
            </h2>

            <div className="mt-3 rounded-lg bg-[#f8fafc] p-3.5 text-xs">
              <p className="font-semibold text-slate-900">
                {customer?.full_name ?? 'Cliente'}
              </p>
              <p className="mt-0.5 font-mono text-slate-500">
                {customer?.cpf_cnpj} · {customer?.phone}
              </p>
              <p className="mt-1.5 text-slate-600">
                {customer?.event_address ??
                  customer?.address ??
                  'Endereço a confirmar'}
              </p>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="edit-rental-status"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Status da Reserva
                </label>
                <select
                  id="edit-rental-status"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value as RentalStatus);
                    setSavedSuccess(false);
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                >
                  {Object.entries(RENTAL_STATUS_META).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-payment-status"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Situação do Pagamento
                </label>
                <select
                  id="edit-payment-status"
                  value={paymentStatus}
                  onChange={(e) => {
                    setPaymentStatus(e.target.value as PaymentStatus);
                    setSavedSuccess(false);
                  }}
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

            {rental.status === 'pendente_analise' && onAcceptRequest && (
              <button
                type="button"
                disabled={isAcceptingRequest}
                onClick={async () => {
                  setIsAcceptingRequest(true);
                  try {
                    await onAcceptRequest(rental.id);
                    setReceiptFeedback(
                      'Solicitação aceita e contrato liberado para o cliente!',
                    );
                  } finally {
                    setIsAcceptingRequest(false);
                  }
                }}
                className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {isAcceptingRequest
                    ? 'Liberando contrato...'
                    : 'Aceitar Solicitação e Enviar Contrato'}
                </span>
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Composição do Valor do Contrato
            </h2>

            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">
                  {hasMultiEventDates ? 'Datas contratadas' : 'Período configurado'}
                </dt>
                <dd className="text-right font-mono font-medium text-slate-900 tabular-nums">
                  {hasMultiEventDates && rental
                    ? formatRentalDatesLabel(rental)
                    : `${formatShortDate(startIso)} · ${formatTimeRange(startIso, endIso)}`}
                </dd>
              </div>

              <div className="flex items-center justify-between">
                <dt className="text-slate-600">Soma base dos brinquedos</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatBRL(adjustedBreakdown.baseTotal)}
                </dd>
              </div>

              <div className="flex items-center justify-between">
                <dt className="text-slate-600">
                  Horas extras ({adjustedBreakdown.extraHours}h ×{' '}
                  {formatBRL(adjustedBreakdown.extraHourRate)})
                </dt>
                <dd className="font-mono font-semibold text-amber-700 tabular-nums">
                  + {formatBRL(adjustedBreakdown.extraSurcharge)}
                </dd>
              </div>

              <div className="flex items-center justify-between">
                <dt className="text-slate-600">Desconto aplicado</dt>
                <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                  - {formatBRL(adjustedBreakdown.discountAmount)}
                </dd>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-3">
                <dt className="font-display text-sm font-bold text-slate-900">
                  Valor Total Final
                </dt>
                <dd className="font-mono text-xl font-bold text-[#2563eb] tabular-nums">
                  {formatBRL(adjustedBreakdown.finalTotal)}
                </dd>
              </div>

              <div className="flex items-center justify-between text-xs">
                <dt className="text-slate-600">
                  Sinal de Entrada ({depositPercentageValue}%)
                </dt>
                <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {formatBRL(depositAmountValue)}
                </dd>
              </div>

              <div className="flex items-center justify-between text-xs">
                <dt className="text-slate-600">Saldo na Entrega</dt>
                <dd className="font-mono font-semibold text-slate-800 tabular-nums">
                  {formatBRL(remainingAmountValue)}
                </dd>
              </div>
            </dl>

            <button
              type="submit"
              disabled={isSaving || !isDateRangeValid}
              className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>
                {isSaving ? 'Salvando alterações...' : 'Salvar Ajustes do Contrato'}
              </span>
            </button>

            <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">
              O novo valor total e os horários atualizados serão aplicados imediatamente ao PDF do contrato e ao portal do cliente para assinatura e pagamento via Pix.
            </p>
          </div>

          {onDeleteRental && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-sm font-bold text-red-900">
                    Zona de Perigo — Excluir Contrato / Reserva
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-red-800">
                    Remove permanentemente este contrato e exclui os lançamentos financeiros vinculados a ele no módulo financeiro.
                  </p>
                </div>
              </div>

              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setConfirmDelete(true);
                  }}
                  className="mt-4 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-[#ef4444] transition-colors hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Excluir Contrato / Reserva</span>
                </button>
              ) : (
                <div
                  role="alertdialog"
                  aria-label="Confirmar exclusão do contrato"
                  className="mt-4 space-y-2.5 rounded-lg border border-red-300 bg-white p-3"
                >
                  <p className="text-xs font-medium text-red-900">
                    Tem certeza? Todos os valores deste contrato serão removidos do Caixa Realizado, A Receber Futuro e Lucro Líquido.
                  </p>
                  {deleteError && (
                    <p className="text-xs font-medium text-[#ef4444]">
                      {deleteError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleConfirmDeleteRental()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ef4444] px-3 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>
                        {isDeleting ? 'Excluindo...' : 'Confirmar Exclusão'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => {
                        setConfirmDelete(false);
                        setDeleteError(null);
                      }}
                      className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </form>

      {onMarkPartnerPayoutPaid && (
        <PartnerPayoutModal
          isOpen={payoutModalOpen}
          rental={rental}
          toys={toys}
          partner={
            rental.partner_id
              ? partners.find((p) => p.id === rental.partner_id) ?? null
              : null
          }
          onClose={() => setPayoutModalOpen(false)}
          onConfirm={onMarkPartnerPayoutPaid}
        />
      )}
    </div>
  );
}
