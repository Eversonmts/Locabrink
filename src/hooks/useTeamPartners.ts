import { useCallback, useEffect, useState } from 'react';
import { ensureSupabaseClient, getSupabaseClient } from '../lib/supabase';
import type {
  PartnerSession,
  TeamPartner,
  TeamPartnerFormValues,
  TeamPartnerRole,
} from '../types/database';

const TEAM_PARTNERS_CACHE_KEY = 'locabrink_team_partners_cache_v1';
const PARTNER_SESSION_KEY = 'locabrink_partner_session_v1';
const TEAM_PARTNERS_COLUMNS =
  'id, name, role, phone, access_pin, commission_percentage, active, notes, created_at';

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

function normalizePartnerRole(raw: unknown): TeamPartnerRole {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'partner' || val === 'parceiro') return 'partner';
  if (val === 'driver' || val === 'entregador') return 'driver';
  return 'seller';
}

function normalizeTeamPartnerRow(row: Partial<TeamPartner>): TeamPartner {
  const rawPct = Number(row.commission_percentage ?? 0);
  return {
    id:
      typeof row.id === 'string' && row.id.trim()
        ? row.id.trim()
        : crypto.randomUUID(),
    name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'Integrante',
    role: normalizePartnerRole(row.role),
    phone: typeof row.phone === 'string' ? row.phone.trim() : '',
    access_pin: typeof row.access_pin === 'string' ? row.access_pin.trim() : '',
    commission_percentage: Number.isFinite(rawPct)
      ? Math.min(100, Math.max(0, Number(rawPct.toFixed(2))))
      : 0,
    active: row.active !== false,
    notes: typeof row.notes === 'string' && row.notes.trim() ? row.notes.trim() : null,
    created_at:
      typeof row.created_at === 'string' && row.created_at.trim()
        ? row.created_at
        : new Date().toISOString(),
  };
}

function readCachedTeamPartners(): TeamPartner[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TEAM_PARTNERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Partial<TeamPartner> => Boolean(entry && typeof entry === 'object'))
      .map(normalizeTeamPartnerRow);
  } catch {
    return [];
  }
}

function writeCachedTeamPartners(list: TeamPartner[]): void {
  if (typeof window === 'undefined') return;
  try {
    // Persiste metadados operacionais sem expor PIN no cache local
    const sanitized = list.map((p) => ({
      ...p,
      access_pin: '',
    }));
    window.localStorage.setItem(TEAM_PARTNERS_CACHE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
}

export function toPartnerSession(partner: TeamPartner): PartnerSession {
  return {
    id: partner.id,
    name: partner.name,
    role: partner.role,
    phone: partner.phone,
    commission_percentage: Number(partner.commission_percentage ?? 0),
    active: Boolean(partner.active),
  };
}

export function getSavedPartnerSession(): PartnerSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PARTNER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PartnerSession>;
    if (!parsed || typeof parsed.id !== 'string' || !parsed.id.trim()) {
      return null;
    }
    return {
      id: parsed.id.trim(),
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : 'Parceiro',
      role: normalizePartnerRole(parsed.role),
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      commission_percentage: Number.isFinite(Number(parsed.commission_percentage))
        ? Number(parsed.commission_percentage)
        : 0,
      active: parsed.active !== false,
    };
  } catch {
    return null;
  }
}

export function savePartnerSession(session: PartnerSession): void {
  if (typeof window === 'undefined') return;
  try {
    const safeSession: PartnerSession = {
      id: session.id,
      name: session.name,
      role: session.role,
      phone: session.phone,
      commission_percentage: Number(session.commission_percentage ?? 0),
      active: Boolean(session.active),
    };
    window.localStorage.setItem(PARTNER_SESSION_KEY, JSON.stringify(safeSession));
  } catch {
    // ignore storage quota errors
  }
}

export function clearPartnerSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PARTNER_SESSION_KEY);
  } catch {
    // ignore
  }
}

function phonesMatch(candidatePhone: string, inputPhone: string): boolean {
  const a = normalizePhoneDigits(candidatePhone);
  const b = normalizePhoneDigits(inputPhone);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 8 && b.length >= 8) {
    return a.slice(-9) === b.slice(-9) || a.slice(-8) === b.slice(-8);
  }
  return false;
}

