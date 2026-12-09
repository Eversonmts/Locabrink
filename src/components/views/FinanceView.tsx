import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  Receipt,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import {
  formatBRL,
  formatShortDate,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import {
  getInfinitePayStatus,
  isSafeHttpsUrl,
  testInfinitePayConnection,
  type InfinitePayServerStatus,
} from '../../lib/infinitepay';
import type {
  Customer,
  PaymentGatewaysConfig,
  PaymentStatus,
  Rental,
  Toy,
} from '../../types/database';

interface FinanceViewProps {
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  gatewaysConfig: PaymentGatewaysConfig;
  defaultDepositPercentage?: number | null;
  isSavingGateways?: boolean;
  onUpdatePaymentStatus: (rentalId: string, status: PaymentStatus) => void;
  onApproveDepositReceipt?: (
    rentalId: string,
    targetStatus?: 'deposit_paid' | 'paid',
  ) => Promise<void>;
  onSaveGatewaysConfig: (config: PaymentGatewaysConfig) => Promise<void>;
  onGenerateInfinitePayLink?: (
    rentalId: string,
    mode: 'deposit' | 'full',
  ) => Promise<string>;
}

type FinanceTab = 'ledger' | 'integrations';
type PaymentFilter = 'all' | PaymentStatus;

function isSafeHttpOrHttpsUrl(rawUrl?: string | null): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function FinanceView({
  rentals,
  customers,
  toys,
  gatewaysConfig,
  defaultDepositPercentage,
  isSavingGateways = false,
  onUpdatePaymentStatus,
  onApproveDepositReceipt,
  onSaveGatewaysConfig,
  onGenerateInfinitePayLink,
}: FinanceViewProps) {
  const [activeTab, setActiveTab] = useState<FinanceTab>('ledger');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [search, setSearch] = useState('');

  // Estado local da aba Integradores de Pagamento (Standby por padrão)
  const [mpEnabled, setMpEnabled] = useState(
    gatewaysConfig.mercadopago?.enabled ?? false,
  );
  const [mpSandbox, setMpSandbox] = useState(
    gatewaysConfig.mercadopago?.sandbox ?? true,
  );
  const [mpPublicKey, setMpPublicKey] = useState(
    gatewaysConfig.mercadopago?.public_key ?? '',
  );
  const [mpAccessToken, setMpAccessToken] = useState(
    gatewaysConfig.mercadopago?.access_token ?? '',
  );
  const [showMpToken, setShowMpToken] = useState(false);

  const [ipEnabled, setIpEnabled] = useState(
    gatewaysConfig.infinitepay?.enabled ?? false,
  );
  const [ipTapHandle, setIpTapHandle] = useState(
    gatewaysConfig.infinitepay?.infinite_tap_handle ?? '',
  );
  const [ipApiKey, setIpApiKey] = useState(
    gatewaysConfig.infinitepay?.api_key ?? '',
  );
  const [showIpKey, setShowIpKey] = useState(false);

  const [ipStatus, setIpStatus] = useState<InfinitePayServerStatus | null>(null);
  const [isTestingIp, setIsTestingIp] = useState(false);
  const [ipTestResult, setIpTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [generatingLinkId, setGeneratingLinkId] = useState<string | null>(null);
  const [copiedRentalLinkId, setCopiedRentalLinkId] = useState<string | null>(
    null,
  );
  const [ledgerNotice, setLedgerNotice] = useState<string | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setMpEnabled(gatewaysConfig.mercadopago?.enabled ?? false);
    setMpSandbox(gatewaysConfig.mercadopago?.sandbox ?? true);
    setMpPublicKey(gatewaysConfig.mercadopago?.public_key ?? '');
    setMpAccessToken(gatewaysConfig.mercadopago?.access_token ?? '');
    setIpEnabled(gatewaysConfig.infinitepay?.enabled ?? false);
    setIpTapHandle(gatewaysConfig.infinitepay?.infinite_tap_handle ?? '');
    setIpApiKey(gatewaysConfig.infinitepay?.api_key ?? '');
  }, [gatewaysConfig]);

  useEffect(() => {
    let active = true;
    void getInfinitePayStatus().then((status) => {
      if (active && status) {
        setIpStatus(status);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const summary = useMemo(() => {
    let totalBilled = 0;
    let confirmedInflow = 0;
    let pendingReceivables = 0;

    rentals.forEach((r) => {
      if (r.status === 'cancelled' || r.payment_status === 'refunded') return;
      totalBilled += r.total_price;
      if (r.payment_status === 'paid') {
        confirmedInflow += r.total_price;
      } else if (
        r.payment_status === 'deposit_paid' ||
        r.payment_status === 'partial'
      ) {
        const { depositAmount, remainingBalance } = resolveRentalDepositBreakdown(
          r,
          defaultDepositPercentage,
        );
        confirmedInflow += depositAmount;
        pendingReceivables += remainingBalance;
      } else if (
        r.payment_status === 'unpaid' ||
        r.payment_status === 'receipt_submitted'
      ) {
        pendingReceivables += r.total_price;
      }
    });

    return { totalBilled, confirmedInflow, pendingReceivables };
  }, [rentals, defaultDepositPercentage]);

  const filteredRentals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rentals.filter((rental) => {
      const matchesStatus =
        paymentFilter === 'all' ||
        (paymentFilter === 'deposit_paid'
          ? rental.payment_status === 'deposit_paid' ||
            rental.payment_status === 'partial'
          : rental.payment_status === paymentFilter);
      if (!matchesStatus) return false;
      if (!q) return true;

      const customerName =
        customerMap.get(rental.customer_id)?.full_name.toLowerCase() ?? '';
      const toyNames = rental.toy_ids
        .map((id) => toyMap.get(id)?.name.toLowerCase() ?? '')
        .join(' ');
      return (
        customerName.includes(q) ||
        toyNames.includes(q) ||
        rental.id.toLowerCase().includes(q)
      );
    });
  }, [rentals, paymentFilter, search, customerMap, toyMap]);

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setSavedNotice(false);

    try {
      await onSaveGatewaysConfig({
        ...gatewaysConfig,
        mercadopago: {
          enabled: mpEnabled,
          sandbox: mpSandbox,
          public_key: mpPublicKey.trim(),
          access_token: mpAccessToken.trim(),
        },
        infinitepay: {
          enabled: ipEnabled,
          infinite_tap_handle: ipTapHandle.trim(),
          api_key: ipApiKey.trim(),
        },
      });
      setSavedNotice(true);
      const nextStatus = await getInfinitePayStatus();
      if (nextStatus) setIpStatus(nextStatus);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar integradores de pagamento.',
      );
    }
  };

  const handleTestInfinitePay = async () => {
    setIsTestingIp(true);
    setIpTestResult(null);
    try {
      const res = await testInfinitePayConnection({
        handle: ipTapHandle.trim() || undefined,
        apiKey: ipApiKey.trim() || undefined,
      });
      setIpTestResult({
        ok: res.ok,
        message:
          res.message ||
          res.error ||
          (res.ok
            ? 'Conexão InfinitePay validada.'
            : 'Falha ao validar conexão InfinitePay.'),
      });
    } finally {
      setIsTestingIp(false);
    }
  };

  const handleCopyWebhook = async () => {
    if (!ipStatus?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(ipStatus.webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2200);
    } catch {
      setCopiedWebhook(false);
    }
  };

  const handleCreateLedgerLink = async (
    rental: Rental,
    mode: 'deposit' | 'full',
  ) => {
    if (!onGenerateInfinitePayLink) return;
    setLedgerError(null);
    setLedgerNotice(null);
    setGeneratingLinkId(rental.id);
    try {
      const url = await onGenerateInfinitePayLink(rental.id, mode);
      try {
        await navigator.clipboard.writeText(url);
        setCopiedRentalLinkId(rental.id);
        setTimeout(() => setCopiedRentalLinkId(null), 2500);
      } catch {
        // clipboard optional
      }
      const { depositPercentage } = resolveRentalDepositBreakdown(
        rental,
        defaultDepositPercentage,
      );
      setLedgerNotice(
        `Link InfinitePay (${mode === 'deposit' ? `Sinal ${depositPercentage}%` : 'Integral'}) gerado para #${rental.id.slice(0, 8)}.`,
      );
    } catch (err) {
      setLedgerError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar o link de pagamento InfinitePay.',
      );
    } finally {
      setGeneratingLinkId(null);
    }
  };

  const canUseInfinitePay = Boolean(ipEnabled || ipStatus?.enabled);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Dashboard Financeiro
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Faturamento, lançamentos vinculados às locações e integradores de pagamento.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Seções financeiras"
          className="inline-flex items-center gap-1 self-start rounded-lg border border-slate-200 bg-white p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ledger'}
            onClick={() => setActiveTab('ledger')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'ledger'
                ? 'bg-[#2563eb] text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            Resumo & Lançamentos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'integrations'}
            onClick={() => setActiveTab('integrations')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'integrations'
                ? 'bg-[#2563eb] text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            Integradores de Pagamento
          </button>
        </div>
      </div>

      {activeTab === 'ledger' ? (
        <>
          {/* Resumo Financeiro */}
          <section
            aria-label="Resumo financeiro"
            className="grid grid-cols-1 gap-4 sm:grid-cols-3"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                Total Faturado
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-slate-900 tabular-nums">
                {formatBRL(summary.totalBilled)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                Soma das locações ativas e concluídas
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                Recebimentos Pendentes
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-amber-700 tabular-nums">
                {formatBRL(summary.pendingReceivables)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                Locações em aberto ou com sinal parcial
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                Entradas Confirmadas
              </p>
              <p className="mt-2 font-display text-3xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(summary.confirmedInflow)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                Locações integralmente liquidadas
              </p>
            </div>
          </section>

          {/* Filtros de Lançamentos */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  {
                    id: 'receipt_submitted',
                    label: 'Comprovante p/ Conferência',
                  },
                  { id: 'deposit_paid', label: 'Sinal Pago' },
                  { id: 'paid', label: 'Pago' },
                  { id: 'unpaid', label: 'Em aberto' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPaymentFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    paymentFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente ou brinquedo..."
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </div>

          {/* Lista de Lançamentos Vinculados às Locações */}
          {ledgerError && (
            <div
              role="alert"
              className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {ledgerError}
            </div>
          )}

          {ledgerNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
              {ledgerNotice}
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Lançamentos Vinculados às Locações
              </h2>
            </div>

            {filteredRentals.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                Nenhum lançamento encontrado para os filtros atuais.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="px-5 py-3">Locação / Cliente</th>
                      <th className="px-4 py-3">Brinquedos</th>
                      <th className="px-4 py-3">Evento</th>
                      <th className="px-4 py-3">Status Locação</th>
                      <th className="px-4 py-3">Pagamento</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-5 py-3 text-right">Baixa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRentals.map((rental) => {
                      const customer = customerMap.get(rental.customer_id);
                      const payMeta =
                        PAYMENT_STATUS_META[rental.payment_status];
                      const rentalMeta = RENTAL_STATUS_META[rental.status];
                      const toyNames = rental.toy_ids
                        .map((tid) => toyMap.get(tid)?.name ?? 'Item')
                        .join(', ');

                      return (
                        <tr key={rental.id} className="h-12 hover:bg-slate-50">
                          <td className="px-5 py-3">
                            <div className="font-medium text-slate-900">
                              {customer?.full_name ?? 'Cliente'}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">
                              #{rental.id.slice(0, 8)}
                            </div>
                          </td>
                          <td className="max-w-xs truncate px-4 py-3 text-xs text-slate-600">
                            {toyNames}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {formatShortDate(rental.start_date)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${rentalMeta.colorClass}`}
                            >
                              {rentalMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${payMeta.colorClass}`}
                            >
                              {payMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatBRL(rental.total_price)}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {isSafeHttpOrHttpsUrl(rental.payment_receipt_url) && (
                                <a
                                  href={rental.payment_receipt_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Abrir comprovante enviado pelo cliente"
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                                >
                                  <Receipt className="h-3.5 w-3.5" />
                                  <span>Ver Comprovante</span>
                                </a>
                              )}
                              {rental.payment_status !== 'paid' &&
                                canUseInfinitePay &&
                                onGenerateInfinitePayLink && (
                                  <button
                                    type="button"
                                    disabled={generatingLinkId === rental.id}
                                    onClick={() =>
                                      void handleCreateLedgerLink(
                                        rental,
                                        rental.payment_status === 'partial' ||
                                          rental.payment_status === 'deposit_paid'
                                          ? 'full'
                                          : 'deposit',
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[#2563eb]/30 bg-[#2563eb]/5 px-2.5 py-1 text-xs font-medium text-[#2563eb] hover:bg-[#2563eb]/10 disabled:opacity-60"
                                  >
                                    <Link2 className="h-3.5 w-3.5" />
                                    <span>
                                      {generatingLinkId === rental.id
                                        ? 'Gerando...'
                                        : 'InfinitePay'}
                                    </span>
                                  </button>
                                )}
                              {isSafeHttpsUrl(rental.payment_link_url) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await navigator.clipboard.writeText(
                                          rental.payment_link_url!,
                                        );
                                        setCopiedRentalLinkId(rental.id);
                                        setTimeout(
                                          () => setCopiedRentalLinkId(null),
                                          2000,
                                        );
                                      } catch {
                                        setCopiedRentalLinkId(null);
                                      }
                                    }}
                                    title="Copiar link de pagamento"
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                                  >
                                    {copiedRentalLinkId === rental.id ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <a
                                    href={rental.payment_link_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Abrir checkout InfinitePay"
                                    className="inline-flex items-center rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                </>
                              )}
                              {(rental.payment_status === 'unpaid' ||
                                rental.payment_status === 'receipt_submitted') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onApproveDepositReceipt) {
                                      void onApproveDepositReceipt(
                                        rental.id,
                                        'deposit_paid',
                                      );
                                    } else {
                                      onUpdatePaymentStatus(
                                        rental.id,
                                        'deposit_paid',
                                      );
                                    }
                                  }}
                                  className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                                >
                                  Validar Sinal Pago
                                </button>
                              )}
                              {rental.payment_status !== 'paid' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onApproveDepositReceipt) {
                                      void onApproveDepositReceipt(
                                        rental.id,
                                        'paid',
                                      );
                                    } else {
                                      onUpdatePaymentStatus(rental.id, 'paid');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Marcar Pago</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdatePaymentStatus(rental.id, 'unpaid')
                                  }
                                  className="text-xs text-slate-400 hover:text-slate-600"
                                >
                                  Reabrir
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        /* Aba Integradores de Pagamento (Standby / Inativo por padrão) */
        <form onSubmit={handleSaveIntegrations} className="space-y-6">
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563eb]" />
            <div>
              <p className="font-semibold text-slate-900">
                Integradores em modo Standby (desativados por padrão)
              </p>
              <p className="mt-0.5">
                Configure aqui as chaves públicas e identificadores para futura emissão de cobranças automáticas. Enquanto o interruptor estiver desligado (OFF), nenhuma cobrança automática será processada pelo gateway.
              </p>
            </div>
          </div>

          {saveError && (
            <div
              role="alert"
              className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {saveError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Mercado Pago */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                    <CreditCard className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Mercado Pago
                    </h2>
                    <p className="text-xs text-slate-500">
                      Checkout transparente, PIX dinâmico e links de cartão
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      mpEnabled ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {mpEnabled ? 'ON · Ativo' : 'OFF · Standby'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mpEnabled}
                    aria-label="Ativar ou desativar integração Mercado Pago"
                    onClick={() => setMpEnabled((prev) => !prev)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      mpEnabled ? 'bg-[#2563eb]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        mpEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="mp-public-key"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Public Key
                  </label>
                  <input
                    id="mp-public-key"
                    type="text"
                    value={mpPublicKey}
                    onChange={(e) => setMpPublicKey(e.target.value)}
                    placeholder="APP_USR-00000000-0000-0000-0000-000000000000"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mp-access-token"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Access Token
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="mp-access-token"
                      type={showMpToken ? 'text' : 'password'}
                      autoComplete="off"
                      value={mpAccessToken}
                      onChange={(e) => setMpAccessToken(e.target.value)}
                      placeholder="APP_USR-0000000000000000-000000-..."
                      className="h-10 w-full rounded-lg border border-slate-200 pr-10 pl-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMpToken((prev) => !prev)}
                      aria-label={
                        showMpToken
                          ? 'Ocultar Access Token'
                          : 'Mostrar Access Token'
                      }
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showMpToken ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={mpSandbox}
                    onChange={(e) => setMpSandbox(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  <span>Operar em ambiente Sandbox (homologação)</span>
                </label>
              </div>
            </section>

            {/* InfinitePay */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#f59e0b]/15 text-amber-700">
                    <Smartphone className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      InfinitePay
                    </h2>
                    <p className="text-xs text-slate-500">
                      Cobrança presencial InfiniteTap e links de pagamento
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      ipEnabled ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {ipEnabled ? 'ON · Ativo' : 'OFF · Standby'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={ipEnabled}
                    aria-label="Ativar ou desativar integração InfinitePay"
                    onClick={() => setIpEnabled((prev) => !prev)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      ipEnabled ? 'bg-[#2563eb]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        ipEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="ip-tap-handle"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    InfiniteTap (Handle / Identificador)
                  </label>
                  <input
                    id="ip-tap-handle"
                    type="text"
                    value={ipTapHandle}
                    onChange={(e) => setIpTapHandle(e.target.value)}
                    placeholder="Ex: $locabrink-festas"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ip-api-key"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    API Key InfinitePay
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="ip-api-key"
                      type={showIpKey ? 'text' : 'password'}
                      autoComplete="off"
                      value={ipApiKey}
                      onChange={(e) => setIpApiKey(e.target.value)}
                      placeholder="inf_live_000000000000000000000000"
                      className="h-10 w-full rounded-lg border border-slate-200 pr-10 pl-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowIpKey((prev) => !prev)}
                      aria-label={
                        showIpKey ? 'Ocultar API Key' : 'Mostrar API Key'
                      }
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showIpKey ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {ipStatus?.webhookUrl && (
                  <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">
                        Webhook de Confirmação Automática
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyWebhook()}
                        className="inline-flex items-center gap-1 font-semibold text-[#2563eb] hover:underline"
                      >
                        {copiedWebhook ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="text-emerald-700">Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar URL</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1 break-all font-mono text-[11px] text-slate-600">
                      {ipStatus.webhookUrl}
                    </p>
                  </div>
                )}

                {ipTestResult && (
                  <div
                    role={ipTestResult.ok ? 'status' : 'alert'}
                    className={`rounded-lg border px-3 py-2.5 text-xs font-medium ${
                      ipTestResult.ok
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-[#ef4444]/30 bg-[#ef4444]/5 text-[#ef4444]'
                    }`}
                  >
                    {ipTestResult.message}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    Endpoint:{' '}
                    <code className="font-mono text-slate-700">
                      api.checkout.infinitepay.io/links
                    </code>
                  </span>
                  <button
                    type="button"
                    disabled={isTestingIp}
                    onClick={() => void handleTestInfinitePay()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <Wifi className="h-3.5 w-3.5 text-[#2563eb]" />
                    <span>
                      {isTestingIp ? 'Testando...' : 'Testar Conexão API'}
                    </span>
                  </button>
                </div>
              </div>
            </section>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {savedNotice && (
              <span className="text-xs font-medium text-emerald-700">
                Configurações dos integradores salvas com sucesso
              </span>
            )}
            <button
              type="submit"
              disabled={isSavingGateways}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>
                {isSavingGateways ? 'Salvando...' : 'Salvar Integradores'}
              </span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
