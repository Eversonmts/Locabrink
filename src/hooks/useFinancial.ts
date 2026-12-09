import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_DELIVERY_CHECKLIST_TEMPLATE,
  DEFAULT_EMPTY_SETTINGS,
  DEFAULT_PICKUP_CHECKLIST_TEMPLATE,
  DEFAULT_PREP_CHECKLIST_TEMPLATE,
  DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE,
} from '../data/stage1Data';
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
  ActivePaymentMethods,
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

const SETTINGS_STORAGE_KEY = 'locabrink_settings_v2';

function normalizeChecklistTemplate(
  raw: unknown,
  fallback: string[],
): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  return raw
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function normalizeSettingsRecord(
  raw?: Partial<Settings> | null,
): Settings {
  const base = DEFAULT_EMPTY_SETTINGS;
  const rawGateways = raw?.payment_gateways_config;
  const mergedGateways: PaymentGatewaysConfig = {
    pix: {
      ...base.payment_gateways_config.pix,
      ...(rawGateways?.pix ?? {}),
    },
    credit_card: {
      ...base.payment_gateways_config.credit_card,
      ...(rawGateways?.credit_card ?? {}),
    },
    boleto: {
      ...base.payment_gateways_config.boleto,
      ...(rawGateways?.boleto ?? {}),
    },
    mercadopago: {
      enabled: false,
      sandbox: true,
      public_key: '',
      access_token: '',
      ...(base.payment_gateways_config.mercadopago ?? {}),
      ...(rawGateways?.mercadopago ?? {}),
    },
    infinitepay: {
      enabled: false,
      infinite_tap_handle: '',
      api_key: '',
      ...(base.payment_gateways_config.infinitepay ?? {}),
      ...(rawGateways?.infinitepay ?? {}),
    },
  };

  const resolvedPixKey =
    (typeof raw?.pix_key === 'string' && raw.pix_key.trim()) ||
    mergedGateways.pix.key_label?.trim() ||
    '';

  const resolvedInfiniteHandle =
    (typeof raw?.infinitepay_handle === 'string' && raw.infinitepay_handle.trim()) ||
    mergedGateways.infinitepay?.infinite_tap_handle?.trim() ||
    '';

  const resolvedInfiniteApiKey =
    (typeof raw?.infinitepay_api_key === 'string' && raw.infinitepay_api_key.trim()) ||
    mergedGateways.infinitepay?.api_key?.trim() ||
    '';

  const activeMethods: ActivePaymentMethods = {
    pix_manual:
      raw?.active_payment_methods?.pix_manual ??
      Boolean(mergedGateways.pix.enabled),
    infinitepay_checkout:
      raw?.active_payment_methods?.infinitepay_checkout ??
      Boolean(mergedGateways.infinitepay?.enabled ?? raw?.enable_infinitepay),
  };

  const mergedSignature =
    raw?.responsible_signature_url ?? raw?.signature_url ?? null;
  const mergedInstagram =
    raw?.instagram_url ?? raw?.instagram_handle ?? null;

  return {
    ...base,
    ...raw,
    id: raw?.id || base.id,
    company_name: raw?.company_name?.trim() || base.company_name,
    unit_name: raw?.unit_name?.trim() || raw?.company_name?.trim() || base.unit_name,
    ceo_name: raw?.ceo_name ?? null,
    ceo_role: raw?.ceo_role ?? null,
    ceo_photo_url: raw?.ceo_photo_url ?? null,
    domain: raw?.domain ?? null,
    whatsapp_number: raw?.whatsapp_number ?? null,
    logo_url: raw?.logo_url ?? null,
    responsible_signature_url: mergedSignature,
    signature_url: raw?.signature_url ?? mergedSignature,
    primary_color: raw?.primary_color || base.primary_color,
    instagram_url: mergedInstagram,
    instagram_handle: raw?.instagram_handle ?? mergedInstagram,
    default_contract_clause:
      raw?.default_contract_clause ?? base.default_contract_clause,
    pre_rental_contract_template:
      raw?.pre_rental_contract_template?.trim() ||
      DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE,
    prep_checklist_template: normalizeChecklistTemplate(
      raw?.prep_checklist_template,
      DEFAULT_PREP_CHECKLIST_TEMPLATE,
    ),
    delivery_checklist_template: normalizeChecklistTemplate(
      raw?.delivery_checklist_template,
      DEFAULT_DELIVERY_CHECKLIST_TEMPLATE,
    ),
    pickup_checklist_template: normalizeChecklistTemplate(
      raw?.pickup_checklist_template,
      DEFAULT_PICKUP_CHECKLIST_TEMPLATE,
    ),
    pix_key: resolvedPixKey || null,
    pix_beneficiary: raw?.pix_beneficiary?.trim() || null,
    pix_copy_paste: raw?.pix_copy_paste?.trim() || null,
    active_payment_methods: activeMethods,
    infinitepay_handle: resolvedInfiniteHandle || null,
    infinitepay_api_key: resolvedInfiniteApiKey || null,
    enable_infinitepay: activeMethods.infinitepay_checkout,
    payment_gateways_config: {
      ...mergedGateways,
      pix: {
        ...mergedGateways.pix,
        enabled: activeMethods.pix_manual,
        key_label: resolvedPixKey,
      },
      infinitepay: {
        enabled: activeMethods.infinitepay_checkout,
        infinite_tap_handle: resolvedInfiniteHandle,
        api_key: resolvedInfiniteApiKey,
      },
    },
  };
}

