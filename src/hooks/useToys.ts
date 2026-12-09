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

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `toy-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function normalizeToyIncludedItems(raw: unknown): ToyIncludedItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ToyIncludedItem[] = [];
  for (const entry of raw) {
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

export const TOYS_CACHE_KEY = 'locabrink_toys_cache';
const TOYS_FETCH_TIMEOUT_MS = 10000;

function sortToysList(list: Toy[]): Toy[] {
  return [...list].sort((a, b) => {
    const orderDiff = (Number(a.display_order) || 0) - (Number(b.display_order) || 0);
    if (orderDiff !== 0) return orderDiff;
    const createdA = String(a.created_at ?? '');
    const createdB = String(b.created_at ?? '');
    const createdDiff = createdB.localeCompare(createdA);
    if (createdDiff !== 0) return createdDiff;
    return (a.name || '').localeCompare(b.name || '', 'pt-BR');
  });
}

function normalizeToyRow(row: Toy & { images?: unknown }): Toy {
  const rawPhotos = Array.isArray(row.photos)
    ? row.photos
    : Array.isArray(row.images)
      ? row.images
      : [];
  const cleanPhotos = rawPhotos
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());

  const rawStock = Number(row.stock_quantity ?? 1);
  const safeStock = Number.isFinite(rawStock) ? Math.max(0, Math.round(rawStock)) : 1;
  const rawOrder = Number(row.display_order ?? 0);
  const safeOrder = Number.isFinite(rawOrder) ? Math.max(0, Math.round(rawOrder)) : 0;
  const rawWeekday = Number(row.price_weekday ?? 0);
  const rawWeekend = Number(row.price_weekend ?? 0);

  const validStatuses = new Set<ToyStatus>([
    'available',
    'rented',
    'maintenance',
    'inactive',
  ]);
  const rawStatus = typeof row.status === 'string' ? row.status.trim() : '';
  const safeStatus: ToyStatus = validStatuses.has(rawStatus as ToyStatus)
    ? (rawStatus as ToyStatus)
    : 'available';

  return {
    ...row,
    name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Brinquedo',
    category:
      typeof row.category === 'string' && row.category.trim()
        ? row.category.trim()
        : 'Outros Brinquedos',
    subcategory:
      typeof row.subcategory === 'string' && row.subcategory.trim()
        ? row.subcategory.trim()
        : null,
    included_items: normalizeToyIncludedItems(row.included_items),
    price_weekday: Number.isFinite(rawWeekday) ? rawWeekday : 0,
    price_weekend: Number.isFinite(rawWeekend) ? rawWeekend : 0,
    default_duration_hours: Math.max(
      1,
      Math.round(Number(row.default_duration_hours) || 4),
    ),
    stock_quantity: safeStock,
    display_order: safeOrder,
    status: safeStatus,
    photos: cleanPhotos,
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
        .filter((item): item is Toy => Boolean(item && typeof item === 'object' && item.id))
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

/**
 * Consulta independente e isolada da tabela `toys`.
 * - Sem filtros restritivos escondidos e sem `.order()` na query SQL.
 * - Ordenação aplicada em JavaScript via `display_order`.
 * - Salva cópia automática em `localStorage` (`locabrink_toys_cache`) e usa como fallback imediato em falhas.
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

  try {
    const queryPromise = supabase.from('toys').select('*').returns<Toy[]>();
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error('Tempo limite ao consultar brinquedos no servidor.')),
        TOYS_FETCH_TIMEOUT_MS,
      );
    });

    const { data, error: fetchError } = await Promise.race([
      queryPromise,
      timeoutPromise,
    ]);

    if (fetchError) throw fetchError;

    const normalized = sortToysList((data ?? []).map(normalizeToyRow));
    writeToysCache(normalized);
    return { toys: normalized, fromCache: false, errorMessage: null };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Instabilidade ao consultar brinquedos no Supabase.';
    const cached = readToysCache();
    if (cached.length > 0) {
      console.warn(
        '[LocaBrink] Falha momentânea ao buscar toys; utilizando cache local:',
        msg,
      );
      return { toys: cached, fromCache: true, errorMessage: null };
    }
    console.warn('[LocaBrink] Falha ao buscar toys sem cache local disponível:', msg);
    return { toys: [], fromCache: false, errorMessage: msg };
  }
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
          newFiles.map((file) => uploadToyPhotoToStorage(file, targetId)),
        );

        const existingNonBlobUrls = values.photos.filter(
          (url) => !url.startsWith('blob:'),
        );
        const finalPhotos = [...existingNonBlobUrls, ...uploadedUrls].slice(0, 4);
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

        const supabase = getSupabaseClient();
        if (supabase) {
          const basePayload = {
            id: targetId,
            name: values.name.trim(),
            slug: slugifyToyName(values.name),
            description: values.description.trim() || null,
            category: values.category,
            subcategory: cleanSubcategory,
            included_items: cleanIncludedItems,
            price_weekday: values.price_weekday,
            price_weekend: values.price_weekend,
            default_duration_hours: durationHours,
            stock_quantity: stockQuantity,
            display_order: nextOrder,
            status: values.status,
            photos: finalPhotos,
          };

          const firstRes = await supabase
            .from('toys')
            .insert(basePayload)
            .select()
            .returns<Toy[]>();

          let data = firstRes.data;
          let insertError = firstRes.error;

          if (
            insertError &&
            /(display_order|stock_quantity)/i.test(insertError.message || '')
          ) {
            const {
              display_order: _omitOrder,
              stock_quantity: _omitStock,
              ...fallbackPayload
            } = basePayload;
            const retryPayload: Record<string, unknown> = { ...fallbackPayload };
            if (!/display_order/i.test(insertError.message || '')) {
              retryPayload.display_order = nextOrder;
            }
            if (!/stock_quantity/i.test(insertError.message || '')) {
              retryPayload.stock_quantity = stockQuantity;
            }
            const fallbackRes = await supabase
              .from('toys')
              .insert(retryPayload)
              .select()
              .returns<Toy[]>();
            data = fallbackRes.data;
            insertError = fallbackRes.error;
          }

          if (insertError) throw insertError;
          const savedRow = data?.[0];
          if (!savedRow) {
            throw new Error('Não foi possível confirmar o cadastro do brinquedo.');
          }

          const created = normalizeToyRow({
            ...savedRow,
            stock_quantity: savedRow.stock_quantity ?? stockQuantity,
            display_order: savedRow.display_order ?? nextOrder,
          });
          updateToysAndCache((prev) => sortToysList([created, ...prev]));
          return created;
        }

        const localToy: Toy = {
          id: targetId,
          name: values.name.trim(),
          description: values.description.trim() || null,
          category: values.category,
          subcategory: cleanSubcategory,
          included_items: cleanIncludedItems,
          price_weekday: values.price_weekday,
          price_weekend: values.price_weekend,
          default_duration_hours: durationHours,
          stock_quantity: stockQuantity,
          display_order: nextOrder,
          status: values.status,
          photos: finalPhotos,
          created_at: new Date().toISOString(),
        };
        updateToysAndCache((prev) => sortToysList([localToy, ...prev]));
        return localToy;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Erro ao cadastrar brinquedo.';
        setError(message);
        throw err;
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
          newFiles.map((file) => uploadToyPhotoToStorage(file, id)),
        );

        const keptUrls = values.photos.filter((url) => !url.startsWith('blob:'));
        const finalPhotos = [...keptUrls, ...uploadedUrls].slice(0, 4);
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

        const supabase = getSupabaseClient();
        if (supabase) {
          const basePayload = {
            name: values.name.trim(),
            slug: slugifyToyName(values.name),
            description: values.description.trim() || null,
            category: values.category,
            subcategory: cleanSubcategory,
            included_items: cleanIncludedItems,
            price_weekday: values.price_weekday,
            price_weekend: values.price_weekend,
            default_duration_hours: durationHours,
            stock_quantity: stockQuantity,
            display_order: displayOrder,
            status: values.status,
            photos: finalPhotos,
          };

          const firstRes = await supabase
            .from('toys')
            .update(basePayload)
            .eq('id', id)
            .select()
            .returns<Toy[]>();

          let data = firstRes.data;
          let updateError = firstRes.error;

          if (
            updateError &&
            /(display_order|stock_quantity)/i.test(updateError.message || '')
          ) {
            const {
              display_order: _omitOrder,
              stock_quantity: _omitStock,
              ...fallbackPayload
            } = basePayload;
            const retryPayload: Record<string, unknown> = { ...fallbackPayload };
            if (!/display_order/i.test(updateError.message || '')) {
              retryPayload.display_order = displayOrder;
            }
            if (!/stock_quantity/i.test(updateError.message || '')) {
              retryPayload.stock_quantity = stockQuantity;
            }
            const fallbackRes = await supabase
              .from('toys')
              .update(retryPayload)
              .eq('id', id)
              .select()
              .returns<Toy[]>();
            data = fallbackRes.data;
            updateError = fallbackRes.error;
          }

          if (updateError) throw updateError;
          const savedRow = data?.[0];
          if (!savedRow) {
            throw new Error('Brinquedo não encontrado após atualização.');
          }

          const updated = normalizeToyRow({
            ...savedRow,
            stock_quantity: savedRow.stock_quantity ?? stockQuantity,
            display_order: savedRow.display_order ?? displayOrder,
          });
          updateToysAndCache((prev) =>
            sortToysList(prev.map((t) => (t.id === id ? updated : t))),
          );
          return updated;
        }

        let updatedLocal: Toy | null = null;
        updateToysAndCache((prev) =>
          sortToysList(
            prev.map((t) => {
              if (t.id !== id) return t;
              updatedLocal = {
                ...t,
                name: values.name.trim(),
                description: values.description.trim() || null,
                category: values.category,
                subcategory: cleanSubcategory,
                included_items: cleanIncludedItems,
                price_weekday: values.price_weekday,
                price_weekend: values.price_weekend,
                default_duration_hours: durationHours,
                stock_quantity: stockQuantity,
                display_order: displayOrder,
                status: values.status,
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
        const message =
          err instanceof Error ? err.message : 'Erro ao atualizar brinquedo.';
        setError(message);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [toys, updateToysAndCache],
  );

  const updateToyStatus = useCallback(
    async (id: string, nextStatus: ToyStatus) => {
      setError(null);
      const supabase = getSupabaseClient();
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

      const supabase = getSupabaseClient();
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
      const supabase = getSupabaseClient();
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
