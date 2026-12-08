import { useCallback, useEffect, useState } from 'react';
import { INITIAL_TOYS } from '../data/stage1Data';
import { slugifyToyName } from '../lib/formatters';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadToyPhotoToStorage,
} from '../lib/supabase';
import type { Toy, ToyFormValues, ToyStatus } from '../types/database';

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `toy-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeToyRow(row: Toy): Toy {
  return {
    ...row,
    price_weekday: Number(row.price_weekday),
    price_weekend: Number(row.price_weekend),
    default_duration_hours: Math.max(
      1,
      Math.round(Number(row.default_duration_hours) || 4),
    ),
    photos: row.photos ?? [],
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
  const [toys, setToys] = useState<Toy[]>(INITIAL_TOYS);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const client = getSupabaseClient();
  const isUsingSupabase = Boolean(client);

  const refreshToys = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) return;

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
              price_weekday: values.price_weekday,
              price_weekend: values.price_weekend,
              default_duration_hours: durationHours,
              status: values.status,
              photos: finalPhotos,
            })
            .select()
            .returns<Toy[]>()
            .single();

          if (insertError) throw insertError;

          const created = normalizeToyRow(data);
          setToys((prev) => [created, ...prev]);
          return created;
        }

        const localToy: Toy = {
          id: targetId,
          name: values.name.trim(),
          description: values.description.trim() || null,
          category: values.category,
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

        const supabase = getSupabaseClient();
        if (supabase) {
          const { data, error: updateError } = await supabase
            .from('toys')
            .update({
              name: values.name.trim(),
              slug: slugifyToyName(values.name),
              description: values.description.trim() || null,
              category: values.category,
              price_weekday: values.price_weekday,
              price_weekend: values.price_weekend,
              default_duration_hours: durationHours,
              status: values.status,
              photos: finalPhotos,
            })
            .eq('id', id)
            .select()
            .returns<Toy[]>()
            .single();

          if (updateError) throw updateError;

          const updated = normalizeToyRow(data);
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
