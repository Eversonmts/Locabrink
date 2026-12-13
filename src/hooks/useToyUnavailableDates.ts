import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getTodayLocalDateStr } from '../lib/rentalScheduling';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type { ToyUnavailableDate } from '../types/database';

export const TOY_UNAVAILABLE_DATES_CACHE_KEY =
  'locabrink_toy_unavailable_dates_cache';
const FETCH_TIMEOUT_MS = 10000;

export interface DesiredToyUnavailableBlock {
  blocked_date: string;
  blocked_quantity: number;
  reason?: string | null;
  partner_private_note?: string | null;
}

const SELECT_COLUMNS =
  'id, toy_id, blocked_date, blocked_quantity, reason, partner_private_note, created_at';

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
  return `block-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeYmd(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 10);
}

function normalizeRow(raw: unknown): ToyUnavailableDate | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const toyId = typeof row.toy_id === 'string' ? row.toy_id.trim() : '';
  const blockedDate = normalizeYmd(row.blocked_date);
  if (!toyId || !/^\d{4}-\d{2}-\d{2}$/.test(blockedDate)) return null;

  const qtyRaw = Number(row.blocked_quantity ?? 1);
  const blockedQuantity =
    Number.isFinite(qtyRaw) && qtyRaw >= 1 ? Math.round(qtyRaw) : 1;

  return {
    id:
      typeof row.id === 'string' && row.id.trim()
        ? row.id
        : generateLocalId(),
    toy_id: toyId,
    blocked_date: blockedDate,
    blocked_quantity: blockedQuantity,
    reason:
      typeof row.reason === 'string' && row.reason.trim()
        ? row.reason.trim()
        : 'Locação Externa / Indisponível',
    partner_private_note:
      typeof row.partner_private_note === 'string' &&
      row.partner_private_note.trim()
        ? row.partner_private_note.trim()
        : null,
    created_at:
      typeof row.created_at === 'string'
        ? row.created_at
        : new Date().toISOString(),
  };
}

function readCache(): ToyUnavailableDate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TOY_UNAVAILABLE_DATES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeRow)
      .filter((item): item is ToyUnavailableDate => item !== null);
  } catch {
    return [];
  }
}

function writeCache(rows: ToyUnavailableDate[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      TOY_UNAVAILABLE_DATES_CACHE_KEY,
      JSON.stringify(rows),
    );
  } catch {
    // ignore storage quota errors
  }
}

function sortBlocks(rows: ToyUnavailableDate[]): ToyUnavailableDate[] {
  return [...rows].sort((a, b) => {
    const dateDiff = a.blocked_date.localeCompare(b.blocked_date);
    if (dateDiff !== 0) return dateDiff;
    return a.toy_id.localeCompare(b.toy_id);
  });
}

export async function fetchToyUnavailableDatesFromSupabase(
  toyIds?: string[],
): Promise<ToyUnavailableDate[] | null> {
  const client = getSupabaseClient() ?? (await ensureSupabaseClient());
  if (!client) return null;

  let query = client
    .from('toy_unavailable_dates')
    .select(SELECT_COLUMNS)
    .order('blocked_date', { ascending: true });

  if (toyIds && toyIds.length > 0) {
    query = query.in('toy_id', toyIds);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) {
    return null;
  }

  return data
    .map(normalizeRow)
    .filter((item): item is ToyUnavailableDate => item !== null);
}

export function useToyUnavailableDates() {
  const [unavailableDates, setUnavailableDates] = useState<ToyUnavailableDate[]>(
    () => readCache(),
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);

  const commitState = useCallback((next: ToyUnavailableDate[]) => {
    const sorted = sortBlocks(next);
    setUnavailableDates(sorted);
    writeCache(sorted);
    return sorted;
  }, []);

  const refreshUnavailableDates = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const client = await ensureSupabaseClient();
      if (!client) {
        setIsLoading(false);
        return;
      }

      const fetchPromise = client
        .from('toy_unavailable_dates')
        .select(SELECT_COLUMNS)
        .order('blocked_date', { ascending: true });

      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(
          () =>
            reject(
              new Error(
                'Tempo limite ao carregar datas bloqueadas no Supabase.',
              ),
            ),
          FETCH_TIMEOUT_MS,
        );
      });

      const { data, error: fetchErr } = await Promise.race([
        fetchPromise,
        timeoutPromise,
      ]);

      if (fetchErr) {
        throw fetchErr;
      }

      const normalized = Array.isArray(data)
        ? data
            .map(normalizeRow)
            .filter((item): item is ToyUnavailableDate => item !== null)
        : [];
      commitState(normalized);
    } catch (err) {
      const msg = extractErrorMessage(
        err,
        'Não foi possível carregar os bloqueios de disponibilidade.',
      );
      setError(msg);
      console.warn('[LocaBrink] useToyUnavailableDates:', msg);
    } finally {
      hasLoadedRef.current = true;
      setIsLoading(false);
    }
  }, [commitState]);

  useEffect(() => {
    void refreshUnavailableDates();
  }, [refreshUnavailableDates]);

  const syncToyUnavailableDates = useCallback(
    async (
      toyId: string,
      desiredBlocks: DesiredToyUnavailableBlock[],
    ): Promise<ToyUnavailableDate[]> => {
      setIsSaving(true);
      setError(null);

      const dedupedMap = new Map<string, DesiredToyUnavailableBlock>();
      for (const item of desiredBlocks) {
        const ymd = normalizeYmd(item.blocked_date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
        const qty = Math.max(1, Math.round(Number(item.blocked_quantity) || 1));
        const reason =
          item.reason?.trim() || 'Locação Externa / Indisponível';
        dedupedMap.set(ymd, {
          blocked_date: ymd,
          blocked_quantity: qty,
          reason: reason.slice(0, 150),
        });
      }

      const existingForToy = unavailableDates.filter(
        (row) => row.toy_id === toyId,
      );
      const existingByDate = new Map(
        existingForToy.map((row) => [row.blocked_date, row]),
      );

      const toDeleteIds = existingForToy
        .filter((row) => !dedupedMap.has(row.blocked_date))
        .map((row) => row.id);

      const desiredList = Array.from(dedupedMap.values());

      try {
        const client = await ensureSupabaseClient();
        if (!client) {
          const nextLocalRows: ToyUnavailableDate[] = desiredList.map((item) => {
            const existing = existingByDate.get(item.blocked_date);
            return {
              id: existing?.id ?? generateLocalId(),
              toy_id: toyId,
              blocked_date: item.blocked_date,
              blocked_quantity: item.blocked_quantity,
              reason: item.reason ?? 'Locação Externa / Indisponível',
              created_at: existing?.created_at ?? new Date().toISOString(),
            };
          });
          const merged = [
            ...unavailableDates.filter((r) => r.toy_id !== toyId),
            ...nextLocalRows,
          ];
          commitState(merged);
          return nextLocalRows;
        }

        if (toDeleteIds.length > 0) {
          const { error: deleteErr } = await client
            .from('toy_unavailable_dates')
            .delete()
            .in('id', toDeleteIds);
          if (deleteErr) throw deleteErr;
        }

        let savedRows: ToyUnavailableDate[] = [];

        const desiredWithNotes = desiredList.map((item) => {
          const existing = existingByDate.get(item.blocked_date);
          return {
            ...item,
            partner_private_note:
              item.partner_private_note !== undefined
                ? item.partner_private_note
                : (existing?.partner_private_note ?? null),
          };
        });

        if (desiredWithNotes.length > 0) {
          const upsertPayload = desiredWithNotes.map((item) => ({
            toy_id: toyId,
            blocked_date: item.blocked_date,
            blocked_quantity: item.blocked_quantity,
            reason: item.reason ?? 'Locação Externa / Indisponível',
            partner_private_note: item.partner_private_note ?? null,
          }));

          const { data: upsertedData, error: upsertErr } = await client
            .from('toy_unavailable_dates')
            .upsert(upsertPayload, { onConflict: 'toy_id,blocked_date' })
            .select(SELECT_COLUMNS);

          if (upsertErr) {
            // Fallback seguro caso o banco não possua índice UNIQUE(toy_id, blocked_date)
            const msg = extractErrorMessage(upsertErr, '');
            const code =
              typeof upsertErr === 'object' &&
              upsertErr !== null &&
              'code' in upsertErr
                ? String((upsertErr as { code?: unknown }).code ?? '')
                : '';
            if (code === '42P10' || msg.includes('ON CONFLICT')) {
              const toUpdate: Array<{
                id: string;
                blocked_quantity: number;
                reason: string;
                partner_private_note: string | null;
              }> = [];
              const toInsert: Array<{
                toy_id: string;
                blocked_date: string;
                blocked_quantity: number;
                reason: string;
                partner_private_note: string | null;
              }> = [];

              for (const item of desiredWithNotes) {
                const existing = existingByDate.get(item.blocked_date);
                const reasonText =
                  item.reason ?? 'Locação Externa / Indisponível';
                if (existing) {
                  toUpdate.push({
                    id: existing.id,
                    blocked_quantity: item.blocked_quantity,
                    reason: reasonText,
                    partner_private_note: item.partner_private_note ?? null,
                  });
                } else {
                  toInsert.push({
                    toy_id: toyId,
                    blocked_date: item.blocked_date,
                    blocked_quantity: item.blocked_quantity,
                    reason: reasonText,
                    partner_private_note: item.partner_private_note ?? null,
                  });
                }
              }

              for (const upd of toUpdate) {
                const { data: uRow, error: uErr } = await client
                  .from('toy_unavailable_dates')
                  .update({
                    blocked_quantity: upd.blocked_quantity,
                    reason: upd.reason,
                    partner_private_note: upd.partner_private_note,
                  })
                  .eq('id', upd.id)
                  .select(SELECT_COLUMNS)
                  .single();
                if (uErr) throw uErr;
                const norm = normalizeRow(uRow);
                if (norm) savedRows.push(norm);
              }

              if (toInsert.length > 0) {
                const { data: iRows, error: iErr } = await client
                  .from('toy_unavailable_dates')
                  .insert(toInsert)
                  .select(SELECT_COLUMNS);
                if (iErr) throw iErr;
                if (Array.isArray(iRows)) {
                  savedRows.push(
                    ...iRows
                      .map(normalizeRow)
                      .filter((r): r is ToyUnavailableDate => r !== null),
                  );
                }
              }
            } else {
              throw upsertErr;
            }
          } else if (Array.isArray(upsertedData)) {
            savedRows = upsertedData
              .map(normalizeRow)
              .filter((r): r is ToyUnavailableDate => r !== null);
          }
        }

        const merged = [
          ...unavailableDates.filter((r) => r.toy_id !== toyId),
          ...savedRows,
        ];
        commitState(merged);
        return savedRows;
      } catch (err) {
        const msg = extractErrorMessage(
          err,
          'Não foi possível salvar os bloqueios de disponibilidade.',
        );
        setError(msg);
        throw new Error(msg);
      } finally {
        setIsSaving(false);
      }
    },
    [unavailableDates, commitState],
  );

  const addPartnerDirectDateBlocks = useCallback(
    async (params: {
      toyId: string;
      dates: string[];
      partnerPrivateNote?: string | null;
    }): Promise<ToyUnavailableDate[]> => {
      setIsSaving(true);
      setError(null);

      const uniqueDates = Array.from(
        new Set(
          params.dates
            .map((d) => normalizeYmd(d))
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
        ),
      ).sort();

      if (uniqueDates.length === 0) {
        setIsSaving(false);
        return [];
      }

      const cleanedNote = params.partnerPrivateNote?.trim() || null;
      const existingForToy = unavailableDates.filter(
        (row) => row.toy_id === params.toyId,
      );
      const existingByDate = new Map(
        existingForToy.map((row) => [row.blocked_date, row]),
      );

      try {
        const client = await ensureSupabaseClient();
        if (!client) {
          const localRows: ToyUnavailableDate[] = uniqueDates.map((ymd) => {
            const existing = existingByDate.get(ymd);
            return {
              id: existing?.id ?? generateLocalId(),
              toy_id: params.toyId,
              blocked_date: ymd,
              blocked_quantity: existing ? existing.blocked_quantity + 1 : 1,
              reason: 'Reservado pelo parceiro',
              partner_private_note: cleanedNote ?? existing?.partner_private_note ?? null,
              created_at: existing?.created_at ?? new Date().toISOString(),
            };
          });
          const merged = [
            ...unavailableDates.filter(
              (r) =>
                r.toy_id !== params.toyId || !uniqueDates.includes(r.blocked_date),
            ),
            ...localRows,
          ];
          commitState(merged);
          return localRows;
        }

        const savedRows: ToyUnavailableDate[] = [];
        for (const ymd of uniqueDates) {
          const existing = existingByDate.get(ymd);
          if (existing) {
            const nextQty = existing.blocked_quantity + 1;
            const mergedNote = cleanedNote
              ? existing.partner_private_note
                ? `${existing.partner_private_note} | ${cleanedNote}`
                : cleanedNote
              : existing.partner_private_note ?? null;
            const { data: uRow, error: uErr } = await client
              .from('toy_unavailable_dates')
              .update({
                blocked_quantity: nextQty,
                reason: 'Reservado pelo parceiro',
                partner_private_note: mergedNote,
              })
              .eq('id', existing.id)
              .select(SELECT_COLUMNS)
              .single();
            if (uErr) throw uErr;
            const norm = normalizeRow(uRow);
            if (norm) savedRows.push(norm);
          } else {
            const { data: iRow, error: iErr } = await client
              .from('toy_unavailable_dates')
              .insert({
                toy_id: params.toyId,
                blocked_date: ymd,
                blocked_quantity: 1,
                reason: 'Reservado pelo parceiro',
                partner_private_note: cleanedNote,
              })
              .select(SELECT_COLUMNS)
              .single();
            if (iErr) throw iErr;
            const norm = normalizeRow(iRow);
            if (norm) savedRows.push(norm);
          }
        }

        const savedDateSet = new Set(savedRows.map((r) => r.blocked_date));
        const merged = [
          ...unavailableDates.filter(
            (r) => r.toy_id !== params.toyId || !savedDateSet.has(r.blocked_date),
          ),
          ...savedRows,
        ];
        commitState(merged);
        return savedRows;
      } catch (err) {
        const msg = extractErrorMessage(
          err,
          'Não foi possível registrar a reserva do parceiro nas datas selecionadas.',
        );
        setError(msg);
        throw new Error(msg);
      } finally {
        setIsSaving(false);
      }
    },
    [unavailableDates, commitState],
  );

  const removeToyUnavailableDateBlock = useCallback(
    async (blockId: string): Promise<void> => {
      setIsSaving(true);
      setError(null);
      try {
        const client = await ensureSupabaseClient();
        if (client) {
          const { error: deleteErr } = await client
            .from('toy_unavailable_dates')
            .delete()
            .eq('id', blockId);
          if (deleteErr) throw deleteErr;
        }
        commitState(unavailableDates.filter((row) => row.id !== blockId));
      } catch (err) {
        const msg = extractErrorMessage(
          err,
          'Não foi possível liberar a data selecionada.',
        );
        setError(msg);
        throw new Error(msg);
      } finally {
        setIsSaving(false);
      }
    },
    [unavailableDates, commitState],
  );

  const futureBlocksCountByToyId = useMemo(() => {
    const today = getTodayLocalDateStr();
    const map = new Map<string, number>();
    for (const row of unavailableDates) {
      if (row.blocked_date >= today) {
        map.set(row.toy_id, (map.get(row.toy_id) ?? 0) + 1);
      }
    }
    return map;
  }, [unavailableDates]);

  const clearError = useCallback(() => setError(null), []);

  return {
    unavailableDates,
    isLoading,
    isSaving,
    error,
    futureBlocksCountByToyId,
    refreshUnavailableDates,
    syncToyUnavailableDates,
    addPartnerDirectDateBlocks,
    removeToyUnavailableDateBlock,
    clearError,
  };
}