function loadCachedSettings(): Settings {
  if (typeof window === 'undefined') return normalizeSettingsRecord(null);
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return normalizeSettingsRecord(null);
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return normalizeSettingsRecord(parsed);
  } catch {
    return normalizeSettingsRecord(null);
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

function normalizeItemsQuantities(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  const cleaned: Record<string, number> = {};
  for (const [toyId, qtyRaw] of entries) {
    const cleanId = toyId.trim();
    if (!cleanId) continue;
    const qty = Math.round(Number(qtyRaw ?? 1));
    if (Number.isFinite(qty) && qty >= 1) {
      cleaned[cleanId] = qty;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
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
    items_quantities: normalizeItemsQuantities(row.items_quantities),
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
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [settings, setSettings] = useState<Settings>(loadCachedSettings);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingGateways, setIsSavingGateways] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    const fetchRentalsSafe = async () => {
      try {
        const rentalsPromise = supabase
          .from('rentals')
          .select('*')
          .order('start_date', { ascending: false })
          .returns<Rental[]>();
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(
            () => reject(new Error('Tempo limite ao carregar reservas.')),
            10000,
          );
        });
        const rentalsRes = await Promise.race([rentalsPromise, timeoutPromise]);
        if (rentalsRes.error) throw rentalsRes.error;
        if (rentalsRes.data) {
          setRentals(rentalsRes.data.map(normalizeRentalRow));
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Falha ao consultar reservas.';
        console.warn(
          '[LocaBrink] Falha ou lentidão ao consultar rentals; estoque usará stock_quantity padrão:',
          msg,
        );
      }
    };

    const fetchSettingsSafe = async () => {
      try {
        const settingsPromise = supabase
          .from('settings')
          .select('*')
          .limit(1)
          .returns<Settings[]>();
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(
            () => reject(new Error('Tempo limite ao carregar configurações.')),
            10000,
          );
        });
        const settingsRes = await Promise.race([
          settingsPromise,
          timeoutPromise,
        ]);
        if (settingsRes.error) throw settingsRes.error;
        if (settingsRes.data && settingsRes.data[0]) {
          const merged = normalizeSettingsRecord(settingsRes.data[0]);
          setSettings(merged);
          persistCachedSettings(merged);
        }
      } catch (err) {
        console.warn(
          '[LocaBrink] Falha ao consultar settings; mantendo cache local:',
          err instanceof Error ? err.message : err,
        );
      }
    };

    await Promise.allSettled([fetchRentalsSafe(), fetchSettingsSafe()]);
    setIsLoading(false);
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
      const cleanedQuantities = normalizeItemsQuantities(payload.items_quantities);
      const normalizedPayload = {
        ...payload,
        ...(cleanedDates ? { event_dates: cleanedDates } : {}),
        ...(cleanedQuantities ? { items_quantities: cleanedQuantities } : {}),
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
          /(event_dates|items_quantities)/i.test(insertError.message || '')
        ) {
          const fallbackPayload: Record<string, unknown> = {
            ...normalizedPayload,
            id: targetId,
          };
          if (/event_dates/i.test(insertError.message || '')) {
            delete fallbackPayload.event_dates;
          }
          if (/items_quantities/i.test(insertError.message || '')) {
            delete fallbackPayload.items_quantities;
          }
          const retryRes = await supabase
            .from('rentals')
            .insert(fallbackPayload)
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
          items_quantities: savedRow.items_quantities ?? cleanedQuantities ?? null,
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
      const cleanedQuantities = normalizeItemsQuantities(payload.items_quantities);
      const normalizedPayload = {
        ...payload,
        ...(cleanedDates ? { event_dates: cleanedDates } : {}),
        ...(cleanedQuantities ? { items_quantities: cleanedQuantities } : {}),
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
          /(event_dates|items_quantities)/i.test(updateError.message || '')
        ) {
          const fallbackPayload: Record<string, unknown> = {
            ...normalizedPayload,
          };
          if (/event_dates/i.test(updateError.message || '')) {
            delete fallbackPayload.event_dates;
          }
          if (/items_quantities/i.test(updateError.message || '')) {
            delete fallbackPayload.items_quantities;
          }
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
                  items_quantities: savedRow.items_quantities ?? cleanedQuantities ?? null,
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
        const normalizedUpdated = normalizeSettingsRecord(updated);
        const dbPayload = {
          company_name: normalizedUpdated.company_name,
          unit_name: normalizedUpdated.unit_name ?? null,
          ceo_name: normalizedUpdated.ceo_name ?? null,
          ceo_role: normalizedUpdated.ceo_role ?? null,
          ceo_photo_url: normalizedUpdated.ceo_photo_url ?? null,
          domain: normalizedUpdated.domain,
          whatsapp_number: normalizedUpdated.whatsapp_number,
          logo_url: normalizedUpdated.logo_url,
          signature_url: normalizedUpdated.responsible_signature_url,
          responsible_signature_url: normalizedUpdated.responsible_signature_url,
          primary_color: normalizedUpdated.primary_color,
          instagram_handle: normalizedUpdated.instagram_url,
          instagram_url: normalizedUpdated.instagram_url,
          default_contract_clause: normalizedUpdated.default_contract_clause,
          pre_rental_contract_template:
            normalizedUpdated.pre_rental_contract_template ?? null,
          prep_checklist_template:
            normalizedUpdated.prep_checklist_template ?? [],
          delivery_checklist_template:
            normalizedUpdated.delivery_checklist_template ?? [],
          pickup_checklist_template:
            normalizedUpdated.pickup_checklist_template ?? [],
          pix_key: normalizedUpdated.pix_key ?? null,
          pix_beneficiary: normalizedUpdated.pix_beneficiary ?? null,
          pix_copy_paste: normalizedUpdated.pix_copy_paste ?? null,
          active_payment_methods: normalizedUpdated.active_payment_methods ?? {
            pix_manual: false,
            infinitepay_checkout: false,
          },
          payment_gateways_config: normalizedUpdated.payment_gateways_config,
          infinitepay_handle: normalizedUpdated.infinitepay_handle,
          infinitepay_api_key: normalizedUpdated.infinitepay_api_key,
          enable_infinitepay: normalizedUpdated.enable_infinitepay,
          updated_at: new Date().toISOString(),
        };

        const supabase = getSupabaseClient();
        if (supabase) {
          const { data: existingRows, error: listErr } = await supabase
            .from('settings')
            .select('id')
            .limit(1)
            .returns<Array<{ id: string }>>();

          if (listErr) throw listErr;
          const targetRowId = existingRows?.[0]?.id;

          if (targetRowId) {
            const { error: updateError } = await supabase
              .from('settings')
              .update(dbPayload)
              .eq('id', targetRowId);
            if (updateError) throw updateError;
            normalizedUpdated.id = targetRowId;
          } else {
            const { data: inserted, error: insertError } = await supabase
              .from('settings')
              .insert({ id: normalizedUpdated.id, ...dbPayload })
              .select('id')
              .returns<Array<{ id: string }>>();
            if (insertError) throw insertError;
            if (inserted?.[0]?.id) {
              normalizedUpdated.id = inserted[0].id;
            }
          }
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
        pix_key: gatewaysConfig.pix.key_label?.trim() || settings.pix_key || null,
        infinitepay_handle:
          gatewaysConfig.infinitepay?.infinite_tap_handle?.trim() || null,
        infinitepay_api_key: gatewaysConfig.infinitepay?.api_key?.trim() || null,
        enable_infinitepay: Boolean(gatewaysConfig.infinitepay?.enabled),
        active_payment_methods: {
          pix_manual: Boolean(gatewaysConfig.pix.enabled),
          infinitepay_checkout: Boolean(gatewaysConfig.infinitepay?.enabled),
        },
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
    isLoading,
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

