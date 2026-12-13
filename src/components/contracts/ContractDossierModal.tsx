import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileSignature,
  FileText,
  MapPin,
  MessageCircle,
  PackageCheck,
  Percent,
  Phone,
  Printer,
  Receipt,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { SaveDeliveryChecklistInput } from '../../hooks/useDeliveries';
import {
  buildRentalWhatsAppShareUrl,
  getPublicSignUrl,
  interpolateContractTemplate,
} from '../../lib/documentTemplates';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  normalizeDepositPercentage,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import {
  createRentalDocumentPdfBlobUrl,
  downloadRentalDocumentPdf,
  preloadBrandPdfImages,
} from '../../lib/pdfGenerator';
import type { AdminSessionUser } from '../../lib/supabase';
import type {
  Customer,
  DeliveryRecord,
  DeliveryType,
  Rental,
  RentalStatus,
  Settings,
  TeamPartner,
  TeamProfile,
  Toy,
} from '../../types/database';
import { PartnerPayoutModal } from '../finance/PartnerPayoutModal';
import { DeliveryChecklistModal } from './DeliveryChecklistModal';

interface ContractDossierModalProps {
  rental: Rental;
  customer: Customer | null;
  toys: Toy[];
  settings: Settings;
  deliveries: DeliveryRecord[];
  profiles?: TeamProfile[];
  partners?: TeamPartner[];
  currentOperator?: AdminSessionUser | null;
  onClose: () => void;
  onOpenPublicSign: (rentalId: string) => void;
  onEditRentalContract?: (rentalId: string) => void;
  onUpdateRentalStatus: (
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

const STATUS_SELECT_OPTIONS: { value: RentalStatus; label: string }[] = [
  { value: 'pendente_analise', label: 'Solicitação Pendente (Em Análise)' },
  {
    value: 'approved_awaiting_payment',
    label: 'Aprovado · Aguardando Assinatura/Sinal',
  },
  { value: 'pending', label: 'Pendente (Contrato Liberado)' },
  { value: 'confirmed', label: 'Confirmado' },
  { value: 'in_progress', label: 'Em Uso' },
  { value: 'completed', label: 'Finalizado' },
  { value: 'cancelled', label: 'Cancelado' },
];

function formatDateTimePtBR(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function isRenderableSignature(url?: string | null): boolean {
  if (!url) return false;
  return url.startsWith('data:image/') || url.startsWith('http');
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

function isPdfUrl(url: string): boolean {
  return /\.pdf($|\?)/i.test(url);
}

export function ContractDossierModal({
  rental,
  customer,
  toys,
  settings,
  deliveries,
  profiles = [],
  partners = [],
  currentOperator = null,
  onClose,
  onOpenPublicSign,
  onEditRentalContract,
  onUpdateRentalStatus,
  onAcceptRequest,
  onSaveDeliveryChecklist,
  onUpdateRental,
  onApproveDepositReceipt,
  onMarkPartnerPayoutPaid,
  onDeleteRental,
}: ContractDossierModalProps) {
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [customClause, setCustomClause] = useState<string>(
    settings.pre_rental_contract_template || settings.default_contract_clause,
  );
  const [editingClause, setEditingClause] = useState(false);
  const [copiedSignLink, setCopiedSignLink] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const initialBreakdown = resolveRentalDepositBreakdown(
    rental,
    settings.default_deposit_percentage,
  );
  const [depositPctInput, setDepositPctInput] = useState<string>(
    String(initialBreakdown.depositPercentage),
  );
  const [isSavingDepositPct, setIsSavingDepositPct] = useState(false);
  const [depositFeedback, setDepositFeedback] = useState<string | null>(null);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [isValidatingReceipt, setIsValidatingReceipt] = useState(false);
  const [receiptActionError, setReceiptActionError] = useState<string | null>(
    null,
  );
  const [receiptActionSuccess, setReceiptActionSuccess] = useState<
    string | null
  >(null);

  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const pdfIframeRef = useRef<HTMLIFrameElement | null>(null);

  const [activeChecklistMode, setActiveChecklistMode] =
    useState<DeliveryType | null>(null);
  const [confirmDeleteRental, setConfirmDeleteRental] = useState(false);
  const [isDeletingRental, setIsDeletingRental] = useState(false);
  const [deleteRentalError, setDeleteRentalError] = useState<string | null>(
    null,
  );

  useEffect(() => {
    setCustomClause(
      settings.pre_rental_contract_template || settings.default_contract_clause,
    );
  }, [
    settings.pre_rental_contract_template,
    settings.default_contract_clause,
    rental.id,
  ]);

  useEffect(() => {
    const resolved = resolveRentalDepositBreakdown(
      rental,
      settings.default_deposit_percentage,
    );
    setDepositPctInput(String(resolved.depositPercentage));
    setDepositFeedback(null);
    setDepositError(null);
    setReceiptActionError(null);
    setReceiptActionSuccess(null);
    setConfirmDeleteRental(false);
    setDeleteRentalError(null);
  }, [
    rental.id,
    rental.deposit_percentage,
    settings.default_deposit_percentage,
  ]);

  useEffect(() => {
    void preloadBrandPdfImages(settings);
  }, [settings]);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pdfPreviewUrl && !activeChecklistMode) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pdfPreviewUrl, activeChecklistMode]);

  const fallbackCustomer: Customer = useMemo(
    () =>
      customer ?? {
        id: rental.customer_id,
        full_name: 'Cliente não encontrado',
        cpf_cnpj: '—',
        phone: '',
        email: null,
        address: rental.event_address ?? null,
        event_address: rental.event_address ?? null,
        notes: null,
        created_at: rental.created_at,
      },
    [customer, rental],
  );

  const whatsappUrl = useMemo(() => {
    if (!fallbackCustomer.phone) return null;
    return buildRentalWhatsAppShareUrl({
      rental,
      customer: fallbackCustomer,
      toys,
      settings,
    });
  }, [rental, fallbackCustomer, toys, settings]);

  const signLink = getPublicSignUrl(rental.id);
  const isClientSigned = Boolean(rental.signature_url);

  const prepDelivery = useMemo(
    () =>
      deliveries.find(
        (d) => d.rental_id === rental.id && d.type === 'preparation',
      ) ?? null,
    [deliveries, rental.id],
  );

  const deliveryRecord = useMemo(
    () =>
      deliveries.find(
        (d) => d.rental_id === rental.id && d.type === 'delivery',
      ) ?? null,
    [deliveries, rental.id],
  );

  const pickupRecord = useMemo(
    () =>
      deliveries.find(
        (d) => d.rental_id === rental.id && d.type === 'pickup',
      ) ?? null,
    [deliveries, rental.id],
  );

  const interpolatedContractText = useMemo(
    () =>
      interpolateContractTemplate(customClause, {
        rental,
        customer: fallbackCustomer,
        toys,
        settings,
      }),
    [customClause, rental, fallbackCustomer, toys, settings],
  );

  const handleCopySignLink = async () => {
    try {
      await navigator.clipboard.writeText(signLink);
      setCopiedSignLink(true);
      setTimeout(() => setCopiedSignLink(false), 2500);
    } catch {
      setCopiedSignLink(false);
    }
  };

  const handleStatusChange = async (nextStatus: RentalStatus) => {
    setIsUpdatingStatus(true);
    setStatusFeedback(null);
    try {
      await onUpdateRentalStatus(rental.id, nextStatus);
      setStatusFeedback('Status atualizado');
      setTimeout(() => setStatusFeedback(null), 2200);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const parsedDepositPct = normalizeDepositPercentage(
    Number(depositPctInput),
    normalizeDepositPercentage(settings.default_deposit_percentage, 30),
  );
  const computedDepositAmount = Number(
    ((rental.total_price * parsedDepositPct) / 100).toFixed(2),
  );
  const computedRemainingAmount = Number(
    Math.max(0, rental.total_price - computedDepositAmount).toFixed(2),
  );

  const handleSaveDepositPercentage = async () => {
    if (!onUpdateRental) return;
    setIsSavingDepositPct(true);
    setDepositError(null);
    setDepositFeedback(null);
    try {
      await onUpdateRental(rental.id, {
        customer_id: rental.customer_id,
        toy_ids: rental.toy_ids,
        items_quantities: rental.items_quantities ?? null,
        start_date: rental.start_date,
        end_date: rental.end_date,
        event_dates: rental.event_dates ?? null,
        event_address: rental.event_address ?? null,
        delivery_notes: rental.delivery_notes ?? null,
        contract_number: rental.contract_number ?? null,
        total_price: rental.total_price,
        extra_hours: rental.extra_hours ?? 0,
        extra_hour_rate: rental.extra_hour_rate ?? 0,
        discount_amount: rental.discount_amount ?? 0,
        down_payment: computedDepositAmount,
        deposit_percentage: parsedDepositPct,
        deposit_amount: computedDepositAmount,
        status: rental.status,
        payment_status: rental.payment_status,
        signature_url: rental.signature_url ?? null,
        signed_at: rental.signed_at ?? null,
        contract_signed_at: rental.contract_signed_at ?? null,
        payment_receipt_url: rental.payment_receipt_url ?? null,
        payment_informed_at: rental.payment_informed_at ?? null,
        partner_id: rental.partner_id ?? null,
        seller_id: rental.seller_id ?? null,
        driver_id: rental.driver_id ?? null,
        sale_origin: rental.sale_origin ?? 'matrix',
        partner_payout_percentage: rental.partner_payout_percentage ?? 0,
        partner_payout_amount: rental.partner_payout_amount ?? 0,
      });
      setDepositFeedback(
        `Sinal atualizado para ${parsedDepositPct}% (${formatBRL(computedDepositAmount)}).`,
      );
      setTimeout(() => setDepositFeedback(null), 3500);
    } catch (err) {
      setDepositError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar o percentual de sinal.',
      );
    } finally {
      setIsSavingDepositPct(false);
    }
  };

  const handleValidateDepositReceipt = async (
    targetStatus: 'deposit_paid' | 'paid' = 'deposit_paid',
  ) => {
    if (!onApproveDepositReceipt) return;
    setIsValidatingReceipt(true);
    setReceiptActionError(null);
    setReceiptActionSuccess(null);
    try {
      await onApproveDepositReceipt(rental.id, targetStatus);
      setReceiptActionSuccess(
        targetStatus === 'paid'
          ? 'Pagamento integral (100%) confirmado!'
          : 'Comprovante validado e sinal pago confirmado!',
      );
      setTimeout(() => setReceiptActionSuccess(null), 4000);
    } catch (err) {
      setReceiptActionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar o comprovante.',
      );
    } finally {
      setIsValidatingReceipt(false);
    }
  };

  const handleConfirmDeleteRental = async () => {
    if (!onDeleteRental) return;
    setIsDeletingRental(true);
    setDeleteRentalError(null);
    try {
      await onDeleteRental(rental.id);
      onClose();
    } catch (err) {
      setDeleteRentalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir o contrato/reserva.',
      );
    } finally {
      setIsDeletingRental(false);
    }
  };

