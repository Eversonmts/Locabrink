import { useCallback, useEffect, useState } from 'react';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadDeliveryProofPhotoToStorage,
  uploadDeliverySignatureToStorage,
} from '../lib/supabase';
import type {
  DeliveryCheckedItem,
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

function normalizeDeliveryRow(row: DeliveryRecord): DeliveryRecord {
  return {
    ...row,
    checked_items: normalizeCheckedItems(row.checked_items),
    notes: row.notes ?? null,
    operator_id: row.operator_id ?? null,
    operator_name: row.operator_name?.trim() || 'Operador',
    operator_signature_url: row.operator_signature_url,
    client_signature_url: row.client_signature_url ?? null,
    proof_photo_url: row.proof_photo_url ?? null,
  };
}

export interface SaveDeliveryChecklistInput {
  existingId?: string | null;
  rentalId: string;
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
        .returns<DeliveryRecord[]>();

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
          type: input.type,
          checked_items: input.checkedItems,
          notes: input.notes.trim() || null,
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
          const executeDeliveryWrite = async (
            body: Record<string, unknown>,
          ): Promise<{ data: DeliveryRecord[] | null; error: { message?: string; code?: string } | null }> => {
            if (input.existingId) {
              const res = await supabase
                .from('deliveries')
                .update(body)
                .eq('id', input.existingId)
                .select()
                .returns<DeliveryRecord[]>();
              return { data: res.data, error: res.error };
            }
            const res = await supabase
              .from('deliveries')
              .insert(body)
              .select()
              .returns<DeliveryRecord[]>();
            return { data: res.data, error: res.error };
          };

          const candidateBody: Record<string, unknown> = { ...payload };
          let writeRes = await executeDeliveryWrite(candidateBody);

          for (let attempt = 0; attempt < 6 && writeRes.error; attempt += 1) {
            const msg = writeRes.error.message || '';
            const code = writeRes.error.code || '';
            if (
              (code === '23503' ||
                /deliveries_operator_id_fkey|operator_id|foreign key/i.test(msg)) &&
              candidateBody.operator_id !== null
            ) {
              candidateBody.operator_id = null;
              writeRes = await executeDeliveryWrite(candidateBody);
              continue;
            }
            const colMatch =
              /Could not find the '([^']+)' column/i.exec(msg) ||
              /column "([^"]+)" of relation/i.exec(msg) ||
              /column deliveries\.([a-zA-Z0-9_]+) does not exist/i.exec(msg);
            if (colMatch?.[1] && colMatch[1] in candidateBody) {
              delete candidateBody[colMatch[1]];
              writeRes = await executeDeliveryWrite(candidateBody);
              continue;
            }
            break;
          }

          if (writeRes.error) throw writeRes.error;
          const saved = writeRes.data?.[0];
          if (!saved) {
            throw new Error('Não foi possível confirmar o salvamento do checklist.');
          }
          const normalized = normalizeDeliveryRow(saved);
          setDeliveries((prev) =>
            input.existingId && prev.some((d) => d.id === normalized.id)
              ? prev.map((d) => (d.id === normalized.id ? normalized : d))
              : [normalized, ...prev],
          );
          return normalized;
        }

        const localRecord = normalizeDeliveryRow({
          ...payload,
          id: input.existingId || generateLocalId(),
          created_at: nowIso,
        });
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
