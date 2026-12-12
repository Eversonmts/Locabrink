import { useCallback, useEffect, useRef, useState } from 'react';
import { slugifyToyName } from '../lib/formatters';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadToyPhotoToStorage,
} from '../lib/supabase';
import type {
  Toy,
  ToyFormValues,
  ToyIncludedItem,
  ToyStatus,
} from '../types/database';

export const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000000';

export const SAFE_TOYS_COLUMNS =
  'id, name, description, category, subcategory, price, daily_price, images, included_items, stock_quantity, display_order, status, created_at';

export const EXTENDED_TOYS_COLUMNS = `${SAFE_TOYS_COLUMNS}, slug, price_weekday, price_weekend, default_duration_hours, purchase_price, purchase_date, owner_partner_id, partner_share_percentage, tenant_id`;

export const TOYS_CACHE_KEY = 'locabrink_toys_cache';
const TOYS_FETCH_TIMEOUT_MS = 10000;

interface RawToyRow {
  id?: string | null;
  tenant_id?: string | null;
  name?: string | null;
  slug?: string | null;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  price?: number | string | null;
  daily_price?: number | string | null;
  price_weekday?: number | string | null;
  price_weekend?: number | string | null;
  images?: unknown;
  photos?: unknown;
  included_items?: unknown;
  stock_quantity?: number | string | null;
  display_order?: number | string | null;
  default_duration_hours?: number | string | null;
  purchase_price?: number | string | null;
  purchase_date?: string | null;
  owner_partner_id?: string | null;
  partner_share_percentage?: number | string | null;
  dimensions?: string | null;
  status?: string | null;
  created_at?: string | null;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  return fallback;
}

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `toy-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeImageList(rawImages: unknown, rawPhotos?: unknown): string[] {
  const source =
    rawImages !== undefined && rawImages !== null ? rawImages : rawPhotos;

  let list: unknown[] = [];
  if (Array.isArray(source)) {
    list = source;
  } else if (typeof source === 'string') {
    const trimmed = source.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          list = parsed;
        }
      } catch {
        list = [];
      }
    } else if (trimmed) {
      list = [trimmed];
    }
  }

  return list
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object' && 'url' in item) {
        const u = (item as { url?: unknown }).url;
        return typeof u === 'string' ? u.trim() : '';
      }
      return '';
    })
    .filter((url) => url.length > 0);
}

export function normalizeToyIncludedItems(raw: unknown): ToyIncludedItem[] {
  let source = raw;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (trimmed.startsWith('[')) {
      try {
        source = JSON.parse(trimmed);
      } catch {
        source = [];
      }
    }
  }
  if (!Array.isArray(source)) return [];

  const items: ToyIncludedItem[] = [];
  for (const entry of source) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      if (trimmed) {
        items.push({ name: trimmed, quantity: 1 });
      }
      continue;
    }
    if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const rawName =
        typeof obj.name === 'string'
          ? obj.name
          : typeof obj.item === 'string'
            ? obj.item
            : '';
      const cleanName = rawName.trim();
      if (!cleanName) continue;
      const rawQty = Number(obj.quantity ?? obj.qty ?? 1);
      const safeQty =
        Number.isFinite(rawQty) && rawQty >= 1 ? Math.round(rawQty) : 1;
      items.push({ name: cleanName, quantity: safeQty });
    }
  }
  return items;
}

function normalizeToyStatus(raw: unknown): ToyStatus {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'available' || val === 'disponivel' || val === 'disponível' || val === 'ativo') {
    return 'available';
  }
  if (val === 'rented' || val === 'alugado' || val === 'locado' || val === 'em_locacao') {
    return 'rented';
  }
  if (val === 'maintenance' || val === 'manutencao' || val === 'manutenção') {
    return 'maintenance';
  }
  if (val === 'inactive' || val === 'inativo' || val === 'arquivado') {
    return 'inactive';
  }
  return 'available';
}

function sortToysList(list: Toy[]): Toy[] {
  return [...list].sort(
    (a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0),
  );
}

function normalizeToyRow(row: RawToyRow): Toy {
  const cleanPhotos = normalizeImageList(row.images, row.photos);
  const rawStock = toFiniteNumber(row.stock_quantity);
  const safeStock = rawStock !== null ? Math.max(0, Math.round(rawStock)) : 1;
  const rawOrder = toFiniteNumber(row.display_order);
  const safeOrder = rawOrder !== null ? Math.max(0, Math.round(rawOrder)) : 0;

  const rawWeekday = toFiniteNumber(row.price_weekday);
  const rawWeekend = toFiniteNumber(row.price_weekend);
  const rawDailyPrice = toFiniteNumber(row.daily_price);
  const rawPrice = toFiniteNumber(row.price);

  const resolvedWeekday =
    rawWeekday ??
    (rawDailyPrice !== null && rawDailyPrice > 0
      ? rawDailyPrice
      : rawPrice !== null && rawPrice > 0
        ? rawPrice
        : (rawDailyPrice ?? rawPrice ?? 0));

  const resolvedWeekend =
    rawWeekend ??
    (rawPrice !== null && rawPrice > 0
      ? rawPrice
      : rawDailyPrice !== null && rawDailyPrice > 0
        ? rawDailyPrice
        : resolvedWeekday);

  const rawDuration = toFiniteNumber(row.default_duration_hours);
  const safeDuration =
    rawDuration !== null && rawDuration >= 1 ? Math.round(rawDuration) : 4;

  const rawPurchasePrice = toFiniteNumber(row.purchase_price);
  const safePurchasePrice =
    rawPurchasePrice !== null && rawPurchasePrice >= 0
      ? Number(rawPurchasePrice.toFixed(2))
      : 0;
  const cleanPurchaseDate =
    typeof row.purchase_date === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(row.purchase_date.trim())
      ? row.purchase_date.trim().slice(0, 10)
      : null;

  return {
    id:
      typeof row.id === 'string' && row.id.trim()
        ? row.id.trim()
        : generateLocalId(),
    name:
      typeof row.name === 'string' && row.name.trim()
        ? row.name.trim()
        : 'Brinquedo',
    slug: typeof row.slug === 'string' ? row.slug : null,
    description:
      typeof row.description === 'string' && row.description.trim()
        ? row.description.trim()
        : null,
    category:
      typeof row.category === 'string' && row.category.trim()
        ? row.category.trim()
        : 'Outros Brinquedos',
    subcategory:
      typeof row.subcategory === 'string' && row.subcategory.trim()
        ? row.subcategory.trim()
        : null,
    included_items: normalizeToyIncludedItems(row.included_items),
    price: resolvedWeekend,
    daily_price: resolvedWeekday,
    price_weekday: resolvedWeekday,
    price_weekend: resolvedWeekend,
    default_duration_hours: safeDuration,
    purchase_price: safePurchasePrice,
    purchase_date: cleanPurchaseDate,
    owner_partner_id:
      typeof row.owner_partner_id === 'string' && row.owner_partner_id.trim()
        ? row.owner_partner_id.trim()
        : null,
    partner_share_percentage: (() => {
      const pct = toFiniteNumber(row.partner_share_percentage);
      return pct !== null && pct >= 0 && pct <= 100
        ? Number(pct.toFixed(2))
        : null;
    })(),
    dimensions: typeof row.dimensions === 'string' ? row.dimensions : null,
    stock_quantity: safeStock,
    display_order: safeOrder,
    status: normalizeToyStatus(row.status),
    images: cleanPhotos,
    photos: cleanPhotos,
    tenant_id: typeof row.tenant_id === 'string' && row.tenant_id.trim() ? row.tenant_id.trim() : null,
    created_at:
      typeof row.created_at === 'string' && row.created_at.trim()
        ? row.created_at
        : new Date().toISOString(),
  };
}

async function resolveToyTenantId(
  supabase: NonNullable<Awaited<ReturnType<typeof ensureSupabaseClient>>>,
  existingToys: Toy[],
): Promise<string> {
  const fromToys = existingToys.find((t) => t.tenant_id?.trim())?.tenant_id?.trim();
  if (fromToys) return fromToys;
  try {
    const { data } = await supabase
      .from('settings')
      .select('tenant_id')
      .limit(1)
      .returns<Array<{ tenant_id?: string | null }>>();
    const fromSettings = data?.[0]?.tenant_id?.trim();
    if (fromSettings) return fromSettings;
  } catch {
    // fallback para tenant padrão
  }
  return DEFAULT_TENANT_ID;
}

const OPTIONAL_TOY_COLUMN_KEYS = [
  'slug',
  'price_weekday',
  'price_weekend',
  'default_duration_hours',
  'purchase_price',
  'purchase_date',
  'owner_partner_id',
  'partner_share_percentage',
  'tenant_id',
  'subcategory',
  'included_items',
  'display_order',
  'stock_quantity',
] as const;

function stripMissingToyColumns(
  payload: Record<string, unknown>,
  errorMessage: string,
): Record<string, unknown> {
  const next = { ...payload };
  let strippedAny = false;
  for (const col of OPTIONAL_TOY_COLUMN_KEYS) {
    if (new RegExp(col, 'i').test(errorMessage) && col in next) {
      delete next[col];
      strippedAny = true;
    }
  }
  if (!strippedAny) {
    delete next.slug;
    delete next.price_weekday;
    delete next.price_weekend;
    delete next.default_duration_hours;
    delete next.purchase_price;
    delete next.purchase_date;
  }
  return next;
}

function toSafeToySyncPayload(toy: Toy) {
  return {
    id: toy.id,
    name: toy.name,
    description: toy.description ?? null,
    category: toy.category,
    subcategory: toy.subcategory ?? null,
    price: Number(toy.price_weekend ?? toy.price ?? 0),
    daily_price: Number(toy.price_weekday ?? toy.daily_price ?? 0),
    images: (toy.photos ?? toy.images ?? [])
      .map((u) => u.trim())
      .filter((u) => u.startsWith('http')),
    included_items: toy.included_items ?? [],
    stock_quantity: Math.max(0, Math.round(Number(toy.stock_quantity ?? 1))),
    display_order: Math.max(0, Math.round(Number(toy.display_order ?? 0))),
    status: toy.status,
    created_at: toy.created_at,
  };
}

export function readToysCache(): Toy[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TOYS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortToysList(
      parsed
        .filter((item): item is RawToyRow => Boolean(item && typeof item === 'object' && item.id))
        .map(normalizeToyRow),
    );
  } catch {
    return [];
  }
}

export function writeToysCache(list: Toy[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOYS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // ignora erro de quota do localStorage
  }
}

async function runWithTimeout<T>(promise: PromiseLike<T>, label: string): Promise<T> {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error(label)), TOYS_FETCH_TIMEOUT_MS);
  });
  return Promise.race([Promise.resolve(promise), timeoutPromise]);
}

/**
 * Consulta independente e isolada da tabela `toys`.
 * - Usa lista explícita de colunas seguras (sem `select('*')` para evitar erro 500).
 * - Sem filtros restritivos escondidos e sem `.order()` na query SQL.
 * - Faz fallback automático em `toys_old_backup` (e sincroniza para `toys` se `toys` estiver vazia).
 * - Ordenação aplicada em JavaScript via `(a.display_order || 0) - (b.display_order || 0)`.
 */
export async function fetchToys(): Promise<{
  toys: Toy[];
  fromCache: boolean;
  errorMessage: string | null;
}> {
  const supabase = await ensureSupabaseClient();
  if (!supabase) {
    const cached = readToysCache();
    return { toys: cached, fromCache: cached.length > 0, errorMessage: null };
  }

  let primaryErrorMsg: string | null = null;
  let primaryEmpty = false;

  try {
    let fetchRes = await runWithTimeout(
      supabase
        .from('toys')
        .select(EXTENDED_TOYS_COLUMNS)
        .returns<RawToyRow[]>(),
      'Tempo limite ao consultar brinquedos no servidor.',
    );

    if (
      fetchRes.error &&
      /(purchase_price|purchase_date|price_weekday|price_weekend|default_duration_hours|owner_partner_id|partner_share_percentage|slug|tenant_id|does not exist|schema cache)/i.test(
        fetchRes.error.message || '',
      )
    ) {
      fetchRes = await runWithTimeout(
        supabase
          .from('toys')
          .select(SAFE_TOYS_COLUMNS)
          .returns<RawToyRow[]>(),
        'Tempo limite ao consultar brinquedos no servidor.',
      );
    }

    const { data, error: fetchError } = fetchRes;

    if (fetchError) {
      throw fetchError;
    }

    const rows = data ?? [];
    if (rows.length > 0) {
      const normalized = sortToysList(rows.map(normalizeToyRow));
      writeToysCache(normalized);
      return { toys: normalized, fromCache: false, errorMessage: null };
    }

    primaryEmpty = true;
  } catch (err) {
    primaryErrorMsg =
      err instanceof Error
        ? err.message
        : 'Instabilidade ao consultar brinquedos em toys.';
    console.warn(
      '[LocaBrink] Falha ao consultar tabela toys; tentando fallback em toys_old_backup:',
      primaryErrorMsg,
    );
  }

  // Fallback automático em toys_old_backup quando toys estiver vazia ou falhar
  try {
    let backupRows: RawToyRow[] = [];
    let backupError: unknown = null;

    try {
      const resAll = await runWithTimeout(
        supabase.from('toys_old_backup').select('*').returns<RawToyRow[]>(),
        'Tempo limite ao consultar backup de brinquedos.',
      );
      if (resAll.error) {
        backupError = resAll.error;
      } else {
        backupRows = resAll.data ?? [];
      }
    } catch (err) {
      backupError = err;
    }

    if (backupError) {
      const resSafe = await runWithTimeout(
        supabase
          .from('toys_old_backup')
          .select(SAFE_TOYS_COLUMNS)
          .returns<RawToyRow[]>(),
        'Tempo limite ao consultar colunas seguras do backup de brinquedos.',
      );
      if (resSafe.error) {
        throw resSafe.error;
      }
      backupRows = resSafe.data ?? [];
    }

    if (backupRows.length > 0) {
      const normalizedBackup = sortToysList(backupRows.map(normalizeToyRow));
      writeToysCache(normalizedBackup);

      if (primaryEmpty) {
        try {
          const syncPayloads = normalizedBackup.map(toSafeToySyncPayload);
          const { error: syncError } = await supabase
            .from('toys')
            .upsert(syncPayloads, { onConflict: 'id' });
          if (syncError) {
            console.warn(
              '[LocaBrink] Não foi possível sincronizar toys_old_backup para toys:',
              syncError.message,
            );
          }
        } catch (syncErr) {
          console.warn(
            '[LocaBrink] Erro silencioso ao copiar toys_old_backup para toys:',
            syncErr instanceof Error ? syncErr.message : syncErr,
          );
        }
      }

      return { toys: normalizedBackup, fromCache: false, errorMessage: null };
    }

    if (primaryEmpty) {
      writeToysCache([]);
      return { toys: [], fromCache: false, errorMessage: null };
    }
  } catch (backupErr) {
    console.warn(
      '[LocaBrink] Fallback toys_old_backup indisponível:',
      backupErr instanceof Error ? backupErr.message : backupErr,
    );
  }

  const cached = readToysCache();
  if (cached.length > 0) {
    console.warn(
      '[LocaBrink] Utilizando cache local de brinquedos após indisponibilidade do banco.',
    );
    return { toys: cached, fromCache: true, errorMessage: null };
  }

  return {
    toys: [],
    fromCache: false,
    errorMessage: primaryErrorMsg,
  };
}

export interface UseToysReturn {
  toys: Toy[];
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  isUsingSupabase: boolean;
  refreshToys: () => Promise<void>;
  createToy: (values: ToyFormValues, newFiles: File[]) => Promise<Toy>;
  updateToy: (id: string, values: ToyFormValues, newFiles: File[]) => Promise<Toy>;
  updateToyStatus: (id: string, nextStatus: ToyStatus) => Promise<void>;
  moveToyOrder: (toyId: string, direction: 'up' | 'down') => Promise<void>;
  deleteToy: (id: string) => Promise<void>;
  clearError: () => void;
}

export function useToys(): UseToysReturn {
  const [toys, setToys] = useState<Toy[]>(() => readToysCache());
  const [isLoading, setIsLoading] = useState<boolean>(
    () => readToysCache().length === 0,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toysCountRef = useRef<number>(toys.length);
  toysCountRef.current = toys.length;

  const client = getSupabaseClient();
  const isUsingSupabase = Boolean(client);

  const updateToysAndCache = useCallback((updater: (prev: Toy[]) => Toy[]) => {
    setToys((prev) => {
      const next = updater(prev);
      writeToysCache(next);
      return next;
    });
  }, []);

  const refreshToys = useCallback(async () => {
    if (toysCountRef.current === 0) {
      setIsLoading(true);
    }
    setError(null);
    const result = await fetchToys();

    if (result.toys.length > 0 || !result.errorMessage) {
      setToys(result.toys);
      setError(null);
    } else {
      setToys((prev) => {
        if (prev.length > 0) {
          return prev;
        }
        setError(result.errorMessage);
        return prev;
      });
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void refreshToys();
  }, [refreshToys]);

  const createToy = useCallback(
    async (values: ToyFormValues, newFiles: File[]): Promise<Toy> => {
      setIsSaving(true);
      setError(null);
      try {
        const targetId = generateLocalId();
        const uploadedUrls = await Promise.all(
          newFiles.map((file, index) =>
            uploadToyPhotoToStorage(file, targetId, index),
          ),
        );

        const existingHttpUrls = values.photos
          .map((url) => url.trim())
          .filter((url) => url.startsWith('http'));
        const finalPhotos = [...existingHttpUrls, ...uploadedUrls]
          .map((url) => url.trim())
          .filter((url) => url.startsWith('http'))
          .slice(0, 4);
        const durationHours = Math.max(
          1,
          Math.round(Number(values.default_duration_hours) || 4),
        );
        const stockQuantity = Math.max(
          1,
          Math.round(Number(values.stock_quantity) || 1),
        );

        const sameCategoryToys = toys.filter(
          (t) =>
            t.category.trim().toLowerCase() ===
            values.category.trim().toLowerCase(),
        );
        const nextOrder =
          values.display_order !== undefined &&
          Number.isFinite(Number(values.display_order))
            ? Math.max(0, Math.round(Number(values.display_order)))
            : sameCategoryToys.reduce(
                (max, t, idx) => Math.max(max, Number(t.display_order ?? idx)),
                -1,
              ) + 1;

        const cleanSubcategory =
          typeof values.subcategory === 'string' && values.subcategory.trim()
            ? values.subcategory.trim()
            : null;
        const cleanIncludedItems = normalizeToyIncludedItems(
          values.included_items,
        );

        const rawPurchasePrice = toFiniteNumber(values.purchase_price);
        const safePurchasePrice =
          rawPurchasePrice !== null && rawPurchasePrice >= 0
            ? Number(rawPurchasePrice.toFixed(2))
            : 0;
        const cleanPurchaseDate =
          typeof values.purchase_date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(values.purchase_date.trim())
            ? values.purchase_date.trim()
            : null;

        const supabase = await ensureSupabaseClient();
        if (supabase) {
          const tenantId = await resolveToyTenantId(supabase, toys);
          const slugBase = slugifyToyName(values.name.trim()) || 'brinquedo';
          const generatedSlug = `${slugBase}-${targetId.slice(0, 6)}`;
          const basePayload: Record<string, unknown> = {
            id: targetId,
            tenant_id: tenantId,
            name: values.name.trim(),
            description: values.description.trim() || null,
            category: values.category.trim(),
            subcategory: cleanSubcategory,
            price: Number(values.price_weekend) || 0,
            daily_price: Number(values.price_weekday) || 0,
            images: finalPhotos,
            included_items: cleanIncludedItems,
            stock_quantity: stockQuantity,
            display_order: nextOrder,
            status: values.status,
          };

          const cleanOwnerPartnerId =
            typeof values.owner_partner_id === 'string' &&
            values.owner_partner_id.trim()
              ? values.owner_partner_id.trim()
              : null;

          const rawPartnerShare = toFiniteNumber(values.partner_share_percentage);
          const cleanPartnerShare =
            cleanOwnerPartnerId &&
            rawPartnerShare !== null &&
            rawPartnerShare >= 0 &&
            rawPartnerShare <= 100
              ? Number(rawPartnerShare.toFixed(2))
              : null;

          const extendedPayload: Record<string, unknown> = {
            ...basePayload,
            slug: generatedSlug,
            price_weekday: Number(values.price_weekday) || 0,
            price_weekend: Number(values.price_weekend) || 0,
            default_duration_hours: durationHours,
            purchase_price: safePurchasePrice,
            purchase_date: cleanPurchaseDate,
            owner_partner_id: cleanOwnerPartnerId,
            partner_share_percentage: cleanPartnerShare,
          };

          let insertRes = await supabase
            .from('toys')
            .insert(extendedPayload)
            .select(EXTENDED_TOYS_COLUMNS)
            .returns<RawToyRow[]>();

          if (
            insertRes.error &&
            /(slug|price_weekday|price_weekend|default_duration_hours|purchase_price|purchase_date|owner_partner_id|partner_share_percentage|tenant_id|schema cache|does not exist)/i.test(
              insertRes.error.message || '',
            )
          ) {
            const fallbackPayload = stripMissingToyColumns(
              extendedPayload,
              insertRes.error.message || '',
            );
            insertRes = await supabase
              .from('toys')
              .insert(fallbackPayload)
              .select(SAFE_TOYS_COLUMNS)
              .returns<RawToyRow[]>();
          }

          if (insertRes.error) throw insertRes.error;
          const savedRow = insertRes.data?.[0];
          if (!savedRow) {
            throw new Error('Não foi possível confirmar o cadastro do brinquedo.');
          }

          const created = normalizeToyRow({
            ...savedRow,
            price_weekday: savedRow.price_weekday ?? Number(values.price_weekday),
            price_weekend: savedRow.price_weekend ?? Number(values.price_weekend),
            purchase_price: savedRow.purchase_price ?? safePurchasePrice,
            purchase_date: savedRow.purchase_date ?? cleanPurchaseDate,
            owner_partner_id: savedRow.owner_partner_id ?? cleanOwnerPartnerId,
            partner_share_percentage:
              savedRow.partner_share_percentage ?? cleanPartnerShare,
            default_duration_hours: savedRow.default_duration_hours ?? durationHours,
            tenant_id: savedRow.tenant_id ?? tenantId,
          });
          updateToysAndCache((prev) => sortToysList([created, ...prev]));
          return created;
        }

        const cleanOwnerPartnerId =
          typeof values.owner_partner_id === 'string' &&
          values.owner_partner_id.trim()
            ? values.owner_partner_id.trim()
            : null;
        const rawPartnerShare = toFiniteNumber(values.partner_share_percentage);
        const cleanPartnerShare =
          cleanOwnerPartnerId &&
          rawPartnerShare !== null &&
          rawPartnerShare >= 0 &&
          rawPartnerShare <= 100
            ? Number(rawPartnerShare.toFixed(2))
            : null;

        const localToy: Toy = {
          id: targetId,
          name: values.name.trim(),
          description: values.description.trim() || null,
          category: values.category.trim(),
          subcategory: cleanSubcategory,
          included_items: cleanIncludedItems,
          price: Number(values.price_weekend) || 0,
          daily_price: Number(values.price_weekday) || 0,
          price_weekday: Number(values.price_weekday) || 0,
          price_weekend: Number(values.price_weekend) || 0,
          default_duration_hours: durationHours,
          purchase_price: safePurchasePrice,
          purchase_date: cleanPurchaseDate,
          owner_partner_id: cleanOwnerPartnerId,
          partner_share_percentage: cleanPartnerShare,
          stock_quantity: stockQuantity,
          display_order: nextOrder,
          status: values.status,
          images: finalPhotos,
          photos: finalPhotos,
          created_at: new Date().toISOString(),
        };
        updateToysAndCache((prev) => sortToysList([localToy, ...prev]));
        return localToy;
      } catch (err) {
        const message = extractErrorMessage(err, 'Erro ao cadastrar brinquedo.');
        setError(message);
        throw new Error(message);
      } finally {
        setIsSaving(false);
      }
    },
    [toys, updateToysAndCache],
  );

  const updateToy = useCallback(
    async (
      id: string,
      values: ToyFormValues,
      newFiles: File[],
    ): Promise<Toy> => {
      setIsSaving(true);
      setError(null);
      try {
        const uploadedUrls = await Promise.all(
          newFiles.map((file, index) => uploadToyPhotoToStorage(file, id, index)),
        );

        const keptHttpUrls = values.photos
          .map((url) => url.trim())
          .filter((url) => url.startsWith('http'));
        const finalPhotos = [...keptHttpUrls, ...uploadedUrls]
          .map((url) => url.trim())
          .filter((url) => url.startsWith('http'))
          .slice(0, 4);
        const durationHours = Math.max(
          1,
          Math.round(Number(values.default_duration_hours) || 4),
        );
        const stockQuantity = Math.max(
          1,
          Math.round(Number(values.stock_quantity) || 1),
        );
        const existingToy = toys.find((t) => t.id === id);
        const displayOrder =
          values.display_order !== undefined &&
          Number.isFinite(Number(values.display_order))
            ? Math.max(0, Math.round(Number(values.display_order)))
            : Number(existingToy?.display_order ?? 0);

        const cleanSubcategory =
          typeof values.subcategory === 'string' && values.subcategory.trim()
            ? values.subcategory.trim()
            : null;
        const cleanIncludedItems = normalizeToyIncludedItems(
          values.included_items,
        );

        const rawPurchasePrice = toFiniteNumber(values.purchase_price);
        const safePurchasePrice =
          rawPurchasePrice !== null && rawPurchasePrice >= 0
            ? Number(rawPurchasePrice.toFixed(2))
            : Number(existingToy?.purchase_price ?? 0);
        const cleanPurchaseDate =
          values.purchase_date === null
            ? null
            : typeof values.purchase_date === 'string' &&
                /^\d{4}-\d{2}-\d{2}$/.test(values.purchase_date.trim())
              ? values.purchase_date.trim()
              : (existingToy?.purchase_date ?? null);

        const supabase = await ensureSupabaseClient();
        if (supabase) {
          const tenantId =
            existingToy?.tenant_id?.trim() ||
            (await resolveToyTenantId(supabase, toys));
          const basePayload: Record<string, unknown> = {
            name: values.name.trim(),
            description: values.description.trim() || null,
            category: values.category.trim(),
            subcategory: cleanSubcategory,
            price: Number(values.price_weekend) || 0,
            daily_price: Number(values.price_weekday) || 0,
            images: finalPhotos,
            included_items: cleanIncludedItems,
            stock_quantity: stockQuantity,
            display_order: displayOrder,
            status: values.status,
          };

          const cleanOwnerPartnerId =
            values.owner_partner_id === undefined
              ? existingToy?.owner_partner_id ?? null
              : typeof values.owner_partner_id === 'string' &&
                  values.owner_partner_id.trim()
                ? values.owner_partner_id.trim()
                : null;

          const cleanPartnerShare = (() => {
            if (!cleanOwnerPartnerId) return null;
            if (values.partner_share_percentage === undefined) {
              return existingToy?.partner_share_percentage ?? null;
            }
            if (values.partner_share_percentage === null) return null;
            const rawShare = toFiniteNumber(values.partner_share_percentage);
            return rawShare !== null && rawShare >= 0 && rawShare <= 100
              ? Number(rawShare.toFixed(2))
              : null;
          })();

          const extendedPayload: Record<string, unknown> = {
            ...basePayload,
            price_weekday: Number(values.price_weekday) || 0,
            price_weekend: Number(values.price_weekend) || 0,
            default_duration_hours: durationHours,
            purchase_price: safePurchasePrice,
            purchase_date: cleanPurchaseDate,
            owner_partner_id: cleanOwnerPartnerId,
            partner_share_percentage: cleanPartnerShare,
          };

          let firstRes = await supabase
            .from('toys')
            .update(extendedPayload)
            .eq('id', id)
            .select(EXTENDED_TOYS_COLUMNS)
            .returns<RawToyRow[]>();

          let usedFallbackColumns = false;
          if (
            firstRes.error &&
            /(price_weekday|price_weekend|default_duration_hours|purchase_price|purchase_date|owner_partner_id|partner_share_percentage|slug|tenant_id|schema cache|does not exist)/i.test(
              firstRes.error.message || '',
            )
          ) {
            usedFallbackColumns = true;
            const fallbackPayload = stripMissingToyColumns(
              extendedPayload,
              firstRes.error.message || '',
            );
            firstRes = await supabase
              .from('toys')
              .update(fallbackPayload)
              .eq('id', id)
              .select(SAFE_TOYS_COLUMNS)
              .returns<RawToyRow[]>();
          }

          let data = firstRes.data;
          let updateError = firstRes.error;

          // Se o registro veio de toys_old_backup e ainda não existe em toys, realiza upsert
          if (!updateError && (!data || data.length === 0)) {
            const upsertRes = await supabase
              .from('toys')
              .upsert(
                {
                  id,
                  tenant_id: tenantId,
                  ...(usedFallbackColumns ? basePayload : extendedPayload),
                },
                { onConflict: 'id' },
              )
              .select(usedFallbackColumns ? SAFE_TOYS_COLUMNS : EXTENDED_TOYS_COLUMNS)
              .returns<RawToyRow[]>();
            data = upsertRes.data;
            updateError = upsertRes.error;
          }

          if (updateError) throw updateError;
          const savedRow = data?.[0];
          if (!savedRow) {
            throw new Error('Brinquedo não encontrado após atualização.');
          }

          const updated = normalizeToyRow({
            ...savedRow,
            price_weekday: savedRow.price_weekday ?? Number(values.price_weekday),
            price_weekend: savedRow.price_weekend ?? Number(values.price_weekend),
            purchase_price: savedRow.purchase_price ?? safePurchasePrice,
            purchase_date: savedRow.purchase_date ?? cleanPurchaseDate,
            owner_partner_id:
              savedRow.owner_partner_id !== undefined
                ? savedRow.owner_partner_id
                : cleanOwnerPartnerId,
            partner_share_percentage:
              savedRow.partner_share_percentage !== undefined
                ? savedRow.partner_share_percentage
                : cleanPartnerShare,
            default_duration_hours: savedRow.default_duration_hours ?? durationHours,
            tenant_id: savedRow.tenant_id ?? tenantId,
          });
          updateToysAndCache((prev) =>
            sortToysList(prev.map((t) => (t.id === id ? updated : t))),
          );
          return updated;
        }

        const cleanOwnerPartnerId =
          values.owner_partner_id === undefined
            ? existingToy?.owner_partner_id ?? null
            : typeof values.owner_partner_id === 'string' &&
                values.owner_partner_id.trim()
              ? values.owner_partner_id.trim()
              : null;

        const cleanPartnerShare = (() => {
          if (!cleanOwnerPartnerId) return null;
          if (values.partner_share_percentage === undefined) {
            return existingToy?.partner_share_percentage ?? null;
          }
          if (values.partner_share_percentage === null) return null;
          const rawShare = toFiniteNumber(values.partner_share_percentage);
          return rawShare !== null && rawShare >= 0 && rawShare <= 100
            ? Number(rawShare.toFixed(2))
            : null;
        })();

        let updatedLocal: Toy | null = null;
        updateToysAndCache((prev) =>
          sortToysList(
            prev.map((t) => {
              if (t.id !== id) return t;
              updatedLocal = {
                ...t,
                name: values.name.trim(),
                description: values.description.trim() || null,
                category: values.category.trim(),
                subcategory: cleanSubcategory,
                included_items: cleanIncludedItems,
                price: Number(values.price_weekend) || 0,
                daily_price: Number(values.price_weekday) || 0,
                price_weekday: Number(values.price_weekday) || 0,
                price_weekend: Number(values.price_weekend) || 0,
                default_duration_hours: durationHours,
                purchase_price: safePurchasePrice,
                purchase_date: cleanPurchaseDate,
                owner_partner_id: cleanOwnerPartnerId,
                partner_share_percentage: cleanPartnerShare,
                stock_quantity: stockQuantity,
                display_order: displayOrder,
                status: values.status,
                images: finalPhotos,
                photos: finalPhotos,
              };
              return updatedLocal;
            }),
          ),
        );

        if (!updatedLocal) {
          throw new Error('Brinquedo não encontrado.');
        }
        return updatedLocal;
      } catch (err) {
        const message = extractErrorMessage(err, 'Erro ao atualizar brinquedo.');
        setError(message);
        throw new Error(message);
      } finally {
        setIsSaving(false);
      }
    },
    [toys, updateToysAndCache],
  );

  const updateToyStatus = useCallback(
    async (id: string, nextStatus: ToyStatus) => {
      setError(null);
      const supabase = await ensureSupabaseClient();
      if (supabase) {
        const { error: statusError } = await supabase
          .from('toys')
          .update({ status: nextStatus })
          .eq('id', id);

        if (statusError) {
          setError(statusError.message);
          return;
        }
      }

      updateToysAndCache((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t)),
      );
    },
    [updateToysAndCache],
  );

  const moveToyOrder = useCallback(
    async (toyId: string, direction: 'up' | 'down') => {
      const targetToy = toys.find((t) => t.id === toyId);
      if (!targetToy) return;

      const targetCategoryKey = targetToy.category.trim().toLowerCase();
      const categoryGroup = sortToysList(
        toys.filter(
          (t) => t.category.trim().toLowerCase() === targetCategoryKey,
        ),
      );
      const currentIdx = categoryGroup.findIndex((t) => t.id === toyId);
      if (currentIdx === -1) return;

      const swapIdx = direction === 'up' ? currentIdx - 1 : currentIdx + 1;
      if (swapIdx < 0 || swapIdx >= categoryGroup.length) return;

      const reordered = [...categoryGroup];
      const [moved] = reordered.splice(currentIdx, 1);
      reordered.splice(swapIdx, 0, moved);

      const orderMap = new Map<string, number>();
      reordered.forEach((toy, idx) => {
        orderMap.set(toy.id, idx);
      });

      updateToysAndCache((prev) =>
        sortToysList(
          prev.map((t) =>
            orderMap.has(t.id)
              ? { ...t, display_order: orderMap.get(t.id)! }
              : t,
          ),
        ),
      );

      const supabase = await ensureSupabaseClient();
      if (!supabase) return;

      setIsSaving(true);
      setError(null);
      try {
        const results = await Promise.all(
          reordered.map((toy, idx) =>
            supabase
              .from('toys')
              .update({ display_order: idx })
              .eq('id', toy.id),
          ),
        );
        const firstErr = results.find(
          (r) => r.error && !/display_order/i.test(r.error.message || ''),
        )?.error;
        if (firstErr) throw firstErr;
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível salvar a ordem dos produtos.',
        );
      } finally {
        setIsSaving(false);
      }
    },
    [toys, updateToysAndCache],
  );

  const deleteToy = useCallback(
    async (id: string) => {
      setError(null);
      const supabase = await ensureSupabaseClient();
      if (supabase) {
        const { error: deleteError } = await supabase
          .from('toys')
          .delete()
          .eq('id', id);
        if (deleteError) {
          setError(deleteError.message);
          return;
        }
      }
      updateToysAndCache((prev) => prev.filter((t) => t.id !== id));
    },
    [updateToysAndCache],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    toys,
    isLoading,
    isSaving,
    error,
    isUsingSupabase,
    refreshToys,
    createToy,
    updateToy,
    updateToyStatus,
    moveToyOrder,
    deleteToy,
    clearError,
  };
}