export async function authenticatePartnerByPhoneAndPin(
  phoneInput: string,
  pinInput: string,
): Promise<{ ok: true; session: PartnerSession } | { ok: false; error: string }> {
  const cleanDigits = normalizePhoneDigits(phoneInput);
  const cleanPin = pinInput.trim();

  if (cleanDigits.length < 8) {
    return { ok: false, error: 'Informe um WhatsApp válido com DDD.' };
  }
  if (cleanPin.length < 4) {
    return { ok: false, error: 'Informe seu PIN ou senha de acesso (mínimo 4 caracteres).' };
  }

  const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      error: 'Conexão com o Supabase indisponível no momento.',
    };
  }

  const { data, error } = await supabase
    .from('team_partners')
    .select(TEAM_PARTNERS_COLUMNS)
    .returns<TeamPartner[]>();

  if (error) {
    return { ok: false, error: error.message };
  }

  const rows = (data ?? []).map(normalizeTeamPartnerRow);
  const matchedByPhone = rows.filter((row) => phonesMatch(row.phone, cleanDigits));

  if (matchedByPhone.length === 0) {
    return {
      ok: false,
      error: 'WhatsApp não encontrado na base de Parceiros / Equipe.',
    };
  }

  const matchedCredential = matchedByPhone.find(
    (row) => row.access_pin.trim() === cleanPin,
  );

  if (!matchedCredential) {
    return {
      ok: false,
      error: 'PIN ou senha incorretos. Confira seus dados ou solicite ao administrador.',
    };
  }

  if (!matchedCredential.active) {
    return {
      ok: false,
      error: 'Este cadastro está inativo no momento. Entre em contato com a administração.',
    };
  }

  const session = toPartnerSession(matchedCredential);
  savePartnerSession(session);
  return { ok: true, session };
}

export async function verifyPartnerSessionOnline(
  session: PartnerSession,
): Promise<PartnerSession | null> {
  const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
  if (!supabase) return session;

  const { data, error } = await supabase
    .from('team_partners')
    .select('id, name, role, phone, commission_percentage, active')
    .eq('id', session.id)
    .limit(1)
    .returns<Array<Partial<TeamPartner>>>();

  if (error || !data || data.length === 0) {
    return null;
  }

  const row = normalizeTeamPartnerRow(data[0]);
  if (!row.active) {
    clearPartnerSession();
    return null;
  }

  const refreshed = toPartnerSession(row);
  savePartnerSession(refreshed);
  return refreshed;
}

