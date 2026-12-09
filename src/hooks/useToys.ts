import { useCallback, useEffect, useState } from 'react';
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

function normalizeToyRow(row: Toy & { images?: unknown }): Toy {
  const rawPhotos = Array.isArray(row.photos)
    ? row.photos
    : Array.isArray(row.images)
      ? row.images
      : [];
  const cleanPhotos = rawPhotos
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());

  return {
    ...row,
    subcategory:
      typeof row.subcategory === 'string' && row.subcategory.trim()
        ? row.subcategory.trim()
        : null,
    included_items: normalizeToyIncludedItems(row.included_items),
    price_weekday: Number(row.price_weekday),
    price_weekend: Number(row.price_weekend),
    default_duration_hours: Math.max(
      1,
      Math.round(Number(row.default_duration_hours) || 4),
    ),
    photos: cleanPhotos,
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
  deleteToy: (id: string) => Promise<void>;
  clearError: () => void;
}

export function useToys(): UseToysReturn {
  const [toys, setToys] = useState<Toy[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const client = getSupabaseClient();
  const isUsingSupabase = Boolean(client);

  const refreshToys = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('toys')
        .select('*')
        .order('created_at', { ascending: false })
        .returns<Toy[]>();

      if (fetchError) throw fetchError;
      if (data) {
        setToys(data.map(normalizeToyRow));
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o inventário do Supabase.',
      );
    } finally {
      setIsLoading(false);
    }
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

        const cleanSubcategory =
          typeof values.subcategory === 'string' && values.subcategory.trim()
            ? values.subcategory.trim()
            : null;
        const cleanIncludedItems = normalizeToyIncludedItems(
          values.included_items,
        );

        const supabase = getSupabaseClient();
        if (supabase) {
          const { data, error: insertError } = await supabase
            .from('toys')
            .insert({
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
              status: values.status,
              photos: finalPhotos,
            })
            .select()
            .returns<Toy[]>();

          if (insertError) throw insertError;
          const savedRow = data?.[0];
          if (!savedRow) {
            throw new Error('Não foi possível confirmar o cadastro do brinquedo.');
          }

          const created = normalizeToyRow(savedRow);
          setToys((prev) => [created, ...prev]);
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
          status: values.status,
          photos: finalPhotos,
          created_at: new Date().toISOString(),
        };
        setToys((prev) => [localToy, ...prev]);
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
    [],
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

        const cleanSubcategory =
          typeof values.subcategory === 'string' && values.subcategory.trim()
            ? values.subcategory.trim()
            : null;
        const cleanIncludedItems = normalizeToyIncludedItems(
          values.included_items,
        );

        const supabase = getSupabaseClient();
        if (supabase) {
          const { data, error: updateError } = await supabase
            .from('toys')
            .update({
              name: values.name.trim(),
              slug: slugifyToyName(values.name),
              description: values.description.trim() || null,
              category: values.category,
              subcategory: cleanSubcategory,
              included_items: cleanIncludedItems,
              price_weekday: values.price_weekday,
              price_weekend: values.price_weekend,
              default_duration_hours: durationHours,
              status: values.status,
              photos: finalPhotos,
            })
            .eq('id', id)
            .select()
            .returns<Toy[]>();

          if (updateError) throw updateError;
          const savedRow = data?.[0];
          if (!savedRow) {
            throw new Error('Brinquedo não encontrado após atualização.');
          }

          const updated = normalizeToyRow(savedRow);
          setToys((prev) => prev.map((t) => (t.id === id ? updated : t)));
          return updated;
        }

        let updatedLocal: Toy | null = null;
        setToys((prev) =>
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
              status: values.status,
              photos: finalPhotos,
            };
            return updatedLocal;
          }),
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
    [],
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

      setToys((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t)),
      );
    },
    [],
  );

  const deleteToy = useCallback(async (id: string) => {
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
    setToys((prev) => prev.filter((t) => t.id !== id));
  }, []);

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
    deleteToy,
    clearError,
  };
}
