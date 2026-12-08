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
