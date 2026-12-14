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
  normalizeDepositPercentage,
  resolveRentalDepositBreakdown,
} from '../lib/formatters';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadPaymentReceiptToStorage,
  uploadSignatureToStorage,
} from '../lib/supabase';
import type {
  ActivePaymentMethods,
  Customer,
  PartnerPayoutStatus,
  PaymentGatewaysConfig,
  PaymentStatus,
  Rental,
  RentalDamageStatus,
  RentalOperationalChecklistItem,
  RentalSaleOrigin,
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
    default_deposit_percentage: normalizeDepositPercentage(
      raw?.default_deposit_percentage,
      30,
    ),
    site_title:
      raw?.site_title?.trim() || base.site_title || 'LocaBrink | Locação de Brinquedos',
    favicon_url: raw?.favicon_url?.trim() || null,
    seo_description:
      raw === undefined || raw === null
        ? base.seo_description ?? null
        : raw.seo_description !== undefined
          ? raw.seo_description?.trim() || null
          : base.seo_description ?? null,
    seo_keywords:
      raw === undefined || raw === null
        ? base.seo_keywords ?? null
        : raw.seo_keywords !== undefined
          ? raw.seo_keywords?.trim() || null
          : base.seo_keywords ?? null,
    city_region: raw?.city_region?.trim() || null,
    og_image_url: raw?.og_image_url?.trim() || null,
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

const OPERATIONAL_CACHE_KEY = 'locabrink_operational_dossier_v1';

function normalizeOperationalChecklist(
  raw: unknown,
): RentalOperationalChecklistItem[] | null {
  if (!Array.isArray(raw)) return null;
  const result: RentalOperationalChecklistItem[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const label = entry.trim();
      if (!label) continue;
      result.push({
        id: `op-${result.length}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        label,
        checked: true,
        source: 'custom',
      });
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!label) continue;
    const source =
      obj.source === 'quick' || obj.source === 'kit' || obj.source === 'custom'
        ? obj.source
        : undefined;
    result.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `op-${result.length}`,
      label,
      checked: obj.checked !== false,
      ...(source ? { source } : {}),
    });
  }
  return result;
}

function normalizeDamageStatus(raw: unknown): RentalDamageStatus | null {
  if (raw === 'none' || raw === 'normal_wear' || raw === 'client_misuse') {
    return raw;
  }
  return null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeUuidField(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || !UUID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function sanitizeNullableText(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizeOperationalFields(fields: Partial<Rental>): Partial<Rental> {
  const clean: Record<string, unknown> = {};
  const entries = Object.entries(fields) as Array<[string, unknown]>;

  const uuidKeys = new Set([
    'driver_id',
    'assigned_driver_id',
    'partner_id',
    'seller_id',
  ]);
  const timestampOrDateKeys = new Set([
    'warehouse_signed_at',
    'delivery_signed_at',
    'pickup_signed_at',
    'partner_payout_paid_at',
    'contract_signed_at',
    'signed_at',
    'contract_approved_at',
    'payment_informed_at',
  ]);
  const nullableTextKeys = new Set([
    'warehouse_responsible',
    'warehouse_signature',
    'assigned_driver_name',
    'delivery_payment_receipt_url',
    'delivery_extra_notes',
    'setup_photo_url',
    'scheduled_pickup_time',
    'delivery_client_signature',
    'damage_notes',
    'damage_photo_url',
    'pickup_staff_name',
    'pickup_staff_signature',
    'pickup_client_signature',
  ]);

  for (const [key, value] of entries) {
    if (value === undefined) continue;

    if (uuidKeys.has(key)) {
      clean[key] = sanitizeUuidField(value);
      continue;
    }

    if (timestampOrDateKeys.has(key)) {
      clean[key] = sanitizeNullableText(value);
      continue;
    }

    if (nullableTextKeys.has(key)) {
      clean[key] = value === null ? null : sanitizeNullableText(value);
      continue;
    }

    if (key === 'warehouse_checklist' || key === 'pickup_checklist') {
      const list = Array.isArray(value) ? value : [];
      clean[key] = list.map((item, idx) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Record<
          string,
          unknown
        >;
        const cleanItem: RentalOperationalChecklistItem = {
          id:
            typeof obj.id === 'string' && obj.id.trim()
              ? obj.id.trim()
              : `op-${idx}`,
          label: typeof obj.label === 'string' ? obj.label.trim() : '',
          checked: obj.checked !== false,
          ...(obj.source === 'quick' ||
          obj.source === 'kit' ||
          obj.source === 'custom'
            ? { source: obj.source }
            : {}),
        };
        return cleanItem;
      });
      continue;
    }

    clean[key] = value;
  }

  return clean as Partial<Rental>;
}

function readOperationalCache(rentalId: string): Partial<Rental> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OPERATIONAL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, Partial<Rental>>;
    return parsed?.[rentalId] ?? null;
  } catch {
    return null;
  }
}

function writeOperationalCache(rentalId: string, fields: Partial<Rental>) {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(OPERATIONAL_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, Partial<Rental>>) : {};
    parsed[rentalId] = {
      ...(parsed[rentalId] ?? {}),
      ...fields,
    };
    window.localStorage.setItem(OPERATIONAL_CACHE_KEY, JSON.stringify(parsed));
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
  const total = Number(row.total_price ?? 0);
  const rawPct = row.deposit_percentage;
  const depositPct =
    rawPct !== null && rawPct !== undefined && Number(rawPct) > 0
      ? normalizeDepositPercentage(rawPct, 30)
      : null;
  const rawDepositAmt = Number(row.deposit_amount ?? row.down_payment ?? 0);
  const depositAmt =
    Number.isFinite(rawDepositAmt) && rawDepositAmt > 0
      ? Number(rawDepositAmt.toFixed(2))
      : depositPct !== null
        ? Number(((total * depositPct) / 100).toFixed(2))
        : 0;

  const cached = row.id ? readOperationalCache(row.id) : null;
  const dbWarehouseChecklist = normalizeOperationalChecklist(row.warehouse_checklist);
  const cachedWarehouseChecklist = normalizeOperationalChecklist(
    cached?.warehouse_checklist,
  );
  const dbPickupChecklist = normalizeOperationalChecklist(row.pickup_checklist);
  const cachedPickupChecklist = normalizeOperationalChecklist(
    cached?.pickup_checklist,
  );

  return {
    ...row,
    toy_ids: Array.isArray(row.toy_ids) ? row.toy_ids : [],
    items_quantities: normalizeItemsQuantities(row.items_quantities),
    event_dates: rawDates && rawDates.length > 0 ? Array.from(new Set(rawDates)).sort() : null,
    total_price: total,
    down_payment: depositAmt,
    deposit_percentage: depositPct,
    deposit_amount: depositAmt,
    payment_receipt_url: row.payment_receipt_url ?? null,
    payment_informed_at: row.payment_informed_at ?? null,
    contract_signed_at: row.contract_signed_at ?? row.signed_at ?? null,
    signed_at: row.signed_at ?? row.contract_signed_at ?? null,
    extra_hours: Number(row.extra_hours ?? 0),
    extra_hour_rate: rate,
    extra_hour_price: rate,
    discount_amount: Number(row.discount_amount ?? 0),
    partner_id: row.partner_id ?? null,
    seller_id: row.seller_id ?? null,
    driver_id:
      row.driver_id ??
      row.assigned_driver_id ??
      cached?.driver_id ??
      cached?.assigned_driver_id ??
      null,
    assigned_driver_id:
      row.assigned_driver_id ??
      row.driver_id ??
      cached?.assigned_driver_id ??
      cached?.driver_id ??
      null,
    sale_origin: row.sale_origin === 'partner_direct' ? 'partner_direct' : 'matrix',
    partner_payout_percentage: Number(row.partner_payout_percentage ?? 0) || 0,
    partner_payout_amount: Number(row.partner_payout_amount ?? 0) || 0,
    partner_payout_status:
      row.partner_payout_status === 'paid' ? 'paid' : 'pending',
    partner_payout_paid_at: row.partner_payout_paid_at ?? null,
    partner_payout_receipt_url: row.partner_payout_receipt_url ?? null,
    warehouse_checklist:
      dbWarehouseChecklist && dbWarehouseChecklist.length > 0
        ? dbWarehouseChecklist
        : cachedWarehouseChecklist ?? dbWarehouseChecklist ?? null,
    warehouse_responsible:
      row.warehouse_responsible ?? cached?.warehouse_responsible ?? null,
    warehouse_signature:
      row.warehouse_signature ?? cached?.warehouse_signature ?? null,
    warehouse_signed_at:
      row.warehouse_signed_at ?? cached?.warehouse_signed_at ?? null,
    assigned_driver_name:
      row.assigned_driver_name ?? cached?.assigned_driver_name ?? null,
    delivery_payment_receipt_url:
      row.delivery_payment_receipt_url ??
      cached?.delivery_payment_receipt_url ??
      null,
    delivery_payment_method:
      row.delivery_payment_method === 'pix' ||
      row.delivery_payment_method === 'cash'
        ? row.delivery_payment_method
        : cached?.delivery_payment_method ?? null,
    delivery_extra_notes:
      row.delivery_extra_notes ?? cached?.delivery_extra_notes ?? null,
    setup_photo_url: row.setup_photo_url ?? cached?.setup_photo_url ?? null,
    scheduled_pickup_time:
      row.scheduled_pickup_time ?? cached?.scheduled_pickup_time ?? null,
    delivery_client_signature:
      row.delivery_client_signature ??
      cached?.delivery_client_signature ??
      null,
    delivery_signed_at:
      row.delivery_signed_at ?? cached?.delivery_signed_at ?? null,
    pickup_checklist:
      dbPickupChecklist && dbPickupChecklist.length > 0
        ? dbPickupChecklist
        : cachedPickupChecklist ?? dbPickupChecklist ?? null,
    damage_status:
      normalizeDamageStatus(row.damage_status) ??
      normalizeDamageStatus(cached?.damage_status) ??
      null,
    damage_notes: row.damage_notes ?? cached?.damage_notes ?? null,
    damage_photo_url: row.damage_photo_url ?? cached?.damage_photo_url ?? null,
    pickup_staff_name:
      row.pickup_staff_name ?? cached?.pickup_staff_name ?? null,
    pickup_staff_signature:
      row.pickup_staff_signature ?? cached?.pickup_staff_signature ?? null,
    pickup_client_signature:
      row.pickup_client_signature ?? cached?.pickup_client_signature ?? null,
    pickup_signed_at: row.pickup_signed_at ?? cached?.pickup_signed_at ?? null,
  };
}

export function useFinancialData() {
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [settings, setSettings] = useState<Settings>(loadCachedSettings);
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingGateways, setIsSavingGateways] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRentalsSilent = useCallback(async () => {
    const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
    if (!supabase) return;
    try {
      const { data, error: fetchErr } = await supabase
        .from('rentals')
        .select('*')
        .order('start_date', { ascending: false })
        .returns<Rental[]>();
      if (!fetchErr && data) {
        setRentals(data.map(normalizeRentalRow));
      }
    } catch {
      // ignore background polling errors
    }
  }, []);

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
    let cancelled = false;
    let channel: ReturnType<
      NonNullable<ReturnType<typeof getSupabaseClient>>['channel']
    > | null = null;

    const setupRealtime = async () => {
      const supabase = await ensureSupabaseClient();
      if (!supabase || cancelled) return;
      channel = supabase
        .channel('rentals-realtime-sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'rentals' },
          () => {
            void fetchRentalsSilent();
          },
        )
        .subscribe();
    };

    void setupRealtime();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void fetchRentalsSilent();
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
  }, [fetchRentalsSilent]);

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
      const defaultPct = normalizeDepositPercentage(
        settings.default_deposit_percentage,
        30,
      );
      const depositBreakdown = resolveRentalDepositBreakdown(
        {
          total_price: Number(payload.total_price ?? 0),
          deposit_percentage: payload.deposit_percentage ?? defaultPct,
          deposit_amount: payload.deposit_amount ?? payload.down_payment,
        },
        defaultPct,
      );
      const resolvedSaleOrigin: RentalSaleOrigin =
        payload.sale_origin === 'partner_direct' ? 'partner_direct' : 'matrix';
      const resolvedPayoutPct =
        resolvedSaleOrigin === 'partner_direct'
          ? 0
          : Number(payload.partner_payout_percentage ?? 0) || 0;
      const resolvedPayoutAmt =
        resolvedSaleOrigin === 'partner_direct'
          ? 0
          : Number(payload.partner_payout_amount ?? 0) || 0;

      const resolvedPayoutStatus: PartnerPayoutStatus =
        payload.partner_payout_status === 'paid' ? 'paid' : 'pending';

      const normalizedPayload = {
        ...payload,
        ...(cleanedDates ? { event_dates: cleanedDates } : {}),
        ...(cleanedQuantities ? { items_quantities: cleanedQuantities } : {}),
        deposit_percentage: depositBreakdown.depositPercentage,
        deposit_amount: depositBreakdown.depositAmount,
        down_payment: depositBreakdown.depositAmount,
        extra_hours: Number(payload.extra_hours ?? 0),
        extra_hour_rate: extraRate,
        extra_hour_price: extraRate,
        discount_amount: Number(payload.discount_amount ?? 0),
        sale_origin: resolvedSaleOrigin,
        partner_payout_percentage: Number(resolvedPayoutPct.toFixed(2)),
        partner_payout_amount: Number(resolvedPayoutAmt.toFixed(2)),
        partner_payout_status: resolvedPayoutStatus,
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
          /(event_dates|items_quantities|deposit_percentage|deposit_amount|partner_id|sale_origin|partner_payout_percentage|partner_payout_amount|partner_payout_status)/i.test(
            insertError.message || '',
          )
        ) {
          const fallbackPayload: Record<string, unknown> = {
            ...normalizedPayload,
            id: targetId,
          };
          const msg = insertError.message || '';
          if (/event_dates/i.test(msg)) delete fallbackPayload.event_dates;
          if (/items_quantities/i.test(msg)) delete fallbackPayload.items_quantities;
          if (/deposit_percentage/i.test(msg)) delete fallbackPayload.deposit_percentage;
          if (/deposit_amount/i.test(msg)) delete fallbackPayload.deposit_amount;
          if (/partner_id/i.test(msg)) delete fallbackPayload.partner_id;
          if (/sale_origin/i.test(msg)) delete fallbackPayload.sale_origin;
          if (/partner_payout_percentage/i.test(msg)) {
            delete fallbackPayload.partner_payout_percentage;
          }
          if (/partner_payout_amount/i.test(msg)) {
            delete fallbackPayload.partner_payout_amount;
          }
          if (/partner_payout_status/i.test(msg)) {
            delete fallbackPayload.partner_payout_status;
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
          deposit_percentage:
            savedRow.deposit_percentage ?? depositBreakdown.depositPercentage,
          deposit_amount:
            savedRow.deposit_amount ?? depositBreakdown.depositAmount,
          event_dates: savedRow.event_dates ?? cleanedDates ?? null,
          items_quantities: savedRow.items_quantities ?? cleanedQuantities ?? null,
          sale_origin: savedRow.sale_origin ?? resolvedSaleOrigin,
          partner_payout_percentage:
            savedRow.partner_payout_percentage ??
            normalizedPayload.partner_payout_percentage,
          partner_payout_amount:
            savedRow.partner_payout_amount ??
            normalizedPayload.partner_payout_amount,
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
    [settings.default_deposit_percentage],
  );

  const updateRental = useCallback(
    async (
      rentalId: string,
      payload: Omit<Rental, 'id' | 'created_at'>,
    ): Promise<Rental> => {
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
      const defaultPct = normalizeDepositPercentage(
        settings.default_deposit_percentage,
        30,
      );
      const hasDepositFields =
        payload.deposit_percentage !== undefined ||
        payload.deposit_amount !== undefined;
      const depositBreakdown = hasDepositFields
        ? resolveRentalDepositBreakdown(
            {
              total_price: Number(payload.total_price ?? 0),
              deposit_percentage: payload.deposit_percentage,
              deposit_amount: payload.deposit_amount ?? payload.down_payment,
            },
            defaultPct,
          )
        : null;
      const existingRental = rentals.find((r) => r.id === rentalId);
      const resolvedSaleOrigin: RentalSaleOrigin =
        payload.sale_origin !== undefined
          ? payload.sale_origin === 'partner_direct'
            ? 'partner_direct'
            : 'matrix'
          : existingRental?.sale_origin === 'partner_direct'
            ? 'partner_direct'
            : 'matrix';
      const resolvedPayoutPct =
        resolvedSaleOrigin === 'partner_direct'
          ? 0
          : Number(
              payload.partner_payout_percentage ??
                existingRental?.partner_payout_percentage ??
                0,
            ) || 0;
      const resolvedPayoutAmt =
        resolvedSaleOrigin === 'partner_direct'
          ? 0
          : Number(
              payload.partner_payout_amount ??
                existingRental?.partner_payout_amount ??
                0,
            ) || 0;

      const normalizedPayload = {
        ...payload,
        ...(cleanedDates ? { event_dates: cleanedDates } : {}),
        ...(cleanedQuantities ? { items_quantities: cleanedQuantities } : {}),
        ...(depositBreakdown
          ? {
              deposit_percentage: depositBreakdown.depositPercentage,
              deposit_amount: depositBreakdown.depositAmount,
              down_payment: depositBreakdown.depositAmount,
            }
          : {}),
        extra_hours: Number(payload.extra_hours ?? 0),
        extra_hour_rate: extraRate,
        extra_hour_price: extraRate,
        discount_amount: Number(payload.discount_amount ?? 0),
        sale_origin: resolvedSaleOrigin,
        partner_payout_percentage: Number(resolvedPayoutPct.toFixed(2)),
        partner_payout_amount: Number(resolvedPayoutAmt.toFixed(2)),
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
          /(event_dates|items_quantities|deposit_percentage|deposit_amount|partner_id|sale_origin|partner_payout_percentage|partner_payout_amount)/i.test(
            updateError.message || '',
          )
        ) {
          const fallbackPayload: Record<string, unknown> = {
            ...normalizedPayload,
          };
          const msg = updateError.message || '';
          if (/event_dates/i.test(msg)) delete fallbackPayload.event_dates;
          if (/items_quantities/i.test(msg)) delete fallbackPayload.items_quantities;
          if (/deposit_percentage/i.test(msg)) delete fallbackPayload.deposit_percentage;
          if (/deposit_amount/i.test(msg)) delete fallbackPayload.deposit_amount;
          if (/partner_id/i.test(msg)) delete fallbackPayload.partner_id;
          if (/sale_origin/i.test(msg)) delete fallbackPayload.sale_origin;
          if (/partner_payout_percentage/i.test(msg)) {
            delete fallbackPayload.partner_payout_percentage;
          }
          if (/partner_payout_amount/i.test(msg)) {
            delete fallbackPayload.partner_payout_amount;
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
        const normalizedUpdated = normalizeRentalRow({
          ...savedRow,
          deposit_percentage:
            savedRow.deposit_percentage ??
            depositBreakdown?.depositPercentage ??
            existingRental?.deposit_percentage,
          deposit_amount:
            savedRow.deposit_amount ??
            depositBreakdown?.depositAmount ??
            existingRental?.deposit_amount,
          event_dates: savedRow.event_dates ?? cleanedDates ?? null,
          items_quantities: savedRow.items_quantities ?? cleanedQuantities ?? null,
          sale_origin: savedRow.sale_origin ?? resolvedSaleOrigin,
          partner_payout_percentage:
            savedRow.partner_payout_percentage ??
            normalizedPayload.partner_payout_percentage,
          partner_payout_amount:
            savedRow.partner_payout_amount ??
            normalizedPayload.partner_payout_amount,
        });
        setRentals((prev) =>
          prev.map((r) => (r.id === rentalId ? normalizedUpdated : r)),
        );
        return normalizedUpdated;
      }

      const fallbackUpdated = normalizeRentalRow({
        ...(existingRental ?? ({
          id: rentalId,
          created_at: new Date().toISOString(),
        } as Partial<Rental>)),
        ...normalizedPayload,
      } as Rental);
      setRentals((prev) =>
        prev.map((r) => (r.id === rentalId ? fallbackUpdated : r)),
      );
      return fallbackUpdated;
    },
    [rentals, settings.default_deposit_percentage],
  );

  const updateRentalStatus = useCallback(
    async (rentalId: string, nextStatus: RentalStatus) => {
      let appliedStatus = nextStatus;
      const supabase = getSupabaseClient();
      if (supabase) {
        const updatePayload: Record<string, unknown> = { status: nextStatus };
        if (nextStatus === 'approved_awaiting_payment') {
          updatePayload.contract_approved_at = new Date().toISOString();
        }
        let { error: updateError } = await supabase
          .from('rentals')
          .update(updatePayload)
          .eq('id', rentalId);
        if (
          updateError &&
          /contract_approved_at/i.test(updateError.message || '')
        ) {
          const retryCol = await supabase
            .from('rentals')
            .update({ status: nextStatus })
            .eq('id', rentalId);
          updateError = retryCol.error;
        }
        if (
          updateError &&
          nextStatus === 'approved_awaiting_payment' &&
          /rentals_status_check|23514|check constraint/i.test(
            `${updateError.message || ''} ${updateError.code || ''}`,
          )
        ) {
          appliedStatus = 'pending';
          const retryCheck = await supabase
            .from('rentals')
            .update({ status: 'pending' })
            .eq('id', rentalId);
          updateError = retryCheck.error;
        }
        if (updateError) {
          setError(updateError.message);
          throw updateError;
        }
      }
      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId ? { ...r, status: appliedStatus } : r,
        ),
      );
    },
    [],
  );

  const acceptRequestAndReleaseContract = useCallback(
    async (rentalId: string): Promise<Rental | null> => {
      const approvedAt = new Date().toISOString();
      let appliedStatus: RentalStatus = 'approved_awaiting_payment';
      const supabase = getSupabaseClient();
      let savedRow: Rental | null = null;

      if (supabase) {
        let res = await supabase
          .from('rentals')
          .update({
            status: 'approved_awaiting_payment',
            contract_approved_at: approvedAt,
          })
          .eq('id', rentalId)
          .select()
          .returns<Rental[]>();

        if (
          res.error &&
          /contract_approved_at/i.test(res.error.message || '')
        ) {
          res = await supabase
            .from('rentals')
            .update({ status: 'approved_awaiting_payment' })
            .eq('id', rentalId)
            .select()
            .returns<Rental[]>();
        }

        if (
          res.error &&
          /rentals_status_check|23514|check constraint/i.test(
            `${res.error.message || ''} ${res.error.code || ''}`,
          )
        ) {
          appliedStatus = 'pending';
          res = await supabase
            .from('rentals')
            .update({ status: 'pending' })
            .eq('id', rentalId)
            .select()
            .returns<Rental[]>();
        }

        if (res.error) {
          setError(res.error.message);
          throw res.error;
        }
        savedRow = res.data?.[0] ?? null;
      }

      const existing = rentals.find((r) => r.id === rentalId) ?? null;
      const updated = savedRow
        ? normalizeRentalRow(savedRow)
        : existing
          ? {
              ...existing,
              status: appliedStatus,
              contract_approved_at: approvedAt,
            }
          : null;

      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId
            ? updated ?? {
                ...r,
                status: appliedStatus,
                contract_approved_at: approvedAt,
              }
            : r,
        ),
      );
      return updated;
    },
    [rentals],
  );

  const updatePaymentStatus = useCallback(
    async (
      rentalId: string,
      nextPaymentStatus: PaymentStatus,
    ): Promise<Rental | null> => {
      const supabase = getSupabaseClient();
      let savedRow: Rental | null = null;
      const existing = rentals.find((r) => r.id === rentalId) ?? null;
      const shouldConfirmRental =
        (nextPaymentStatus === 'deposit_paid' || nextPaymentStatus === 'paid') &&
        existing &&
        (existing.status === 'pending' ||
          existing.status === 'pendente_analise' ||
          existing.status === 'approved_awaiting_payment');

      const updateFields: Record<string, unknown> = {
        payment_status: nextPaymentStatus,
        ...(shouldConfirmRental ? { status: 'confirmed' } : {}),
      };

      if (supabase) {
        const { data, error: updateError } = await supabase
          .from('rentals')
          .update(updateFields)
          .eq('id', rentalId)
          .select()
          .returns<Rental[]>();
        if (updateError) {
          setError(updateError.message);
          return null;
        }
        savedRow = data?.[0] ?? null;
      }

      const updated = savedRow
        ? normalizeRentalRow(savedRow)
        : existing
          ? {
              ...existing,
              payment_status: nextPaymentStatus,
              status: shouldConfirmRental ? 'confirmed' : existing.status,
            }
          : null;

      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId
            ? updated ?? {
                ...r,
                payment_status: nextPaymentStatus,
                status: shouldConfirmRental ? 'confirmed' : r.status,
              }
            : r,
        ),
      );
      return updated;
    },
    [rentals],
  );

  const removeRentalsLocally = useCallback((rentalIds: string[]) => {
    const idSet = new Set(rentalIds.map((id) => id.trim()).filter(Boolean));
    if (idSet.size === 0) return;
    setRentals((prev) => prev.filter((r) => !idSet.has(r.id)));
  }, []);

  const deleteRental = useCallback(async (rentalId: string) => {
    setError(null);
    const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
    if (supabase) {
      const { error: finErr } = await supabase
        .from('financial_transactions')
        .delete()
        .eq('rental_id', rentalId);
      if (finErr) {
        setError(finErr.message);
        throw finErr;
      }

      await supabase.from('deliveries').delete().eq('rental_id', rentalId);
      await supabase.from('notifications').delete().eq('rental_id', rentalId);

      const { error: rentalErr } = await supabase
        .from('rentals')
        .delete()
        .eq('id', rentalId);
      if (rentalErr) {
        setError(rentalErr.message);
        throw rentalErr;
      }
    }

    setRentals((prev) => prev.filter((r) => r.id !== rentalId));
  }, []);

  const markContractSigned = useCallback(
    async (rentalId: string, signatureDataUrl?: string) => {
      const sigUrl = signatureDataUrl
        ? await uploadSignatureToStorage(signatureDataUrl, rentalId)
        : `signed://locabrink-${rentalId.slice(0, 8)}`;
      const signedAt = new Date().toISOString();

      const supabase = getSupabaseClient();
      if (supabase) {
        let { error: updateError } = await supabase
          .from('rentals')
          .update({
            signature_url: sigUrl,
            signed_at: signedAt,
            contract_signed_at: signedAt,
          })
          .eq('id', rentalId);
        if (
          updateError &&
          /contract_signed_at/i.test(updateError.message || '')
        ) {
          const retry = await supabase
            .from('rentals')
            .update({ signature_url: sigUrl, signed_at: signedAt })
            .eq('id', rentalId);
          updateError = retry.error;
        }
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
                signature_url: sigUrl,
                signed_at: signedAt,
                contract_signed_at: signedAt,
              }
            : r,
        ),
      );
    },
    [],
  );

  const submitPaymentReceipt = useCallback(
    async (
      rentalId: string,
      file: File,
    ): Promise<{ receiptUrl: string; informedAt: string }> => {
      const receiptUrl = await uploadPaymentReceiptToStorage(file, rentalId);
      const informedAt = new Date().toISOString();

      const supabase = getSupabaseClient();
      if (supabase) {
        const { error: updateError } = await supabase
          .from('rentals')
          .update({
            payment_receipt_url: receiptUrl,
            payment_informed_at: informedAt,
            payment_status: 'receipt_submitted',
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
                payment_receipt_url: receiptUrl,
                payment_informed_at: informedAt,
                payment_status: 'receipt_submitted',
              }
            : r,
        ),
      );

      return { receiptUrl, informedAt };
    },
    [],
  );

  const approveDepositReceipt = useCallback(
    async (
      rentalId: string,
      targetStatus: 'deposit_paid' | 'paid' = 'deposit_paid',
    ): Promise<Rental | null> => {
      const supabase = getSupabaseClient();
      const targetRental = rentals.find((r) => r.id === rentalId);
      const nextStatus: RentalStatus =
        targetRental &&
        (targetRental.status === 'pending' ||
          targetRental.status === 'pendente_analise' ||
          targetRental.status === 'approved_awaiting_payment')
          ? 'confirmed'
          : targetRental?.status ?? 'confirmed';

      let savedRow: Rental | null = null;
      if (supabase) {
        const { data, error: updateError } = await supabase
          .from('rentals')
          .update({
            payment_status: targetStatus,
            status: nextStatus,
          })
          .eq('id', rentalId)
          .select()
          .returns<Rental[]>();
        if (updateError) {
          setError(updateError.message);
          throw updateError;
        }
        savedRow = data?.[0] ?? null;
      }

      const updated = savedRow
        ? normalizeRentalRow(savedRow)
        : targetRental
          ? {
              ...targetRental,
              payment_status: targetStatus,
              status: nextStatus,
            }
          : null;

      setRentals((prev) =>
        prev.map((r) =>
          r.id === rentalId
            ? updated ?? {
                ...r,
                payment_status: targetStatus,
                status:
                  r.status === 'pending' ||
                  r.status === 'pendente_analise' ||
                  r.status === 'approved_awaiting_payment'
                    ? 'confirmed'
                    : r.status,
              }
            : r,
        ),
      );
      return updated;
    },
    [rentals],
  );

  const markPartnerPayoutPaid = useCallback(
    async (params: {
      rentalId: string;
      receiptUrl?: string | null;
      paidAt?: string;
      partnerId?: string | null;
      payoutPercentage?: number;
      payoutAmount?: number;
    }): Promise<Rental | null> => {
      const paidAt = params.paidAt || new Date().toISOString();
      const targetRental = rentals.find((r) => r.id === params.rentalId) ?? null;
      const nextReceiptUrl =
        params.receiptUrl !== undefined
          ? params.receiptUrl
          : targetRental?.partner_payout_receipt_url ?? null;
      const nextPartnerId =
        params.partnerId !== undefined
          ? params.partnerId
          : targetRental?.partner_id ?? null;
      const nextPayoutPct =
        params.payoutPercentage !== undefined && params.payoutPercentage > 0
          ? Number(params.payoutPercentage.toFixed(2))
          : Number(targetRental?.partner_payout_percentage ?? 0) || 0;
      const nextPayoutAmt =
        params.payoutAmount !== undefined && params.payoutAmount > 0
          ? Number(params.payoutAmount.toFixed(2))
          : Number(targetRental?.partner_payout_amount ?? 0) || 0;

      const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
      if (supabase) {
        const updateBody: Record<string, unknown> = {
          partner_payout_status: 'paid',
          partner_payout_paid_at: paidAt,
          partner_payout_receipt_url: nextReceiptUrl,
        };
        if (nextPartnerId) updateBody.partner_id = nextPartnerId;
        if (nextPayoutPct > 0) updateBody.partner_payout_percentage = nextPayoutPct;
        if (nextPayoutAmt > 0) updateBody.partner_payout_amount = nextPayoutAmt;

        const { error: updateError } = await supabase
          .from('rentals')
          .update(updateBody)
          .eq('id', params.rentalId);
        if (updateError) {
          setError(updateError.message);
          throw updateError;
        }
      }

      const updated = targetRental
        ? {
            ...targetRental,
            ...(nextPartnerId ? { partner_id: nextPartnerId } : {}),
            ...(nextPayoutPct > 0 ? { partner_payout_percentage: nextPayoutPct } : {}),
            ...(nextPayoutAmt > 0 ? { partner_payout_amount: nextPayoutAmt } : {}),
            partner_payout_status: 'paid' as const,
            partner_payout_paid_at: paidAt,
            partner_payout_receipt_url: nextReceiptUrl,
          }
        : null;

      setRentals((prev) =>
        prev.map((r) =>
          r.id === params.rentalId
            ? {
                ...r,
                ...(nextPartnerId ? { partner_id: nextPartnerId } : {}),
                ...(nextPayoutPct > 0
                  ? { partner_payout_percentage: nextPayoutPct }
                  : {}),
                ...(nextPayoutAmt > 0
                  ? { partner_payout_amount: nextPayoutAmt }
                  : {}),
                partner_payout_status: 'paid',
                partner_payout_paid_at: paidAt,
                partner_payout_receipt_url: nextReceiptUrl,
              }
            : r,
        ),
      );
      return updated;
    },
    [rentals],
  );

  const backfillRentalPartnerPayout = useCallback(
    async (params: {
      rentalId: string;
      partnerId: string;
      payoutPercentage: number;
      payoutAmount: number;
    }): Promise<Rental | null> => {
      const targetRental = rentals.find((r) => r.id === params.rentalId) ?? null;
      const nextStatus =
        targetRental?.partner_payout_status === 'paid' ? 'paid' : 'pending';
      const roundedPct = Number(params.payoutPercentage.toFixed(2));
      const roundedAmt = Number(params.payoutAmount.toFixed(2));

      const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
      if (supabase) {
        const { error: updateError } = await supabase
          .from('rentals')
          .update({
            partner_id: params.partnerId,
            sale_origin: 'matrix',
            partner_payout_percentage: roundedPct,
            partner_payout_amount: roundedAmt,
            partner_payout_status: nextStatus,
          })
          .eq('id', params.rentalId);
        if (updateError) {
          return null;
        }
      }

      const patched = targetRental
        ? {
            ...targetRental,
            partner_id: params.partnerId,
            sale_origin: 'matrix' as const,
            partner_payout_percentage: roundedPct,
            partner_payout_amount: roundedAmt,
            partner_payout_status: nextStatus as 'pending' | 'paid',
          }
        : null;

      setRentals((prev) =>
        prev.map((r) =>
          r.id === params.rentalId
            ? {
                ...r,
                partner_id: params.partnerId,
                sale_origin: 'matrix',
                partner_payout_percentage: roundedPct,
                partner_payout_amount: roundedAmt,
                partner_payout_status: nextStatus,
              }
            : r,
        ),
      );

      return patched;
    },
    [rentals],
  );

  const updateRentalOperationalFields = useCallback(
    async (
      rentalId: string,
      fields: Partial<Rental>,
    ): Promise<Rental | null> => {
      const sanitizedFields = sanitizeOperationalFields(fields);
      writeOperationalCache(rentalId, sanitizedFields);
      const targetRental = rentals.find((r) => r.id === rentalId) ?? null;

      let savedRow: Rental | null = null;
      const supabase = getSupabaseClient() ?? (await ensureSupabaseClient());
      if (supabase) {
        const candidatePayload: Record<string, unknown> = {
          ...sanitizedFields,
        };
        for (let attempt = 0; attempt < 25; attempt += 1) {
          if (Object.keys(candidatePayload).length === 0) break;
          const res = await supabase
            .from('rentals')
            .update(candidatePayload)
            .eq('id', rentalId)
            .select()
            .returns<Rental[]>();

          if (!res.error) {
            savedRow = res.data?.[0] ?? null;
            break;
          }

          const errMsg = res.error.message || '';
          const colMatch =
            /Could not find the '([^']+)' column/i.exec(errMsg) ||
            /column "([^"]+)" of relation/i.exec(errMsg) ||
            /column rentals\.([a-zA-Z0-9_]+) does not exist/i.exec(errMsg) ||
            /column "([^"]+)" does not exist/i.exec(errMsg);

          if (colMatch?.[1] && colMatch[1] in candidatePayload) {
            delete candidatePayload[colMatch[1]];
            continue;
          }

          setError(errMsg);
          throw res.error;
        }
      }

      const merged = normalizeRentalRow({
        ...(targetRental ??
          ({
            id: rentalId,
            created_at: new Date().toISOString(),
          } as Rental)),
        ...(savedRow ?? {}),
        ...sanitizedFields,
      } as Rental);

      setRentals((prev) =>
        prev.map((r) => (r.id === rentalId ? merged : r)),
      );
      return merged;
    },
    [rentals],
  );

  const saveSettings = useCallback(
    async (updated: Settings) => {
      setIsSavingGateways(true);
      setError(null);
      try {
        const normalizedUpdated = normalizeSettingsRecord(updated);
        const dbPayload: Record<string, unknown> = {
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
          default_deposit_percentage: normalizeDepositPercentage(
            normalizedUpdated.default_deposit_percentage,
            30,
          ),
          site_title: normalizedUpdated.site_title ?? null,
          favicon_url: normalizedUpdated.favicon_url ?? null,
          seo_description: normalizedUpdated.seo_description ?? null,
          seo_keywords: normalizedUpdated.seo_keywords ?? null,
          city_region: normalizedUpdated.city_region ?? null,
          og_image_url: normalizedUpdated.og_image_url ?? null,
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

        const hasSeoChanges = Boolean(
          updated.site_title?.trim() ||
            updated.favicon_url?.trim() ||
            updated.seo_description?.trim() ||
            updated.seo_keywords?.trim() ||
            updated.city_region?.trim() ||
            updated.og_image_url?.trim(),
        );

        const stripMissingOptionalColumns = (
          payload: Record<string, unknown>,
          errMsg: string,
        ) => {
          const next = { ...payload };
          const seoCols = [
            'site_title',
            'favicon_url',
            'seo_description',
            'seo_keywords',
            'city_region',
            'og_image_url',
          ];
          const hitSeoCol = seoCols.some((col) =>
            new RegExp(col, 'i').test(errMsg),
          );
          if (/default_deposit_percentage/i.test(errMsg)) {
            delete next.default_deposit_percentage;
          }
          if (hitSeoCol) {
            if (hasSeoChanges) {
              throw new Error(
                'As colunas de SEO (site_title, favicon_url, seo_description, seo_keywords, city_region, og_image_url) ainda não existem no Supabase. Execute a seção 20 na aba "Script SQL Supabase".',
              );
            }
            for (const col of seoCols) {
              delete next[col];
            }
          }
          return next;
        };

        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
        if (supabase) {
          const { data: existingRows, error: listErr } = await supabase
            .from('settings')
            .select('id')
            .limit(1)
            .returns<Array<{ id: string }>>();

          if (listErr) throw listErr;
          const targetRowId = existingRows?.[0]?.id;

          if (targetRowId) {
            let { error: updateError } = await supabase
              .from('settings')
              .update(dbPayload)
              .eq('id', targetRowId);
            if (
              updateError &&
              /(default_deposit_percentage|site_title|favicon_url|seo_description|seo_keywords|city_region|og_image_url)/i.test(
                updateError.message || '',
              )
            ) {
              const fallbackPayload = stripMissingOptionalColumns(
                dbPayload,
                updateError.message || '',
              );
              const retry = await supabase
                .from('settings')
                .update(fallbackPayload)
                .eq('id', targetRowId);
              updateError = retry.error;
            }
            if (updateError) throw updateError;
            normalizedUpdated.id = targetRowId;
          } else {
            let { data: inserted, error: insertError } = await supabase
              .from('settings')
              .insert({ id: normalizedUpdated.id, ...dbPayload })
              .select('id')
              .returns<Array<{ id: string }>>();
            if (
              insertError &&
              /(default_deposit_percentage|site_title|favicon_url|seo_description|seo_keywords|city_region|og_image_url)/i.test(
                insertError.message || '',
              )
            ) {
              const fallbackPayload = stripMissingOptionalColumns(
                dbPayload,
                insertError.message || '',
              );
              const retry = await supabase
                .from('settings')
                .insert({ id: normalizedUpdated.id, ...fallbackPayload })
                .select('id')
                .returns<Array<{ id: string }>>();
              inserted = retry.data;
              insertError = retry.error;
            }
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
      const { depositPercentage, depositAmount } = resolveRentalDepositBreakdown(
        params.rental,
        settings.default_deposit_percentage,
      );
      const modeLabel =
        params.mode === 'deposit'
          ? `Sinal ${depositPercentage}%`
          : 'Quitação Integral';
      const summary =
        toyNames.length > 0
          ? toyNames.slice(0, 3).join(', ')
          : `Reserva #${params.rental.id.slice(0, 8)}`;

      const result = await createInfinitePayLink({
        rentalId: params.rental.id,
        mode: params.mode,
        totalPrice: params.rental.total_price,
        downPayment: depositAmount,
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
                  status:
                    r.status === 'pending' ||
                    r.status === 'pendente_analise' ||
                    r.status === 'approved_awaiting_payment'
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
    acceptRequestAndReleaseContract,
    updatePaymentStatus,
    deleteRental,
    removeRentalsLocally,
    markContractSigned,
    submitPaymentReceipt,
    approveDepositReceipt,
    markPartnerPayoutPaid,
    backfillRentalPartnerPayout,
    updateRentalOperationalFields,
    saveSettings,
    savePaymentGateways,
    generateInfinitePayLink,
    verifyInfinitePayReturn,
    clearError: () => setError(null),
  };
}

