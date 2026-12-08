import { useCallback, useEffect, useState } from 'react';
import { INITIAL_RENTALS, INITIAL_SETTINGS } from '../data/stage1Data';
import { preloadBrandPdfImages } from '../lib/pdfGenerator';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadSignatureToStorage,
} from '../lib/supabase';
import type {
  PaymentGatewaysConfig,
  PaymentStatus,
  Rental,
  RentalStatus,
  Settings,
} from '../types/database';

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `rent-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const SETTINGS_STORAGE_KEY = 'locabrink_settings_v1';

function loadCachedSettings(): Settings {
  if (typeof window === 'undefined') return INITIAL_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return INITIAL_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...INITIAL_SETTINGS,
      ...parsed,
      payment_gateways_config: {
        ...INITIAL_SETTINGS.payment_gateways_config,
        ...(parsed.payment_gateways_config ?? {}),
      },
    };
  } catch {
    return INITIAL_SETTINGS;
  }
}

function persistCachedSettings(next: Settings) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function normalizeRentalRow(row: Rental): Rental {
  const rate = Number(row.extra_hour_rate ?? row.extra_hour_price ?? 0);
  return {
    ...row,
    toy_ids: Array.isArray(row.toy_ids) ? row.toy_ids : [],
    total_price: Number(row.total_price ?? 0),
    down_payment: Number(row.down_payment ?? 0),
    extra_hours: Number(row.extra_hours ?? 0),
    extra_hour_rate: rate,
    extra_hour_price: rate,
    discount_amount: Number(row.discount_amount ?? 0),
  };
}

export function useFinancialData() {
  const [rentals, setRentals] = useState<Rental[]>(INITIAL_RENTALS);
  const [settings, setSettings] = useState<Settings>(loadCachedSettings);
  const [isSavingGateways, setIsSavingGateways] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) return;

    try {
      const [rentalsRes, settingsRes] = await Promise.all([
        supabase
          .from('rentals')
          .select('*')
          .order('start_date', { ascending: false })
          .returns<Rental[]>(),
        supabase.from('settings').select('*').limit(1).returns<Settings[]>(),
      ]);

      if (rentalsRes.error) throw rentalsRes.error;
      if (rentalsRes.data) {
        setRentals(rentalsRes.data.map(normalizeRentalRow));
      }

      if (!settingsRes.error && settingsRes.data && settingsRes.data[0]) {
        const remote = settingsRes.data[0];
        const mergedSignature =
          remote.responsible_signature_url ?? remote.signature_url ?? null;
        const mergedInstagram =
          remote.instagram_url ?? remote.instagram_handle ?? null;
        const merged: Settings = {
          ...INITIAL_SETTINGS,
          ...remote,
          responsible_signature_url: mergedSignature,
          signature_url: remote.signature_url ?? mergedSignature,
          instagram_url: mergedInstagram,
          instagram_handle: remote.instagram_handle ?? mergedInstagram,
          primary_color: remote.primary_color || INITIAL_SETTINGS.primary_color,
          payment_gateways_config: {
            ...INITIAL_SETTINGS.payment_gateways_config,
            ...(remote.payment_gateways_config ?? {}),
          },
        };
        setSettings(merged);
        persistCachedSettings(merged);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível sincronizar dados financeiros.',
      );
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    void preloadBrandPdfImages(settings);
  }, [settings]);

  const createRental = useCallback(
    async (payload: Omit<Rental, 'id' | 'created_at'>): Promise<Rental> => {
      const targetId = generateLocalId();
      const extraRate = Number(payload.extra_hour_rate ?? payload.extra_hour_price ?? 0);
      const normalizedPayload = {
        ...payload,
        extra_hours: Number(payload.extra_hours ?? 0),
        extra_hour_rate: extraRate,
        extra_hour_price: extraRate,
        discount_amount: Number(payload.discount_amount ?? 0),
      };
      const supabase = getSupabaseClient();
      if (supabase) {
        const { data, error: insertError } = await supabase
          .from('rentals')
          .insert({ ...normalizedPayload, id: targetId })
          .select()
          .returns<Rental[]>()
          .single();

        if (insertError) throw insertError;
        const normalized = normalizeRentalRow(data);
        setRentals((prev) => [normalized, ...prev]);
        return normalized;
      }

      const newRental: Rental = normalizeRentalRow({
        ...normalizedPayload,
        id: targetId,
        created_at: new Date().toISOString(),
      });
      setRentals((prev) => [newRental, ...prev]);
      return newRental;
    },
    [],
  );

  const updateRental = useCallback(
    async (
      rentalId: string,
      payload: Omit<Rental, 'id' | 'created_at'>,
    ) => {
      const extraRate = Number(payload.extra_hour_rate ?? payload.extra_hour_price ?? 0);
      const normalizedPayload = {
        ...payload,
        extra_hours: Number(payload.extra_hours ?? 0),
        extra_hour_rate: extraRate,
        extra_hour_price: extraRate,
        discount_amount: Number(payload.discount_amount ?? 0),
      };
      const supabase = getSupabaseClient();
      if (supabase) {
        const { data, error: updateError } = await supabase
          .from('rentals')
          .update(normalizedPayload)
          .eq('id', rentalId)
          .select()
          .returns<Rental[]>()
          .single();

        if (updateError) throw updateError;
        setRentals((prev) =>
          prev.map((r) => (r.id === rentalId ? normalizeRentalRow(data) : r)),
        );
        return;
      }

      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId ? normalizeRentalRow({ ...r, ...normalizedPayload }) : r,
        ),
      );
    },
    [],
  );

  const updateRentalStatus = useCallback(
    async (rentalId: string, nextStatus: RentalStatus) => {
      const supabase = getSupabaseClient();
      if (supabase) {
        const { error: updateError } = await supabase
          .from('rentals')
          .update({ status: nextStatus })
          .eq('id', rentalId);
        if (updateError) {
          setError(updateError.message);
          return;
        }
      }
      setRentals((prev) =>
        prev.map((r) => (r.id === rentalId ? { ...r, status: nextStatus } : r)),
      );
    },
    [],
  );

  const updatePaymentStatus = useCallback(
    async (rentalId: string, nextPaymentStatus: PaymentStatus) => {
      const supabase = getSupabaseClient();
      if (supabase) {
        const { error: updateError } = await supabase
          .from('rentals')
          .update({ payment_status: nextPaymentStatus })
          .eq('id', rentalId);
        if (updateError) {
          setError(updateError.message);
          return;
        }
      }
      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId ? { ...r, payment_status: nextPaymentStatus } : r,
        ),
      );
    },
    [],
  );

  const markContractSigned = useCallback(
    async (rentalId: string, signatureDataUrl?: string) => {
      const sigUrl = signatureDataUrl
        ? await uploadSignatureToStorage(signatureDataUrl, rentalId)
        : `signed://locabrink-${rentalId.slice(0, 8)}`;
      const signedAt = new Date().toISOString();

      const supabase = getSupabaseClient();
      if (supabase) {
        const { error: updateError } = await supabase
          .from('rentals')
          .update({ signature_url: sigUrl, signed_at: signedAt })
          .eq('id', rentalId);
        if (updateError) {
          setError(updateError.message);
          throw updateError;
        }
      }
      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId
            ? { ...r, signature_url: sigUrl, signed_at: signedAt }
            : r,
        ),
      );
    },
    [],
  );

  const confirmRentalPixPayment = useCallback(
    async (rentalId: string, nextPaymentStatus: 'partial' | 'paid') => {
      const supabase = getSupabaseClient();
      if (supabase) {
        const { error: updateError } = await supabase
          .from('rentals')
          .update({
            payment_status: nextPaymentStatus,
            status: 'confirmed',
          })
          .eq('id', rentalId);
        if (updateError) {
          setError(updateError.message);
          throw updateError;
        }
      }
      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId
            ? {
                ...r,
                payment_status: nextPaymentStatus,
                status: r.status === 'pending' ? 'confirmed' : r.status,
              }
            : r,
        ),
      );
    },
    [],
  );

  const saveSettings = useCallback(
    async (updated: Settings) => {
      setIsSavingGateways(true);
      setError(null);
      try {
        const supabase = getSupabaseClient();
        if (supabase) {
          const { error: updateError } = await supabase
            .from('settings')
            .update({
              company_name: updated.company_name,
              domain: updated.domain,
              whatsapp_number: updated.whatsapp_number,
              logo_url: updated.logo_url,
              signature_url: updated.responsible_signature_url,
              responsible_signature_url: updated.responsible_signature_url,
              primary_color: updated.primary_color,
              instagram_handle: updated.instagram_url,
              instagram_url: updated.instagram_url,
              default_contract_clause: updated.default_contract_clause,
              payment_gateways_config: updated.payment_gateways_config,
            })
            .eq('id', updated.id);

          if (updateError) throw updateError;
        }
        setSettings(updated);
        persistCachedSettings(updated);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Erro ao salvar configurações no Supabase.',
        );
        throw err;
      } finally {
        setIsSavingGateways(false);
      }
    },
    [],
  );

  const savePaymentGateways = useCallback(
    async (gatewaysConfig: PaymentGatewaysConfig) => {
      const nextSettings: Settings = {
        ...settings,
        payment_gateways_config: gatewaysConfig,
      };
      await saveSettings(nextSettings);
    },
    [settings, saveSettings],
  );

  return {
    rentals,
    settings,
    isSavingGateways,
    error,
    refreshFinancial: refreshAll,
    createRental,
    updateRental,
    updateRentalStatus,
    updatePaymentStatus,
    markContractSigned,
    confirmRentalPixPayment,
    saveSettings,
    savePaymentGateways,
    clearError: () => setError(null),
  };
}