export function useTeamPartners() {
  const [partners, setPartners] = useState<TeamPartner[]>(() =>
    readCachedTeamPartners(),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshPartners = useCallback(async () => {
    setError(null);
    const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const { data, error: fetchError } = await supabase
        .from('team_partners')
        .select(TEAM_PARTNERS_COLUMNS)
        .order('created_at', { ascending: false })
        .returns<TeamPartner[]>();

      if (fetchError) throw fetchError;
      const normalized = (data ?? []).map(normalizeTeamPartnerRow);
      setPartners(normalized);
      writeCachedTeamPartners(normalized);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar equipe e parceiros.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshPartners();
  }, [refreshPartners]);

  const createTeamPartner = useCallback(
    async (values: TeamPartnerFormValues): Promise<TeamPartner> => {
      setIsSaving(true);
      setError(null);
      try {
        const cleanName = values.name.trim();
        const cleanPhone = values.phone.trim();
        const cleanPin = values.access_pin.trim();
        const cleanPct = Number.isFinite(Number(values.commission_percentage))
          ? Math.min(100, Math.max(0, Number(Number(values.commission_percentage).toFixed(2))))
          : 0;

        if (cleanName.length < 2) {
          throw new Error('Informe o nome completo (mínimo 2 caracteres).');
        }
        if (normalizePhoneDigits(cleanPhone).length < 8) {
          throw new Error('Informe um número de WhatsApp válido com DDD.');
        }
        if (cleanPin.length < 4 || cleanPin.length > 20) {
          throw new Error('Defina um PIN/Senha simples entre 4 e 20 caracteres.');
        }

        const targetId = crypto.randomUUID();
        const payload = {
          id: targetId,
          name: cleanName,
          role: values.role,
          phone: cleanPhone,
          access_pin: cleanPin,
          commission_percentage: cleanPct,
          active: Boolean(values.active),
          notes: values.notes?.trim() || null,
        };

        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
        if (supabase) {
          const { data, error: insertError } = await supabase
            .from('team_partners')
            .insert(payload)
            .select(TEAM_PARTNERS_COLUMNS)
            .returns<TeamPartner[]>();
          if (insertError) throw insertError;
          const saved = normalizeTeamPartnerRow(data?.[0] ?? payload);
          setPartners((prev) => {
            const next = [saved, ...prev];
            writeCachedTeamPartners(next);
            return next;
          });
          return saved;
        }

        const localCreated = normalizeTeamPartnerRow({
          ...payload,
          created_at: new Date().toISOString(),
        });
        setPartners((prev) => {
          const next = [localCreated, ...prev];
          writeCachedTeamPartners(next);
          return next;
        });
        return localCreated;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erro ao cadastrar membro ou parceiro.';
        setError(msg);
        throw new Error(msg);
      } finally {
        setIsSaving(false);
      }
    },
    [],
  );

  const updateTeamPartner = useCallback(
    async (
      id: string,
      values: Partial<TeamPartnerFormValues>,
    ): Promise<TeamPartner> => {
      setIsSaving(true);
      setError(null);
      try {
        const updatePayload: Record<string, unknown> = {};
        if (values.name !== undefined) {
          const cleanName = values.name.trim();
          if (cleanName.length < 2) {
            throw new Error('Informe o nome completo (mínimo 2 caracteres).');
          }
          updatePayload.name = cleanName;
        }
        if (values.role !== undefined) {
          updatePayload.role = values.role;
        }
        if (values.phone !== undefined) {
          const cleanPhone = values.phone.trim();
          if (normalizePhoneDigits(cleanPhone).length < 8) {
            throw new Error('Informe um número de WhatsApp válido com DDD.');
          }
          updatePayload.phone = cleanPhone;
        }
        if (values.access_pin !== undefined) {
          const cleanPin = values.access_pin.trim();
          if (cleanPin.length < 4 || cleanPin.length > 20) {
            throw new Error('Defina um PIN/Senha simples entre 4 e 20 caracteres.');
          }
          updatePayload.access_pin = cleanPin;
        }
        if (values.commission_percentage !== undefined) {
          const rawPct = Number(values.commission_percentage);
          updatePayload.commission_percentage = Number.isFinite(rawPct)
            ? Math.min(100, Math.max(0, Number(rawPct.toFixed(2))))
            : 0;
        }
        if (values.active !== undefined) {
          updatePayload.active = Boolean(values.active);
        }
        if (values.notes !== undefined) {
          updatePayload.notes = values.notes?.trim() || null;
        }

        const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
        if (supabase) {
          const { data, error: updateError } = await supabase
            .from('team_partners')
            .update(updatePayload)
            .eq('id', id)
            .select(TEAM_PARTNERS_COLUMNS)
            .returns<TeamPartner[]>();
          if (updateError) throw updateError;
          const savedRow = data?.[0];
          if (!savedRow) {
            throw new Error('Registro não encontrado após atualização.');
          }
          const updated = normalizeTeamPartnerRow(savedRow);
          setPartners((prev) => {
            const next = prev.map((p) => (p.id === id ? updated : p));
            writeCachedTeamPartners(next);
            return next;
          });
          return updated;
        }

        let updatedLocal: TeamPartner | null = null;
        setPartners((prev) => {
          const next = prev.map((p) => {
            if (p.id !== id) return p;
            updatedLocal = normalizeTeamPartnerRow({ ...p, ...updatePayload });
            return updatedLocal;
          });
          writeCachedTeamPartners(next);
          return next;
        });
        if (!updatedLocal) throw new Error('Membro não encontrado.');
        return updatedLocal;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Erro ao atualizar membro ou parceiro.';
        setError(msg);
        throw new Error(msg);
      } finally {
        setIsSaving(false);
      }
    },
    [],
  );

  const deleteTeamPartner = useCallback(async (id: string) => {
    setIsSaving(true);
    setError(null);
    try {
      const supabase = (await ensureSupabaseClient()) ?? getSupabaseClient();
      if (supabase) {
        const { error: deleteError } = await supabase
          .from('team_partners')
          .delete()
          .eq('id', id);
        if (deleteError) throw deleteError;
      }
      setPartners((prev) => {
        const next = prev.filter((p) => p.id !== id);
        writeCachedTeamPartners(next);
        return next;
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao excluir registro.';
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsSaving(false);
    }
  }, []);

  return {
    partners,
    isLoading,
    isSaving,
    error,
    refreshPartners,
    createTeamPartner,
    updateTeamPartner,
    deleteTeamPartner,
    clearError: () => setError(null),
  };
}
