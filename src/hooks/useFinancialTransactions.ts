import { useCallback, useEffect, useState } from 'react';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type {
  FinancialPaymentMethod,
  FinancialTransaction,
  FinancialTransactionFormValues,
  FinancialTransactionNature,
  FinancialTransactionStatus,
  FinancialTransactionType,
} from '../types/database';

const TRANSACTIONS_STORAGE_KEY = 'locabrink_financial_transactions_v1';
const FETCH_TIMEOUT_MS = 10000;

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `fin-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeYmd(raw?: string | null, fallback: string | null = null): string | null {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1] : fallback;
}

function normalizeTransactionRow(
  raw: Partial<FinancialTransaction>,
): FinancialTransaction {
  const type: FinancialTransactionType =
    raw.type === 'expense' ? 'expense' : 'income';
  const nature: FinancialTransactionNature = (raw.nature as FinancialTransactionNature) || 'operational';
  const paymentMethod: FinancialPaymentMethod =
    (raw.payment_method as FinancialPaymentMethod) || 'pix';
  const status: FinancialTransactionStatus =
    raw.status === 'pending' ||
    raw.status === 'overdue' ||
    raw.status === 'cancelled'
      ? raw.status
      : 'paid';

  const gross = Math.max(0, Number(raw.gross_amount ?? 0) || 0);
  const fee = Math.max(0, Number(raw.fee_amount ?? 0) || 0);
  const rawNet = Number(raw.net_amount);
  const net = Number.isFinite(rawNet)
    ? Math.max(0, Number(rawNet.toFixed(2)))
    : Math.max(0, Number((gross - fee).toFixed(2)));

  const dueDate = normalizeYmd(raw.due_date, todayYmd()) ?? todayYmd();
  const paidDate =
    status === 'paid'
      ? normalizeYmd(raw.paid_date, dueDate)
      : normalizeYmd(raw.paid_date, null);

  return {
    id: raw.id ? String(raw.id) : generateLocalId(),
    type,
    nature,
    category: (raw.category || 'Geral').trim(),
    description: (raw.description || 'Movimentação financeira').trim(),
    gross_amount: Number(gross.toFixed(2)),
    fee_amount: Number(fee.toFixed(2)),
    net_amount: net,
    payment_method: paymentMethod,
    status,
    due_date: dueDate,
    paid_date: paidDate,
    rental_id: raw.rental_id || null,
    toy_id: raw.toy_id || null,
    responsible_person: raw.responsible_person?.trim() || null,
    notes: raw.notes?.trim() || null,
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || null,
  };
}

function readLocalTransactions(): FinancialTransaction[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TRANSACTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Partial<FinancialTransaction> => Boolean(entry && typeof entry === 'object'))
      .map(normalizeTransactionRow);
  } catch {
    return [];
  }
}

function writeLocalTransactions(list: FinancialTransaction[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRANSACTIONS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

function sortTransactions(list: FinancialTransaction[]): FinancialTransaction[] {
  return [...list].sort((a, b) => {
    const dueCmp = b.due_date.localeCompare(a.due_date);
    if (dueCmp !== 0) return dueCmp;
    return String(b.created_at).localeCompare(String(a.created_at));
  });
}

export function useFinancialTransactions() {
  const [transactions, setTransactions] = useState<FinancialTransaction[]>(() =>
    sortTransactions(readLocalTransactions()),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateList = useCallback(
    (updater: (prev: FinancialTransaction[]) => FinancialTransaction[]) => {
      setTransactions((prev) => {
        const next = sortTransactions(updater(prev));
        writeLocalTransactions(next);
        return next;
      });
    },
    [],
  );

  const fetchTransactionsSilent = useCallback(async () => {
    const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
    if (!supabase) return;
    try {
      const res = await supabase
        .from('financial_transactions')
        .select('*')
        .order('due_date', { ascending: false })
        .order('created_at', { ascending: false })
        .returns<FinancialTransaction[]>();
      if (!res.error && res.data) {
        const normalized = sortTransactions(res.data.map(normalizeTransactionRow));
        setTransactions(normalized);
        writeLocalTransactions(normalized);
      }
    } catch {
      // ignore silent sync error
    }
  }, []);

  const refreshTransactions = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const queryPromise = supabase
        .from('financial_transactions')
        .select('*')
        .order('due_date', { ascending: false })
        .order('created_at', { ascending: false })
        .returns<FinancialTransaction[]>();
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error('Tempo limite ao carregar movimentações financeiras.')),
          FETCH_TIMEOUT_MS,
        );
      });
      const res = await Promise.race([queryPromise, timeoutPromise]);
      if (res.error) throw res.error;
      if (res.data) {
        const normalized = sortTransactions(res.data.map(normalizeTransactionRow));
        setTransactions(normalized);
        writeLocalTransactions(normalized);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar financial_transactions.';
      console.warn('[LocaBrink] Falha ao consultar financial_transactions:', msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTransactions();
  }, [refreshTransactions]);

  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<
      NonNullable<ReturnType<typeof getSupabaseClient>>['channel']
    > | null = null;

    const setupRealtime = async () => {
      const supabase = await ensureSupabaseClient();
      if (!supabase || cancelled) return;
      channel = supabase
        .channel('financial-transactions-realtime-sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'financial_transactions' },
          () => {
            void fetchTransactionsSilent();
          },
        )
        .subscribe();
    };

    void setupRealtime();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void fetchTransactionsSilent();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      const client = getSupabaseClient();
      if (channel && client) {
        void client.removeChannel(channel);
      }
    };
  }, [fetchTransactionsSilent]);

  const createTransaction = useCallback(
    async (
      values: FinancialTransactionFormValues,
    ): Promise<FinancialTransaction> => {
      setIsSaving(true);
      setError(null);
      try {
        const id = generateLocalId();
        const normalized = normalizeTransactionRow({
          ...values,
          id,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });

        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
        if (supabase) {
          const { data, error: insertError } = await supabase
            .from('financial_transactions')
            .insert({
              id: normalized.id,
              type: normalized.type,
              nature: normalized.nature,
              category: normalized.category,
              description: normalized.description,
              gross_amount: normalized.gross_amount,
              fee_amount: normalized.fee_amount,
              net_amount: normalized.net_amount,
              payment_method: normalized.payment_method,
              status: normalized.status,
              due_date: normalized.due_date,
              paid_date: normalized.paid_date,
              rental_id: normalized.rental_id,
              toy_id: normalized.toy_id,
              responsible_person: normalized.responsible_person,
              notes: normalized.notes,
            })
            .select()
            .returns<FinancialTransaction[]>();

          if (insertError) throw new Error(insertError.message);
          const saved = data?.[0] ? normalizeTransactionRow(data[0]) : normalized;
          updateList((prev) => [saved, ...prev]);
          return saved;
        }

        updateList((prev) => [normalized, ...prev]);
        return normalized;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erro ao salvar movimentação financeira.';
        setError(msg);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [updateList],
  );

  const updateTransaction = useCallback(
    async (
      id: string,
      values: FinancialTransactionFormValues,
    ): Promise<FinancialTransaction> => {
      setIsSaving(true);
      setError(null);
      try {
        const normalized = normalizeTransactionRow({
          ...values,
          id,
          updated_at: new Date().toISOString(),
        });

        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
        if (supabase) {
          const { data, error: updateError } = await supabase
            .from('financial_transactions')
            .update({
              type: normalized.type,
              nature: normalized.nature,
              category: normalized.category,
              description: normalized.description,
              gross_amount: normalized.gross_amount,
              fee_amount: normalized.fee_amount,
              net_amount: normalized.net_amount,
              payment_method: normalized.payment_method,
              status: normalized.status,
              due_date: normalized.due_date,
              paid_date: normalized.paid_date,
              rental_id: normalized.rental_id,
              toy_id: normalized.toy_id,
              responsible_person: normalized.responsible_person,
              notes: normalized.notes,
              updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .select()
            .returns<FinancialTransaction[]>();

          if (updateError) throw new Error(updateError.message);
          const saved = data?.[0] ? normalizeTransactionRow(data[0]) : normalized;
          updateList((prev) => prev.map((tx) => (tx.id === id ? saved : tx)));
          return saved;
        }

        updateList((prev) =>
          prev.map((tx) =>
            tx.id === id ? { ...tx, ...normalized, created_at: tx.created_at } : tx,
          ),
        );
        return normalized;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erro ao atualizar movimentação financeira.';
        setError(msg);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [updateList],
  );

  const updateTransactionStatus = useCallback(
    async (
      id: string,
      status: FinancialTransactionStatus,
      paidDate?: string | null,
    ) => {
      setError(null);
      const resolvedPaidDate =
        status === 'paid' ? normalizeYmd(paidDate, todayYmd()) : null;

      const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
      if (supabase) {
        const { error: updateError } = await supabase
          .from('financial_transactions')
          .update({
            status,
            paid_date: resolvedPaidDate,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);

        if (updateError) {
          setError(updateError.message);
          throw new Error(updateError.message);
        }
      }

      updateList((prev) =>
        prev.map((tx) =>
          tx.id === id
            ? {
                ...tx,
                status,
                paid_date: resolvedPaidDate,
                updated_at: new Date().toISOString(),
              }
            : tx,
        ),
      );
    },
    [updateList],
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      setError(null);
      const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
      if (supabase) {
        const { error: deleteError } = await supabase
          .from('financial_transactions')
          .delete()
          .eq('id', id);
        if (deleteError) {
          setError(deleteError.message);
          throw new Error(deleteError.message);
        }
      }
      updateList((prev) => prev.filter((tx) => tx.id !== id));
    },
    [updateList],
  );

  const deleteTransactionsByRentalIds = useCallback(
    async (rentalIds: string[]) => {
      const uniqueIds = Array.from(
        new Set(rentalIds.map((id) => id.trim()).filter(Boolean)),
      );
      if (uniqueIds.length === 0) return;

      setError(null);
      const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
      if (supabase) {
        const { error: deleteError } = await supabase
          .from('financial_transactions')
          .delete()
          .in('rental_id', uniqueIds);
        if (deleteError) {
          setError(deleteError.message);
          throw deleteError;
        }
      }

      const idSet = new Set(uniqueIds);
      updateList((prev) =>
        prev.filter((tx) => !tx.rental_id || !idSet.has(tx.rental_id)),
      );
    },
    [updateList],
  );

  return {
    transactions,
    isLoading,
    isSaving,
    error,
    refreshTransactions,
    createTransaction,
    updateTransaction,
    updateTransactionStatus,
    deleteTransaction,
    deleteTransactionsByRentalIds,
    clearError: () => setError(null),
  };
}
