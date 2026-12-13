import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  FileSignature,
  FileText,
  MessageCircle,
  QrCode,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  buildPixCopyPastePayload,
  buildWhatsAppHref,
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import {
  getInfinitePayStatus,
  isSafeHttpsUrl,
  type VerifyInfinitePayResult,
} from '../../lib/infinitepay';
import { interpolateContractTemplate } from '../../lib/documentTemplates';
import { downloadRentalDocumentPdf } from '../../lib/pdfGenerator';
import type { Customer, Rental, Settings, Toy } from '../../types/database';
import { SignatureCanvas } from '../sign/SignatureCanvas';
import {
  getBrandThemeStyle,
  StorefrontBrandLogo,
} from '../storefront/BrandIdentity';
import { FloatingWhatsAppButton } from '../storefront/FloatingWhatsAppButton';

interface PublicSignViewProps {
  rentalId: string;
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  settings: Settings;
  onSaveSignature: (rentalId: string, signatureDataUrl: string) => Promise<void>;
  onSubmitPaymentReceipt: (
    rentalId: string,
    file: File,
  ) => Promise<{ receiptUrl: string; informedAt: string }>;
  onCreateInfinitePayLink?: (
    rentalId: string,
    mode: 'deposit' | 'full',
  ) => Promise<string>;
  onVerifyInfinitePayReturn?: (params: {
    rentalId: string;
    orderNsu: string;
    transactionNsu: string;
    slug: string;
  }) => Promise<VerifyInfinitePayResult>;
  onOpenClientPortal?: () => void;
  onOpenCatalog?: () => void;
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

export function PublicSignView({
  rentalId,
  rentals,
  customers,
  toys,
  settings,
  onSaveSignature,
  onSubmitPaymentReceipt,
  onCreateInfinitePayLink,
  onVerifyInfinitePayReturn,
  onOpenClientPortal,
  onOpenCatalog,
}: PublicSignViewProps) {
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pixMode, setPixMode] = useState<'deposit' | 'full'>('deposit');
  const [copiedPixKey, setCopiedPixKey] = useState(false);
  const [copiedPixCode, setCopiedPixCode] = useState(false);
  const [pixError, setPixError] = useState<string | null>(null);

