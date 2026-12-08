import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { TeamProfile, TeamRole } from '../types/database';

export const TOY_PHOTOS_BUCKET = 'toy-photos';
export const SIGNATURES_BUCKET = 'signatures';
export const BRAND_ASSETS_BUCKET = 'brand-assets';

export interface SupabaseConfig {
  url: string | null;
  anonKey: string | null;
  isConfigured: boolean;
}

export interface SupabaseDiagnosticTable {
  name: string;
  ok: boolean;
  count: number | null;
  anonCount?: number | null;
  anonError?: string | null;
  error: string | null;
}

export interface SupabaseDiagnosticBucket {
  name: string;
  ok: boolean;
  public: boolean | null;
}

export interface SupabaseDiagnosticReport {
  hasUrl: boolean;
  hasAnonKey: boolean;
  hasServiceRoleKey: boolean;
  connected: boolean;
  authAdminOk: boolean;
  authError?: string | null;
  adminCount: number;
  profileCount: number;
  tables: SupabaseDiagnosticTable[];
  buckets: SupabaseDiagnosticBucket[];
  schemaTables?: Record<string, string[]>;
  checkedAt: string;
  error?: string;
  clientReachable: boolean;
  clientLatencyMs: number | null;
  clientError: string | null;
}

let runtimePublicConfig: { url: string | null; anonKey: string | null } = {
  url: null,
  anonKey: null,
};

export function getSupabaseConfig(): SupabaseConfig {
  const url =
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_URL) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
    runtimePublicConfig.url ||
    null;

  const anonKey =
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
    runtimePublicConfig.anonKey ||
    null;

  const cleanUrl = url?.trim() || null;
  const cleanKey = anonKey?.trim() || null;

  const isConfigured = Boolean(
    cleanUrl &&
      cleanKey &&
      !cleanUrl.includes('seu-projeto.supabase.co') &&
      !cleanKey.includes('sua-chave-anon'),
  );

  return { url: cleanUrl, anonKey: cleanKey, isConfigured };
}

let cachedClient: SupabaseClient | null = null;
let pendingConfigPromise: Promise<SupabaseClient | null> | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  const { url, anonKey, isConfigured } = getSupabaseConfig();
  if (!isConfigured || !url || !anonKey) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(url, anonKey, {
      auth: { persistSession: true },
    });
  }

  return cachedClient;
}

export async function ensureSupabaseClient(): Promise<SupabaseClient | null> {
  const existing = getSupabaseClient();
  if (existing) return existing;

  if (typeof window === 'undefined') {
    return null;
  }

  if (!pendingConfigPromise) {
    pendingConfigPromise = (async () => {
      try {
        const res = await fetch('/api/supabase/public-config');
        if (!res.ok) return null;
        const data = (await res.json()) as {
          configured?: boolean;
          url?: string | null;
          anonKey?: string | null;
        };
        if (data.configured && data.url && data.anonKey) {
          runtimePublicConfig = {
            url: data.url,
            anonKey: data.anonKey,
          };
          return getSupabaseClient();
        }
        return null;
      } catch {
        return null;
      } finally {
        pendingConfigPromise = null;
      }
    })();
  }

  return pendingConfigPromise;
}

export async function testSupabaseConnection(): Promise<SupabaseDiagnosticReport> {
  let serverReport: Omit<
    SupabaseDiagnosticReport,
    'clientReachable' | 'clientLatencyMs' | 'clientError'
  > = {
    hasUrl: false,
    hasAnonKey: false,
    hasServiceRoleKey: false,
    connected: false,
    authAdminOk: false,
    adminCount: 0,
    profileCount: 0,
    tables: [],
    buckets: [],
    checkedAt: new Date().toISOString(),
  };

  try {
    const res = await fetch('/api/supabase/status');
    if (res.ok) {
      serverReport = (await res.json()) as typeof serverReport;
    } else {
      serverReport.error = `HTTP ${res.status} ao verificar /api/supabase/status`;
    }
  } catch (err) {
    serverReport.error =
      err instanceof Error ? err.message : 'Falha ao consultar diagnóstico do servidor.';
  }

  const client = await ensureSupabaseClient();
  const config = getSupabaseConfig();
  let clientReachable = false;
  let clientLatencyMs: number | null = null;
  let clientError: string | null = null;

  if (client) {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const { error } = await client
        .from('toys')
        .select('id', { count: 'exact', head: true });
      const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
      clientLatencyMs = Math.max(1, Math.round(end - start));
      if (error) {
        clientError = error.message;
      } else {
        clientReachable = true;
      }
    } catch (err) {
      clientError =
        err instanceof Error ? err.message : 'Falha na consulta direta via Anon Key.';
    }
  }

  return {
    ...serverReport,
    hasUrl: serverReport.hasUrl || Boolean(config.url),
    hasAnonKey: serverReport.hasAnonKey || Boolean(config.anonKey),
    clientReachable,
    clientLatencyMs,
    clientError,
  };
}

