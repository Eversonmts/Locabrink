import { useCallback, useEffect, useState } from 'react';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type { ToyCategoryRecord } from '../types/database';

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

export function useToyCategories(): UseToyCategoriesReturn {
  const [categories, setCategories] = useState<ToyCategoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshCategories = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const firstRes = await supabase
        .from('toy_categories')
        .select('*')
        .eq('active', true)
        .order('display_order', { ascending: true })
        .order('created_at', { ascending: true })
        .returns<ToyCategoryRecord[]>();

      let data = firstRes.data;
      let fetchError = firstRes.error;

      if (fetchError && /display_order/i.test(fetchError.message || '')) {
        const fallbackRes = await supabase
          .from('toy_categories')
          .select('*')
          .eq('active', true)
          .order('created_at', { ascending: true })
          .returns<ToyCategoryRecord[]>();
        data = fallbackRes.data;
        fetchError = fallbackRes.error;
      }

      if (fetchError) throw fetchError;
      if (data && data.length > 0) {
        setCategories(sortCategories(data.map(normalizeCategoryRow)));
      } else if (data && data.length === 0) {
        setCategories([]);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar categorias de brinquedos.',
      );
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
        const supabase = getSupabaseClient();
        if (supabase) {
          const nowIso = new Date().toISOString();
          const firstRes = await supabase
            .from('toy_categories')
            .insert({
              name: cleanName,
              subcategories: cleanSubs,
              active: true,
              display_order: nextOrder,
              updated_at: nowIso,
            })
            .select()
            .returns<ToyCategoryRecord[]>();

          let data = firstRes.data;
          let insertError = firstRes.error;

          if (insertError && /display_order/i.test(insertError.message || '')) {
            const fallbackRes = await supabase
              .from('toy_categories')
              .insert({
                name: cleanName,
                subcategories: cleanSubs,
                active: true,
                updated_at: nowIso,
              })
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
          setCategories((prev) => sortCategories([...prev, normalized]));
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
        setCategories((prev) => sortCategories([...prev, localRecord]));
        return localRecord;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Erro ao criar categoria.';
        setError(message);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [categories],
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
          setCategories((prev) =>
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
        setCategories((prev) =>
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
    [categories],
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
      setCategories(indexed);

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
    [categories],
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

  const deleteCategory = useCallback(async (id: string): Promise<void> => {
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
      setCategories((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Erro ao excluir categoria.';
      setError(message);
      throw err;
    } finally {
      setIsSaving(false);
    }
  }, []);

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