  const handleOpenPdfModal = async () => {
    await preloadBrandPdfImages(settings);
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    const url = createRentalDocumentPdfBlobUrl({
      docType: 'contract',
      rental,
      customer: fallbackCustomer,
      toys,
      settings,
      customClause,
    });
    setPdfPreviewUrl(url);
  };

  const handleDownloadPdf = async () => {
    await preloadBrandPdfImages(settings);
    downloadRentalDocumentPdf({
      docType: 'contract',
      rental,
      customer: fallbackCustomer,
      toys,
      settings,
      customClause,
    });
  };

  const handlePrintPdf = () => {
    const win = pdfIframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    }
  };

  const activeChecklistRecord =
    activeChecklistMode === 'preparation'
      ? prepDelivery
      : activeChecklistMode === 'delivery'
        ? deliveryRecord
        : activeChecklistMode === 'pickup'
          ? pickupRecord
          : null;

  const contractRefLabel =
    rental.contract_number?.trim() || `#${rental.id.slice(0, 8)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Dossiê do contrato de ${fallbackCustomer.full_name}`}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#f8fafc] text-slate-900"
    >
      {/* Cabeçalho Fixo (Sticky Header) */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar para a Lista / Fechar</span>
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-base font-bold text-slate-900 sm:text-lg">
                  {fallbackCustomer.full_name}
                </h1>
                <span className="font-mono text-xs text-slate-400">
                  {contractRefLabel}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Phone className="h-3 w-3 text-slate-400" />
                  {fallbackCustomer.phone || 'Sem WhatsApp'}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Calendar className="h-3 w-3 text-slate-400" />
                  {formatRentalDatesLabel(rental)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <span className="block text-[11px] font-medium text-slate-500">
                Valor Total
              </span>
              <span className="font-mono text-base font-bold text-[#2563eb] tabular-nums sm:text-lg">
                {formatBRL(rental.total_price)}
              </span>
            </div>

            <div className="hidden sm:flex flex-col items-end text-right">
              <span
                className={`text-xs font-semibold ${RENTAL_STATUS_META[rental.status].colorClass}`}
              >
                {RENTAL_STATUS_META[rental.status].label}
              </span>
              <span className="text-[11px] text-slate-500">
                {PAYMENT_STATUS_META[rental.payment_status].label}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal do Dossiê */}
      <div className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-6 sm:px-6 sm:py-8">
        {/* Seção A — Ações Rápidas do Contrato */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Seção A — Ações Rápidas do Contrato
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Envio direto de cobrança e assinatura, emissão em PDF e controle imediato da reserva.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {rental.status === 'pendente_analise' && onAcceptRequest && (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={async () => {
                    setIsUpdatingStatus(true);
                    try {
                      await onAcceptRequest(rental.id);
                    } finally {
                      setIsUpdatingStatus(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {isUpdatingStatus
                      ? 'Liberando contrato...'
                      : 'Aceitar Solicitação e Enviar Contrato'}
                  </span>
                </button>
              )}

              {whatsappUrl ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Enviar Contrato / Cobrança via WhatsApp</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  title="Cliente sem telefone WhatsApp cadastrado"
                  className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-400 whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Enviar Contrato / Cobrança via WhatsApp</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleOpenPdfModal()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] whitespace-nowrap shrink-0"
              >
                <Printer className="h-4 w-4" />
                <span>Gerar / Imprimir PDF do Contrato</span>
              </button>

              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-1.5">
                <label
                  htmlFor="dossier-status-select"
                  className="text-xs font-semibold text-slate-700 whitespace-nowrap"
                >
                  Alterar Status da Reserva:
                </label>
                <select
                  id="dossier-status-select"
                  value={rental.status}
                  disabled={isUpdatingStatus}
                  onChange={(e) =>
                    void handleStatusChange(e.target.value as RentalStatus)
                  }
                  className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:opacity-60"
                >
                  {STATUS_SELECT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {statusFeedback && (
                  <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                    {statusFeedback}
                  </span>
                )}
              </div>

              {onEditRentalContract && (
                <button
                  type="button"
                  onClick={() => onEditRentalContract(rental.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[#2563eb]" />
                  <span>Ajustar Valores / Horários</span>
                </button>
              )}

              {onDeleteRental && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteRentalError(null);
                    setConfirmDeleteRental((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#ef4444] transition-colors hover:bg-red-100 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Excluir Contrato / Reserva</span>
                </button>
              )}
            </div>
          </div>

          {confirmDeleteRental && onDeleteRental && (
            <div
              role="alertdialog"
              aria-labelledby="dossier-delete-title"
              className="mt-4 rounded-xl border border-[#ef4444]/40 bg-red-50/90 p-4"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p
                    id="dossier-delete-title"
                    className="text-xs font-bold text-red-900"
                  >
                    Excluir Contrato / Reserva {contractRefLabel}
                  </p>
                  <p className="text-xs leading-relaxed text-red-800">
                    Tem certeza? Isso excluirá permanentemente o contrato de{' '}
                    <strong>{fallbackCustomer.full_name}</strong>, removerá todas
                    as movimentações financeiras vinculadas a ele e recalculará
                    imediatamente o Caixa Realizado, A Receber Futuro e Lucro
                    Líquido.
                  </p>

                  {deleteRentalError && (
                    <p className="text-xs font-semibold text-[#ef4444]">
                      {deleteRentalError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isDeletingRental}
                      onClick={() => void handleConfirmDeleteRental()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ef4444] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-red-600 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>
                        {isDeletingRental
                          ? 'Excluindo contrato...'
                          : 'Confirmar Exclusão do Contrato'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isDeletingRental}
                      onClick={() => {
                        setConfirmDeleteRental(false);
                        setDeleteRentalError(null);
                      }}
                      className="inline-flex h-8 items-center rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Seção A2 — Sinal de Entrada (%) & Conferência de Comprovante */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Esquerda: Edição do Percentual de Sinal */}
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                  <Percent className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Sinal de Entrada da Reserva
                  </h2>
                  <p className="text-xs text-slate-500">
                    Ajuste o percentual de sinal específico para este contrato (padrão:{' '}
                    {normalizeDepositPercentage(settings.default_deposit_percentage, 30)}%).
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="dossier-deposit-pct"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Percentual (%)
                  </label>
                  <input
                    id="dossier-deposit-pct"
                    type="number"
                    min={1}
                    max={100}
                    step={0.5}
                    value={depositPctInput}
                    onChange={(e) => {
                      setDepositPctInput(e.target.value);
                      setDepositFeedback(null);
                      setDepositError(null);
                    }}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div>
                  <span className="block text-[11px] font-semibold text-slate-500">
                    Valor do Sinal
                  </span>
                  <p className="mt-2 font-mono text-sm font-bold text-[#2563eb] tabular-nums">
                    {formatBRL(computedDepositAmount)}
                  </p>
                </div>

                <div>
                  <span className="block text-[11px] font-semibold text-slate-500">
                    Saldo na Entrega
                  </span>
                  <p className="mt-2 font-mono text-sm font-bold text-slate-800 tabular-nums">
                    {formatBRL(computedRemainingAmount)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {onUpdateRental && (
                  <button
                    type="button"
                    disabled={isSavingDepositPct}
                    onClick={() => void handleSaveDepositPercentage()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>
                      {isSavingDepositPct ? 'Salvando sinal...' : 'Salvar % do Sinal'}
                    </span>
                  </button>
                )}
                {depositFeedback && (
                  <span className="text-xs font-semibold text-emerald-700">
                    {depositFeedback}
                  </span>
                )}
                {depositError && (
                  <span className="text-xs font-medium text-[#ef4444]">
                    {depositError}
                  </span>
                )}
              </div>
            </div>

            {/* Direita: Comprovante Anexado pelo Cliente e Validação */}
            <div className="space-y-4 border-t border-slate-100 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                      rental.payment_status === 'receipt_submitted'
                        ? 'bg-amber-50 text-amber-600'
                        : rental.payment_status === 'deposit_paid' ||
                            rental.payment_status === 'paid' ||
                            rental.payment_status === 'partial'
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Receipt className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      Comprovante e Confirmação do Sinal
                    </h2>
                    <p className="text-xs text-slate-500">
                      Somente a equipe pode validar o comprovante e confirmar o recebimento.
                    </p>
                  </div>
                </div>

                <span
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                    rental.payment_status === 'receipt_submitted'
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : rental.payment_status === 'deposit_paid' ||
                          rental.payment_status === 'partial'
                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                        : rental.payment_status === 'paid'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  {PAYMENT_STATUS_META[rental.payment_status].label}
                </span>
              </div>

              {isSafeHttpOrHttpsUrl(rental.payment_receipt_url) ? (
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-3.5 sm:flex-row sm:items-center">
                  {isPdfUrl(rental.payment_receipt_url) ? (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#2563eb]">
                      <FileText className="h-7 w-7" />
                    </div>
                  ) : (
                    <a
                      href={rental.payment_receipt_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white"
                    >
                      <img
                        src={rental.payment_receipt_url}
                        alt="Comprovante enviado pelo cliente"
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
                        Enviado em {formatDateTimePtBR(rental.payment_informed_at)}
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
                <div className="rounded-xl border border-dashed border-slate-200 bg-[#f8fafc] px-4 py-3 text-xs text-slate-500">
                  Nenhum comprovante anexado pelo cliente até o momento.
                </div>
              )}

              {receiptActionError && (
                <p className="text-xs font-medium text-[#ef4444]">
                  {receiptActionError}
                </p>
              )}
              {receiptActionSuccess && (
                <p className="text-xs font-semibold text-emerald-700">
                  {receiptActionSuccess}
                </p>
              )}

              {onApproveDepositReceipt && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {rental.payment_status !== 'deposit_paid' &&
                    rental.payment_status !== 'paid' && (
                      <button
                        type="button"
                        disabled={isValidatingReceipt}
                        onClick={() =>
                          void handleValidateDepositReceipt('deposit_paid')
                        }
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

                  {rental.payment_status !== 'paid' && (
                    <button
                      type="button"
                      disabled={isValidatingReceipt}
                      onClick={() => void handleValidateDepositReceipt('paid')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Confirmar Pagamento Integral (100%)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {rental.sale_origin !== 'partner_direct' &&
            Number(rental.partner_payout_amount ?? 0) > 0 && (
              <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Repasse ao Parceiro ({rental.partner_payout_percentage ?? 0}%)
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        rental.partner_payout_status === 'paid'
                          ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {rental.partner_payout_status === 'paid'
                        ? 'Pago'
                        : 'Pendente'}
                    </span>
                  </div>
                  <p className="font-mono text-xs font-semibold text-[#2563eb] tabular-nums">
                    Valor do repasse: {formatBRL(Number(rental.partner_payout_amount ?? 0))}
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
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Ver Comprovante do Repasse</span>
                    </a>
                  )}
                  {onMarkPartnerPayoutPaid && (
                    <button
                      type="button"
                      onClick={() => setPayoutModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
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
        </section>

        {/* Seção B — Linha do Tempo de Assinaturas e Checklists Online */}
        <section className="space-y-3">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              Seção B — Linha do Tempo de Assinaturas e Checklists Online
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Acompanhamento em tempo real do aceite do cliente e das vistorias digitais da equipe.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* 1. Contrato de Locação (Cliente) */}
            <article className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        isClientSigned
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-amber-50 text-amber-600'
                      }`}
                    >
                      <FileSignature className="h-4 w-4" />
                    </div>
                    <h3 className="text-xs font-bold text-slate-900">
                      1. Contrato de Locação (Cliente)
                    </h3>
                  </div>
                </div>

                {isClientSigned ? (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Assinado pelo cliente</span>
                    </div>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {rental.signed_at
                        ? `Em ${formatDateTimePtBR(rental.signed_at)}`
                        : 'Assinatura digital registrada'}
                    </p>
                    {isRenderableSignature(rental.signature_url) && (
                      <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-2">
                        <img
                          src={rental.signature_url!}
                          alt={`Assinatura de ${fallbackCustomer.full_name}`}
                          referrerPolicy="no-referrer"
                          className="h-14 w-full object-contain"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Aguardando assinatura</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500">
                      Envie o link exclusivo para o cliente ler e assinar pelo celular.
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => void handleCopySignLink()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  {copiedSignLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Link Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar Link de Assinatura</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPublicSign(rental.id)}
                  className="inline-flex w-full items-center justify-center gap-1.5 text-[11px] font-semibold text-[#2563eb] hover:underline"
                >
                  <span>Abrir tela de assinatura</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </article>

            {/* 2. Checklist de Preparação (Galpão) */}
            <article className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      prepDelivery
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <ClipboardCheck className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-bold text-slate-900">
                    2. Checklist de Preparação (Galpão)
                  </h3>
                </div>

                {prepDelivery ? (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Concluído e assinado</span>
                    </div>
                    <p className="text-xs font-medium text-slate-800">
                      Operador: {prepDelivery.operator_name}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatDateTimePtBR(prepDelivery.signed_at)} ·{' '}
                      {prepDelivery.checked_items.filter((i) => i.checked).length}/
                      {prepDelivery.checked_items.length} itens
                    </p>
                    {isRenderableSignature(prepDelivery.operator_signature_url) && (
                      <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-2">
                        <img
                          src={prepDelivery.operator_signature_url}
                          alt={`Assinatura de ${prepDelivery.operator_name}`}
                          referrerPolicy="no-referrer"
                          className="h-12 w-full object-contain"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Pendente no galpão</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500">
                      Separação dos brinquedos, motores e itens do kit antes do carregamento.
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setActiveChecklistMode('preparation')}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <ClipboardCheck className="h-3.5 w-3.5 text-[#2563eb]" />
                  <span>
                    {prepDelivery ? 'Ver / Editar Checklist' : 'Abrir Checklist Online'}
                  </span>
                </button>
              </div>
            </article>

            {/* 3. Checklist de Entrega e Montagem */}
            <article className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      deliveryRecord
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Truck className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-bold text-slate-900">
                    3. Checklist de Entrega e Montagem
                  </h3>
                </div>

                {deliveryRecord ? (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Entrega concluída</span>
                    </div>
                    <p className="text-xs font-medium text-slate-800">
                      Entregador: {deliveryRecord.operator_name}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatDateTimePtBR(deliveryRecord.signed_at)} ·{' '}
                      {deliveryRecord.client_signature_url
                        ? 'Operador + Cliente assinaram'
                        : 'Assinado pelo entregador'}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {isRenderableSignature(
                        deliveryRecord.operator_signature_url,
                      ) && (
                        <div className="rounded border border-slate-200 bg-[#f8fafc] p-1.5 text-center">
                          <img
                            src={deliveryRecord.operator_signature_url}
                            alt="Assinatura entregador"
                            referrerPolicy="no-referrer"
                            className="h-10 w-full object-contain"
                          />
                          <span className="block text-[10px] text-slate-500">
                            Operador
                          </span>
                        </div>
                      )}
                      {isRenderableSignature(
                        deliveryRecord.client_signature_url,
                      ) && (
                        <div className="rounded border border-slate-200 bg-[#f8fafc] p-1.5 text-center">
                          <img
                            src={deliveryRecord.client_signature_url!}
                            alt="Assinatura cliente"
                            referrerPolicy="no-referrer"
                            className="h-10 w-full object-contain"
                          />
                          <span className="block text-[10px] text-slate-500">
                            Cliente
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Aguardando entrega</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500">
                      Conferência de montagem, testes elétricos e assinaturas no local.
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setActiveChecklistMode('delivery')}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <Truck className="h-3.5 w-3.5 text-[#2563eb]" />
                  <span>
                    {deliveryRecord ? 'Ver / Editar Checklist' : 'Abrir Checklist'}
                  </span>
                </button>
              </div>
            </article>

            {/* 4. Checklist de Retirada / Devolução */}
            <article className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      pickupRecord
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <PackageCheck className="h-4 w-4" />
                  </div>
                  <h3 className="text-xs font-bold text-slate-900">
                    4. Checklist de Retirada / Devolução
                  </h3>
                </div>

                {pickupRecord ? (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Retirada concluída</span>
                    </div>
                    <p className="text-xs font-medium text-slate-800">
                      Responsável: {pickupRecord.operator_name}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatDateTimePtBR(pickupRecord.signed_at)} ·{' '}
                      {pickupRecord.client_signature_url
                        ? 'Responsável + Cliente'
                        : 'Assinado pelo responsável'}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {isRenderableSignature(
                        pickupRecord.operator_signature_url,
                      ) && (
                        <div className="rounded border border-slate-200 bg-[#f8fafc] p-1.5 text-center">
                          <img
                            src={pickupRecord.operator_signature_url}
                            alt="Assinatura responsável"
                            referrerPolicy="no-referrer"
                            className="h-10 w-full object-contain"
                          />
                          <span className="block text-[10px] text-slate-500">
                            Responsável
                          </span>
                        </div>
                      )}
                      {isRenderableSignature(pickupRecord.client_signature_url) && (
                        <div className="rounded border border-slate-200 bg-[#f8fafc] p-1.5 text-center">
                          <img
                            src={pickupRecord.client_signature_url!}
                            alt="Assinatura cliente"
                            referrerPolicy="no-referrer"
                            className="h-10 w-full object-contain"
                          />
                          <span className="block text-[10px] text-slate-500">
                            Cliente
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Aguardando retirada</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-500">
                      Vistoria final dos brinquedos e recolhimento dos kits pós-evento.
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setActiveChecklistMode('pickup')}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <PackageCheck className="h-3.5 w-3.5 text-[#2563eb]" />
                  <span>
                    {pickupRecord ? 'Ver / Editar Checklist' : 'Abrir Checklist'}
                  </span>
                </button>
              </div>
            </article>
          </div>
        </section>

        {/* Seção C — Documento do Contrato Preenchido */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Seção C — Documento do Contrato Preenchido
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Visualização limpa do contrato com todos os dados reais do cliente e equipamentos aplicados.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setEditingClause((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-3.5 w-3.5 text-[#2563eb]" />
              <span>
                {editingClause ? 'Visualizar Documento' : 'Personalizar Cláusulas'}
              </span>
            </button>
          </div>

          {editingClause && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <label
                htmlFor="dossier-custom-clause"
                className="block text-xs font-semibold text-slate-700"
              >
                Modelo de texto para este contrato (variáveis como {'{{cliente_nome}}'}, {'{{brinquedos}}'}, {'{{datas_evento}}'}, {'{{valor_total}}'} são substituídas abaixo)
              </label>
              <textarea
                id="dossier-custom-clause"
                rows={7}
                value={customClause}
                onChange={(e) => setCustomClause(e.target.value)}
                className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-xs leading-relaxed text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          )}

          {/* Folha Limpa do Documento */}
          <div className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
            {/* Cabeçalho do Papel */}
            <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3.5">
                {settings.logo_url && (
                  <img
                    src={settings.logo_url}
                    alt={settings.company_name}
                    referrerPolicy="no-referrer"
                    className="h-12 w-auto max-w-[130px] rounded border border-slate-100 bg-white object-contain p-1"
                  />
                )}
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {settings.unit_name || settings.company_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Contrato de Locação de Brinquedos · {settings.whatsapp_number || settings.domain || 'Atendimento'}
                  </p>
                </div>
              </div>

              <div className="text-left sm:text-right">
                <span className="block font-mono text-xs font-semibold text-slate-700">
                  Contrato {contractRefLabel}
                </span>
                <span className="block text-[11px] text-slate-500">
                  Emitido em {formatDateTimePtBR(rental.created_at)}
                </span>
              </div>
            </div>

            {/* Dados Estruturados */}
            <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-2">
              <div className="space-y-1">
                <span className="block text-[11px] font-semibold text-slate-500">
                  Locatário
                </span>
                <p className="text-sm font-bold text-slate-900">
                  {fallbackCustomer.full_name}
                </p>
                <p className="font-mono text-xs text-slate-600">
                  CPF/CNPJ: {fallbackCustomer.cpf_cnpj}
                </p>
                <p className="font-mono text-xs text-slate-600">
                  WhatsApp: {fallbackCustomer.phone || 'Não informado'}
                </p>
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] font-semibold text-slate-500">
                  Evento e Local de Montagem
                </span>
                <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {formatRentalDatesLabel(rental)} ·{' '}
                  {formatTimeRange(rental.start_date, rental.end_date)}
                </p>
                <p className="flex items-start gap-1 text-xs text-slate-600">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>
                    {rental.event_address ||
                      fallbackCustomer.event_address ||
                      fallbackCustomer.address ||
                      'Endereço a confirmar'}
                  </span>
                </p>
                <p className="pt-0.5 font-mono text-xs font-bold text-[#2563eb] tabular-nums">
                  Valor Total: {formatBRL(rental.total_price)}
                </p>
              </div>
            </div>

            {/* Brinquedos Alocados */}
            <div className="mt-6">
              <h4 className="text-xs font-bold text-slate-700">
                Brinquedos e Itens Inclusos na Locação
              </h4>
              {toys.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Nenhum brinquedo vinculado a esta reserva.
                </p>
              ) : (
                <ul className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {toys.map((toy) => {
                    const qty = Math.max(
                      1,
                      Math.round(Number(rental.items_quantities?.[toy.id] ?? 1)),
                    );
                    return (
                      <li key={toy.id} className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {qty > 1 ? `${qty}x ` : ''}
                            {toy.name}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {toy.category}
                            {toy.subcategory ? ` · ${toy.subcategory}` : ''}
                          </span>
                        </div>
                        {(toy.included_items?.length ?? 0) > 0 && (
                          <p className="mt-1 text-[11px] text-slate-600">
                            Kit incluso:{' '}
                            {toy.included_items!
                              .map((kit) => `${kit.quantity}x ${kit.name}`)
                              .join(', ')}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Texto Integral do Contrato */}
            <div className="mt-6 border-t border-slate-200 pt-6">
              <h4 className="text-xs font-bold text-slate-700">
                Termos e Condições da Locação
              </h4>
              <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                {interpolatedContractText}
              </div>
            </div>

            {/* Bloco de Assinaturas do Documento */}
            <div className="mt-8 grid grid-cols-1 gap-6 border-t border-slate-200 pt-6 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-[#f8fafc] p-2">
                  {isRenderableSignature(settings.responsible_signature_url) ? (
                    <img
                      src={settings.responsible_signature_url!}
                      alt="Assinatura da locadora"
                      referrerPolicy="no-referrer"
                      className="max-h-16 w-auto object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      Assinatura da unidade
                    </span>
                  )}
                </div>
                <div className="border-t border-slate-300 pt-1.5 text-center">
                  <p className="text-xs font-bold text-slate-900">
                    {settings.unit_name || settings.company_name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {settings.ceo_name
                      ? `${settings.ceo_name}${settings.ceo_role ? ` · ${settings.ceo_role}` : ''}`
                      : 'LOCADORA'}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-[#f8fafc] p-2">
                  {isRenderableSignature(rental.signature_url) ? (
                    <img
                      src={rental.signature_url!}
                      alt={`Assinatura de ${fallbackCustomer.full_name}`}
                      referrerPolicy="no-referrer"
                      className="max-h-16 w-auto object-contain"
                    />
                  ) : (
                    <span className="text-[11px] font-medium text-amber-700">
                      Aguardando assinatura digital do locatário
                    </span>
                  )}
                </div>
                <div className="border-t border-slate-300 pt-1.5 text-center">
                  <p className="text-xs font-bold text-slate-900">
                    {fallbackCustomer.full_name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    LOCATÁRIO · CPF/CNPJ {fallbackCustomer.cpf_cnpj}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Modal de Pré-visualização e Impressão de PDF */}
      {pdfPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="PDF do Contrato"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-[1px]"
        >
          <div className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <span className="font-display text-sm font-bold text-slate-900">
                Contrato em PDF — {fallbackCustomer.full_name}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPdfPreviewUrl(null)}
                  aria-label="Fechar pré-visualização PDF"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <iframe
              ref={pdfIframeRef}
              title={`PDF do contrato de ${fallbackCustomer.full_name}`}
              src={pdfPreviewUrl}
              className="w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      )}

      {/* Modal de Checklist Online (Preparação / Entrega / Retirada) */}
      {activeChecklistMode &&
        onSaveDeliveryChecklist &&
        onUpdateRental && (
          <DeliveryChecklistModal
            isOpen
            mode={activeChecklistMode}
            rental={rental}
            customer={fallbackCustomer}
            toys={toys}
            settings={settings}
            existingRecord={activeChecklistRecord}
            profiles={profiles}
            currentOperator={currentOperator}
            onClose={() => setActiveChecklistMode(null)}
            onSaveDeliveryChecklist={onSaveDeliveryChecklist}
            onUpdateRental={onUpdateRental}
          />
        )}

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
