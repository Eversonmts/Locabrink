import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileSignature,
  MessageCircle,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import {
  buildPixCopyPastePayload,
  buildWhatsAppHref,
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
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
  onConfirmPixPayment?: (
    rentalId: string,
    mode: 'deposit' | 'full',
  ) => Promise<void>;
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

export function PublicSignView({
  rentalId,
  rentals,
  customers,
  toys,
  settings,
  onSaveSignature,
  onConfirmPixPayment,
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
  const [isConfirmingPix, setIsConfirmingPix] = useState(false);
  const [pixError, setPixError] = useState<string | null>(null);

  const [serverInfinitePayEnabled, setServerInfinitePayEnabled] = useState(false);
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
  const isPaymentRegistered =
    rental?.payment_status === 'partial' || rental?.payment_status === 'paid';
  const isReservationConfirmed =
    isAlreadySigned &&
    isPaymentRegistered &&
    rental?.status !== 'pending' &&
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

  const depositAmount = rental ? Number((rental.total_price * 0.5).toFixed(2)) : 0;
  const fullPixAmount = rental
    ? Number((rental.total_price * (1 - pixDiscountPct / 100)).toFixed(2))
    : 0;
  const selectedPixAmount = pixMode === 'deposit' ? depositAmount : fullPixAmount;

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

  const handleConfirmPix = async () => {
    if (!rental || !onConfirmPixPayment) return;
    setPixError(null);
    setIsConfirmingPix(true);
    try {
      await onConfirmPixPayment(rental.id, pixMode);
    } catch (err) {
      setPixError(
        err instanceof Error
          ? err.message
          : 'Não foi possível registrar o pagamento via Pix.',
      );
    } finally {
      setIsConfirmingPix(false);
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
            Verifique se o link do portal está completo ou entre em contato com {settings.company_name}.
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
  const pixReceiptWaHref = adminWaBase
    ? `${adminWaBase}?text=${encodeURIComponent(
        `Olá! Assinei o contrato e realizei o Pix (${
          pixMode === 'deposit' ? 'Sinal 50%' : 'Integral'
        } - ${formatBRL(selectedPixAmount)}) da reserva #${rental.id.slice(
          0,
          8,
        )} para ${formatRentalDatesLabel(rental)}.`,
      )}`
    : null;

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
        {/* Stepper do Portal: Assinatura -> Pagamento do Sinal/Pix -> Reserva Confirmada */}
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
              isPaymentRegistered
                ? 'bg-emerald-50 text-emerald-800'
                : isAlreadySigned
                  ? 'bg-[#2563eb]/10 text-[#2563eb]'
                  : 'bg-slate-50 text-slate-400'
            }`}
          >
            {isPaymentRegistered ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <QrCode className="h-4 w-4 shrink-0" />
            )}
            <div>
              <span className="block font-semibold">2. Sinal / Pix</span>
              <span className="text-[11px] opacity-85">
                {isPaymentRegistered
                  ? payStatusMeta.label
                  : isAlreadySigned
                    ? 'Pronto para pagamento'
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
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                <span>Reserva Confirmada</span>
              </span>
            ) : isAlreadySigned ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb]">
                <QrCode className="h-4 w-4" />
                <span>Aguardando Sinal / Pix</span>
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
                {customer.event_address ?? customer.address ?? 'A confirmar'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-slate-500">
                Valor Total Contratado
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                {formatBRL(rental.total_price)}
              </dd>
              <dd className="text-[11px] text-slate-500 tabular-nums">
                Sinal 50% para garantia: {formatBRL(depositAmount)}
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
              {rentalToys.map((toy) => (
                <li key={toy.id}>
                  {toy.name} ({toy.category})
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Etapa 1: Assinatura Digital (se ainda não assinou) */}
        {!isAlreadySigned && (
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
                  Após assinar, você será direcionado ao pagamento do sinal via Pix para confirmar sua reserva.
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
                <span>
                  Declaro que li e concordo integralmente com as cláusulas deste Contrato Oficial de Locação.
                </span>
              </label>

              <button
                type="submit"
                disabled={!signatureDataUrl || !acceptedTerms || isSubmitting}
                className="w-full rounded-lg bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting
                  ? 'Salvando assinatura...'
                  : 'Assinar Contrato e Avançar para o Pix'}
              </button>
            </form>
          </>
        )}

        {/* Resumo do Contrato Assinado + Download PDF (após Etapa 1) */}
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
                    Assinatura vinculada à reserva #{rental.id.slice(0, 8)}.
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

        {/* Etapa 2: Pagamento do Sinal / Pix */}
        {isAlreadySigned && !isPaymentRegistered && (
          <section
            aria-label="Pagamento do Sinal via Pix"
            className="space-y-5 rounded-xl border border-[#2563eb]/30 bg-white p-5 sm:p-6"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                  <QrCode className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Pagamento do Sinal via Pix
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Realize o pagamento do sinal de 50% (ou valor integral) para garantir a reserva na agenda.
                  </p>
                </div>
              </div>
            </div>

            {/* Opção Sinal 50% vs Quitação Integral */}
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
                  Sinal de Garantia (50%)
                </span>
                <span className="mt-1 block font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {formatBRL(depositAmount)}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  Restante ({formatBRL(rental.total_price - depositAmount)}) na entrega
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
                              <span className="text-emerald-700">Código Copiado</span>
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
                  Chave Pix não configurada pela unidade. Utilize o checkout online abaixo ou envie uma mensagem para nossa equipe.
                </div>
              )
            ) : !ipEnabled ? (
              <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4 text-xs text-slate-700">
                O pagamento online está temporariamente desabilitado. Combine a quitação diretamente com a equipe da unidade.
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
                        {pixMode === 'deposit' ? 'sinal (50%)' : 'valor integral'} online com confirmação automática.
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
                        : isSafeHttpsUrl(generatedIpUrl || rental.payment_link_url)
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

            <div className="flex flex-col gap-2.5 sm:flex-row">
              {onConfirmPixPayment && (
                <button
                  type="button"
                  disabled={isConfirmingPix}
                  onClick={handleConfirmPix}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#2563eb] px-4 py-3 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {isConfirmingPix
                      ? 'Confirmando pagamento...'
                      : 'Confirmar Pagamento do Sinal / Pix'}
                  </span>
                </button>
              )}

              {pixReceiptWaHref && (
                <a
                  href={pixReceiptWaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Enviar Comprovante</span>
                  <ExternalLink className="h-3 w-3 opacity-80" />
                </a>
              )}
            </div>
          </section>
        )}

        {/* Etapa 3: Reserva Confirmada */}
        {isAlreadySigned && isPaymentRegistered && (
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
                  Contrato assinado e pagamento ({payStatusMeta.label}) registrado. Sua(s) data(s){' '}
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