export async function fetchTeamUsers(
  accessToken: string,
): Promise<TeamProfile[]> {
  const res = await fetch('/api/admin/users', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as {
    users?: TeamProfile[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao carregar usuários da equipe.');
  }
  return data.users ?? [];
}

export async function createTeamUser(
  payload: {
    full_name: string;
    email: string;
    password: string;
    role: TeamRole;
    phone?: string;
  },
  accessToken?: string | null,
): Promise<{ success: boolean; bootstrap: boolean; user?: TeamProfile }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch('/api/admin/users', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    bootstrap?: boolean;
    user?: TeamProfile;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao cadastrar usuário.');
  }
  return {
    success: Boolean(data.success),
    bootstrap: Boolean(data.bootstrap),
    user: data.user,
  };
}

export async function updateTeamUser(
  userId: string,
  updates: { active?: boolean; role?: TeamRole },
  accessToken: string,
): Promise<{ success: boolean; user?: TeamProfile }> {
  const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(updates),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    user?: TeamProfile;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao atualizar usuário.');
  }
  return {
    success: Boolean(data.success),
    user: data.user,
  };
}

export interface AdminSessionUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  active: boolean;
}

export interface VerifyAdminSessionResult {
  ok: boolean;
  user?: AdminSessionUser;
  error?: string;
  status?: number;
}

export async function verifyAdminSession(
  accessToken?: string,
): Promise<VerifyAdminSessionResult> {
  const client = await ensureSupabaseClient();
  if (!client) {
    return {
      ok: false,
      error:
        'Supabase não configurado. Verifique as variáveis de ambiente do projeto.',
      status: 503,
    };
  }

  let token = accessToken;
  if (!token) {
    const { data: sessionData } = await client.auth.getSession();
    token = sessionData.session?.access_token;
  }

  if (!token) {
    return {
      ok: false,
      error: 'Nenhuma sessão ativa encontrada.',
      status: 401,
    };
  }

  try {
    const res = await fetch('/api/admin/session', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      authenticated?: boolean;
      user?: AdminSessionUser;
      error?: string;
    };

    if (res.ok && data.authenticated && data.user) {
      return { ok: true, user: data.user, status: 200 };
    }

    if (res.status !== 503) {
      return {
        ok: false,
        error:
          data.error ||
          'Acesso restrito a administradores autenticados no Supabase.',
        status: res.status,
      };
    }
  } catch {
    // fallback only when backend /api/admin/session is unavailable
  }

  // Fallback direto no Supabase quando SERVICE_ROLE não estiver configurada no servidor
  try {
    const { data: userData, error: userErr } = await client.auth.getUser(token);
    if (userErr || !userData.user) {
      return {
        ok: false,
        error: 'Sessão inválida ou expirada.',
        status: 401,
      };
    }

    const { data: profile, error: profileErr } = await client
      .from('profiles')
      .select('id, full_name, email, role, active')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profileErr || !profile) {
      return {
        ok: false,
        error: 'Perfil administrativo não encontrado na tabela public.profiles.',
        status: 403,
      };
    }

    if (!profile.active) {
      return {
        ok: false,
        error: 'Esta conta administrativa está desativada.',
        status: 403,
      };
    }

    if (profile.role !== 'admin') {
      return {
        ok: false,
        error:
          'Acesso restrito a administradores. Seu usuário não possui perfil admin.',
        status: 403,
      };
    }

    return {
      ok: true,
      user: {
        id: String(profile.id),
        email: String(profile.email),
        full_name: String(profile.full_name || profile.email),
        role: String(profile.role),
        active: Boolean(profile.active),
      },
      status: 200,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Erro ao verificar permissões de administrador.',
      status: 500,
    };
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(new Error(`Falha ao ler o arquivo ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function uploadToyPhotoToStorage(
  file: File,
  toyFolderId: string,
): Promise<string> {
  const client = getSupabaseClient();

  if (!client) {
    return readFileAsDataUrl(file);
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const filePath = `${toyFolderId}/${safeName}`;

  const { error: uploadError } = await client.storage
    .from(TOY_PHOTOS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'image/jpeg',
    });

  if (uploadError) {
    return readFileAsDataUrl(file);
  }

  const { data } = client.storage.from(TOY_PHOTOS_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+);base64/.exec(header || '');
  const mimeType = mimeMatch?.[1] || 'image/png';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function uploadSignatureToStorage(
  dataUrl: string,
  rentalId: string,
): Promise<string> {
  if (!dataUrl.startsWith('data:image/png;base64,')) {
    throw new Error('Formato de assinatura inválido.');
  }

  const client = getSupabaseClient();
  if (!client) {
    return dataUrl;
  }

  const safeRentalId = rentalId.replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = `${safeRentalId}/signature-${Date.now()}.png`;
  const blob = dataUrlToBlob(dataUrl);

  const { error: uploadError } = await client.storage
    .from(SIGNATURES_BUCKET)
    .upload(filePath, blob, {
      cacheControl: '3600',
      upsert: true,
      contentType: 'image/png',
    });

  if (uploadError) {
    return dataUrl;
  }

  const { data } = client.storage.from(SIGNATURES_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}

export async function uploadBrandAssetToStorage(
  file: File,
  assetType: 'logo' | 'signature',
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    return readFileAsDataUrl(file);
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const filePath = `${assetType}/${assetType}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}.${ext}`;

  const { error: uploadError } = await client.storage
    .from(BRAND_ASSETS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || 'image/png',
    });

  if (uploadError) {
    return readFileAsDataUrl(file);
  }

  const { data } = client.storage
    .from(BRAND_ASSETS_BUCKET)
    .getPublicUrl(filePath);
  return data.publicUrl;
}
