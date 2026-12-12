import { useCallback, useEffect, useRef, useState } from 'react';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type { ToyCategoryRecord } from '../types/database';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000000';

async function resolveCategoryTenantId(
  supabase: NonNullable<Awaited<ReturnType<typeof ensureSupabaseClient>>>,
  categories: ToyCategoryRecord[],
): Promise<string> {
  const fromExisting = categories
    .map((c) => (c as ToyCategoryRecord & { tenant_id?: string | null }).tenant_id)
    .find((v) => typeof v === 'string' && v.trim())
    ?.trim();
  if (fromExisting) return fromExisting;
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

function generateLocalCategoryId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `cat-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeSubcategories(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const clean = entry.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function sortCategories(list: ToyCategoryRecord[]): ToyCategoryRecord[] {
  return [...list].sort((a, b) => {
    const orderDiff = Number(a.display_order ?? 0) - Number(b.display_order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    const createdA = String(a.created_at ?? '');
    const createdB = String(b.created_at ?? '');
    const createdDiff = createdA.localeCompare(createdB);
    if (createdDiff !== 0) return createdDiff;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

function normalizeCategoryRow(row: ToyCategoryRecord): ToyCategoryRecord {
  const rawOrder = Number(row.display_order ?? 0);
  return {
    ...row,
    name: String(row.name ?? '').trim(),
    subcategories: normalizeSubcategories(row.subcategories),
    active: row.active !== false,
    display_order: Number.isFinite(rawOrder) ? Math.max(0, Math.round(rawOrder)) : 0,
  };
}

export interface UseToyCategoriesReturn {
  categories: ToyCategoryRecord[];
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  refreshCategories: () => Promise<void>;
  createCategory: (
    name: string,
    subcategories?: string[],
  ) => Promise<ToyCategoryRecord>;
  updateCategory: (
    id: string,
    updates: {
      name?: string;
      subcategories?: string[];
      active?: boolean;
      display_order?: number;
    },
  ) => Promise<ToyCategoryRecord>;
  moveCategoryOrder: (id: string, direction: 'up' | 'down') => Promise<void>;
  setCategoryDisplayOrder: (id: string, displayOrder: number) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  addSubcategory: (
    categoryId: string,
    subcategoryName: string,
  ) => Promise<ToyCategoryRecord>;
  renameSubcategory: (
    categoryId: string,
    oldName: string,
    newName: string,
  ) => Promise<ToyCategoryRecord>;
  removeSubcategory: (
    categoryId: string,
    subcategoryName: string,
  ) => Promise<ToyCategoryRecord>;
  clearError: () => void;
}

const CATEGORIES_CACHE_KEY = 'locabrink_toy_categories_cache';

function readCategoriesCache(): ToyCategoryRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CATEGORIES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortCategories(
      parsed
        .filter(
          (item): item is ToyCategoryRecord =>
            Boolean(item && typeof item === 'object' && item.id && item.name),
        )
        .map(normalizeCategoryRow)
        .filter((cat) => cat.active),
    );
  } catch {
    return [];
  }
}

function writeCategoriesCache(list: ToyCategoryRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CATEGORIES_CACHE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function useToyCategories(): UseToyCategoriesReturn {
  const [categories, setCategories] = useState<ToyCategoryRecord[]>(() =>
    readCategoriesCache(),
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => readCategoriesCache().length === 0,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const categoriesCountRef = useRef<number>(categories.length);
  categoriesCountRef.current = categories.length;

  const updateCategoriesAndCache = useCallback(
    (updater: (prev: ToyCategoryRecord[]) => ToyCategoryRecord[]) => {
      setCategories((prev) => {
        const next = updater(prev);
        writeCategoriesCache(next);
        return next;
      });
    },
    [],
  );

  const refreshCategories = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    if (categoriesCountRef.current === 0) {
      setIsLoading(true);
    }
    setError(null);
    try {
      const queryPromise = supabase
        .from('toy_categories')
        .select('*')
        .returns<ToyCategoryRecord[]>();

      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error('Tempo limite ao carregar categorias.')),
          10000,
        );
      });

      const { data, error: fetchError } = await Promise.race([
        queryPromise,
        timeoutPromise,
      ]);

      if (fetchError) throw fetchError;
      if (Array.isArray(data)) {
        const normalized = sortCategories(
          data.map(normalizeCategoryRow).filter((cat) => cat.active),
        );
        setCategories(normalized);
        writeCategoriesCache(normalized);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar categorias de brinquedos.';
      console.warn(
        '[LocaBrink] Falha ao carregar toy_categories; agrupamento usará fallback por toy.category:',
        msg,
      );
      const cached = readCategoriesCache();
      if (cached.length > 0) {
        setCategories(cached);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCategories();
  }, [refreshCategories]);

  const createCategory = useCallback(
    async (
      name: string,
      subcategories: string[] = [],
    ): Promise<ToyCategoryRecord> => {
      const cleanName = name.trim();
      if (cleanName.length < 2) {
        throw new Error('Informe um nome de categoria com pelo menos 2 caracteres.');
      }

      const duplicate = categories.find(
        (c) => c.name.toLowerCase() === cleanName.toLowerCase(),
      );
      if (duplicate) {
        throw new Error(`A categoria "${duplicate.name}" já existe.`);
      }

      setIsSaving(true);
      setError(null);
      try {
        const cleanSubs = normalizeSubcategories(subcategories);
        const nextOrder =
          categories.reduce(
            (max, c, idx) => Math.max(max, Number(c.display_order ?? idx)),
            -1,
          ) + 1;
        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
        if (supabase) {
          const nowIso = new Date().toISOString();
          const tenantId = await resolveCategoryTenantId(supabase, categories);
          const payload: Record<string, unknown> = {
            name: cleanName,
            subcategories: cleanSubs,
            active: true,
            display_order: nextOrder,
            tenant_id: tenantId,
            updated_at: nowIso,
          };

          const firstRes = await supabase
            .from('toy_categories')
            .insert(payload)
            .select()
            .returns<ToyCategoryRecord[]>();

          let data = firstRes.data;
          let insertError = firstRes.error;

          if (
            insertError &&
            /(display_order|tenant_id)/i.test(insertError.message || '')
          ) {
            const fallbackPayload = { ...payload };
            if (/display_order/i.test(insertError.message || '')) {
              delete fallbackPayload.display_order;
            }
            if (/tenant_id/i.test(insertError.message || '')) {
              delete fallbackPayload.tenant_id;
            }
            const fallbackRes = await supabase
              .from('toy_categories')
              .insert(fallbackPayload)
              .select()
              .returns<ToyCategoryRecord[]>();
            data = fallbackRes.data;
            insertError = fallbackRes.error;
          }

          if (insertError) throw insertError;
          const saved = data?.[0];
          if (!saved) {
            throw new Error('Falha ao salvar categoria no Supabase.');
          }
          const normalized = normalizeCategoryRow({
            ...saved,
            display_order: saved.display_order ?? nextOrder,
          });
          updateCategoriesAndCache((prev) =>
            sortCategories([...prev, normalized]),
          );
          return normalized;
        }

        const localRecord: ToyCategoryRecord = {
          id: generateLocalCategoryId(),
          name: cleanName,
          subcategories: cleanSubs,
          active: true,
          display_order: nextOrder,
          created_at: new Date().toISOString(),
        };
        updateCategoriesAndCache((prev) =>
          sortCategories([...prev, localRecord]),
        );
        return localRecord;
      } catch (err) {
        const message =
          err instanceof Error && err.message.trim()
            ? err.message
            : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
              ? String((err as { message: string }).message)
              : 'Erro ao criar categoria.';
        setError(message);
        throw new Error(message);
      } finally {
        setIsSaving(false);
      }
    },
    [categories, updateCategoriesAndCache],
  );

  const updateCategory = useCallback(
    async (
      id: string,
      updates: {
        name?: string;
        subcategories?: string[];
        active?: boolean;
        display_order?: number;
      },
    ): Promise<ToyCategoryRecord> => {
      const existing = categories.find((c) => c.id === id);
      if (!existing) {
        throw new Error('Categoria não encontrada.');
      }

      const nextName =
        updates.name !== undefined ? updates.name.trim() : existing.name;
      if (nextName.length < 2) {
        throw new Error('Informe um nome de categoria válido.');
      }

      const duplicate = categories.find(
        (c) => c.id !== id && c.name.toLowerCase() === nextName.toLowerCase(),
      );
      if (duplicate) {
        throw new Error(`Já existe outra categoria chamada "${duplicate.name}".`);
      }

      const nextSubs =
        updates.subcategories !== undefined
          ? normalizeSubcategories(updates.subcategories)
          : existing.subcategories;
      const nextActive =
        updates.active !== undefined ? updates.active : existing.active;
      const nextDisplayOrder =
        updates.display_order !== undefined &&
        Number.isFinite(Number(updates.display_order))
          ? Math.max(0, Math.round(Number(updates.display_order)))
          : Number(existing.display_order ?? 0);

      setIsSaving(true);
      setError(null);
      try {
        const supabase = getSupabaseClient();
        if (supabase) {
          const firstRes = await supabase
            .from('toy_categories')
            .update({
              name: nextName,
              subcategories: nextSubs,
              active: nextActive,
              display_order: nextDisplayOrder,
              updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .select()
            .returns<ToyCategoryRecord[]>();

          let data = firstRes.data;
          let updateError = firstRes.error;

          if (updateError && /display_order/i.test(updateError.message || '')) {
            const fallbackRes = await supabase
              .from('toy_categories')
              .update({
                name: nextName,
                subcategories: nextSubs,
                active: nextActive,
                updated_at: new Date().toISOString(),
              })
              .eq('id', id)
              .select()
              .returns<ToyCategoryRecord[]>();
            data = fallbackRes.data;
            updateError = fallbackRes.error;
          }

          if (updateError) throw updateError;
          const saved = data?.[0];
          if (!saved) {
            throw new Error('Categoria não encontrada após atualização.');
          }
          const normalized = normalizeCategoryRow({
            ...saved,
            display_order: saved.display_order ?? nextDisplayOrder,
          });
          updateCategoriesAndCache((prev) =>
            nextActive
              ? sortCategories(prev.map((c) => (c.id === id ? normalized : c)))
              : sortCategories(prev.filter((c) => c.id !== id)),
          );
          return normalized;
        }

        const updatedLocal: ToyCategoryRecord = {
          ...existing,
          name: nextName,
          subcategories: nextSubs,
          active: nextActive,
          display_order: nextDisplayOrder,
          updated_at: new Date().toISOString(),
        };
        updateCategoriesAndCache((prev) =>
          nextActive
            ? sortCategories(prev.map((c) => (c.id === id ? updatedLocal : c)))
            : sortCategories(prev.filter((c) => c.id !== id)),
        );
        return updatedLocal;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Erro ao atualizar categoria.';
        setError(message);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [categories, updateCategoriesAndCache],
  );

  const moveCategoryOrder = useCallback(
    async (id: string, direction: 'up' | 'down'): Promise<void> => {
      const sorted = sortCategories(categories);
      const currentIdx = sorted.findIndex((c) => c.id === id);
      if (currentIdx === -1) return;
      const targetIdx = direction === 'up' ? currentIdx - 1 : currentIdx + 1;
      if (targetIdx < 0 || targetIdx >= sorted.length) return;

      const reordered = [...sorted];
      const [moved] = reordered.splice(currentIdx, 1);
      reordered.splice(targetIdx, 0, moved);

      const indexed = reordered.map((cat, idx) => ({
        ...cat,
        display_order: idx,
      }));
      updateCategoriesAndCache(() => indexed);

      const supabase = getSupabaseClient();
      if (!supabase) return;

      setIsSaving(true);
      setError(null);
      try {
        const nowIso = new Date().toISOString();
        const results = await Promise.all(
          indexed.map((cat) =>
            supabase
              .from('toy_categories')
              .update({ display_order: cat.display_order, updated_at: nowIso })
              .eq('id', cat.id),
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
            : 'Não foi possível salvar a nova ordem das categorias.',
        );
      } finally {
        setIsSaving(false);
      }
    },
    [categories, updateCategoriesAndCache],
  );

  const setCategoryDisplayOrder = useCallback(
    async (id: string, displayOrder: number): Promise<void> => {
      const safeOrder = Number.isFinite(displayOrder)
        ? Math.max(0, Math.round(displayOrder))
        : 0;
      await updateCategory(id, { display_order: safeOrder });
    },
    [updateCategory],
  );

  const deleteCategory = useCallback(
    async (id: string): Promise<void> => {
      setIsSaving(true);
      setError(null);
      try {
        const supabase = getSupabaseClient();
        if (supabase) {
          const { error: delError } = await supabase
            .from('toy_categories')
            .delete()
            .eq('id', id);
          if (delError) throw delError;
        }
        updateCategoriesAndCache((prev) => prev.filter((c) => c.id !== id));
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Erro ao excluir categoria.';
        setError(message);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [updateCategoriesAndCache],
  );

  const addSubcategory = useCallback(
    async (
      categoryId: string,
      subcategoryName: string,
    ): Promise<ToyCategoryRecord> => {
      const cleanSub = subcategoryName.trim();
      if (cleanSub.length < 2) {
        throw new Error('Informe um nome de subcategoria com pelo menos 2 caracteres.');
      }
      const cat = categories.find((c) => c.id === categoryId);
      if (!cat) {
        throw new Error('Categoria selecionada não encontrada no cadastro.');
      }
      if (
        cat.subcategories.some(
          (sub) => sub.toLowerCase() === cleanSub.toLowerCase(),
        )
      ) {
        throw new Error(`A subcategoria "${cleanSub}" já existe nesta categoria.`);
      }
      return updateCategory(categoryId, {
        subcategories: [...cat.subcategories, cleanSub],
      });
    },
    [categories, updateCategory],
  );

  const renameSubcategory = useCallback(
    async (
      categoryId: string,
      oldName: string,
      newName: string,
    ): Promise<ToyCategoryRecord> => {
      const cleanNew = newName.trim();
      if (cleanNew.length < 2) {
        throw new Error('Informe um nome de subcategoria válido.');
      }
      const cat = categories.find((c) => c.id === categoryId);
      if (!cat) {
        throw new Error('Categoria selecionada não encontrada.');
      }
      const nextSubs = cat.subcategories.map((sub) =>
        sub === oldName ? cleanNew : sub,
      );
      return updateCategory(categoryId, { subcategories: nextSubs });
    },
    [categories, updateCategory],
  );

  const removeSubcategory = useCallback(
    async (
      categoryId: string,
      subcategoryName: string,
    ): Promise<ToyCategoryRecord> => {
      const cat = categories.find((c) => c.id === categoryId);
      if (!cat) {
        throw new Error('Categoria selecionada não encontrada.');
      }
      const nextSubs = cat.subcategories.filter((s) => s !== subcategoryName);
      return updateCategory(categoryId, { subcategories: nextSubs });
    },
    [categories, updateCategory],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    categories,
    isLoading,
    isSaving,
    error,
    refreshCategories,
    createCategory,
    updateCategory,
    moveCategoryOrder,
    setCategoryDisplayOrder,
    deleteCategory,
    addSubcategory,
    renameSubcategory,
    removeSubcategory,
    clearError,
  };
}
