import { useCallback, useEffect, useState } from 'react';
import {
  formatStructuredCustomerAddress,
  maskCep,
  maskCpfCnpj,
} from '../lib/formatters';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type { Customer, CustomerFormValues } from '../types/database';

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `cust-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isMissingColumnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code ?? '');
  const message = String((err as { message?: unknown }).message ?? '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    message.includes('column') ||
    message.includes('schema cache')
  );
}

function isUniqueViolationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code ?? '');
  const message = String((err as { message?: unknown }).message ?? '').toLowerCase();
  return code === '23505' || message.includes('duplicate key');
}

function normalizeCustomerRow(row: Partial<Customer> & { id: string }): Customer {
  const resolvedName = (row.full_name || row.name || '').trim();
  const resolvedCpf = (row.cpf || row.cpf_cnpj || '').trim();
  const structuredAddress = formatStructuredCustomerAddress({
    street: row.street,
    number: row.number,
    complement: row.complement,
    neighborhood: row.neighborhood,
    city: row.city,
    state: row.state,
    cep: row.cep,
  });
  const resolvedAddress =
    (
      row.address ||
      row.billing_address ||
      structuredAddress ||
      ''
    ).trim() || null;
  const resolvedEventAddress =
    (row.event_address || resolvedAddress || '').trim() || null;

  return {
    id: row.id,
    cpf: resolvedCpf || null,
    cpf_cnpj: resolvedCpf,
    full_name: resolvedName,
    name: row.name ?? resolvedName,
    phone: (row.phone || '').trim(),
    email: row.email ?? null,
    cep: row.cep ?? null,
    street: row.street ?? null,
    number: row.number ?? null,
    complement: row.complement ?? null,
    neighborhood: row.neighborhood ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    address: resolvedAddress,
    billing_address: row.billing_address ?? resolvedAddress,
    event_address: resolvedEventAddress,
    notes: row.notes ?? null,
    tenant_id: row.tenant_id ?? null,
    created_at: row.created_at ?? new Date().toISOString(),
    updated_at: row.updated_at ?? null,
  };
}

function buildSqlCustomerPayload(values: CustomerFormValues) {
  const rawCpf = (values.cpf ?? values.cpf_cnpj).trim();
  const formattedCpf = maskCpfCnpj(rawCpf) || rawCpf;
  const rawCep = (values.cep ?? '').trim();
  const formattedCep = rawCep ? maskCep(rawCep) : null;

  return {
    cpf: formattedCpf,
    full_name: values.full_name.trim(),
    phone: values.phone.trim(),
    email: values.email.trim() || null,
    cep: formattedCep,
    street: values.street?.trim() || null,
    number: values.number?.trim() || null,
    complement: values.complement?.trim() || null,
    neighborhood: values.neighborhood?.trim() || null,
    city: values.city?.trim() || null,
    state: values.state?.trim().toUpperCase() || null,
    updated_at: new Date().toISOString(),
  };
}

function buildLegacyCustomerPayload(values: CustomerFormValues) {
  const trimmedName = values.full_name.trim();
  const structuredAddress = formatStructuredCustomerAddress({
    street: values.street,
    number: values.number,
    complement: values.complement,
    neighborhood: values.neighborhood,
    city: values.city,
    state: values.state,
    cep: values.cep,
  });
  const trimmedAddress =
    values.address.trim() || structuredAddress || null;
  return {
    full_name: trimmedName,
    name: trimmedName,
    cpf_cnpj: (values.cpf ?? values.cpf_cnpj).trim(),
    phone: values.phone.trim(),
    email: values.email.trim() || null,
    address: trimmedAddress,
    billing_address: trimmedAddress,
    event_address: values.event_address.trim() || trimmedAddress,
    notes: values.notes.trim() || null,
  };
}

export async function lookupCustomerByCpfSupabase(
  cpfOrCnpj: string,
): Promise<Customer | null> {
  const digits = cpfOrCnpj.replace(/\D/g, '');
  if (digits.length < 11) return null;

  const supabase = await ensureSupabaseClient();
  if (!supabase) return null;

  const masked = maskCpfCnpj(digits);
  const candidates = Array.from(new Set([masked, digits, cpfOrCnpj.trim()])).filter(
    Boolean,
  );

  try {
    const { data, error } = await supabase
      .from('customers')
      .select(
        'id, cpf, full_name, phone, email, cep, street, number, complement, neighborhood, city, state, created_at, updated_at',
      )
      .in('cpf', candidates)
      .limit(1)
      .returns<Customer[]>();

    if (!error && Array.isArray(data) && data.length > 0) {
      return normalizeCustomerRow(data[0]);
    }

    if (error && isMissingColumnError(error)) {
      const { data: legacyData, error: legacyError } = await supabase
        .from('customers')
        .select('*')
        .in('cpf_cnpj', candidates)
        .limit(1)
        .returns<Customer[]>();

      if (!legacyError && Array.isArray(legacyData) && legacyData.length > 0) {
        return normalizeCustomerRow(legacyData[0]);
      }
    }
  } catch {
    return null;
  }

  return null;
}

export interface UseCustomersReturn {
  customers: Customer[];
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  refreshCustomers: () => Promise<void>;
  createCustomer: (values: CustomerFormValues) => Promise<Customer>;
  updateCustomer: (id: string, values: CustomerFormValues) => Promise<Customer>;
  deleteCustomer: (id: string) => Promise<void>;
  deleteCustomerCascade: (
    id: string,
    linkedRentalIds?: string[],
  ) => Promise<{ deletedRentalIds: string[] }>;
  clearError: () => void;
}

export function useCustomers(): UseCustomersReturn {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshCustomers = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('customers')
        .select('*')
        .order('created_at', { ascending: false })
        .returns<Customer[]>();

      if (fetchError) throw fetchError;
      if (data) setCustomers(data.map(normalizeCustomerRow));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os clientes do Supabase.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCustomers();
  }, [refreshCustomers]);

  const updateCustomer = useCallback(
    async (id: string, values: CustomerFormValues): Promise<Customer> => {
      setIsSaving(true);
      setError(null);
      try {
        const sqlPayload = buildSqlCustomerPayload(values);
        const legacyFallback = buildLegacyCustomerPayload(values);
        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();

        if (supabase) {
          const { data, error: updateError } = await supabase
            .from('customers')
            .update(sqlPayload)
            .eq('id', id)
            .select()
            .returns<Customer[]>()
            .single();

          if (!updateError && data) {
            const normalized = normalizeCustomerRow({
              ...data,
              event_address: values.event_address.trim() || undefined,
              notes: values.notes.trim() || undefined,
            });
            setCustomers((prev) => {
              const exists = prev.some((c) => c.id === id);
              return exists
                ? prev.map((c) => (c.id === id ? normalized : c))
                : [normalized, ...prev];
            });
            return normalized;
          }

          if (updateError && isMissingColumnError(updateError)) {
            const { data: legacyData, error: legacyError } = await supabase
              .from('customers')
              .update(legacyFallback)
              .eq('id', id)
              .select()
              .returns<Customer[]>()
              .single();

            if (legacyError) throw legacyError;
            const normalized = normalizeCustomerRow(legacyData);
            setCustomers((prev) =>
              prev.map((c) => (c.id === id ? normalized : c)),
            );
            return normalized;
          }

          if (updateError) throw updateError;
        }

        let updatedLocal: Customer | null = null;
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id !== id) return c;
            updatedLocal = normalizeCustomerRow({
              ...c,
              ...sqlPayload,
              address: legacyFallback.address,
              event_address: legacyFallback.event_address,
              notes: legacyFallback.notes,
            });
            return updatedLocal;
          }),
        );
        if (!updatedLocal) throw new Error('Cliente não encontrado.');
        return updatedLocal;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Erro ao atualizar cliente.';
        setError(msg);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [],
  );

  const createCustomer = useCallback(
    async (values: CustomerFormValues): Promise<Customer> => {
      setIsSaving(true);
      setError(null);
      try {
        const targetId = generateLocalId();
        const sqlPayload = {
          id: targetId,
          ...buildSqlCustomerPayload(values),
        };
        const legacyFallback = {
          id: targetId,
          ...buildLegacyCustomerPayload(values),
        };

        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
        if (supabase) {
          const existingByCpf = await lookupCustomerByCpfSupabase(
            sqlPayload.cpf,
          );
          if (existingByCpf) {
            return await updateCustomer(existingByCpf.id, values);
          }

          const { data, error: insertError } = await supabase
            .from('customers')
            .insert(sqlPayload)
            .select()
            .returns<Customer[]>()
            .single();

          if (!insertError && data) {
            const normalized = normalizeCustomerRow({
              ...data,
              event_address: values.event_address.trim() || undefined,
              notes: values.notes.trim() || undefined,
            });
            setCustomers((prev) => [normalized, ...prev]);
            return normalized;
          }

          if (insertError && isUniqueViolationError(insertError)) {
            const conflictExisting = await lookupCustomerByCpfSupabase(
              sqlPayload.cpf,
            );
            if (conflictExisting) {
              return await updateCustomer(conflictExisting.id, values);
            }
          }

          if (insertError && isMissingColumnError(insertError)) {
            const { data: legacyData, error: legacyError } = await supabase
              .from('customers')
              .insert(legacyFallback)
              .select()
              .returns<Customer[]>()
              .single();

            if (legacyError) throw legacyError;
            const normalized = normalizeCustomerRow(legacyData);
            setCustomers((prev) => [normalized, ...prev]);
            return normalized;
          }

          if (insertError) throw insertError;
        }

        const localCustomer = normalizeCustomerRow({
          ...sqlPayload,
          address: legacyFallback.address,
          event_address: legacyFallback.event_address,
          notes: legacyFallback.notes,
          created_at: new Date().toISOString(),
        });
        setCustomers((prev) => [localCustomer, ...prev]);
        return localCustomer;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Erro ao cadastrar cliente.';
        setError(msg);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [updateCustomer],
  );

  const deleteCustomer = useCallback(async (id: string) => {
    setError(null);
    const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
    if (supabase) {
      const { error: deleteError } = await supabase
        .from('customers')
        .delete()
        .eq('id', id);

      if (deleteError) {
        setError(deleteError.message);
        throw deleteError;
      }
    }
    setCustomers((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const deleteCustomerCascade = useCallback(
    async (
      id: string,
      linkedRentalIds: string[] = [],
    ): Promise<{ deletedRentalIds: string[] }> => {
      setIsSaving(true);
      setError(null);
      try {
        const rentalIdSet = new Set(
          linkedRentalIds.map((rid) => rid.trim()).filter(Boolean),
        );
        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();

        if (supabase) {
          // Coleta IDs de contratos vinculados no banco antes da remoção
          const { data: dbRentals } = await supabase
            .from('rentals')
            .select('id')
            .eq('customer_id', id)
            .returns<Array<{ id: string }>>();
          if (Array.isArray(dbRentals)) {
            dbRentals.forEach((row) => {
              if (row?.id) rentalIdSet.add(row.id);
            });
          }

          // Executa RPC transacional no Supabase
          const { error: rpcError } = await supabase.rpc(
            'delete_customer_cascade',
            { target_customer_id: id },
          );

          // Segurança adicional: remove diretamente registros órfãos/antigos (ex.: sem customer_id no vínculo)
          // ou conclui a cascata caso a função RPC ainda não esteja publicada no banco
          const allRentalIds = Array.from(rentalIdSet);
          if (allRentalIds.length > 0) {
            const { error: finErr } = await supabase
              .from('financial_transactions')
              .delete()
              .in('rental_id', allRentalIds);
            if (finErr && rpcError) throw finErr;

            await supabase
              .from('deliveries')
              .delete()
              .in('rental_id', allRentalIds);
            await supabase
              .from('notifications')
              .delete()
              .in('rental_id', allRentalIds);

            const { error: rentalsByIdErr } = await supabase
              .from('rentals')
              .delete()
              .in('id', allRentalIds);
            if (rentalsByIdErr && rpcError) throw rentalsByIdErr;
          }

          const { error: rentalsByCustErr } = await supabase
            .from('rentals')
            .delete()
            .eq('customer_id', id);
          if (rentalsByCustErr && rpcError) throw rentalsByCustErr;

          const { error: directCustErr } = await supabase
            .from('customers')
            .delete()
            .eq('id', id);

          if (directCustErr && rpcError) {
            throw directCustErr;
          }
        }

        setCustomers((prev) => prev.filter((c) => c.id !== id));
        return { deletedRentalIds: Array.from(rentalIdSet) };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível excluir o cliente e seu histórico.';
        setError(msg);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    customers,
    isLoading,
    isSaving,
    error,
    refreshCustomers,
    createCustomer,
    updateCustomer,
    deleteCustomer,
    deleteCustomerCascade,
    clearError,
  };
}
