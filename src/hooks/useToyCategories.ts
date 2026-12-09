import { useCallback, useEffect, useState } from 'react';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type { ToyCategoryRecord } from '../types/database';

export const DEFAULT_TOY_CATEGORY_RECORDS: ToyCategoryRecord[] = [
  {
    id: 'cat-default-inflaveis',
    name: 'Infláveis',
    subcategories: [
      'Tobogãs',
      'Castelinhos',
      'Futebol de Sabão',
      'Guerra de Cotonetes',
      'Piscina de Bolinhas Inflável',
    ],
    active: true,
    created_at: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'cat-default-camas',
    name: 'Camas Elásticas',
    subcategories: [
      'Pequena (até 2,44m)',
      'Média (3,05m)',
      'Grande (4,27m)',
    ],
    active: true,
    created_at: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'cat-default-piscinas',
    name: 'Piscinas de Bolinhas',
    subcategories: ['Tradicional Estruturada', 'Inflável'],
    active: true,
    created_at: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'cat-default-jogos',
    name: 'Jogos e Eletrônicos',
    subcategories: ['Mesa de Air Hockey', 'Pebolim / Totó', 'Fliperama'],
    active: true,
    created_at: '2026-11-01T00:00:00.000Z',
  },
];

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

function normalizeCategoryRow(row: ToyCategoryRecord): ToyCategoryRecord {
  return {
    ...row,
    name: String(row.name ?? '').trim(),
    subcategories: normalizeSubcategories(row.subcategories),
    active: row.active !== false,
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
    updates: { name?: string; subcategories?: string[]; active?: boolean },
  ) => Promise<ToyCategoryRecord>;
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
  const [categories, setCategories] = useState<ToyCategoryRecord[]>(
    DEFAULT_TOY_CATEGORY_RECORDS,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshCategories = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) return;

    setIsLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('toy_categories')
        .select('*')
        .eq('active', true)
        .order('created_at', { ascending: true })
        .returns<ToyCategoryRecord[]>();

      if (fetchError) throw fetchError;
      if (data && data.length > 0) {
        setCategories(data.map(normalizeCategoryRow));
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
        const supabase = getSupabaseClient();
        if (supabase) {
          const nowIso = new Date().toISOString();
          const { data, error: insertError } = await supabase
            .from('toy_categories')
            .insert({
              name: cleanName,
              subcategories: cleanSubs,
              active: true,
              updated_at: nowIso,
            })
            .select()
            .returns<ToyCategoryRecord[]>();

          if (insertError) throw insertError;
          const saved = data?.[0];
          if (!saved) {
            throw new Error('Falha ao salvar categoria no Supabase.');
          }
          const normalized = normalizeCategoryRow(saved);
          setCategories((prev) => [...prev, normalized]);
          return normalized;
        }

        const localRecord: ToyCategoryRecord = {
          id: generateLocalCategoryId(),
          name: cleanName,
          subcategories: cleanSubs,
          active: true,
          created_at: new Date().toISOString(),
        };
        setCategories((prev) => [...prev, localRecord]);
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
      updates: { name?: string; subcategories?: string[]; active?: boolean },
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

      setIsSaving(true);
      setError(null);
      try {
        const supabase = getSupabaseClient();
        if (supabase) {
          const { data, error: updateError } = await supabase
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

          if (updateError) throw updateError;
          const saved = data?.[0];
          if (!saved) {
            throw new Error('Categoria não encontrada após atualização.');
          }
          const normalized = normalizeCategoryRow(saved);
          setCategories((prev) =>
            nextActive
              ? prev.map((c) => (c.id === id ? normalized : c))
              : prev.filter((c) => c.id !== id),
          );
          return normalized;
        }

        const updatedLocal: ToyCategoryRecord = {
          ...existing,
          name: nextName,
          subcategories: nextSubs,
          active: nextActive,
          updated_at: new Date().toISOString(),
        };
        setCategories((prev) =>
          nextActive
            ? prev.map((c) => (c.id === id ? updatedLocal : c))
            : prev.filter((c) => c.id !== id),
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
    deleteCategory,
    addSubcategory,
    renameSubcategory,
    removeSubcategory,
    clearError,
  };
}
