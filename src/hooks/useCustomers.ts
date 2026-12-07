import { useCallback, useEffect, useState } from 'react';
import { INITIAL_CUSTOMERS } from '../data/stage1Data';
import { getSupabaseClient } from '../lib/supabase';
import type { Customer, CustomerFormValues } from '../types/database';

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `cust-${Date.now()}-${Math.random().toString(16).slice(2)}`;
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
  clearError: () => void;
}

export function useCustomers(): UseCustomersReturn {
  const [customers, setCustomers] = useState<Customer[]>(INITIAL_CUSTOMERS);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshCustomers = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setIsLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('customers')
        .select('*')
        .order('created_at', { ascending: false })
        .returns<Customer[]>();

      if (fetchError) throw fetchError;
      if (data) setCustomers(data);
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

  const createCustomer = useCallback(
    async (values: CustomerFormValues): Promise<Customer> => {
      setIsSaving(true);
      setError(null);
      try {
        const targetId = generateLocalId();
        const payload = {
          id: targetId,
          full_name: values.full_name.trim(),
          cpf_cnpj: values.cpf_cnpj.trim(),
          phone: values.phone.trim(),
          email: values.email.trim() || null,
          address: values.address.trim() || null,
          event_address: values.event_address.trim() || null,
          notes: values.notes.trim() || null,
        };

        const supabase = getSupabaseClient();
        if (supabase) {
          const { data, error: insertError } = await supabase
            .from('customers')
            .insert(payload)
            .select()
            .returns<Customer[]>()
            .single();

          if (insertError) throw insertError;
          setCustomers((prev) => [data, ...prev]);
          return data;
        }

        const localCustomer: Customer = {
          ...payload,
          created_at: new Date().toISOString(),
        };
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
    [],
  );

  const updateCustomer = useCallback(
    async (id: string, values: CustomerFormValues): Promise<Customer> => {
      setIsSaving(true);
      setError(null);
      try {
        const payload = {
          full_name: values.full_name.trim(),
          cpf_cnpj: values.cpf_cnpj.trim(),
          phone: values.phone.trim(),
          email: values.email.trim() || null,
          address: values.address.trim() || null,
          event_address: values.event_address.trim() || null,
          notes: values.notes.trim() || null,
        };

        const supabase = getSupabaseClient();
        if (supabase) {
          const { data, error: updateError } = await supabase
            .from('customers')
            .update(payload)
            .eq('id', id)
            .select()
            .returns<Customer[]>()
            .single();

          if (updateError) throw updateError;
          setCustomers((prev) => prev.map((c) => (c.id === id ? data : c)));
          return data;
        }

        let updatedLocal: Customer | null = null;
        setCustomers((prev) =>
          prev.map((c) => {
            if (c.id !== id) return c;
            updatedLocal = { ...c, ...payload };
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

  const deleteCustomer = useCallback(async (id: string) => {
    setError(null);
    const supabase = getSupabaseClient();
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
    clearError,
  };
}
