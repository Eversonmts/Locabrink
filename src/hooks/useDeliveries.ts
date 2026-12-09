import { useCallback, useEffect, useState } from 'react';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadDeliveryProofPhotoToStorage,
  uploadDeliverySignatureToStorage,
} from '../lib/supabase';
import type {
  DeliveryCheckedItem,
  DeliveryDatabaseRecord,
  DeliveryRecord,
  DeliveryType,
} from '../types/database';

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `deliv-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeCheckedItems(raw: unknown): DeliveryCheckedItem[] {
  if (!Array.isArray(raw)) return [];
  const items: DeliveryCheckedItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const label = typeof obj.label === 'string' ? obj.label.trim() : '';
    if (!label) continue;
    const qty = Number(obj.quantity);
    items.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `item-${items.length}`,
      label,
      checked: Boolean(obj.checked),
      source: obj.source === 'kit' ? 'kit' : 'template',
      quantity: Number.isFinite(qty) && qty > 0 ? Math.round(qty) : undefined,
      toyName: typeof obj.toyName === 'string' ? obj.toyName : undefined,
    });
  }
  return items;
}

function normalizeDeliveryRow(
  row: DeliveryRecord | DeliveryDatabaseRecord,
): DeliveryRecord {
  const raw = row as unknown as Record<string, unknown>;
  return {
    id: row.id,
    rental_id: typeof raw.rental_id === 'string' ? raw.rental_id : '',
    type: row.type,
    checked_items: normalizeCheckedItems(raw.checked_items ?? raw.checklist),
    notes:
      (typeof raw.notes === 'string' ? raw.notes : undefined) ??
      (typeof raw.driver_notes === 'string' ? raw.driver_notes : null),
    operator_id: row.operator_id ?? null,
    operator_name: row.operator_name?.trim() || 'Operador',
    operator_signature_url:
      typeof raw.operator_signature_url === 'string'
        ? raw.operator_signature_url
        : '',
    signed_at: typeof raw.signed_at === 'string' ? raw.signed_at : '',
    client_signature_url: row.client_signature_url ?? null,
    proof_photo_url: row.proof_photo_url ?? null,
    created_at:
      typeof raw.created_at === 'string'
        ? raw.created_at
        : new Date().toISOString(),
    updated_at:
      typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

export interface SaveDeliveryChecklistInput {
  existingId?: string | null;
  rentalId: string;
  scheduledDate: string;
  type: DeliveryType;
  checkedItems: DeliveryCheckedItem[];
  notes: string;
  operatorId?: string | null;
  operatorName: string;
  operatorSignatureDataUrl: string;
  clientSignatureDataUrl?: string | null;
  proofPhotoFile?: File | null;
  existingProofPhotoUrl?: string | null;
}

export function useDeliveries() {
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshDeliveries = useCallback(async () => {
    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('deliveries')
        .select('*')
        .order('signed_at', { ascending: false })
         .returns<DeliveryDatabaseRecord[]>();

      if (fetchError) throw fetchError;
      if (Array.isArray(data)) {
        setDeliveries(data.map(normalizeDeliveryRow));
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os checklists de entregas.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshDeliveries();
  }, [refreshDeliveries]);

  const saveDeliveryChecklist = useCallback(
    async (input: SaveDeliveryChecklistInput): Promise<DeliveryRecord> => {
      if (!input.operatorName.trim()) {
        throw new Error('Informe o nome do responsável pelo checklist.');
      }
      if (!input.operatorSignatureDataUrl.trim()) {
        throw new Error('A assinatura digital do responsável é obrigatória.');
      }

      setIsSaving(true);
      setError(null);
      try {
        const operatorSigUrl = input.operatorSignatureDataUrl.startsWith('data:')
          ? await uploadDeliverySignatureToStorage(
              input.operatorSignatureDataUrl,
              input.rentalId,
              `${input.type}_operator`,
            )
          : input.operatorSignatureDataUrl;

        let clientSigUrl: string | null = null;
        if (input.clientSignatureDataUrl?.trim()) {
          clientSigUrl = input.clientSignatureDataUrl.startsWith('data:')
            ? await uploadDeliverySignatureToStorage(
                input.clientSignatureDataUrl,
                input.rentalId,
                `${input.type}_client`,
              )
            : input.clientSignatureDataUrl;
        }

        let proofPhotoUrl: string | null = input.existingProofPhotoUrl ?? null;
        if (input.proofPhotoFile) {
          proofPhotoUrl = await uploadDeliveryProofPhotoToStorage(
            input.proofPhotoFile,
            input.rentalId,
            input.type,
          );
        }

        const nowIso = new Date().toISOString();
        const payload = {
          rental_id: input.rentalId,
          scheduled_date: input.scheduledDate,
          type: input.type,
          checklist: input.checkedItems,
          driver_notes: input.notes.trim() || null,
          operator_id: input.operatorId || null,
          operator_name: input.operatorName.trim(),
          operator_signature_url: operatorSigUrl,
          signed_at: nowIso,
          client_signature_url: clientSigUrl,
          proof_photo_url: proofPhotoUrl,
          updated_at: nowIso,
        };

        const supabase = getSupabaseClient();
        if (supabase) {
          if (input.existingId) {
            const { data, error: updateError } = await supabase
              .from('deliveries')
              .update(payload)
              .eq('id', input.existingId)
              .select()
               .returns<DeliveryDatabaseRecord[]>();
            if (updateError) throw updateError;
            const updated = data?.[0];
            if (!updated) {
              throw new Error(
                'O checklist informado não foi encontrado ou não pode ser atualizado. Atualize a lista e tente novamente.',
              );
            }
            const normalized = normalizeDeliveryRow(updated);
            setDeliveries((prev) =>
              prev.some((d) => d.id === normalized.id)
                ? prev.map((d) => (d.id === normalized.id ? normalized : d))
                : [normalized, ...prev],
            );
            return normalized;
          }

          const {
            data: { user },
            error: authError,
          } = await supabase.auth.getUser();
          if (authError) throw authError;
          if (!user) {
            throw new Error('Sessão não autenticada. Entre novamente para salvar o checklist.');
          }

          const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('tenant_id')
            .eq('id', user.id)
            .single();
          if (profileError) throw profileError;
          if (!profile?.tenant_id) {
            throw new Error('Não foi possível identificar a unidade responsável pelo checklist.');
          }

          const { data, error: insertError } = await supabase
            .from('deliveries')
            .insert({ ...payload, tenant_id: profile.tenant_id })
            .select()
            .returns<DeliveryDatabaseRecord[]>();

          if (insertError) throw insertError;
          const saved = data?.[0];
          if (!saved) {
            throw new Error('Não foi possível confirmar o salvamento do checklist.');
          }
          const normalized = normalizeDeliveryRow(saved);
          setDeliveries((prev) => [normalized, ...prev]);
          return normalized;
        }

        const localRecord = normalizeDeliveryRow({
          id: input.existingId || generateLocalId(),
          rental_id: input.rentalId,
          type: input.type,
          checked_items: input.checkedItems,
          notes: input.notes.trim() || null,
          operator_id: input.operatorId || null,
          operator_name: input.operatorName.trim(),
          operator_signature_url: operatorSigUrl,
          signed_at: nowIso,
          client_signature_url: clientSigUrl,
          proof_photo_url: proofPhotoUrl,
          created_at: nowIso,
        } as DeliveryRecord);
        setDeliveries((prev) =>
          input.existingId
            ? prev.map((d) => (d.id === localRecord.id ? localRecord : d))
            : [localRecord, ...prev],
        );
        return localRecord;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erro ao salvar checklist de entrega.';
        setError(msg);
        throw err;
      } finally {
        setIsSaving(false);
      }
    },
    [],
  );

  return {
    deliveries,
    isLoading,
    isSaving,
    error,
    refreshDeliveries,
    saveDeliveryChecklist,
    clearError: () => setError(null),
  };
}