  const [selectedReceiptFile, setSelectedReceiptFile] = useState<File | null>(
    null,
  );
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);
  const [receiptSuccessNotice, setReceiptSuccessNotice] = useState<
    string | null
  >(null);

  const [serverInfinitePayEnabled, setServerInfinitePayEnabled] =
    useState(false);
  const [generatedIpUrl, setGeneratedIpUrl] = useState<string | null>(null);
  const [isGeneratingIpLink, setIsGeneratingIpLink] = useState(false);
  const [isVerifyingReturn, setIsVerifyingReturn] = useState(false);
  const [ipReturnNotice, setIpReturnNotice] = useState<string | null>(null);

  const rental = rentals.find((r) => r.id === rentalId) ?? null;
  const customer = rental
    ? customers.find((c) => c.id === rental.customer_id) ?? null
    : null;

  const rentalToys = useMemo(() => {
    if (!rental) return [];
    const toyMap = new Map(toys.map((t) => [t.id, t]));
    return rental.toy_ids
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [rental, toys]);

  const isAlreadySigned = Boolean(rental?.signature_url);
  const isReceiptSubmitted = rental?.payment_status === 'receipt_submitted';
  const isPaymentValidated =
    rental?.payment_status === 'deposit_paid' ||
    rental?.payment_status === 'partial' ||
    rental?.payment_status === 'paid';
  const isReservationConfirmed =
    isAlreadySigned &&
    isPaymentValidated &&
    rental?.status !== 'pending' &&
    rental?.status !== 'pendente_analise' &&
    rental?.status !== 'cancelled';

  const pixConfig = settings.payment_gateways_config.pix;
  const pixEnabled =
    settings.active_payment_methods?.pix_manual ?? pixConfig.enabled;
  const ipEnabled =
    settings.active_payment_methods?.infinitepay_checkout ??
    Boolean(
      settings.payment_gateways_config.infinitepay?.enabled ||
        settings.enable_infinitepay ||
        serverInfinitePayEnabled,
    );
  const pixKey = settings.pix_key?.trim() || pixConfig.key_label?.trim() || '';
  const pixBeneficiary =
    settings.pix_beneficiary?.trim() ||
    settings.unit_name?.trim() ||
    settings.company_name;
  const pixDiscountPct = pixConfig.discount_percent ?? 0;

  const { depositPercentage, depositAmount, remainingBalance } = rental
    ? resolveRentalDepositBreakdown(rental, settings.default_deposit_percentage)
    : { depositPercentage: 30, depositAmount: 0, remainingBalance: 0 };

  const fullPixAmount = rental
    ? Number((rental.total_price * (1 - pixDiscountPct / 100)).toFixed(2))
    : 0;
  const selectedPixAmount =
    pixMode === 'deposit' ? depositAmount : fullPixAmount;

  const pixCopyPaste = useMemo(() => {
    if (!rental) return '';
    if (settings.pix_copy_paste?.trim()) {
      return settings.pix_copy_paste.trim();
    }
    if (!pixKey) return '';
    return buildPixCopyPastePayload({
      pixKey,
      merchantName: pixBeneficiary,
      amount: selectedPixAmount,
      referenceId: `LB${rental.id.slice(0, 8)}`,
    });
  }, [
    rental,
    settings.pix_copy_paste,
    pixKey,
    pixBeneficiary,
    selectedPixAmount,
  ]);

  useEffect(() => {
    let active = true;
    void getInfinitePayStatus().then((status) => {
      if (active && status?.enabled) {
        setServerInfinitePayEnabled(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !rental || !onVerifyInfinitePayReturn) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const orderNsu = params.get('order_nsu')?.trim() || '';
    const transactionNsu = params.get('transaction_nsu')?.trim() || '';
    const slug =
      params.get('slug')?.trim() ||
      params.get('invoice_slug')?.trim() ||
      '';

    if (!orderNsu || !transactionNsu || !slug) {
      return;
    }

    let active = true;
    setIsVerifyingReturn(true);
    setPixError(null);

    void onVerifyInfinitePayReturn({
      rentalId: rental.id,
      orderNsu,
      transactionNsu,
      slug,
    })
      .then((res) => {
        if (!active) return;
        if (res.paid) {
          setIpReturnNotice(
            'Pagamento confirmado com sucesso pela InfinitePay! Sua reserva está garantida.',
          );
        } else if (res.error) {
          setPixError(res.error);
        }
      })
      .finally(() => {
        if (active) setIsVerifyingReturn(false);
      });

    return () => {
      active = false;
    };
  }, [rental?.id, onVerifyInfinitePayReturn]);

  const handleConfirmSignature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rental || !signatureDataUrl || !acceptedTerms) return;

    setError(null);
    setIsSubmitting(true);
    try {
      await onSaveSignature(rental.id, signatureDataUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a assinatura.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUploadReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rental || !selectedReceiptFile) return;

    setPixError(null);
    setReceiptSuccessNotice(null);
    setIsUploadingReceipt(true);
    try {
      await onSubmitPaymentReceipt(rental.id, selectedReceiptFile);
      setSelectedReceiptFile(null);
      setReceiptSuccessNotice(
        'Comprovante enviado com sucesso! Nossa equipe fará a conferência para confirmar sua reserva.',
      );
    } catch (err) {
      setPixError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar o comprovante de pagamento.',
      );
    } finally {
      setIsUploadingReceipt(false);
    }
  };

  const handleGenerateInfinitePay = async () => {
    if (!rental || !onCreateInfinitePayLink) return;
    setPixError(null);
    setIsGeneratingIpLink(true);
    try {
      const url = await onCreateInfinitePayLink(rental.id, pixMode);
      setGeneratedIpUrl(url);
    } catch (err) {
      setPixError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar o link de checkout InfinitePay.',
      );
    } finally {
      setIsGeneratingIpLink(false);
    }
  };

  const copyText = async (text: string, which: 'key' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'key') {
        setCopiedPixKey(true);
        setTimeout(() => setCopiedPixKey(false), 2500);
      } else {
        setCopiedPixCode(true);
        setTimeout(() => setCopiedPixCode(false), 2500);
      }
    } catch {
      setCopiedPixKey(false);
      setCopiedPixCode(false);
    }
  };

  if (!rental || !customer) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f8fafc] px-4 py-12">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center">
          <h1 className="font-display text-lg font-bold text-slate-900">
            Reserva não localizada
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Verifique se o link do portal está completo ou entre em contato com{' '}
            {settings.company_name}.
          </p>
          <div className="mt-5 flex items-center justify-center gap-2">
            {onOpenCatalog && (
              <button
                type="button"
                onClick={onOpenCatalog}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <span>Ver Catálogo</span>
              </button>
            )}
            {onOpenClientPortal && (
              <button
                type="button"
                onClick={onOpenClientPortal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Meus Contratos</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const adminWaBase = buildWhatsAppHref(settings.whatsapp_number ?? '');
  const rentalStatusMeta = RENTAL_STATUS_META[rental.status];
  const payStatusMeta = PAYMENT_STATUS_META[rental.payment_status];

  return (
    <div
      style={getBrandThemeStyle(settings.primary_color)}
      className="min-h-screen bg-[#f8fafc] pb-20 text-slate-900"
    >
      <header className="border-b border-slate-200 bg-white">
        <div
          className="h-1 w-full"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        />
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <StorefrontBrandLogo
              logoUrl={settings.logo_url}
              companyName={settings.company_name}
              primaryColor={settings.primary_color}
              size="sm"
            />
            <div>
              <span className="font-display text-base font-bold text-slate-900">
                {settings.company_name}
              </span>
              <span className="block text-[11px] text-slate-500">
                Portal da Reserva #{rental.id.slice(0, 8)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onOpenCatalog && (
              <button
                type="button"
                onClick={onOpenCatalog}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Catálogo
              </button>
            )}
            {onOpenClientPortal && (
              <button
                type="button"
                onClick={onOpenClientPortal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2563eb]/30 bg-[#2563eb]/5 px-3 py-1.5 text-xs font-semibold text-[#2563eb] hover:bg-[#2563eb]/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Meus Contratos</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* Stepper do Portal: Assinatura -> Comprovante do Sinal -> Reserva Confirmada */}
        <nav
          aria-label="Etapas de confirmação da reserva"
          className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3"
        >
          <div
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs ${
              isAlreadySigned
                ? 'bg-emerald-50 text-emerald-800'
                : 'bg-[#2563eb]/10 text-[#2563eb]'
            }`}
          >
            {isAlreadySigned ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <FileSignature className="h-4 w-4 shrink-0" />
            )}
            <div>
              <span className="block font-semibold">1. Assinatura Digital</span>
              <span className="text-[11px] opacity-85">
                {isAlreadySigned ? 'Contrato assinado' : 'Aguardando assinatura'}
              </span>
            </div>
          </div>

          <div
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs ${
              isPaymentValidated
                ? 'bg-emerald-50 text-emerald-800'
                : isReceiptSubmitted
                  ? 'bg-amber-50 text-amber-800'
                  : isAlreadySigned
                    ? 'bg-[#2563eb]/10 text-[#2563eb]'
                    : 'bg-slate-50 text-slate-400'
            }`}
          >
            {isPaymentValidated ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : isReceiptSubmitted ? (
              <Clock className="h-4 w-4 shrink-0 text-amber-600" />
            ) : (
              <QrCode className="h-4 w-4 shrink-0" />
            )}
            <div>
              <span className="block font-semibold">
                2. Sinal ({depositPercentage}%) & Comprovante
              </span>
              <span className="text-[11px] opacity-85">
                {isPaymentValidated
                  ? payStatusMeta.label
                  : isReceiptSubmitted
                    ? 'Em análise pela equipe'
                    : isAlreadySigned
                      ? 'Anexar comprovante'
                      : 'Após assinatura'}
              </span>
            </div>
          </div>

          <div
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs ${
              isReservationConfirmed
                ? 'bg-emerald-50 text-emerald-800'
                : 'bg-slate-50 text-slate-400'
            }`}
          >
            <CalendarCheck2
              className={`h-4 w-4 shrink-0 ${
                isReservationConfirmed ? 'text-emerald-600' : ''
              }`}
            />
            <div>
              <span className="block font-semibold">3. Reserva Confirmada</span>
              <span className="text-[11px] opacity-85">
                {isReservationConfirmed ? 'Data garantida' : rentalStatusMeta.label}
              </span>
            </div>
          </div>
        </nav>

        {/* Resumo da Reserva */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h1 className="font-display text-xl font-bold text-slate-900">
                Contrato Oficial e Confirmação
              </h1>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                Reserva #{rental.id.slice(0, 8)} · {rentalStatusMeta.label}
              </p>
            </div>

            {isReservationConfirmed ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                <span>Reserva Confirmada</span>
              </span>
            ) : isAlreadySigned && isReceiptSubmitted ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
                <Clock className="h-3.5 w-3.5 text-amber-700" />
                <span>Contrato Assinado — Comprovante em Análise pela Equipe</span>
              </span>
            ) : isAlreadySigned ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb]">
                <QrCode className="h-4 w-4" />
                <span>Aguardando Comprovante do Sinal</span>
              </span>
            ) : (
              <span className="text-xs font-semibold text-amber-700">
                Aguardando sua assinatura
              </span>
            )}
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Locatário</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">
                {customer.full_name}
              </dd>
              <dd className="font-mono text-xs text-slate-600">
                CPF/CNPJ: {customer.cpf_cnpj}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-slate-500">
                Data(s) e Horário do Evento
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                {formatRentalDatesLabel(rental)} ·{' '}
                {formatTimeRange(rental.start_date, rental.end_date)}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-slate-500">
                Local de Entrega / Montagem
              </dt>
              <dd className="mt-0.5 text-slate-700">
                {rental.event_address ??
                  customer.event_address ??
                  customer.address ??
                  'A confirmar'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-slate-500">
                Valor Total Contratado
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                {formatBRL(rental.total_price)}
              </dd>
              <dd className="text-[11px] text-slate-600 tabular-nums">
                Sinal ({depositPercentage}%) para garantia:{' '}
                <strong className="font-mono text-slate-900">
                  {formatBRL(depositAmount)}
                </strong>{' '}
                · Saldo na entrega:{' '}
                <strong className="font-mono text-slate-900">
                  {formatBRL(remainingBalance)}
                </strong>
              </dd>
              {((Number(rental.extra_hours ?? 0) > 0 &&
                Number(rental.extra_hour_rate ?? 0) > 0) ||
                Number(rental.discount_amount ?? 0) > 0) && (
                <dd className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  {Number(rental.extra_hours ?? 0) > 0 &&
                  Number(rental.extra_hour_rate ?? 0) > 0
                    ? `Inclui ${Number(rental.extra_hours ?? 0)}h extra(s) (+${formatBRL(
                        Number(rental.extra_hours ?? 0) *
                          Number(rental.extra_hour_rate ?? 0),
                      )})`
                    : ''}
                  {Number(rental.extra_hours ?? 0) > 0 &&
                  Number(rental.extra_hour_rate ?? 0) > 0 &&
                  Number(rental.discount_amount ?? 0) > 0
                    ? ' · '
                    : ''}
                  {Number(rental.discount_amount ?? 0) > 0
                    ? `Desconto (-${formatBRL(
                        Number(rental.discount_amount ?? 0),
                      )})`
                    : ''}
                </dd>
              )}
            </div>
          </dl>

          <div className="mt-4 border-t border-slate-100 pt-4">
            <h2 className="text-xs font-semibold text-slate-500">
              Brinquedos e Equipamentos Inclusos
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-800">
              {rentalToys.map((toy) => {
                const qty = Math.max(
                  1,
                  Math.round(Number(rental.items_quantities?.[toy.id] ?? 1)),
                );
                return (
                  <li key={toy.id}>
                    {qty > 1 ? `${qty}x ` : ''}
                    {toy.name} ({toy.category})
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* Etapa 0: Solicitação ainda em análise pela equipe */}
        {rental.status === 'pendente_analise' && (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <div className="space-y-1.5">
                <h2 className="font-display text-base font-bold text-amber-950">
                  Solicitação em Análise pela Equipe {settings.company_name}
                </h2>
                <p className="text-xs leading-relaxed text-amber-900">
                  Recebemos o seu pedido de orçamento/reserva. Assim que nossa equipe aceitar a solicitação e liberar o contrato, a assinatura digital e o envio do sinal ficarão disponíveis automaticamente aqui.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Etapa 1: Leitura e Assinatura Digital (se ainda não assinou e contrato já foi liberado) */}
        {rental.status !== 'pendente_analise' && !isAlreadySigned && (
          <>
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Cláusulas e Condições da Locação
              </h2>
              <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                {interpolateContractTemplate(
                  settings.pre_rental_contract_template ||
                    settings.default_contract_clause,
                  {
                    rental,
                    customer,
                    toys: rentalToys,
                    settings,
                  },
                )}
              </div>
            </section>

            <form
              onSubmit={handleConfirmSignature}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
            >
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#2563eb]" />
                <span>
                  Após assinar o contrato, anexe o comprovante do sinal ({depositPercentage}%) para validação da nossa equipe.
                </span>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
                >
                  {error}
                </div>
              )}

              <SignatureCanvas
                onChange={setSignatureDataUrl}
                disabled={isSubmitting}
              />

              <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <span>Li e concordo com todos os termos deste contrato</span>
              </label>

              <button
                type="submit"
                disabled={!signatureDataUrl || !acceptedTerms || isSubmitting}
                className="w-full rounded-lg bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting
                  ? 'Salvando assinatura...'
                  : 'Confirmar Assinatura Digital'}
              </button>
            </form>
          </>
        )}

        {/* Resumo do Contrato Assinado + Download PDF */}
        {isAlreadySigned && (
          <section className="rounded-xl border border-emerald-200 bg-white p-5 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Contrato Assinado Digitalmente
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Assinatura vinculada à reserva #{rental.id.slice(0, 8)}
                    {rental.contract_signed_at || rental.signed_at
                      ? ` em ${formatDateTimePtBR(
                          rental.contract_signed_at || rental.signed_at,
                        )}`
                      : ''}
                    .
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  downloadRentalDocumentPdf({
                    docType: 'contract',
                    rental,
                    customer,
                    toys: rentalToys,
                    settings,
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Baixar Contrato em PDF</span>
              </button>
            </div>

            {rental.signature_url?.startsWith('data:image/png;base64,') ||
            rental.signature_url?.startsWith('http') ? (
              <div className="mt-4 rounded-lg border border-slate-200 bg-[#f8fafc] p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Assinatura registrada:
                </span>
                <img
                  src={rental.signature_url}
                  alt={`Assinatura de ${customer.full_name}`}
                  referrerPolicy="no-referrer"
                  className="mt-1.5 h-20 max-w-full object-contain"
                />
              </div>
            ) : null}
          </section>
        )}

        {/* Banner amarelo/âmbar enquanto comprovante estiver em análise pela equipe */}
        {isAlreadySigned && isReceiptSubmitted && (
          <section
            aria-label="Comprovante em análise pela equipe"
            className="space-y-4 rounded-xl border border-amber-300 bg-amber-50 p-5 sm:p-6"
          >
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
              <div className="flex-1 space-y-1">
                <span className="inline-flex items-center rounded-md bg-amber-200/70 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                  Comprovante Enviado — Aguardando Conferência
                </span>
                <h2 className="font-display text-base font-bold text-amber-950">
                  Contrato Assinado — Comprovante em Análise pela Equipe
                </h2>
                <p className="text-xs leading-relaxed text-amber-900">
                  Recebemos o seu comprovante{' '}
                  {rental.payment_informed_at
                    ? `em ${formatDateTimePtBR(rental.payment_informed_at)}`
                    : ''}
                  . Nossa equipe financeira está conferindo o recebimento para confirmar oficialmente a sua data.
                </p>
              </div>
            </div>

            {isSafeHttpOrHttpsUrl(rental.payment_receipt_url) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  {isPdfUrl(rental.payment_receipt_url) ? (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                      <FileText className="h-5 w-5" />
                    </div>
                  ) : (
                    <img
                      src={rental.payment_receipt_url}
                      alt="Comprovante enviado"
                      referrerPolicy="no-referrer"
                      className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover"
                    />
                  )}
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-slate-900">
                      Comprovante anexado
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      Aguardando validação da equipe
                    </span>
                  </div>
                </div>
                <a
                  href={rental.payment_receipt_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Visualizar Comprovante</span>
                </a>
              </div>
            )}

            <form
              onSubmit={handleUploadReceipt}
              className="space-y-3 rounded-lg border border-amber-200 bg-white/80 p-4"
            >
              <label
                htmlFor="sign-replace-receipt"
                className="block text-xs font-semibold text-slate-800"
              >
                Precisa substituir ou enviar outro comprovante? (Imagem ou PDF)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  id="sign-replace-receipt"
                  type="file"
                  accept="image/*,.pdf,application/pdf"
                  disabled={isUploadingReceipt}
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setSelectedReceiptFile(f);
                    setPixError(null);
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-100"
                />
                {selectedReceiptFile && (
                  <button
                    type="submit"
                    disabled={isUploadingReceipt}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      {isUploadingReceipt ? 'Enviando...' : 'Reenviar Comprovante'}
                    </span>
                  </button>
                )}
              </div>
            </form>
          </section>
        )}

        {/* Etapa 2: Dados do Sinal via Pix e Upload Obrigatório de Comprovante (sem botão de auto-confirmação "Pago") */}
        {isAlreadySigned && !isPaymentValidated && !isReceiptSubmitted && (
          <section
            aria-label="Pagamento do Sinal e Envio de Comprovante"
            className="space-y-5 rounded-xl border border-[#2563eb]/30 bg-white p-5 sm:p-6"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                  <QrCode className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Pagamento do Sinal ({depositPercentage}%) & Envio de Comprovante
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Realize o pagamento do sinal de {depositPercentage}% (ou valor integral) e anexe o comprovante abaixo para conferência da nossa equipe.
                  </p>
                </div>
              </div>
            </div>

            {/* Opção Sinal configurado vs Quitação Integral */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPixMode('deposit')}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  pixMode === 'deposit'
                    ? 'border-[#2563eb] bg-[#2563eb]/5'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="block text-xs font-semibold text-slate-700">
                  Sinal de Garantia ({depositPercentage}%)
                </span>
                <span className="mt-1 block font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {formatBRL(depositAmount)}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  Restante ({formatBRL(remainingBalance)}) na entrega
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPixMode('full')}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  pixMode === 'full'
                    ? 'border-[#2563eb] bg-[#2563eb]/5'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="block text-xs font-semibold text-slate-700">
                  Pagamento Integral Pix
                  {pixDiscountPct > 0 ? ` (-${pixDiscountPct}%)` : ''}
                </span>
                <span className="mt-1 block font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {formatBRL(fullPixAmount)}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  Quitação total antecipada
                </span>
              </button>
            </div>

            {/* Dados Pix (Chave + Pix Copia e Cola) */}
            {pixEnabled ? (
              pixKey || pixCopyPaste ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block text-[11px] font-medium text-slate-500">
                        Chave Pix · Titular: {pixBeneficiary}
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-900">
                        {pixKey || 'Utilize o código Copia e Cola abaixo'}
                      </span>
                    </div>
                    {pixKey && (
                      <button
                        type="button"
                        onClick={() => copyText(pixKey, 'key')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {copiedPixKey ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-emerald-700">Chave Copiada</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar Chave</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {pixCopyPaste && (
                    <div className="border-t border-slate-200 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-500">
                          Pix Copia e Cola ({formatBRL(selectedPixAmount)})
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(pixCopyPaste, 'code')}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb] hover:underline"
                        >
                          {copiedPixCode ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              <span className="text-emerald-700">
                                Código Copiado
                              </span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copiar Código Pix</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="mt-1.5 break-all rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-600">
                        {pixCopyPaste}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900">
                  Chave Pix não configurada pela unidade. Utilize o checkout online ou anexe o comprovante após combinar com nossa equipe.
                </div>
              )
            ) : !ipEnabled ? (
              <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4 text-xs text-slate-700">
                Combine os dados da transferência com a equipe e anexe o comprovante do sinal abaixo para conferência.
              </div>
            ) : null}

            {isVerifyingReturn && (
              <div className="rounded-lg border border-[#2563eb]/30 bg-[#2563eb]/5 px-4 py-3 text-xs font-medium text-[#2563eb]">
                Validando confirmação do pagamento junto à InfinitePay...
              </div>
            )}

            {ipReturnNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                {ipReturnNotice}
              </div>
            )}

            {ipEnabled && onCreateInfinitePayLink && (
              <div className="space-y-3 rounded-xl border border-[#2563eb]/30 bg-[#2563eb]/5 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-[#2563eb]" />
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">
                        Checkout Online InfinitePay (Pix ou Cartão até 12x)
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Gere o link seguro da InfinitePay para pagar o{' '}
                        {pixMode === 'deposit'
                          ? `sinal (${depositPercentage}%)`
                          : 'valor integral'}{' '}
                        online com confirmação automática.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isGeneratingIpLink}
                    onClick={() => void handleGenerateInfinitePay()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 whitespace-nowrap"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>
                      {isGeneratingIpLink
                        ? 'Gerando Checkout...'
                        : isSafeHttpsUrl(
                              generatedIpUrl || rental.payment_link_url,
                            )
                          ? 'Atualizar Link InfinitePay'
                          : 'Pagar via InfinitePay'}
                    </span>
                  </button>
                </div>

                {isSafeHttpsUrl(generatedIpUrl || rental.payment_link_url) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2563eb]/20 bg-white px-3.5 py-2.5">
                    <span className="text-xs font-medium text-slate-700">
                      Link de checkout InfinitePay pronto para pagamento:
                    </span>
                    <a
                      href={(generatedIpUrl || rental.payment_link_url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <span>Abrir Checkout InfinitePay</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                )}
              </div>
            )}

            {pixError && (
              <div
                role="alert"
                className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
              >
                {pixError}
              </div>
            )}

            {receiptSuccessNotice && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
                {receiptSuccessNotice}
              </div>
            )}

            {/* Anexar Comprovante de Pagamento (Sinal) — única ação manual permitida ao cliente */}
            <form
              onSubmit={handleUploadReceipt}
              className="space-y-3 rounded-xl border-2 border-dashed border-[#2563eb]/40 bg-[#f8fafc] p-4"
            >
              <div className="flex items-start gap-2.5">
                <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-[#2563eb]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Anexar Comprovante de Pagamento (Sinal)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Envie a imagem (JPG, PNG, WEBP) ou PDF do comprovante bancário do sinal ({formatBRL(depositAmount)}). O status será atualizado após conferência da equipe.
                  </p>
                </div>
              </div>

              <input
                id="sign-receipt-file-input"
                type="file"
                accept="image/*,.pdf,application/pdf"
                disabled={isUploadingReceipt}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedReceiptFile(file);
                  setPixError(null);
                }}
                className="block w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#2563eb]/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2563eb] hover:file:bg-[#2563eb]/20"
              />

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="submit"
                  disabled={!selectedReceiptFile || isUploadingReceipt}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" />
                  <span>
                    {isUploadingReceipt
                      ? 'Enviando comprovante...'
                      : 'Enviar Comprovante para Conferência'}
                  </span>
                </button>

                {adminWaBase && (
                  <a
                    href={adminWaBase}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>Dúvidas no WhatsApp</span>
                  </a>
                )}
              </div>
            </form>
          </section>
        )}

        {/* Etapa 3: Reserva Confirmada (após validação do admin ou InfinitePay) */}
        {isAlreadySigned && isPaymentValidated && (
          <section
            aria-label="Reserva Confirmada"
            className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-6"
          >
            <div className="flex items-start gap-3">
              <CalendarCheck2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              <div className="flex-1">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Reserva Confirmada!
                </h2>
                <p className="mt-1 text-sm text-slate-700">
                  Contrato assinado e pagamento ({payStatusMeta.label}) validado. Sua(s) data(s){' '}
                  <strong className="font-mono">
                    {formatRentalDatesLabel(rental)}
                  </strong>{' '}
                  estão garantidas na agenda da {settings.company_name}.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      downloadRentalDocumentPdf({
                        docType: 'contract',
                        rental,
                        customer,
                        toys: rentalToys,
                        settings,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Baixar Contrato Final (PDF)</span>
                  </button>

                  {adminWaBase && (
                    <a
                      href={adminWaBase}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>Falar com a Equipe</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      <FloatingWhatsAppButton
        whatsappNumber={settings.whatsapp_number}
        companyName={settings.company_name}
      />
    </div>
  );
}
