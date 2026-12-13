import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  Link2,
  Pencil,
  Plus,
  Receipt,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  TrendingUp,
  Wallet,
  Wifi,
  Wrench,
} from 'lucide-react';
import {
  FINANCIAL_NATURE_META,
  FINANCIAL_PAYMENT_METHOD_LABELS,
  FINANCIAL_STATUS_META,
  formatBRL,
  formatRentalDatesLabel,
  formatShortDate,
  isRentalDepositConfirmed,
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
import {
  isPartnerDirectRental,
  rentalMatchesYearMonth,
  resolveRentalAccountingSplit,
  type RentalAccountingSplit,
} from '../../lib/partnerPayouts';
import type {
  Customer,
  FinancialTransaction,
  FinancialTransactionFormValues,
  FinancialTransactionNature,
  FinancialTransactionStatus,
  FinancialTransactionType,
  PaymentGatewaysConfig,
  PaymentStatus,
  Rental,
  TeamPartner,
  Toy,
} from '../../types/database';
import { PartnerPayoutModal } from '../finance/PartnerPayoutModal';
import { TransactionFormModal } from '../finance/TransactionFormModal';

interface FinanceViewProps {
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  partners?: TeamPartner[];
  transactions: FinancialTransaction[];
  isTransactionsLoading?: boolean;
  isSavingTransaction?: boolean;
  transactionsError?: string | null;
  gatewaysConfig: PaymentGatewaysConfig;
  defaultDepositPercentage?: number | null;
  isSavingGateways?: boolean;
  onUpdatePaymentStatus: (rentalId: string, status: PaymentStatus) => void;
  onApproveDepositReceipt?: (
    rentalId: string,
    targetStatus?: 'deposit_paid' | 'paid',
  ) => Promise<void>;
  onMarkPartnerPayoutPaid?: (params: {
    rentalId: string;
    file?: File | null;
    existingReceiptUrl?: string | null;
  }) => Promise<void>;
  onCreateTransaction: (
    values: FinancialTransactionFormValues,
  ) => Promise<FinancialTransaction>;
  onUpdateTransaction: (
    id: string,
    values: FinancialTransactionFormValues,
  ) => Promise<FinancialTransaction>;
  onUpdateTransactionStatus: (
    id: string,
    status: FinancialTransactionStatus,
    paidDate?: string | null,
  ) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
  onSaveGatewaysConfig: (config: PaymentGatewaysConfig) => Promise<void>;
  onGenerateInfinitePayLink?: (
    rentalId: string,
    mode: 'deposit' | 'full',
  ) => Promise<string>;
}

type FinanceTab = 'ledger' | 'transactions' | 'roi' | 'integrations';
type PaymentFilter = 'all' | PaymentStatus;
type TxTypeFilter = 'all' | FinancialTransactionType;
type TxStatusFilter = 'all' | FinancialTransactionStatus;
type TxNatureFilter = 'all' | FinancialTransactionNature;
type RoiFilter = 'all' | 'with_investment' | 'paid_back' | 'in_payback';

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentYearMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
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

export function FinanceView({
  rentals,
  customers,
  toys,
  partners = [],
  transactions,
  isTransactionsLoading = false,
  isSavingTransaction = false,
  transactionsError = null,
  gatewaysConfig,
  defaultDepositPercentage,
  isSavingGateways = false,
  onUpdatePaymentStatus,
  onApproveDepositReceipt,
  onMarkPartnerPayoutPaid,
  onCreateTransaction,
  onUpdateTransaction,
  onUpdateTransactionStatus,
  onDeleteTransaction,
  onSaveGatewaysConfig,
  onGenerateInfinitePayLink,
}: FinanceViewProps) {
  const [activeTab, setActiveTab] = useState<FinanceTab>('ledger');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [search, setSearch] = useState('');
  const [partnerMonthFilter, setPartnerMonthFilter] = useState<string>(() =>
    getCurrentYearMonth(),
  );
  const [payoutModalRentalId, setPayoutModalRentalId] = useState<string | null>(
    null,
  );

  // Fluxo de Caixa (financial_transactions)
  const [txTypeFilter, setTxTypeFilter] = useState<TxTypeFilter>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<TxStatusFilter>('all');
  const [txNatureFilter, setTxNatureFilter] = useState<TxNatureFilter>('all');
  const [txMonthFilter, setTxMonthFilter] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<FinancialTransaction | null>(null);
  const [txPrefill, setTxPrefill] =
    useState<Partial<FinancialTransactionFormValues> | null>(null);
  const [txFeedback, setTxFeedback] = useState<string | null>(null);
  const [txLocalError, setTxLocalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = window.setTimeout(() => {
      setConfirmDeleteId((current) =>
        current === confirmDeleteId ? null : current,
      );
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [confirmDeleteId]);

  // ROI dos Brinquedos
  const [roiSearch, setRoiSearch] = useState('');
  const [roiFilter, setRoiFilter] = useState<RoiFilter>('all');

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

  const rentalMap = useMemo(
    () => new Map(rentals.map((r) => [r.id, r])),
    [rentals],
  );
  const partnerMap = useMemo(
    () => new Map(partners.map((p) => [p.id, p])),
    [partners],
  );
  const payoutModalRental = useMemo(
    () =>
      payoutModalRentalId ? rentalMap.get(payoutModalRentalId) ?? null : null,
    [payoutModalRentalId, rentalMap],
  );

  const matrixRentals = useMemo(
    () => rentals.filter((r) => !isPartnerDirectRental(r)),
    [rentals],
  );

  const matrixRentalMap = useMemo(
    () => new Map(matrixRentals.map((r) => [r.id, r])),
    [matrixRentals],
  );

  const rentalAccountingMap = useMemo(() => {
    const expenseByRental = new Map<string, number>();
    const paidFeeByRental = new Map<string, number>();

    transactions.forEach((tx) => {
      if (!tx.rental_id || tx.status === 'cancelled') return;
      if (tx.type === 'expense') {
        if (tx.category !== 'Repasse Parceiro' && tx.nature !== 'owner_draw') {
          expenseByRental.set(
            tx.rental_id,
            (expenseByRental.get(tx.rental_id) ?? 0) + Number(tx.net_amount ?? 0),
          );
        }
      } else if (tx.type === 'income' && tx.status === 'paid') {
        paidFeeByRental.set(
          tx.rental_id,
          (paidFeeByRental.get(tx.rental_id) ?? 0) + Number(tx.fee_amount ?? 0),
        );
      }
    });

    const map = new Map<
      string,
      {
        split: RentalAccountingSplit;
        eventExpenses: number;
        eventPaidFees: number;
        eventNetProfit: number;
      }
    >();

    matrixRentals.forEach((rental) => {
      const split = resolveRentalAccountingSplit({
        rental,
        toys,
        partners,
      });
      const eventExpenses = Number(
        (expenseByRental.get(rental.id) ?? 0).toFixed(2),
      );
      const eventPaidFees = Number(
        (paidFeeByRental.get(rental.id) ?? 0).toFixed(2),
      );
      const eventNetProfit = Number(
        (split.locabrinkGrossShare - eventPaidFees - eventExpenses).toFixed(2),
      );
      map.set(rental.id, {
        split,
        eventExpenses,
        eventPaidFees,
        eventNetProfit,
      });
    });

    return map;
  }, [matrixRentals, toys, partners, transactions]);

  const summary = useMemo(() => {
    let totalBilled = 0;
    let rentalRealizedGross = 0;
    let pendingReceivables = 0;

    const rentalPaidGrossById = new Map<string, number>();
    const partnerTxRentalIds = new Set<string>();
    let paidIncomeFees = 0;
    let unlinkedPaidIncomeNet = 0;
    let unlinkedPendingIncomeNet = 0;
    let operationalCosts = 0;
    let paidPartnerPayouts = 0;
    let pendingOperationalCosts = 0;
    let pendingPartnerPayouts = 0;
    let ownerDraws = 0;

    transactions.forEach((tx) => {
      if (tx.status === 'cancelled') return;

      if (tx.type === 'expense') {
        const isPartnerExpense = tx.category === 'Repasse Parceiro';
        if (isPartnerExpense && tx.rental_id) {
          partnerTxRentalIds.add(tx.rental_id);
        }
        if (tx.status === 'paid') {
          if (tx.nature === 'owner_draw') {
            ownerDraws += tx.net_amount;
          } else {
            operationalCosts += tx.net_amount;
            if (isPartnerExpense) {
              paidPartnerPayouts += tx.net_amount;
            }
          }
        } else if (tx.nature !== 'owner_draw') {
          pendingOperationalCosts += tx.net_amount;
          if (isPartnerExpense) {
            pendingPartnerPayouts += tx.net_amount;
          }
        }
        return;
      }

      if (tx.status === 'paid') {
        paidIncomeFees += tx.fee_amount;
      }

      const hasExistingMatrixRental = Boolean(
        tx.rental_id && matrixRentalMap.has(tx.rental_id),
      );
      if (hasExistingMatrixRental && tx.rental_id) {
        if (tx.status === 'paid') {
          rentalPaidGrossById.set(
            tx.rental_id,
            (rentalPaidGrossById.get(tx.rental_id) ?? 0) + tx.gross_amount,
          );
        }
      } else {
        // Inclui lançamentos avulsos e lançamentos órfãos cujo contrato foi excluído
        if (tx.status === 'paid') {
          unlinkedPaidIncomeNet += tx.net_amount;
        } else {
          unlinkedPendingIncomeNet += tx.net_amount;
        }
      }
    });

    matrixRentals.forEach((r) => {
      if (r.status === 'cancelled' || r.payment_status === 'refunded') return;
      const txPaidGross = rentalPaidGrossById.get(r.id) ?? 0;
      if (!isRentalDepositConfirmed(r) && txPaidGross <= 0) {
        return;
      }

      totalBilled += r.total_price;

      let statusConfirmed = 0;
      if (r.payment_status === 'paid') {
        statusConfirmed = r.total_price;
      } else if (
        r.payment_status === 'deposit_paid' ||
        r.payment_status === 'partial'
      ) {
        const { depositAmount } = resolveRentalDepositBreakdown(
          r,
          defaultDepositPercentage,
        );
        statusConfirmed = depositAmount;
      }

      const confirmedForRental = Math.min(
        r.total_price,
        Math.max(statusConfirmed, txPaidGross),
      );
      const remainingForRental = Math.max(0, r.total_price - confirmedForRental);

      rentalRealizedGross += confirmedForRental;
      pendingReceivables += remainingForRental;

      // Garante contabilização do repasse de parceiro mesmo se o vínculo do brinquedo foi feito após a reserva
      const split = rentalAccountingMap.get(r.id)?.split;
      const payoutAmt = split?.isPartnerRental
        ? split.payoutAmount
        : Number(r.partner_payout_amount ?? 0);
      if (payoutAmt > 0 && !partnerTxRentalIds.has(r.id)) {
        if (r.partner_payout_status === 'paid') {
          paidPartnerPayouts += payoutAmt;
          operationalCosts += payoutAmt;
        } else {
          pendingPartnerPayouts += payoutAmt;
        }
      }
    });

    const linkedRentalPaidFees = transactions.reduce((acc, tx) => {
      if (
        tx.status === 'paid' &&
        tx.type === 'income' &&
        tx.rental_id &&
        matrixRentalMap.has(tx.rental_id)
      ) {
        return acc + tx.fee_amount;
      }
      return acc;
    }, 0);

    const realizedCash = Number(
      (
        rentalRealizedGross -
        linkedRentalPaidFees +
        unlinkedPaidIncomeNet
      ).toFixed(2),
    );
    const totalPendingReceivables = Number(
      (pendingReceivables + unlinkedPendingIncomeNet).toFixed(2),
    );
    const roundedOperationalCosts = Number(operationalCosts.toFixed(2));
    const roundedPaidPartnerPayouts = Number(paidPartnerPayouts.toFixed(2));
    const roundedPendingPartnerPayouts = Number(pendingPartnerPayouts.toFixed(2));
    const roundedNonPartnerOperationalCosts = Number(
      Math.max(0, operationalCosts - paidPartnerPayouts).toFixed(2),
    );
    const roundedPendingNonPartnerCosts = Number(
      Math.max(0, pendingOperationalCosts - pendingPartnerPayouts).toFixed(2),
    );
    const totalPartnerPayouts = Number(
      (paidPartnerPayouts + pendingPartnerPayouts).toFixed(2),
    );
    const roundedOwnerDraws = Number(ownerDraws.toFixed(2));
    const netProfit = Number(
      (
        realizedCash -
        roundedOperationalCosts -
        roundedPendingPartnerPayouts
      ).toFixed(2),
    );
    const cashAfterDraws = Number((netProfit - roundedOwnerDraws).toFixed(2));

    return {
      totalBilled: Number(totalBilled.toFixed(2)),
      realizedCash,
      pendingReceivables: totalPendingReceivables,
      operationalCosts: roundedOperationalCosts,
      nonPartnerOperationalCosts: roundedNonPartnerOperationalCosts,
      pendingOperationalCosts: Number(pendingOperationalCosts.toFixed(2)),
      pendingNonPartnerCosts: roundedPendingNonPartnerCosts,
      paidPartnerPayouts: roundedPaidPartnerPayouts,
      pendingPartnerPayouts: roundedPendingPartnerPayouts,
      totalPartnerPayouts,
      ownerDraws: roundedOwnerDraws,
      paidExpenses: Number((roundedOperationalCosts + roundedOwnerDraws).toFixed(2)),
      paidFees: Number(paidIncomeFees.toFixed(2)),
      netProfit,
      cashAfterDraws,
    };
  }, [
    matrixRentals,
    matrixRentalMap,
    rentalAccountingMap,
    transactions,
    defaultDepositPercentage,
  ]);

  const rentalTxTotals = useMemo(() => {
    const map = new Map<string, { count: number; paidNet: number }>();
    transactions.forEach((tx) => {
      if (!tx.rental_id || tx.status === 'cancelled') return;
      const cur = map.get(tx.rental_id) ?? { count: 0, paidNet: 0 };
      cur.count += 1;
      if (tx.type === 'income' && tx.status === 'paid') {
        cur.paidNet += tx.net_amount;
      }
      map.set(tx.rental_id, cur);
    });
    return map;
  }, [transactions]);

  const txSummary = useMemo(() => {
    let paidIncomeGross = 0;
    let paidIncomeFees = 0;
    let paidIncomeNet = 0;
    let paidExpenseNet = 0;
    let pendingIncomeNet = 0;
    let pendingExpenseNet = 0;
    let pendingCount = 0;
    let overdueCount = 0;

    transactions.forEach((tx) => {
      if (tx.status === 'cancelled') return;
      if (tx.status === 'paid') {
        if (tx.type === 'income') {
          paidIncomeGross += tx.gross_amount;
          paidIncomeFees += tx.fee_amount;
          paidIncomeNet += tx.net_amount;
        } else {
          paidExpenseNet += tx.net_amount;
        }
      } else {
        pendingCount += 1;
        if (tx.status === 'overdue') overdueCount += 1;
        if (tx.type === 'income') {
          pendingIncomeNet += tx.net_amount;
        } else {
          pendingExpenseNet += tx.net_amount;
        }
      }
    });

    return {
      paidIncomeGross,
      paidIncomeFees,
      paidIncomeNet,
      paidExpenseNet,
      netCashBalance: paidIncomeNet - paidExpenseNet,
      pendingIncomeNet,
      pendingExpenseNet,
      pendingCount,
      overdueCount,
    };
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
      if (txStatusFilter !== 'all' && tx.status !== txStatusFilter) return false;
      if (txNatureFilter !== 'all' && tx.nature !== txNatureFilter) return false;
      if (txMonthFilter && !tx.due_date.startsWith(txMonthFilter)) return false;
      if (!q) return true;

      const linkedToyName = tx.toy_id
        ? toyMap.get(tx.toy_id)?.name.toLowerCase() ?? ''
        : '';
      const linkedRental = tx.rental_id ? rentalMap.get(tx.rental_id) : undefined;
      const linkedCustomerName = linkedRental
        ? customerMap.get(linkedRental.customer_id)?.full_name.toLowerCase() ?? ''
        : '';

      const isOrphanRentalTx = Boolean(tx.rental_id && !linkedRental);
      return (
        tx.description.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        (tx.responsible_person ?? '').toLowerCase().includes(q) ||
        linkedToyName.includes(q) ||
        linkedCustomerName.includes(q) ||
        (tx.rental_id ?? '').toLowerCase().includes(q) ||
        (isOrphanRentalTx &&
          ('contrato excluído (órfão)'.includes(q) || 'orfao'.includes(q)))
      );
    });
  }, [
    transactions,
    txTypeFilter,
    txStatusFilter,
    txNatureFilter,
    txMonthFilter,
    txSearch,
    toyMap,
    rentalMap,
    customerMap,
  ]);

  const roiRows = useMemo(() => {
    const rentalRevenueByToy = new Map<string, { revenue: number; count: number }>();

    matrixRentals.forEach((rental) => {
      if (
        rental.status === 'cancelled' ||
        rental.payment_status === 'refunded' ||
        !isRentalDepositConfirmed(rental) ||
        rental.toy_ids.length === 0
      ) {
        return;
      }

      const weights = rental.toy_ids.map((tid) => {
        const qty = Number(rental.items_quantities?.[tid] ?? 1);
        return Number.isFinite(qty) && qty > 0 ? qty : 1;
      });
      const totalWeight = weights.reduce((acc, w) => acc + w, 0);
      if (totalWeight <= 0) return;

      rental.toy_ids.forEach((tid, index) => {
        const share = (rental.total_price * weights[index]) / totalWeight;
        const current = rentalRevenueByToy.get(tid) ?? { revenue: 0, count: 0 };
        current.revenue += share;
        current.count += 1;
        rentalRevenueByToy.set(tid, current);
      });
    });

    const txByToy = new Map<
      string,
      { extraIncome: number; maintenanceExpense: number }
    >();

    transactions.forEach((tx) => {
      if (!tx.toy_id || tx.status === 'cancelled') return;
      const cur = txByToy.get(tx.toy_id) ?? {
        extraIncome: 0,
        maintenanceExpense: 0,
      };
      if (tx.type === 'income' && !tx.rental_id) {
        cur.extraIncome += tx.net_amount;
      } else if (tx.type === 'expense') {
        cur.maintenanceExpense += tx.net_amount;
      }
      txByToy.set(tx.toy_id, cur);
    });

    return toys.map((toy) => {
      const investment = Math.max(0, Number(toy.purchase_price ?? 0) || 0);
      const rentalStats = rentalRevenueByToy.get(toy.id) ?? {
        revenue: 0,
        count: 0,
      };
      const txStats = txByToy.get(toy.id) ?? {
        extraIncome: 0,
        maintenanceExpense: 0,
      };
      const totalRevenue = Number(
        (rentalStats.revenue + txStats.extraIncome).toFixed(2),
      );
      const maintenanceCost = Number(txStats.maintenanceExpense.toFixed(2));
      const netReturn = Number((totalRevenue - maintenanceCost).toFixed(2));
      const balanceVsInvestment = Number((netReturn - investment).toFixed(2));
      const paybackPercent =
        investment > 0 ? Math.round((netReturn / investment) * 100) : null;

      return {
        toy,
        investment,
        rentalCount: rentalStats.count,
        totalRevenue,
        maintenanceCost,
        netReturn,
        balanceVsInvestment,
        paybackPercent,
        isPaidBack: investment > 0 && netReturn >= investment,
      };
    });
  }, [toys, matrixRentals, transactions]);

  const roiTotals = useMemo(() => {
    let totalInvestment = 0;
    let toysWithInvestment = 0;
    let totalRevenue = 0;
    let totalMaintenance = 0;
    let totalNetReturn = 0;
    let paidBackCount = 0;

    roiRows.forEach((row) => {
      if (row.investment > 0) {
        totalInvestment += row.investment;
        toysWithInvestment += 1;
      }
      if (row.isPaidBack) paidBackCount += 1;
      totalRevenue += row.totalRevenue;
      totalMaintenance += row.maintenanceCost;
      totalNetReturn += row.netReturn;
    });

    const fleetPaybackPercent =
      totalInvestment > 0
        ? Math.round((totalNetReturn / totalInvestment) * 100)
        : null;

    return {
      totalInvestment,
      toysWithInvestment,
      totalRevenue,
      totalMaintenance,
      totalNetReturn,
      paidBackCount,
      fleetPaybackPercent,
    };
  }, [roiRows]);

  const filteredRoiRows = useMemo(() => {
    const q = roiSearch.trim().toLowerCase();
    return roiRows
      .filter((row) => {
        if (roiFilter === 'with_investment' && row.investment <= 0) return false;
        if (roiFilter === 'paid_back' && !row.isPaidBack) return false;
        if (
          roiFilter === 'in_payback' &&
          (row.investment <= 0 || row.isPaidBack)
        ) {
          return false;
        }
        if (!q) return true;
        return (
          row.toy.name.toLowerCase().includes(q) ||
          row.toy.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.netReturn - a.netReturn);
  }, [roiRows, roiFilter, roiSearch]);

  const openNewTransactionModal = (
    prefill?: Partial<FinancialTransactionFormValues>,
  ) => {
    setEditingTx(null);
    setTxPrefill(prefill ?? null);
    setTxModalOpen(true);
  };

  const openEditTransactionModal = (tx: FinancialTransaction) => {
    setEditingTx(tx);
    setTxPrefill(null);
    setTxModalOpen(true);
  };

  const handleLaunchRentalToCashFlow = (rental: Rental) => {
    const customer = customerMap.get(rental.customer_id);
    const { depositAmount, remainingBalance } = resolveRentalDepositBreakdown(
      rental,
      defaultDepositPercentage,
    );
    const singleToyId = rental.toy_ids.length === 1 ? rental.toy_ids[0] : null;
    const dueMatch = /^\d{4}-\d{2}-\d{2}/.exec(rental.start_date);
    const dueDate = dueMatch ? dueMatch[0] : todayYmd();

    const isDepositStep =
      rental.payment_status === 'unpaid' ||
      rental.payment_status === 'receipt_submitted';
    const isBalanceStep =
      rental.payment_status === 'deposit_paid' ||
      rental.payment_status === 'partial';

    const amount = isDepositStep
      ? depositAmount
      : isBalanceStep && remainingBalance > 0
        ? remainingBalance
        : rental.total_price;

    openNewTransactionModal({
      type: 'income',
      nature: isDepositStep ? 'rental_deposit' : 'rental_balance',
      category: isDepositStep ? 'Sinal / Reserva' : 'Locação de Brinquedos',
      description: `${isDepositStep ? 'Sinal' : isBalanceStep ? 'Saldo' : 'Locação'} #${rental.id.slice(0, 8)} · ${customer?.full_name ?? 'Cliente'}`,
      gross_amount: amount,
      fee_amount: 0,
      net_amount: amount,
      payment_method: 'pix',
      status:
        rental.payment_status === 'receipt_submitted' ? 'pending' : 'paid',
      due_date: dueDate,
      paid_date:
        rental.payment_status === 'receipt_submitted' ? null : todayYmd(),
      rental_id: rental.id,
      toy_id: singleToyId,
    });
  };

  const handleLaunchExpenseForRental = (rental: Rental) => {
    const customer = customerMap.get(rental.customer_id);
    const singleToyId = rental.toy_ids.length === 1 ? rental.toy_ids[0] : null;
    const dueMatch = /^\d{4}-\d{2}-\d{2}/.exec(
      rental.event_dates?.[0] || rental.start_date,
    );
    const dueDate = dueMatch ? dueMatch[0] : todayYmd();

    openNewTransactionModal({
      type: 'expense',
      nature: 'variable_cost',
      category: 'Monitor / Equipe',
      description: `Despesa Evento #${rental.id.slice(0, 8)} · ${customer?.full_name ?? 'Cliente'}`,
      gross_amount: 0,
      fee_amount: 0,
      net_amount: 0,
      payment_method: 'pix',
      status: 'paid',
      due_date: dueDate,
      paid_date: todayYmd(),
      rental_id: rental.id,
      toy_id: singleToyId,
    });
  };

  const handleSubmitTransaction = async (
    values: FinancialTransactionFormValues,
  ) => {
    setTxLocalError(null);
    setTxFeedback(null);
    if (editingTx) {
      await onUpdateTransaction(editingTx.id, values);
      setTxFeedback('Movimentação financeira atualizada.');
    } else {
      await onCreateTransaction(values);
      setTxFeedback('Movimentação registrada no fluxo de caixa.');
    }
    setActiveTab('transactions');
    setTimeout(() => setTxFeedback(null), 3500);
  };

  const handleQuickMarkPaid = async (tx: FinancialTransaction) => {
    setTxLocalError(null);
    setTxFeedback(null);
    try {
      await onUpdateTransactionStatus(tx.id, 'paid', todayYmd());
      setTxFeedback(`Baixa confirmada para "${tx.description}".`);
      setTimeout(() => setTxFeedback(null), 3000);
    } catch (err) {
      setTxLocalError(
        err instanceof Error ? err.message : 'Erro ao confirmar baixa.',
      );
    }
  };

  const handleConfirmDeleteTx = async (id: string) => {
    setTxLocalError(null);
    setTxFeedback(null);
    setDeletingTxId(id);
    try {
      await onDeleteTransaction(id);
      setConfirmDeleteId(null);
      setTxFeedback(
        'Lançamento financeiro excluído e indicadores atualizados com sucesso.',
      );
      setTimeout(() => setTxFeedback(null), 4000);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === 'object' &&
              err !== null &&
              'message' in err &&
              typeof (err as { message?: unknown }).message === 'string'
            ? (err as { message: string }).message
            : 'Erro ao excluir movimentação.';
      setTxLocalError(message);
    } finally {
      setDeletingTxId(null);
    }
  };

  const partnerContractRentals = useMemo(() => {
    return matrixRentals
      .filter((r) => {
        if (
          r.status === 'cancelled' ||
          r.status === 'pendente_analise' ||
          r.payment_status === 'refunded'
        ) {
          return false;
        }
        const accounting = rentalAccountingMap.get(r.id);
        if (!accounting || !accounting.split.isPartnerRental || accounting.split.payoutAmount <= 0) {
          return false;
        }
        const isConfirmed =
          isRentalDepositConfirmed(r) ||
          (rentalTxTotals.get(r.id)?.paidNet ?? 0) > 0 ||
          r.partner_payout_status === 'paid';
        if (!isConfirmed) return false;
        return rentalMatchesYearMonth(r, partnerMonthFilter);
      })
      .sort((a, b) => {
        const aPaid = a.partner_payout_status === 'paid' ? 1 : 0;
        const bPaid = b.partner_payout_status === 'paid' ? 1 : 0;
        if (aPaid !== bPaid) return aPaid - bPaid;
        return b.start_date.localeCompare(a.start_date);
      });
  }, [matrixRentals, rentalAccountingMap, rentalTxTotals, partnerMonthFilter]);

  const partnerPeriodTotals = useMemo(() => {
    let totalGross = 0;
    let totalPending = 0;
    let totalPaid = 0;
    let totalLocaBrinkNet = 0;
    let totalEventExpenses = 0;

    partnerContractRentals.forEach((rental) => {
      const accounting = rentalAccountingMap.get(rental.id);
      if (!accounting) return;
      const gross = Number(rental.total_price ?? 0);
      totalGross += gross;
      if (rental.partner_payout_status === 'paid') {
        totalPaid += accounting.split.payoutAmount;
      } else {
        totalPending += accounting.split.payoutAmount;
      }
      totalLocaBrinkNet += accounting.eventNetProfit;
      totalEventExpenses += accounting.eventExpenses;
    });

    return {
      totalGross: Number(totalGross.toFixed(2)),
      totalPending: Number(totalPending.toFixed(2)),
      totalPaid: Number(totalPaid.toFixed(2)),
      totalLocaBrinkNet: Number(totalLocaBrinkNet.toFixed(2)),
      totalEventExpenses: Number(totalEventExpenses.toFixed(2)),
    };
  }, [partnerContractRentals, rentalAccountingMap]);

  const filteredRentals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matrixRentals.filter((rental) => {
      if (rental.status === 'pendente_analise') return false;
      const isConfirmed =
        isRentalDepositConfirmed(rental) ||
        (rentalTxTotals.get(rental.id)?.paidNet ?? 0) > 0;
      const isReceiptAwaitingCheck =
        rental.payment_status === 'receipt_submitted';
      if (!isConfirmed && !isReceiptAwaitingCheck) {
        return false;
      }
      if (isReceiptAwaitingCheck && paymentFilter !== 'receipt_submitted' && paymentFilter !== 'all') {
        return false;
      }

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
  }, [matrixRentals, rentalTxTotals, paymentFilter, search, customerMap, toyMap]);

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

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="Seções financeiras"
            className="inline-flex flex-wrap items-center gap-1 self-start rounded-lg border border-slate-200 bg-white p-1"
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
              Resumo & Locações
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'transactions'}
              onClick={() => setActiveTab('transactions')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'transactions'
                  ? 'bg-[#2563eb] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Fluxo de Caixa
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'roi'}
              onClick={() => setActiveTab('roi')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'roi'
                  ? 'bg-[#2563eb] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              ROI dos Brinquedos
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

          <button
            type="button"
            onClick={() => openNewTransactionModal()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
          >
            <Plus className="h-4 w-4" />
            <span>Nova Movimentação</span>
          </button>
        </div>
      </div>

      {activeTab === 'ledger' ? (
        <>
          {/* Resumo Financeiro */}
          <section
            aria-label="Resumo financeiro"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Faturamento Bruto Recebido
                </p>
                <ArrowDownLeft className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(summary.realizedCash)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Confirmado {formatBRL(summary.totalBilled)} · Taxas{' '}
                {formatBRL(summary.paidFees)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                A Receber Futuro
              </p>
              <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                {formatBRL(summary.pendingReceivables)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                Saldos restantes de reservas confirmadas
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Custos Operacionais
                </p>
                <ArrowUpRight className="h-4 w-4 text-[#ef4444]" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-[#ef4444] tabular-nums">
                {formatBRL(summary.nonPartnerOperationalCosts)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Fixos, variáveis e manutenção
                {summary.pendingNonPartnerCosts > 0
                  ? ` · ${formatBRL(summary.pendingNonPartnerCosts)} pendente`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Repasses a Parceiros
                </p>
                <Receipt className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                {formatBRL(summary.totalPartnerPayouts)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                {formatBRL(summary.paidPartnerPayouts)} pago ·{' '}
                <strong className="font-semibold text-amber-800">
                  {formatBRL(summary.pendingPartnerPayouts)} a pagar
                </strong>
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Saldo Líquido Real (LocaBrink)
                </p>
                <Wallet className="h-4 w-4 text-[#2563eb]" />
              </div>
              <p
                className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                  summary.netProfit >= 0 ? 'text-[#2563eb]' : 'text-[#ef4444]'
                }`}
              >
                {formatBRL(summary.netProfit)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Retiradas {formatBRL(summary.ownerDraws)} · Livre{' '}
                {formatBRL(summary.cashAfterDraws)}
              </p>
            </div>
          </section>

          {/* Bloco Destacado: Repasses a Parceiros (Filtro por Período + 4 Indicadores + Pagar Parceiro) */}
          <section
            aria-label="Repasses a Parceiros"
            className="overflow-hidden rounded-xl border border-slate-200 bg-white"
          >
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Repasses a Parceiros
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Divisão automática (50/50 ou percentual do brinquedo) preservando intacta a parte do parceiro e abatendo custos operacionais apenas da parte da LocaBrink.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="month"
                  aria-label="Filtrar repasses a parceiros por mês"
                  value={partnerMonthFilter}
                  onChange={(e) => setPartnerMonthFilter(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs font-semibold text-slate-800 focus:border-[#2563eb] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    setPartnerMonthFilter((cur) =>
                      cur ? '' : getCurrentYearMonth(),
                    )
                  }
                  className={`h-9 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    partnerMonthFilter === ''
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {partnerMonthFilter === '' ? 'Todos os períodos' : 'Ver todos'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <p className="text-[11px] font-medium text-slate-500">
                  Total Bruto das Locações de Parceiros
                </p>
                <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatBRL(partnerPeriodTotals.totalGross)}
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                <p className="text-[11px] font-semibold text-amber-900">
                  Total a Pagar a Parceiros (Pendente)
                </p>
                <p className="mt-1 font-mono text-lg font-bold text-amber-800 tabular-nums">
                  {formatBRL(partnerPeriodTotals.totalPending)}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                <p className="text-[11px] font-semibold text-emerald-900">
                  Total Já Pago a Parceiros
                </p>
                <p className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                  {formatBRL(partnerPeriodTotals.totalPaid)}
                </p>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3.5">
                <p className="text-[11px] font-semibold text-slate-700">
                  Saldo Líquido da LocaBrink (Sua Parte - Custos Op.)
                </p>
                <p
                  className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                    partnerPeriodTotals.totalLocaBrinkNet >= 0
                      ? 'text-[#2563eb]'
                      : 'text-[#ef4444]'
                  }`}
                >
                  {formatBRL(partnerPeriodTotals.totalLocaBrinkNet)}
                </p>
                {partnerPeriodTotals.totalEventExpenses > 0 && (
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                    Custos op. abatidos: {formatBRL(partnerPeriodTotals.totalEventExpenses)}
                  </p>
                )}
              </div>
            </div>

            {partnerContractRentals.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                {partnerMonthFilter
                  ? 'Nenhum contrato com brinquedo de parceiro no mês selecionado.'
                  : 'Nenhum contrato confirmado com brinquedo de parceiro no momento.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="px-5 py-3">Contrato / Brinquedo</th>
                      <th className="px-4 py-3">Parceiro</th>
                      <th className="px-4 py-3 text-right">Valor Total</th>
                      <th className="px-4 py-3 text-right">A Pagar / Repasse</th>
                      <th className="px-4 py-3 text-right">Líquido LocaBrink</th>
                      <th className="px-4 py-3">Status Repasse</th>
                      <th className="px-5 py-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {partnerContractRentals.map((rental) => {
                      const customer = customerMap.get(rental.customer_id);
                      const accounting = rentalAccountingMap.get(rental.id);
                      const split = accounting?.split;
                      const partner = split?.partnerId
                        ? partnerMap.get(split.partnerId)
                        : rental.partner_id
                          ? partnerMap.get(rental.partner_id)
                          : undefined;
                      const toyNames = rental.toy_ids
                        .map((tid) => toyMap.get(tid)?.name ?? 'Brinquedo')
                        .join(', ');
                      const partnerAmt = split?.payoutAmount ?? Number(rental.partner_payout_amount ?? 0);
                      const partnerPct = split?.payoutPercentage ?? Number(rental.partner_payout_percentage ?? 0);
                      const locabrinkNet = accounting?.eventNetProfit ?? Math.max(0, Number(rental.total_price ?? 0) - partnerAmt);
                      const eventExpenses = accounting?.eventExpenses ?? 0;
                      const isPaid = rental.partner_payout_status === 'paid';

                      return (
                        <tr key={`partner-split-${rental.id}`} className="hover:bg-slate-50">
                          <td className="px-5 py-3">
                            <div className="font-medium text-slate-900">
                              {customer?.full_name ?? 'Cliente'}
                            </div>
                            <div className="text-xs text-slate-600">
                              {toyNames}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                              #{rental.id.slice(0, 8)} · {formatRentalDatesLabel(rental)}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                            {partner?.name ?? split?.partnerName ?? 'Parceiro vinculado'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatBRL(rental.total_price)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-amber-800 tabular-nums whitespace-nowrap">
                            {formatBRL(partnerAmt)} ({partnerPct}%)
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <div
                              className={`font-bold ${
                                locabrinkNet >= 0 ? 'text-[#2563eb]' : 'text-[#ef4444]'
                              }`}
                            >
                              {formatBRL(locabrinkNet)}
                            </div>
                            {eventExpenses > 0 && (
                              <div className="text-[10px] text-slate-500">
                                -{formatBRL(eventExpenses)} custos op.
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                isPaid
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                              }`}
                            >
                              {isPaid ? 'Pago ao Parceiro' : 'A Pagar ao Parceiro'}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              {isSafeHttpOrHttpsUrl(
                                rental.partner_payout_receipt_url,
                              ) && (
                                <a
                                  href={rental.partner_payout_receipt_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span>Ver Comprovante</span>
                                </a>
                              )}
                              {onMarkPartnerPayoutPaid && (
                                <button
                                  type="button"
                                  onClick={() => setPayoutModalRentalId(rental.id)}
                                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                                    isPaid
                                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                  }`}
                                >
                                  <Receipt className="h-3.5 w-3.5" />
                                  <span>
                                    {isPaid
                                      ? 'Editar Comprovante'
                                      : 'Pagar Parceiro'}
                                  </span>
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
                      const accounting = rentalAccountingMap.get(rental.id);
                      const split = accounting?.split;
                      const isPartnerToy = Boolean(
                        split?.isPartnerRental && split.payoutAmount > 0,
                      );
                      const partnerAmt = split?.payoutAmount ?? 0;
                      const partnerPct = split?.payoutPercentage ?? 0;
                      const eventExpenses = accounting?.eventExpenses ?? 0;
                      const eventNetProfit =
                        accounting?.eventNetProfit ?? rental.total_price;

                      return (
                        <tr key={rental.id} className="h-12 hover:bg-slate-50">
                          <td className="px-5 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-slate-900">
                                {customer?.full_name ?? 'Cliente'}
                              </span>
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isPartnerToy
                                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                                    : 'border-slate-200 bg-slate-50 text-slate-700'
                                }`}
                              >
                                {isPartnerToy
                                  ? `Parceiro (${partnerPct}/${Math.max(0, 100 - partnerPct)})`
                                  : 'Próprio (100%)'}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">
                              #{rental.id.slice(0, 8)}
                              {(() => {
                                const linked = rentalTxTotals.get(rental.id);
                                if (!linked) return null;
                                return (
                                  <span className="ml-2 text-emerald-700">
                                    · {linked.count}{' '}
                                    {linked.count === 1 ? 'lanç.' : 'lançs.'} (
                                    {formatBRL(linked.paidNet)})
                                  </span>
                                );
                              })()}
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
                            <div>{formatBRL(rental.total_price)}</div>
                            <div className="mt-0.5 space-y-0.5 text-[10px]">
                              {isPartnerToy && (
                                <>
                                  <div className="font-medium text-amber-800">
                                    Repasse ({partnerPct}%):{' '}
                                    {formatBRL(partnerAmt)} ·{' '}
                                    {rental.partner_payout_status === 'paid'
                                      ? 'Pago'
                                      : 'Pendente'}
                                  </div>
                                </>
                              )}
                              {eventExpenses > 0 && (
                                <div className="font-medium text-[#ef4444]">
                                  Despesas op.: -{formatBRL(eventExpenses)}
                                </div>
                              )}
                              <div
                                className={`font-semibold ${
                                  eventNetProfit >= 0
                                    ? 'text-[#2563eb]'
                                    : 'text-[#ef4444]'
                                }`}
                              >
                                Líq. LocaBrink: {formatBRL(eventNetProfit)}
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {isPartnerToy &&
                                onMarkPartnerPayoutPaid && (
                                  <button
                                    type="button"
                                    onClick={() => setPayoutModalRentalId(rental.id)}
                                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                                      rental.partner_payout_status === 'paid'
                                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                    }`}
                                  >
                                    <Receipt className="h-3.5 w-3.5" />
                                    <span>
                                      {rental.partner_payout_status === 'paid'
                                        ? 'Editar Comprovante'
                                        : 'Pagar Parceiro'}
                                    </span>
                                  </button>
                                )}
                              {isSafeHttpOrHttpsUrl(
                                rental.partner_payout_receipt_url,
                              ) && (
                                <a
                                  href={rental.partner_payout_receipt_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Abrir comprovante do repasse ao parceiro"
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span>Recibo Repasse</span>
                                </a>
                              )}
                              {rental.status !== 'cancelled' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleLaunchRentalToCashFlow(rental)
                                    }
                                    title="Registrar entrada desta locação no Fluxo de Caixa"
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <Wallet className="h-3.5 w-3.5 text-[#2563eb]" />
                                    <span>Lançar Caixa</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleLaunchExpenseForRental(rental)
                                    }
                                    title="Lançar despesa operacional (monitor, combustível/frete ou manutenção) abatida apenas da LocaBrink"
                                    className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50/70 px-2.5 py-1 text-xs font-medium text-[#b91c1c] hover:bg-red-100"
                                  >
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                    <span>+ Despesa</span>
                                  </button>
                                </>
                              )}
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
                                  Confirmar Recebimento do Caução / Sinal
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
      ) : activeTab === 'transactions' ? (
        <>
          {/* KPIs do Fluxo de Caixa */}
          <section
            aria-label="Indicadores do fluxo de caixa"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Caixa Realizado
                </p>
                <ArrowDownLeft className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(summary.realizedCash)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Extrato líquido {formatBRL(txSummary.paidIncomeNet)} · Taxas{' '}
                {formatBRL(txSummary.paidIncomeFees)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                A Receber Futuro
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-amber-700 tabular-nums">
                {formatBRL(summary.pendingReceivables)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                {txSummary.pendingCount} pendente(s) · {txSummary.overdueCount}{' '}
                em atraso
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Custos Operacionais
                </p>
                <ArrowUpRight className="h-4 w-4 text-[#ef4444]" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-[#ef4444] tabular-nums">
                {formatBRL(summary.operationalCosts)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Fixos, variáveis e manutenção
                {txSummary.pendingExpenseNet > 0
                  ? ` · A pagar ${formatBRL(txSummary.pendingExpenseNet)}`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Lucro Líquido
                </p>
                <Wallet className="h-4 w-4 text-[#2563eb]" />
              </div>
              <p
                className={`mt-2 font-display text-2xl font-bold tabular-nums ${
                  summary.netProfit >= 0 ? 'text-[#2563eb]' : 'text-[#ef4444]'
                }`}
              >
                {formatBRL(summary.netProfit)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                {summary.pendingPartnerPayouts > 0
                  ? `Já desconta ${formatBRL(summary.pendingPartnerPayouts)} de repasse a parceiros`
                  : 'Caixa realizado menos custos operacionais'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Retiradas</p>
              <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {formatBRL(summary.ownerDraws)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Pró-labore / sócios · Livre {formatBRL(summary.cashAfterDraws)}
              </p>
            </div>
          </section>

          {(transactionsError || txLocalError) && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{txLocalError || transactionsError}</span>
            </div>
          )}

          {txFeedback && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{txFeedback}</span>
            </div>
          )}

          {/* Filtros do Fluxo de Caixa */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-[#f8fafc] p-1">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'income', label: 'Entradas' },
                    { id: 'expense', label: 'Saídas' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTxTypeFilter(item.id)}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                      txTypeFilter === item.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Filtrar por status da movimentação"
                value={txStatusFilter}
                onChange={(e) =>
                  setTxStatusFilter(e.target.value as TxStatusFilter)
                }
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-[#2563eb] focus:outline-none"
              >
                <option value="all">Todos os status</option>
                <option value="paid">Pago</option>
                <option value="pending">Pendente</option>
                <option value="overdue">Atrasado</option>
                <option value="cancelled">Cancelado</option>
              </select>

              <select
                aria-label="Filtrar por natureza"
                value={txNatureFilter}
                onChange={(e) =>
                  setTxNatureFilter(e.target.value as TxNatureFilter)
                }
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-[#2563eb] focus:outline-none"
              >
                <option value="all">Todas as naturezas</option>
                {(
                  Object.entries(FINANCIAL_NATURE_META) as Array<
                    [FinancialTransactionNature, { label: string }]
                  >
                ).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.label}
                  </option>
                ))}
              </select>

              <input
                type="month"
                aria-label="Filtrar por mês"
                value={txMonthFilter}
                onChange={(e) => setTxMonthFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-700 focus:border-[#2563eb] focus:outline-none"
              />
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Buscar descrição, responsável ou brinquedo..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Lançamentos do Fluxo de Caixa ({filteredTransactions.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Controle central de receitas, taxas de maquininha, manutenção de ativos e despesas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openNewTransactionModal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5 text-[#2563eb]" />
                <span>Registrar Movimentação</span>
              </button>
            </div>

            {isTransactionsLoading && transactions.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                Carregando movimentações financeiras...
              </div>
            ) : filteredTransactions.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-sm text-slate-500">
                  Nenhuma movimentação encontrada para os filtros atuais.
                </p>
                <button
                  type="button"
                  onClick={() => openNewTransactionModal()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Registrar primeira movimentação</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="px-5 py-3">Vencimento / Pagto</th>
                      <th className="px-4 py-3">Descrição & Categoria</th>
                      <th className="px-4 py-3">Vínculo / Responsável</th>
                      <th className="px-4 py-3">Forma</th>
                      <th className="px-4 py-3 text-right">Valor Líquido</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransactions.map((tx) => {
                      const statusMeta = FINANCIAL_STATUS_META[tx.status];
                      const natureMeta = FINANCIAL_NATURE_META[tx.nature];
                      const linkedToy = tx.toy_id
                        ? toyMap.get(tx.toy_id)
                        : undefined;
                      const linkedRental = tx.rental_id
                        ? rentalMap.get(tx.rental_id)
                        : undefined;
                      const linkedCustomer = linkedRental
                        ? customerMap.get(linkedRental.customer_id)
                        : undefined;
                      const isOrphanRentalTx = Boolean(
                        tx.rental_id && !linkedRental,
                      );
                      const isConfirmingDelete = confirmDeleteId === tx.id;
                      const isDeletingThis = deletingTxId === tx.id;

                      return (
                        <tr key={tx.id} className="hover:bg-slate-50">
                          <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            <div>{formatShortDate(tx.due_date)}</div>
                            {tx.paid_date && (
                              <div className="text-[11px] text-emerald-700">
                                Pago {formatShortDate(tx.paid_date)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-slate-900">
                                {tx.description}
                              </span>
                              {isOrphanRentalTx && (
                                <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 whitespace-nowrap">
                                  Contrato Excluído (Órfão)
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {tx.category}
                              {natureMeta ? ` · ${natureMeta.label}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {linkedRental && (
                              <div className="font-medium text-slate-800">
                                Locação #{linkedRental.id.slice(0, 8)}
                                {linkedCustomer
                                  ? ` · ${linkedCustomer.full_name}`
                                  : ''}
                              </div>
                            )}
                            {isOrphanRentalTx && tx.rental_id && (
                              <div className="font-medium text-amber-800">
                                Locação #{tx.rental_id.slice(0, 8)} (contrato removido)
                              </div>
                            )}
                            {linkedToy && (
                              <div className="text-slate-600">
                                Brinquedo: {linkedToy.name}
                              </div>
                            )}
                            {tx.responsible_person && (
                              <div className="text-slate-500">
                                Resp.: {tx.responsible_person}
                              </div>
                            )}
                            {!linkedRental &&
                              !isOrphanRentalTx &&
                              !linkedToy &&
                              !tx.responsible_person && (
                                <span className="text-slate-400">—</span>
                              )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {FINANCIAL_PAYMENT_METHOD_LABELS[tx.payment_method] ??
                              tx.payment_method}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <div
                              className={`font-semibold ${
                                tx.type === 'income'
                                  ? 'text-emerald-700'
                                  : 'text-[#ef4444]'
                              }`}
                            >
                              {tx.type === 'income' ? '+' : '-'}
                              {formatBRL(tx.net_amount)}
                            </div>
                            {tx.fee_amount > 0 && (
                              <div className="text-[11px] text-slate-400">
                                Bruto {formatBRL(tx.gross_amount)} · Taxa{' '}
                                {formatBRL(tx.fee_amount)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${statusMeta.colorClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {tx.category === 'Repasse Parceiro' &&
                                tx.type === 'expense' &&
                                linkedRental &&
                                onMarkPartnerPayoutPaid && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPayoutModalRentalId(linkedRental.id)
                                    }
                                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                                      linkedRental.partner_payout_status === 'paid'
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                        : 'border-blue-200 bg-blue-50 text-[#2563eb] hover:bg-blue-100'
                                    }`}
                                  >
                                    <Receipt className="h-3.5 w-3.5" />
                                    <span>
                                      {linkedRental.partner_payout_status === 'paid'
                                        ? 'Editar Comprovante'
                                        : 'Marcar Repasse como Pago'}
                                    </span>
                                  </button>
                                )}
                              {(tx.status === 'pending' ||
                                tx.status === 'overdue') && (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickMarkPaid(tx)}
                                  title="Dar baixa como pago hoje"
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Dar Baixa</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditTransactionModal(tx)}
                                title="Editar movimentação"
                                className="inline-flex items-center rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingThis}
                                onClick={() => {
                                  if (isConfirmingDelete) {
                                    void handleConfirmDeleteTx(tx.id);
                                  } else {
                                    setTxLocalError(null);
                                    setConfirmDeleteId(tx.id);
                                  }
                                }}
                                title={
                                  isConfirmingDelete
                                    ? 'Clique novamente para excluir permanentemente'
                                    : 'Excluir movimentação financeira'
                                }
                                aria-label={
                                  isConfirmingDelete
                                    ? `Confirmar exclusão de ${tx.description}`
                                    : `Excluir ${tx.description}`
                                }
                                className={
                                  isConfirmingDelete
                                    ? 'inline-flex items-center gap-1 rounded-md bg-[#ef4444] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-red-600 disabled:opacity-60'
                                    : 'inline-flex items-center rounded-md border border-slate-200 p-1.5 text-slate-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-[#ef4444] disabled:opacity-60'
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {isConfirmingDelete && (
                                  <span>
                                    {isDeletingThis
                                      ? 'Excluindo...'
                                      : 'Confirmar Exclusão?'}
                                  </span>
                                )}
                              </button>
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
      ) : activeTab === 'roi' ? (
        <>
          {/* KPIs de ROI da Frota */}
          <section
            aria-label="Resumo de ROI da frota"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Investimento na Frota
                </p>
                <TrendingUp className="h-4 w-4 text-[#2563eb]" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-slate-900 tabular-nums">
                {formatBRL(roiTotals.totalInvestment)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                {roiTotals.toysWithInvestment} de {toys.length} brinquedos com
                custo cadastrado
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                Receita Atribuída
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(roiTotals.totalRevenue)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                Locações ativas/concluídas + receitas avulsas
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Manutenção & Custos
                </p>
                <Wrench className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold text-amber-700 tabular-nums">
                {formatBRL(roiTotals.totalMaintenance)}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                Despesas do caixa vinculadas aos brinquedos
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">
                Payback Geral da Frota
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-[#2563eb] tabular-nums">
                {roiTotals.fleetPaybackPercent !== null
                  ? `${roiTotals.fleetPaybackPercent}%`
                  : '—'}
              </p>
              <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                Retorno líquido {formatBRL(roiTotals.totalNetReturn)} ·{' '}
                {roiTotals.paidBackCount} quitado(s)
              </p>
            </div>
          </section>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
              {(
                [
                  { id: 'all', label: 'Todos os Brinquedos' },
                  { id: 'with_investment', label: 'Com Investimento' },
                  { id: 'paid_back', label: 'Quitados (>= 100%)' },
                  { id: 'in_payback', label: 'Em Payback' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoiFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    roiFilter === tab.id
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
                value={roiSearch}
                onChange={(e) => setRoiSearch(e.target.value)}
                placeholder="Buscar brinquedo ou categoria..."
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Retorno sobre Investimento (ROI) por Brinquedo
              </h2>
              <p className="text-xs text-slate-500">
                Cadastre o valor de compra no Inventário e vincule manutenções no Fluxo de Caixa para acompanhar o payback de cada item.
              </p>
            </div>

            {filteredRoiRows.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                Nenhum brinquedo encontrado para os filtros selecionados.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="px-5 py-3">Brinquedo / Aquisição</th>
                      <th className="px-4 py-3 text-right">Investimento</th>
                      <th className="px-4 py-3 text-right">Receita</th>
                      <th className="px-4 py-3 text-right">Manutenção</th>
                      <th className="px-4 py-3 text-right">Retorno Líquido</th>
                      <th className="px-4 py-3">Payback</th>
                      <th className="px-5 py-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRoiRows.map((row) => {
                      const barWidth =
                        row.paybackPercent !== null
                          ? Math.max(0, Math.min(100, row.paybackPercent))
                          : 0;

                      return (
                        <tr key={row.toy.id} className="hover:bg-slate-50">
                          <td className="px-5 py-3">
                            <div className="font-medium text-slate-900">
                              {row.toy.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {row.toy.category}
                              {row.toy.purchase_date
                                ? ` · Compra ${formatShortDate(row.toy.purchase_date)}`
                                : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            {row.investment > 0
                              ? formatBRL(row.investment)
                              : 'Não informado'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-emerald-700">
                              {formatBRL(row.totalRevenue)}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {row.rentalCount}{' '}
                              {row.rentalCount === 1 ? 'locação' : 'locações'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-[#ef4444] tabular-nums whitespace-nowrap">
                            {row.maintenanceCost > 0
                              ? `-${formatBRL(row.maintenanceCost)}`
                              : formatBRL(0)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                            <span
                              className={
                                row.netReturn >= 0
                                  ? 'text-slate-900'
                                  : 'text-[#ef4444]'
                              }
                            >
                              {formatBRL(row.netReturn)}
                            </span>
                            {row.investment > 0 && (
                              <div
                                className={`text-[11px] font-normal ${
                                  row.balanceVsInvestment >= 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-400'
                                }`}
                              >
                                {row.balanceVsInvestment >= 0
                                  ? `Lucro +${formatBRL(row.balanceVsInvestment)}`
                                  : `Falta ${formatBRL(Math.abs(row.balanceVsInvestment))}`}
                              </div>
                            )}
                          </td>
                          <td className="min-w-[140px] px-4 py-3">
                            {row.paybackPercent === null ? (
                              <span className="text-xs text-slate-400">
                                Sem custo base
                              </span>
                            ) : (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-medium">
                                  <span
                                    className={
                                      row.isPaidBack
                                        ? 'text-emerald-700'
                                        : 'text-slate-700'
                                    }
                                  >
                                    {row.isPaidBack
                                      ? 'Quitado / Lucro'
                                      : 'Em Payback'}
                                  </span>
                                  <span className="font-mono tabular-nums text-slate-600">
                                    {row.paybackPercent}%
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className={`h-full rounded-full ${
                                      row.isPaidBack
                                        ? 'bg-emerald-600'
                                        : 'bg-[#2563eb]'
                                    }`}
                                    style={{ width: `${barWidth}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                openNewTransactionModal({
                                  type: 'expense',
                                  nature: 'asset_maintenance',
                                  category: 'Manutenção de Brinquedo',
                                  description: `Manutenção · ${row.toy.name}`,
                                  toy_id: row.toy.id,
                                  status: 'paid',
                                  due_date: todayYmd(),
                                  paid_date: todayYmd(),
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Wrench className="h-3.5 w-3.5 text-amber-600" />
                              <span>Lançar Manutenção</span>
                            </button>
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

      <TransactionFormModal
        isOpen={txModalOpen}
        editingTransaction={editingTx}
        prefill={txPrefill}
        rentals={rentals}
        customers={customers}
        toys={toys}
        isSaving={isSavingTransaction}
        onClose={() => {
          setTxModalOpen(false);
          setEditingTx(null);
          setTxPrefill(null);
        }}
        onSubmit={handleSubmitTransaction}
      />

      {onMarkPartnerPayoutPaid && (
        <PartnerPayoutModal
          isOpen={Boolean(payoutModalRental)}
          rental={payoutModalRental}
          toys={toys}
          partners={partners}
          partner={(() => {
            if (!payoutModalRental) return null;
            const resolvedId =
              rentalAccountingMap.get(payoutModalRental.id)?.split.partnerId ??
              payoutModalRental.partner_id;
            return resolvedId ? partnerMap.get(resolvedId) ?? null : null;
          })()}
          onClose={() => setPayoutModalRentalId(null)}
          onConfirm={async (params) => {
            await onMarkPartnerPayoutPaid(params);
            setLedgerNotice(
              'Comprovante enviado, repasse pago ao parceiro e saldo líquido atualizado.',
            );
            setTimeout(() => setLedgerNotice(null), 4000);
          }}
        />
      )}
    </div>
  );
}
