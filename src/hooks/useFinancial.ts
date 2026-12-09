import { useCallback, useEffect, useState } from 'react';
import { INITIAL_RENTALS, INITIAL_SETTINGS } from '../data/stage1Data';
import {
  createInfinitePayLink,
  verifyInfinitePayPayment,
  type CreateInfinitePayLinkResult,
  type VerifyInfinitePayResult,
} from '../lib/infinitepay';
import { preloadBrandPdfImages } from '../lib/pdfGenerator';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadSignatureToStorage,
} from '../lib/supabase';
import type {
  Customer,
  PaymentGatewaysConfig,
  PaymentStatus,
  Rental,
  RentalStatus,
  Settings,
  Toy,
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
    const mergedGateways = {
      ...INITIAL_SETTINGS.payment_gateways_config,
      ...(parsed.payment_gateways_config ?? {}),
    };
    const rawPixKey = mergedGateways.pix?.key_label?.trim();
    const resolvedPixKey =
      !rawPixKey || rawPixKey === 'financeiro@locabrink.com.br'
        ? '41996284825'
        : rawPixKey;
    return {
      ...INITIAL_SETTINGS,
      ...parsed,
      payment_gateways_config: {
        ...mergedGateways,
        pix: {
          ...INITIAL_SETTINGS.payment_gateways_config.pix,
          ...(mergedGateways.pix ?? {}),
          key_label: resolvedPixKey,
        },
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
  const rawDates = Array.isArray(row.event_dates)
    ? row.event_dates.filter(
        (d): d is string =>
          typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()),
      )
    : null;
  return {
    ...row,
    toy_ids: Array.isArray(row.toy_ids) ? row.toy_ids : [],
    event_dates: rawDates && rawDates.length > 0 ? Array.from(new Set(rawDates)).sort() : null,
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
        const remoteGateways = {
          ...INITIAL_SETTINGS.payment_gateways_config,
          ...(remote.payment_gateways_config ?? {}),
        };
        const remotePixKey = remoteGateways.pix?.key_label?.trim();
        const merged: Settings = {
          ...INITIAL_SETTINGS,
          ...remote,
          responsible_signature_url: mergedSignature,
          signature_url: remote.signature_url ?? mergedSignature,
          instagram_url: mergedInstagram,
          instagram_handle: remote.instagram_handle ?? mergedInstagram,
          primary_color: remote.primary_color || INITIAL_SETTINGS.primary_color,
          payment_gateways_config: {
            ...remoteGateways,
            pix: {
              ...INITIAL_SETTINGS.payment_gateways_config.pix,
              ...(remoteGateways.pix ?? {}),
              key_label:
                !remotePixKey || remotePixKey === 'financeiro@locabrink.com.br'
                  ? '41996284825'
                  : remotePixKey,
            },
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
      const cleanedDates = Array.isArray(payload.event_dates)
        ? Array.from(
            new Set(
              payload.event_dates
                .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()))
                .map((d) => d.trim()),
            ),
          ).sort()
        : undefined;
      const normalizedPayload = {
        ...payload,
        ...(cleanedDates ? { event_dates: cleanedDates } : {}),
        extra_hours: Number(payload.extra_hours ?? 0),
        extra_hour_rate: extraRate,
        extra_hour_price: extraRate,
        discount_amount: Number(payload.discount_amount ?? 0),
      };
      const supabase = getSupabaseClient();
      if (supabase) {
        const firstRes = await supabase
          .from('rentals')
          .insert({ ...normalizedPayload, id: targetId })
          .select()
          .returns<Rental[]>();
        let savedRow = firstRes.data?.[0] ?? null;
        let insertError = firstRes.error;

        if (
          insertError &&
          'event_dates' in normalizedPayload &&
          /event_dates/i.test(insertError.message || '')
        ) {
          const { event_dates: _omit, ...fallbackPayload } = normalizedPayload;
          const retryRes = await supabase
            .from('rentals')
            .insert({ ...fallbackPayload, id: targetId })
            .select()
            .returns<Rental[]>();
          savedRow = retryRes.data?.[0] ?? null;
          insertError = retryRes.error;
        }

        if (insertError) throw insertError;
        if (!savedRow) throw new Error('Não foi possível confirmar a gravação da reserva.');
        const normalized = normalizeRentalRow({
          ...savedRow,
          event_dates: savedRow.event_dates ?? cleanedDates ?? null,
        });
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
      const cleanedDates = Array.isArray(payload.event_dates)
        ? Array.from(
            new Set(
              payload.event_dates
                .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()))
                .map((d) => d.trim()),
            ),
          ).sort()
        : undefined;
      const normalizedPayload = {
        ...payload,
        ...(cleanedDates ? { event_dates: cleanedDates } : {}),
        extra_hours: Number(payload.extra_hours ?? 0),
        extra_hour_rate: extraRate,
        extra_hour_price: extraRate,
        discount_amount: Number(payload.discount_amount ?? 0),
      };
      const supabase = getSupabaseClient();
      if (supabase) {
        const firstRes = await supabase
          .from('rentals')
          .update(normalizedPayload)
          .eq('id', rentalId)
          .select()
          .returns<Rental[]>();
        let savedRow = firstRes.data?.[0] ?? null;
        let updateError = firstRes.error;

        if (
          updateError &&
          'event_dates' in normalizedPayload &&
          /event_dates/i.test(updateError.message || '')
        ) {
          const { event_dates: _omit, ...fallbackPayload } = normalizedPayload;
          const retryRes = await supabase
            .from('rentals')
            .update(fallbackPayload)
            .eq('id', rentalId)
            .select()
            .returns<Rental[]>();
          savedRow = retryRes.data?.[0] ?? null;
          updateError = retryRes.error;
        }

        if (updateError) throw updateError;
        if (!savedRow) throw new Error('Reserva não encontrada após atualização.');
        setRentals((prev) =>
          prev.map((r) =>
            r.id === rentalId
              ? normalizeRentalRow({
                  ...savedRow,
                  event_dates: savedRow.event_dates ?? cleanedDates ?? null,
                })
              : r,
          ),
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
        const ipCfg = updated.payment_gateways_config?.infinitepay;
        const normalizedUpdated: Settings = {
          ...updated,
          infinitepay_handle: ipCfg?.infinite_tap_handle ?? updated.infinitepay_handle ?? null,
          infinitepay_api_key: ipCfg?.api_key ?? updated.infinitepay_api_key ?? null,
          enable_infinitepay: ipCfg?.enabled ?? updated.enable_infinitepay ?? false,
        };
        const supabase = getSupabaseClient();
        if (supabase) {
          const { error: updateError } = await supabase
            .from('settings')
            .update({
              company_name: normalizedUpdated.company_name,
              domain: normalizedUpdated.domain,
              whatsapp_number: normalizedUpdated.whatsapp_number,
              logo_url: normalizedUpdated.logo_url,
              signature_url: normalizedUpdated.responsible_signature_url,
              responsible_signature_url: normalizedUpdated.responsible_signature_url,
              primary_color: normalizedUpdated.primary_color,
              instagram_handle: normalizedUpdated.instagram_url,
              instagram_url: normalizedUpdated.instagram_url,
              default_contract_clause: normalizedUpdated.default_contract_clause,
              payment_gateways_config: normalizedUpdated.payment_gateways_config,
              infinitepay_handle: normalizedUpdated.infinitepay_handle,
              infinitepay_api_key: normalizedUpdated.infinitepay_api_key,
              enable_infinitepay: normalizedUpdated.enable_infinitepay,
            })
            .eq('id', normalizedUpdated.id);

          if (updateError) throw updateError;
        }
        setSettings(normalizedUpdated);
        persistCachedSettings(normalizedUpdated);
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

  const generateInfinitePayLink = useCallback(
    async (params: {
      rental: Rental;
      customer?: Customer | null;
      toys?: Toy[];
      mode: 'deposit' | 'full';
    }): Promise<CreateInfinitePayLinkResult> => {
      const ipCfg = settings.payment_gateways_config?.infinitepay;
      const toyNames = (params.toys ?? [])
        .map((t) => t.name.trim())
        .filter(Boolean);
      const modeLabel = params.mode === 'deposit' ? 'Sinal 50%' : 'Quitação Integral';
      const summary =
        toyNames.length > 0
          ? toyNames.slice(0, 3).join(', ')
          : `Reserva #${params.rental.id.slice(0, 8)}`;

      const result = await createInfinitePayLink({
        rentalId: params.rental.id,
        mode: params.mode,
        totalPrice: params.rental.total_price,
        downPayment: params.rental.down_payment,
        description: `${modeLabel} - ${summary}`,
        customer: params.customer
          ? {
              name: params.customer.full_name,
              email: params.customer.email,
              phone: params.customer.phone,
            }
          : undefined,
        enabled: ipCfg?.enabled ?? settings.enable_infinitepay ?? false,
        handle: ipCfg?.infinite_tap_handle || settings.infinitepay_handle || undefined,
        apiKey: ipCfg?.api_key || settings.infinitepay_api_key || undefined,
      });

      setRentals((prev) =>
        prev.map((r) =>
          r.id === params.rental.id
            ? {
                ...r,
                payment_link_url: result.url,
                payment_gateway_id: result.orderNsu,
                payment_provider: 'infinitepay',
              }
            : r,
        ),
      );

      return result;
    },
    [settings],
  );

  const verifyInfinitePayReturn = useCallback(
    async (params: {
      rentalId: string;
      orderNsu: string;
      transactionNsu: string;
      slug: string;
    }): Promise<VerifyInfinitePayResult> => {
      const ipCfg = settings.payment_gateways_config?.infinitepay;
      const result = await verifyInfinitePayPayment({
        rentalId: params.rentalId,
        orderNsu: params.orderNsu,
        transactionNsu: params.transactionNsu,
        slug: params.slug,
        handle: ipCfg?.infinite_tap_handle || settings.infinitepay_handle || undefined,
        apiKey: ipCfg?.api_key || settings.infinitepay_api_key || undefined,
      });

      if (result.paid && result.paymentStatus) {
        const nextPayStatus = result.paymentStatus;
        setRentals((prev) =>
          prev.map((r) =>
            r.id === params.rentalId
              ? {
                  ...r,
                  payment_status: nextPayStatus,
                  status: r.status === 'pending' || r.status === 'pendente_analise'
                    ? 'confirmed'
                    : r.status,
                  payment_provider: 'infinitepay',
                  payment_gateway_id: params.orderNsu,
                }
              : r,
          ),
        );
      }

      return result;
    },
    [settings],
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
    generateInfinitePayLink,
    verifyInfinitePayReturn,
    clearError: () => setError(null),
  };
}

