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
  Eye,
  FileCheck2,
  FileSignature,
  FileText,
  LogOut,
  MessageCircle,
  QrCode,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import {
  buildPixCopyPastePayload,
  buildWhatsAppHref,
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  isValidCpfCnpjLength,
  isValidWhatsAppPhone,
  maskCpfCnpj,
  maskWhatsAppPhone,
  PAYMENT_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import { interpolateContractTemplate } from '../../lib/documentTemplates';
import {
  createRentalDocumentPdfBlobUrl,
  downloadRentalDocumentPdf,
} from '../../lib/pdfGenerator';
import { lookupCustomerByCpfSupabase } from '../../hooks/useCustomers';
import { getInfinitePayStatus, isSafeHttpsUrl } from '../../lib/infinitepay';
import { resolveRentalPricingForDisplay } from '../../lib/rentalScheduling';
import { ensureSupabaseClient, getSupabaseClient } from '../../lib/supabase';
import type { Customer, Rental, Settings, Toy } from '../../types/database';
import { SignatureCanvas } from '../sign/SignatureCanvas';
import {
  getBrandThemeStyle,
  StorefrontBrandLogo,
} from '../storefront/BrandIdentity';
import { FloatingWhatsAppButton } from '../storefront/FloatingWhatsAppButton';
import { ToyMedia } from '../ui/ToyMedia';

interface ClientContractsPortalViewProps {
  toys: Toy[];
  rentals: Rental[];
  customers: Customer[];
  settings: Settings;
  initialCpf?: string;
  initialPhone?: string;
  onSaveSignature: (rentalId: string, signatureDataUrl: string) => Promise<void>;
  onSubmitPaymentReceipt: (
    rentalId: string,
    file: File,
  ) => Promise<{ receiptUrl: string; informedAt: string }>;
  onCreateInfinitePayLink?: (
    rentalId: string,
    mode: 'deposit' | 'full',
  ) => Promise<string>;
  onOpenCatalog: () => void;
  onOpenSignRoute?: (rentalId: string) => void;
}

type PortalStage =
  | 'analysis'
  | 'awaiting_signature'
  | 'awaiting_pix'
  | 'receipt_analysis'
  | 'confirmed'
  | 'cancelled';

function resolvePortalStage(rental: Rental): PortalStage {
  if (rental.status === 'cancelled') return 'cancelled';
  if (rental.status === 'pendente_analise') return 'analysis';
  if (!rental.signature_url) return 'awaiting_signature';
  if (rental.payment_status === 'receipt_submitted') return 'receipt_analysis';
  if (rental.payment_status === 'unpaid') return 'awaiting_pix';
  return 'confirmed';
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

export function ClientContractsPortalView({
  toys,
  rentals,
  customers,
  settings,
  initialCpf = '',
  initialPhone = '',
  onSaveSignature,
  onSubmitPaymentReceipt,
  onCreateInfinitePayLink,
  onOpenCatalog,
  onOpenSignRoute,
}: ClientContractsPortalViewProps) {
  const [cpfInput, setCpfInput] = useState(
    initialCpf ? maskCpfCnpj(initialCpf) : '',
  );
  const [phoneInput, setPhoneInput] = useState(
    initialPhone ? maskWhatsAppPhone(initialPhone) : '',
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const [verifiedCustomer, setVerifiedCustomer] = useState<Customer | null>(
    null,
  );
  const [remoteCustomerRentals, setRemoteCustomerRentals] = useState<
    Rental[] | null
  >(null);

  const [signingRentalId, setSigningRentalId] = useState<string | null>(null);
  const [sigDataUrl, setSigDataUrl] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isSavingSig, setIsSavingSig] = useState(false);
  const [sigError, setSigError] = useState<string | null>(null);

  const [pixModeByRental, setPixModeByRental] = useState<
    Record<string, 'deposit' | 'full'>
  >({});
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  const [receiptFileByRental, setReceiptFileByRental] = useState<
    Record<string, File | null>
  >({});
  const [uploadingReceiptId, setUploadingReceiptId] = useState<string | null>(
    null,
  );
  const [receiptErrorByRental, setReceiptErrorByRental] = useState<
    Record<string, string>
  >({});
  const [receiptSuccessByRental, setReceiptSuccessByRental] = useState<
    Record<string, string>
  >({});

  const [serverIpEnabled, setServerIpEnabled] = useState(false);
  const [generatingIpId, setGeneratingIpId] = useState<string | null>(null);
  const [ipLinksByRental, setIpLinksByRental] = useState<Record<string, string>>(
    {},
  );
  const [ipErrorByRental, setIpErrorByRental] = useState<Record<string, string>>(
    {},
  );
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (initialCpf) setCpfInput(maskCpfCnpj(initialCpf));
    if (initialPhone) setPhoneInput(maskWhatsAppPhone(initialPhone));
  }, [initialCpf, initialPhone]);

  useEffect(() => {
    let active = true;
    void getInfinitePayStatus().then((status) => {
      if (active && status?.enabled) {
        setServerIpEnabled(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  useEffect(() => {
    if (initialCpf && initialPhone && !verifiedCustomer) {
      const docDigits = initialCpf.replace(/\D/g, '');
      const phoneDigits = initialPhone.replace(/\D/g, '');
      const matched = customers.find(
        (c) =>
          (c.cpf || c.cpf_cnpj).replace(/\D/g, '') === docDigits &&
          c.phone.replace(/\D/g, '').slice(-8) === phoneDigits.slice(-8),
      );
      if (matched) {
        setVerifiedCustomer(matched);
      }
    }
  }, [initialCpf, initialPhone, customers, verifiedCustomer]);

  const customerRentals = useMemo(() => {
    if (!verifiedCustomer) return [];
    const localMatches = rentals.filter(
      (r) => r.customer_id === verifiedCustomer.id,
    );
    if (!remoteCustomerRentals) return localMatches;

    const mergedMap = new Map<string, Rental>();
    remoteCustomerRentals.forEach((r) => mergedMap.set(r.id, r));
    localMatches.forEach((r) => mergedMap.set(r.id, r));
    return Array.from(mergedMap.values()).sort((a, b) =>
      b.start_date.localeCompare(a.start_date),
    );
  }, [verifiedCustomer, rentals, remoteCustomerRentals]);

  const handlePortalLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!isValidCpfCnpjLength(cpfInput)) {
      setAuthError('Informe um CPF ou CNPJ válido.');
      return;
    }
    if (!isValidWhatsAppPhone(phoneInput)) {
      setAuthError('Informe o telefone/WhatsApp com DDD utilizado no cadastro.');
      return;
    }

    const docDigits = cpfInput.replace(/\D/g, '');
    const phoneDigits = phoneInput.replace(/\D/g, '');
    setIsSearching(true);

    try {
      const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
      if (supabase) {
        const { data, error: rpcError } = await supabase.rpc(
          'get_customer_portal_contracts',
          {
            p_cpf_cnpj: cpfInput,
            p_phone: phoneInput,
          },
        );
        if (!rpcError && data && typeof data === 'object') {
          const payload = data as {
            customer: Customer | null;
            rentals: Rental[];
          };
          if (payload.customer) {
            setVerifiedCustomer({
              ...payload.customer,
              cpf_cnpj:
                payload.customer.cpf || payload.customer.cpf_cnpj || cpfInput,
            });
            setRemoteCustomerRentals(
              (payload.rentals ?? []).map((r) => ({
                ...r,
                total_price: Number(r.total_price),
                extra_hours: Number(r.extra_hours ?? 0),
                extra_hour_rate: Number(r.extra_hour_rate ?? 0),
                discount_amount: Number(r.discount_amount ?? 0),
              })),
            );
            return;
          }
        }

        const remoteCustomer = await lookupCustomerByCpfSupabase(cpfInput);
        if (
          remoteCustomer &&
          remoteCustomer.phone.replace(/\D/g, '').slice(-8) ===
            phoneDigits.slice(-8)
        ) {
          const { data: remoteRentals } = await supabase
            .from('rentals')
            .select('*')
            .eq('customer_id', remoteCustomer.id)
            .order('start_date', { ascending: false })
            .returns<Rental[]>();

          setVerifiedCustomer(remoteCustomer);
          setRemoteCustomerRentals(
            (remoteRentals ?? []).map((r) => ({
              ...r,
              total_price: Number(r.total_price),
              extra_hours: Number(r.extra_hours ?? 0),
              extra_hour_rate: Number(r.extra_hour_rate ?? 0),
              discount_amount: Number(r.discount_amount ?? 0),
            })),
          );
          return;
        }
      }

      const localCustomer = customers.find(
        (c) =>
          (c.cpf || c.cpf_cnpj).replace(/\D/g, '') === docDigits &&
          c.phone.replace(/\D/g, '').slice(-8) === phoneDigits.slice(-8),
      );

      if (!localCustomer) {
        setAuthError(
          'Não encontramos reservas para a combinação de CPF/CNPJ e Telefone informada.',
        );
        return;
      }

      setVerifiedCustomer(localCustomer);
      setRemoteCustomerRentals(null);
    } finally {
      setIsSearching(false);
    }
  };

  const handleOpenSignatureModal = (rentalId: string) => {
    setSigningRentalId(rentalId);
    setSigDataUrl(null);
    setAcceptedTerms(false);
    setSigError(null);
  };

  const handleSubmitSignature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signingRentalId || !sigDataUrl || !acceptedTerms) return;
    setSigError(null);
    setIsSavingSig(true);
    try {
      await onSaveSignature(signingRentalId, sigDataUrl);
      const nowIso = new Date().toISOString();
      setRemoteCustomerRentals((prev) =>
        prev
          ? prev.map((r) =>
              r.id === signingRentalId
                ? {
                    ...r,
                    signature_url: sigDataUrl,
                    signed_at: nowIso,
                    contract_signed_at: nowIso,
                  }
                : r,
            )
          : prev,
      );
      setSigningRentalId(null);
    } catch (err) {
      setSigError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a assinatura.',
      );
    } finally {
      setIsSavingSig(false);
    }
  };

  const handleUploadReceipt = async (rentalId: string) => {
    const file = receiptFileByRental[rentalId];
    if (!file) return;

    setUploadingReceiptId(rentalId);
    setReceiptErrorByRental((prev) => ({ ...prev, [rentalId]: '' }));
    setReceiptSuccessByRental((prev) => ({ ...prev, [rentalId]: '' }));

    try {
      const { receiptUrl, informedAt } = await onSubmitPaymentReceipt(
        rentalId,
        file,
      );
      setRemoteCustomerRentals((prev) =>
        prev
          ? prev.map((r) =>
              r.id === rentalId
                ? {
                    ...r,
                    payment_receipt_url: receiptUrl,
                    payment_informed_at: informedAt,
                    payment_status: 'receipt_submitted',
                  }
                : r,
            )
          : prev,
      );
      setReceiptFileByRental((prev) => ({ ...prev, [rentalId]: null }));
      setReceiptSuccessByRental((prev) => ({
        ...prev,
        [rentalId]:
          'Comprovante enviado com sucesso! Aguarde a conferência da equipe.',
      }));
    } catch (err) {
      setReceiptErrorByRental((prev) => ({
        ...prev,
        [rentalId]:
          err instanceof Error
            ? err.message
            : 'Não foi possível enviar o comprovante.',
      }));
    } finally {
      setUploadingReceiptId(null);
    }
  };

  const handleCopy = async (
    text: string,
    rentalId: string,
    type: 'key' | 'code',
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'key') {
        setCopiedKeyId(rentalId);
        setTimeout(() => setCopiedKeyId(null), 2200);
      } else {
        setCopiedCodeId(rentalId);
        setTimeout(() => setCopiedCodeId(null), 2200);
      }
    } catch {
      setCopiedKeyId(null);
      setCopiedCodeId(null);
    }
  };

  const pixConfig = settings.payment_gateways_config.pix;
  const pixEnabled =
    settings.active_payment_methods?.pix_manual ?? pixConfig.enabled;
  const ipEnabled =
    settings.active_payment_methods?.infinitepay_checkout ??
    Boolean(
      settings.payment_gateways_config.infinitepay?.enabled ||
        settings.enable_infinitepay ||
        serverIpEnabled,
    );
  const pixKey = settings.pix_key?.trim() || pixConfig.key_label?.trim() || '';
  const pixBeneficiary =
    settings.pix_beneficiary?.trim() ||
    settings.unit_name?.trim() ||
    settings.company_name;
  const pixDiscountPct = pixConfig.discount_percent ?? 0;
  const adminWaBase = buildWhatsAppHref(settings.whatsapp_number ?? '');

  const signingRental = signingRentalId
    ? customerRentals.find((r) => r.id === signingRentalId) ?? null
    : null;

  return (
    <div
      style={getBrandThemeStyle(settings.primary_color)}
      className="min-h-screen bg-[#f8fafc] pb-20 text-slate-900"
    >
      {/* Cabeçalho Público do Portal (Zero referências /admin/*) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div
          className="h-1 w-full"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        />
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={onOpenCatalog}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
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
                Portal do Cliente
              </span>
            </div>
          </button>

          <div className="flex items-center gap-2.5">
            {verifiedCustomer && (
              <button
                type="button"
                onClick={() => {
                  setVerifiedCustomer(null);
                  setRemoteCustomerRentals(null);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Trocar CPF</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCatalog}
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--brand-primary-contrast)',
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold hover:opacity-95 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Ver Catálogo</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        {!verifiedCustomer ? (
          /* Tela de Validação Simples por CPF e Telefone */
          <section className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  Meus Contratos e Reservas
                </h1>
                <p className="text-xs text-slate-500">
                  Acesso rápido sem senha com CPF e Telefone
                </p>
              </div>
            </div>

            <form onSubmit={handlePortalLookup} className="mt-6 space-y-4">
              {authError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
                >
                  {authError}
                </div>
              )}

              <div>
                <label
                  htmlFor="portal-cpf"
                  className="block text-xs font-semibold text-slate-700"
                >
                  CPF ou CNPJ do Titular *
                </label>
                <input
                  id="portal-cpf"
                  type="text"
                  inputMode="numeric"
                  value={cpfInput}
                  onChange={(e) => setCpfInput(maskCpfCnpj(e.target.value))}
                  placeholder="000.000.000-00"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="portal-phone"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Telefone / WhatsApp Cadastrado *
                </label>
                <input
                  id="portal-phone"
                  type="tel"
                  inputMode="tel"
                  value={phoneInput}
                  onChange={(e) =>
                    setPhoneInput(maskWhatsAppPhone(e.target.value))
                  }
                  placeholder="(11) 99999-9999"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isSearching}
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-primary-contrast)',
                }}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold hover:opacity-95 disabled:opacity-60"
              >
                <Search className="h-4 w-4" />
                <span>
                  {isSearching ? 'Consultando...' : 'Acessar Meus Contratos'}
                </span>
              </button>
            </form>
          </section>
        ) : (
          /* Lista de Contratos e Reservas do Cliente */
          <div className="space-y-6">
            <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  Olá, {verifiedCustomer.full_name}
                </h1>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  CPF/CNPJ: {verifiedCustomer.cpf_cnpj} · {verifiedCustomer.phone}
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-600 tabular-nums">
                {customerRentals.length} reserva(s) encontrada(s)
              </span>
            </div>

            {customerRentals.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <p className="font-display text-base font-semibold text-slate-900">
                  Nenhuma reserva vinculada a este CPF até o momento
                </p>
                <button
                  type="button"
                  onClick={onOpenCatalog}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                >
                  Explorar Catálogo de Brinquedos
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                {customerRentals.map((rental) => {
                  const stage = resolvePortalStage(rental);
                  const rentalToys = rental.toy_ids
                    .map((id) => toyMap.get(id))
                    .filter((t): t is Toy => Boolean(t));
                  const pixMode = pixModeByRental[rental.id] ?? 'deposit';
                  const { depositPercentage, depositAmount, remainingBalance } =
                    resolveRentalDepositBreakdown(
                      rental,
                      settings.default_deposit_percentage,
                    );
                  const fullPixAmount = Number(
                    (
                      rental.total_price *
                      (1 - pixDiscountPct / 100)
                    ).toFixed(2),
                  );
                  const selectedPixAmount =
                    pixMode === 'deposit' ? depositAmount : fullPixAmount;
                  const pixCode = settings.pix_copy_paste?.trim()
                    ? settings.pix_copy_paste.trim()
                    : pixKey
                      ? buildPixCopyPastePayload({
                          pixKey,
                          merchantName: pixBeneficiary,
                          amount: selectedPixAmount,
                          referenceId: `LB${rental.id.slice(0, 8)}`,
                        })
                      : '';

                  const rentalPricing = resolveRentalPricingForDisplay(
                    rentalToys,
                    rental,
                  );
                  const subtotalByToyId = new Map(
                    rentalPricing.perToy.map((item) => [
                      item.toyId,
                      item.subtotal,
                    ]),
                  );

                  const selectedFile = receiptFileByRental[rental.id] ?? null;
                  const isUploadingThis = uploadingReceiptId === rental.id;
                  const receiptError = receiptErrorByRental[rental.id];
                  const receiptSuccess = receiptSuccessByRental[rental.id];

                  return (
                    <article
                      key={rental.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                    >
                      {/* Cabeçalho do Card da Reserva */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-500">
                              Contrato #{rental.id.slice(0, 8)}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                              {formatRentalDatesLabel(rental)} (
                              {formatTimeRange(
                                rental.start_date,
                                rental.end_date,
                              )}
                              )
                            </span>
                            {stage === 'receipt_analysis' && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                                <Clock className="h-3 w-3 text-amber-700" />
                                <span>
                                  Contrato Assinado — Comprovante em Análise pela Equipe
                                </span>
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-sm font-semibold text-slate-900">
                            {rentalToys.length > 1
                              ? `Combo com ${rentalToys.length} brinquedos`
                              : rentalToys[0]?.name ?? 'Brinquedos da reserva'}
                          </p>
                        </div>

                        <div className="text-right">
                          <span className="block font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                            {formatBRL(rental.total_price)}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              PAYMENT_STATUS_META[rental.payment_status]
                                .colorClass
                            }`}
                          >
                            {PAYMENT_STATUS_META[rental.payment_status].label}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-5 p-6">
                        {/* Lista Completa dos Brinquedos do Contrato Unificado */}
                        <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                            <span>
                              Brinquedos Contratados ({rentalToys.length})
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {rentalPricing.weekdayCount +
                                rentalPricing.weekendCount}{' '}
                              diária(s)
                            </span>
                          </div>

                          {rentalToys.length > 0 ? (
                            <ul className="mt-3 divide-y divide-slate-200/80">
                              {rentalToys.map((toy) => {
                                const dimensions =
                                  toy.dimensions?.trim() || null;
                                const itemSubtotal = subtotalByToyId.get(
                                  toy.id,
                                );
                                return (
                                  <li
                                    key={toy.id}
                                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                                  >
                                    <div className="flex min-w-0 items-center gap-3">
                                      <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                                        <ToyMedia
                                          src={toy.photos[0]}
                                          alt={toy.name}
                                          category={toy.category}
                                          className="h-full w-full"
                                        />
                                      </div>
                                      <div className="min-w-0">
                                        <p className="truncate text-xs font-semibold text-slate-900">
                                          {toy.name}
                                        </p>
                                        <p className="truncate text-[11px] text-slate-500">
                                          {toy.category}
                                          {dimensions ? ` · ${dimensions}` : ''}
                                        </p>
                                      </div>
                                    </div>
                                    {typeof itemSubtotal === 'number' && (
                                      <span className="shrink-0 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                                        {formatBRL(itemSubtotal)}
                                      </span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className="mt-2 text-xs text-slate-500">
                              Itens vinculados ao contrato #{rental.id.slice(0, 8)}
                            </p>
                          )}

                          {((Number(rental.extra_hours ?? 0) > 0 &&
                            Number(rental.extra_hour_rate ?? 0) > 0) ||
                            Number(rental.discount_amount ?? 0) > 0) && (
                            <div className="mt-3 space-y-1 border-t border-slate-200/80 pt-2.5 text-xs">
                              {Number(rental.extra_hours ?? 0) > 0 &&
                                Number(rental.extra_hour_rate ?? 0) > 0 && (
                                  <div className="flex items-center justify-between text-slate-600">
                                    <span>
                                      Horas extras adicionais (
                                      {Number(rental.extra_hours ?? 0)}h)
                                    </span>
                                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                                      +{' '}
                                      {formatBRL(
                                        Number(rental.extra_hours ?? 0) *
                                          Number(rental.extra_hour_rate ?? 0),
                                      )}
                                    </span>
                                  </div>
                                )}
                              {Number(rental.discount_amount ?? 0) > 0 && (
                                <div className="flex items-center justify-between text-emerald-700">
                                  <span>Desconto aplicado no contrato</span>
                                  <span className="font-mono font-semibold tabular-nums">
                                    -{' '}
                                    {formatBRL(
                                      Number(rental.discount_amount ?? 0),
                                    )}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Status Claro da Reserva */}
                        {stage === 'analysis' && (
                          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                            <div>
                              <h2 className="text-sm font-bold text-amber-900">
                                Em Análise pela Equipe LocaBrink
                              </h2>
                              <p className="mt-0.5 text-xs text-amber-800">
                                Aguardando liberação do contrato pela nossa equipe operacional. Assim que aprovado, o botão de assinatura digital será liberado aqui.
                              </p>
                            </div>
                          </div>
                        )}

                        {stage === 'awaiting_signature' && (
                          <div className="flex flex-col gap-4 rounded-xl border border-[#2563eb]/30 bg-[#2563eb]/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-start gap-3">
                              <FileSignature className="mt-0.5 h-5 w-5 shrink-0 text-[#2563eb]" />
                              <div>
                                <h2 className="text-sm font-bold text-slate-900">
                                  Aguardando sua Assinatura
                                </h2>
                                <p className="mt-0.5 text-xs text-slate-600">
                                  Contrato liberado! Leia as cláusulas, assine digitalmente e depois anexe o comprovante do sinal ({depositPercentage}% = {formatBRL(depositAmount)}).
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenSignatureModal(rental.id)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] whitespace-nowrap"
                              >
                                <FileSignature className="h-4 w-4" />
                                <span>Assinar Contrato Agora</span>
                              </button>
                              {onOpenSignRoute && (
                                <button
                                  type="button"
                                  onClick={() => onOpenSignRoute(rental.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span>Tela Dedicada</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {stage === 'awaiting_pix' && (
                          <div className="space-y-4 rounded-xl border border-[#2563eb]/30 bg-white p-4">
                            <div className="flex items-start gap-3">
                              <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-[#2563eb]" />
                              <div>
                                <h2 className="text-sm font-bold text-slate-900">
                                  Pagamento do Sinal ({depositPercentage}%) & Envio de Comprovante
                                </h2>
                                <p className="mt-0.5 text-xs text-slate-600">
                                  Contrato assinado! Realize o pagamento do sinal ({depositPercentage}%) ou valor integral abaixo e anexe o comprovante para conferência da equipe.
                                </p>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setPixModeByRental((prev) => ({
                                    ...prev,
                                    [rental.id]: 'deposit',
                                  }))
                                }
                                className={`rounded-lg border p-3 text-left ${
                                  pixMode === 'deposit'
                                    ? 'border-[#2563eb] bg-[#2563eb]/5'
                                    : 'border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                <span className="block text-xs font-semibold text-slate-700">
                                  Sinal de Garantia ({depositPercentage}%)
                                </span>
                                <span className="mt-0.5 block font-mono text-lg font-bold text-slate-900 tabular-nums">
                                  {formatBRL(depositAmount)}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-slate-500">
                                  Restante ({formatBRL(remainingBalance)}) na entrega
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setPixModeByRental((prev) => ({
                                    ...prev,
                                    [rental.id]: 'full',
                                  }))
                                }
                                className={`rounded-lg border p-3 text-left ${
                                  pixMode === 'full'
                                    ? 'border-[#2563eb] bg-[#2563eb]/5'
                                    : 'border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                <span className="block text-xs font-semibold text-slate-700">
                                  Integral no Pix
                                  {pixDiscountPct > 0
                                    ? ` (-${pixDiscountPct}%)`
                                    : ''}
                                </span>
                                <span className="mt-0.5 block font-mono text-lg font-bold text-emerald-700 tabular-nums">
                                  {formatBRL(fullPixAmount)}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-slate-500">
                                  Quitação total antecipada
                                </span>
                              </button>
                            </div>

                            {pixEnabled ? (
                              pixKey || pixCode ? (
                                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5 text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span>
                                      Chave Pix ({pixBeneficiary}):{' '}
                                      <strong className="font-mono text-slate-900">
                                        {pixKey ||
                                          'Utilize o código Copia e Cola abaixo'}
                                      </strong>
                                    </span>
                                    {pixKey && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleCopy(pixKey, rental.id, 'key')
                                        }
                                        className="inline-flex items-center gap-1 font-semibold text-[#2563eb] hover:underline"
                                      >
                                        {copiedKeyId === rental.id ? (
                                          <>
                                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                                            <span className="text-emerald-700">
                                              Chave copiada
                                            </span>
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

                                  {pixCode && (
                                    <div className="border-t border-slate-200 pt-2">
                                      <div className="flex items-center justify-between">
                                        <span className="text-slate-500">
                                          Pix Copia e Cola (
                                          {formatBRL(selectedPixAmount)})
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleCopy(
                                              pixCode,
                                              rental.id,
                                              'code',
                                            )
                                          }
                                          className="inline-flex items-center gap-1 font-semibold text-[#2563eb] hover:underline"
                                        >
                                          {copiedCodeId === rental.id ? (
                                            <>
                                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                                              <span className="text-emerald-700">
                                                Código copiado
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
                                      <p className="mt-1 break-all rounded border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-600">
                                        {pixCode}
                                      </p>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                                  Chave Pix não configurada pela unidade. Utilize o checkout online ou entre em contato com a equipe.
                                </div>
                              )
                            ) : !ipEnabled ? (
                              <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3 text-xs text-slate-700">
                                Combine a forma de pagamento com nossa equipe e anexe o comprovante abaixo.
                              </div>
                            ) : null}

                            {ipEnabled && onCreateInfinitePayLink && (
                              <div className="space-y-2.5 rounded-lg border border-[#2563eb]/30 bg-[#2563eb]/5 p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                                    <CreditCard className="h-4 w-4 text-[#2563eb]" />
                                    <span>
                                      Pagar online via InfinitePay (Pix ou Cartão até 12x)
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={generatingIpId === rental.id}
                                    onClick={async () => {
                                      setGeneratingIpId(rental.id);
                                      setIpErrorByRental((prev) => ({
                                        ...prev,
                                        [rental.id]: '',
                                      }));
                                      try {
                                        const url =
                                          await onCreateInfinitePayLink(
                                            rental.id,
                                            pixMode,
                                          );
                                        setIpLinksByRental((prev) => ({
                                          ...prev,
                                          [rental.id]: url,
                                        }));
                                      } catch (err) {
                                        setIpErrorByRental((prev) => ({
                                          ...prev,
                                          [rental.id]:
                                            err instanceof Error
                                              ? err.message
                                              : 'Erro ao gerar link InfinitePay.',
                                        }));
                                      } finally {
                                        setGeneratingIpId(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 whitespace-nowrap"
                                  >
                                    <CreditCard className="h-3.5 w-3.5" />
                                    <span>
                                      {generatingIpId === rental.id
                                        ? 'Gerando link...'
                                        : 'Gerar Checkout InfinitePay'}
                                    </span>
                                  </button>
                                </div>

                                {ipErrorByRental[rental.id] && (
                                  <p className="text-xs font-medium text-[#ef4444]">
                                    {ipErrorByRental[rental.id]}
                                  </p>
                                )}

                                {isSafeHttpsUrl(
                                  ipLinksByRental[rental.id] ||
                                    rental.payment_link_url,
                                ) && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#2563eb]/20 bg-white px-3 py-2 text-xs">
                                    <span className="text-slate-700">
                                      Checkout InfinitePay disponível:
                                    </span>
                                    <a
                                      href={
                                        (ipLinksByRental[rental.id] ||
                                          rental.payment_link_url)!
                                      }
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
                                    >
                                      <span>Abrir Checkout</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Upload de Comprovante de Pagamento (Sinal) */}
                            <div className="space-y-3 rounded-xl border-2 border-dashed border-[#2563eb]/40 bg-[#f8fafc] p-4">
                              <div className="flex items-start gap-2.5">
                                <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2563eb]" />
                                <div>
                                  <h3 className="text-xs font-bold text-slate-900">
                                    Anexar Comprovante de Pagamento (Sinal)
                                  </h3>
                                  <p className="mt-0.5 text-[11px] text-slate-600">
                                    Selecione uma imagem (JPG, PNG, WEBP) ou PDF do comprovante do sinal ({formatBRL(depositAmount)}). A confirmação oficial será feita após conferência da equipe.
                                  </p>
                                </div>
                              </div>

                              {receiptError && (
                                <p
                                  role="alert"
                                  className="rounded border border-[#ef4444]/30 bg-[#ef4444]/5 px-3 py-2 text-xs font-medium text-[#ef4444]"
                                >
                                  {receiptError}
                                </p>
                              )}

                              {receiptSuccess && (
                                <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                                  {receiptSuccess}
                                </p>
                              )}

                              <input
                                type="file"
                                accept="image/*,.pdf,application/pdf"
                                disabled={isUploadingThis}
                                onChange={(e) => {
                                  const file = e.target.files?.[0] ?? null;
                                  setReceiptFileByRental((prev) => ({
                                    ...prev,
                                    [rental.id]: file,
                                  }));
                                  setReceiptErrorByRental((prev) => ({
                                    ...prev,
                                    [rental.id]: '',
                                  }));
                                }}
                                className="block w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#2563eb]/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2563eb] hover:file:bg-[#2563eb]/20"
                              />

                              <div className="flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  disabled={!selectedFile || isUploadingThis}
                                  onClick={() =>
                                    void handleUploadReceipt(rental.id)
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <Upload className="h-4 w-4" />
                                  <span>
                                    {isUploadingThis
                                      ? 'Enviando comprovante...'
                                      : 'Enviar Comprovante para Conferência'}
                                  </span>
                                </button>

                                {adminWaBase && (
                                  <a
                                    href={adminWaBase}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                                  >
                                    <MessageCircle className="h-4 w-4" />
                                    <span>Falar no WhatsApp</span>
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {stage === 'receipt_analysis' && (
                          <div className="space-y-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
                            <div className="flex items-start gap-3">
                              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                              <div className="space-y-1 text-xs">
                                <span className="inline-flex items-center rounded-md bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                                  Comprovante Enviado — Aguardando Conferência
                                </span>
                                <h2 className="text-sm font-bold text-amber-950">
                                  Contrato Assinado — Comprovante em Análise pela Equipe
                                </h2>
                                <p className="text-amber-900">
                                  Recebemos o comprovante do sinal ({depositPercentage}% ={' '}
                                  <strong className="font-mono">
                                    {formatBRL(depositAmount)}
                                  </strong>
                                  )
                                  {rental.payment_informed_at
                                    ? ` em ${formatDateTimePtBR(
                                        rental.payment_informed_at,
                                      )}`
                                    : ''}
                                  . Nossa equipe está conferindo o pagamento para confirmar sua reserva.
                                </p>
                              </div>
                            </div>

                            {isSafeHttpOrHttpsUrl(rental.payment_receipt_url) && (
                              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white p-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {isPdfUrl(rental.payment_receipt_url) ? (
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                                      <FileText className="h-4 w-4" />
                                    </div>
                                  ) : (
                                    <img
                                      src={rental.payment_receipt_url}
                                      alt="Comprovante enviado"
                                      referrerPolicy="no-referrer"
                                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover"
                                    />
                                  )}
                                  <span className="truncate text-xs font-semibold text-slate-800">
                                    Comprovante anexado no contrato
                                  </span>
                                </div>
                                <a
                                  href={rental.payment_receipt_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span>Ver Comprovante</span>
                                </a>
                              </div>
                            )}

                            <div className="rounded-lg border border-amber-200 bg-white/80 p-3 space-y-2">
                              <span className="block text-[11px] font-semibold text-slate-700">
                                Enviar outro arquivo de comprovante (opcional):
                              </span>
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <input
                                  type="file"
                                  accept="image/*,.pdf,application/pdf"
                                  disabled={isUploadingThis}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0] ?? null;
                                    setReceiptFileByRental((prev) => ({
                                      ...prev,
                                      [rental.id]: file,
                                    }));
                                  }}
                                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border file:border-slate-200 file:bg-slate-50 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-slate-700"
                                />
                                {selectedFile && (
                                  <button
                                    type="button"
                                    disabled={isUploadingThis}
                                    onClick={() =>
                                      void handleUploadReceipt(rental.id)
                                    }
                                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap"
                                  >
                                    <Upload className="h-3.5 w-3.5" />
                                    <span>
                                      {isUploadingThis
                                        ? 'Enviando...'
                                        : 'Substituir Comprovante'}
                                    </span>
                                  </button>
                                )}
                              </div>
                              {receiptError && (
                                <p className="text-xs font-medium text-[#ef4444]">
                                  {receiptError}
                                </p>
                              )}
                            </div>
                          </div>
                        )}

                        {stage === 'confirmed' && (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                            <div className="flex items-start gap-3">
                              <CalendarCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                              <div className="text-xs">
                                <h2 className="text-sm font-bold text-emerald-900">
                                  Reserva Confirmada
                                </h2>
                                <p className="mt-0.5 text-emerald-800">
                                  Comprovante validado! Montagem prevista para{' '}
                                  <strong className="font-mono">
                                    {formatRentalDatesLabel(rental)}
                                  </strong>{' '}
                                  em{' '}
                                  <strong>
                                    {rental.event_address ??
                                      verifiedCustomer.event_address ??
                                      verifiedCustomer.address ??
                                      'Endereço confirmado'}
                                  </strong>
                                  .
                                </p>
                              </div>
                            </div>
                          </div>
                        )}

                        {stage === 'cancelled' && (
                          <div className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-4 text-xs font-semibold text-[#ef4444]">
                            Reserva Cancelada
                          </div>
                        )}

                        {/* Barra Inferior: Visualizar e Baixar Contrato PDF a qualquer momento */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs">
                          <span className="text-slate-500">
                            Local de montagem:{' '}
                            <strong className="text-slate-800">
                              {rental.event_address ??
                                verifiedCustomer.event_address ??
                                verifiedCustomer.address ??
                                'A confirmar'}
                            </strong>
                          </span>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (pdfPreviewUrl) {
                                  URL.revokeObjectURL(pdfPreviewUrl);
                                }
                                const url = createRentalDocumentPdfBlobUrl({
                                  docType: 'contract',
                                  rental,
                                  customer: verifiedCustomer,
                                  toys: rentalToys,
                                  settings,
                                });
                                setPdfPreviewUrl(url);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Visualizar Contrato PDF</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                downloadRentalDocumentPdf({
                                  docType: 'contract',
                                  rental,
                                  customer: verifiedCustomer,
                                  toys: rentalToys,
                                  settings,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2563eb]/30 bg-[#2563eb]/5 px-3 py-1.5 font-semibold text-[#2563eb] hover:bg-[#2563eb]/10"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Baixar PDF</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Modal de Assinatura Digital Canvas dentro do Portal do Cliente */}
      {signingRental && verifiedCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="portal-sign-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
        >
          <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2
                  id="portal-sign-title"
                  className="font-display text-base font-bold text-slate-900"
                >
                  Assinatura Digital — Reserva #{signingRental.id.slice(0, 8)}
                </h2>
                <p className="text-xs text-slate-500">
                  {verifiedCustomer.full_name} ·{' '}
                  {formatRentalDatesLabel(signingRental)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSigningRentalId(null)}
                aria-label="Fechar assinatura"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitSignature}
              className="flex-1 space-y-4 overflow-y-auto p-6"
            >
              <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5 text-xs text-slate-700">
                <div className="flex items-center justify-between font-semibold text-slate-900">
                  <span>Itens incluídos neste contrato</span>
                  <span className="font-mono text-[#2563eb] tabular-nums">
                    {formatBRL(signingRental.total_price)}
                  </span>
                </div>
                <ul className="mt-2 space-y-1 text-slate-600">
                  {signingRental.toy_ids
                    .map((id) => toyMap.get(id))
                    .filter((t): t is Toy => Boolean(t))
                    .map((toy) => (
                      <li key={toy.id}>
                        • {toy.name} ({toy.category})
                      </li>
                    ))}
                </ul>
              </div>

              <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5 text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                {interpolateContractTemplate(
                  settings.pre_rental_contract_template ||
                    settings.default_contract_clause,
                  {
                    rental: signingRental,
                    customer: verifiedCustomer,
                    toys: signingRental.toy_ids
                      .map((id) => toyMap.get(id))
                      .filter((t): t is Toy => Boolean(t)),
                    settings,
                  },
                )}
              </div>

              {sigError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
                >
                  {sigError}
                </div>
              )}

              <SignatureCanvas
                onChange={setSigDataUrl}
                disabled={isSavingSig}
              />

              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <span>Li e concordo com todos os termos deste contrato</span>
              </label>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setSigningRentalId(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!sigDataUrl || !acceptedTerms || isSavingSig}
                  className="rounded-lg bg-[#2563eb] px-5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {isSavingSig
                    ? 'Salvando assinatura...'
                    : 'Confirmar Assinatura Digital'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Visualização de PDF */}
      {pdfPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualização do Contrato PDF"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]"
        >
          <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <span className="font-display text-sm font-semibold text-slate-900">
                Contrato Oficial de Locação (PDF)
              </span>
              <button
                type="button"
                onClick={() => setPdfPreviewUrl(null)}
                aria-label="Fechar pré-visualização"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <iframe
              title="Contrato PDF LocaBrink"
              src={pdfPreviewUrl}
              className="flex-1 w-full bg-slate-100"
            />
          </div>
        </div>
      )}

      <FloatingWhatsAppButton
        whatsappNumber={settings.whatsapp_number}
        companyName={settings.company_name}
      />
    </div>
  );
}
