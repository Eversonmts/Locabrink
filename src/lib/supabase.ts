import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { TeamProfile, TeamRole } from '../types/database';

export const TOY_PHOTOS_BUCKET = 'toy-photos';
export const SIGNATURES_BUCKET = 'signatures';
export const BRAND_ASSETS_BUCKET = 'brand-assets';
export const DELIVERY_PROOFS_BUCKET = 'delivery-proofs';
export const OPERATIONAL_PROOFS_BUCKET = 'operational-proofs';
export const PAYMENT_RECEIPTS_BUCKET = 'payment-receipts';
export const SITE_ASSETS_BUCKET = 'site-assets';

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
      auth: {
        persistSession: true,
        detectSessionInUrl: true,
      },
    });
  }

  return cachedClient;
}

function isJsonResponse(res: Response): boolean {
  const contentType = res.headers.get('content-type') || '';
  return contentType.toLowerCase().includes('application/json');
}

const DIAGNOSTIC_TABLES = [
  'toys',
  'toy_categories',
  'customers',
  'rentals',
  'deliveries',
  'financial_transactions',
  'settings',
  'notifications',
  'profiles',
] as const;

const DIAGNOSTIC_BUCKETS = [
  'toy-photos',
  'signatures',
  'brand-assets',
  'delivery-proofs',
  'payment-receipts',
  'site-assets',
] as const;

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
        if (!res.ok || !isJsonResponse(res)) return null;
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
  let hasServerReport = false;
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
    if (res.ok && isJsonResponse(res)) {
      serverReport = (await res.json()) as typeof serverReport;
      hasServerReport = true;
    } else if (res.status !== 404 && isJsonResponse(res)) {
      serverReport.error = `HTTP ${res.status} ao verificar /api/supabase/status`;
    }
  } catch {
    // Sem backend Express/Serverless ativo — segue diagnóstico direto via cliente Supabase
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

    if (!hasServerReport) {
      const tableResults = await Promise.all(
        DIAGNOSTIC_TABLES.map(async (tableName) => {
          try {
            const { count, error } = await client
              .from(tableName)
              .select(tableName === 'toys' ? 'id' : '*', {
                count: 'exact',
                head: true,
              });
            return {
              name: tableName,
              ok: !error,
              count: error ? null : (count ?? 0),
              error: error ? error.message : null,
            };
          } catch (err) {
            return {
              name: tableName,
              ok: false,
              count: null,
              error: err instanceof Error ? err.message : 'Erro ao consultar tabela.',
            };
          }
        }),
      );

      let adminCount = 0;
      let profileCount = 0;
      const profilesDiag = tableResults.find((t) => t.name === 'profiles');
      if (profilesDiag?.ok) {
        profileCount = profilesDiag.count ?? 0;
        const { count: admins } = await client
          .from('profiles')
          .select('*', { count: 'exact', head: true })
          .eq('role', 'admin')
          .eq('active', true);
        adminCount = admins ?? 0;
      }

      serverReport = {
        ...serverReport,
        hasUrl: Boolean(config.url),
        hasAnonKey: Boolean(config.anonKey),
        connected: clientReachable,
        adminCount,
        profileCount,
        tables: tableResults,
        buckets: DIAGNOSTIC_BUCKETS.map((name) => ({
          name,
          ok: false,
          public: null,
        })),
        checkedAt: new Date().toISOString(),
      };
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
  try {
    const res = await fetch('/api/admin/users', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (isJsonResponse(res) && res.status !== 404 && res.status !== 503) {
      const data = (await res.json().catch(() => ({}))) as {
        users?: TeamProfile[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao carregar usuários da equipe.');
      }
      return data.users ?? [];
    }
  } catch (err) {
    if (err instanceof Error && !err.message.includes('fetch')) {
      throw err;
    }
  }

  const client = await ensureSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, email, phone, role, active, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as TeamProfile[];
}

function generateInternalSecret(): string {
  const bytes = new Uint8Array(18);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createTeamUser(
  payload: {
    full_name: string;
    email: string;
    password?: string;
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

  try {
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (isJsonResponse(res) && res.status !== 404 && res.status !== 503) {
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
  } catch (err) {
    if (err instanceof Error && !err.message.includes('fetch')) {
      throw err;
    }
  }

  // Fallback direto via Supabase Auth (signUp sem sobrescrever sessão atual) + public.profiles
  const client = await ensureSupabaseClient();
  const { url, anonKey, isConfigured } = getSupabaseConfig();
  if (!client || !isConfigured || !url || !anonKey) {
    throw new Error(
      'Supabase não configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.',
    );
  }

  const fullName = payload.full_name.trim();
  const email = payload.email.trim().toLowerCase();
  const password = payload.password?.trim() || generateInternalSecret();
  const phone = payload.phone?.trim() ? payload.phone.trim().slice(0, 30) : null;

  if (fullName.length < 2) {
    throw new Error('O nome completo deve ter pelo menos 2 caracteres.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Informe um e-mail válido.');
  }
  if (payload.password && payload.password.length < 6) {
    throw new Error('A senha deve ter no mínimo 6 caracteres.');
  }

  const { count: existingAdmins } = await client
    .from('profiles')
    .select('*', { count: 'exact', head: true })
    .eq('role', 'admin');
  const isBootstrap = (existingAdmins ?? 0) === 0;

  if (!isBootstrap && !accessToken) {
    throw new Error(
      'Faça login como administrador para cadastrar novos membros da equipe.',
    );
  }

  const tempClient = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: signUpData, error: signUpError } = await tempClient.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
        role: payload.role,
      },
    },
  });

  if (signUpError) {
    const msg = signUpError.message.toLowerCase();
    if (msg.includes('already registered')) {
      throw new Error('Este e-mail já está cadastrado no Supabase Auth.');
    }
    if (msg.includes('signups not allowed')) {
      throw new Error(
        'Cadastros diretos estão desativados no Supabase Auth. Configure SUPABASE_SERVICE_ROLE_KEY no servidor para criar membros.',
      );
    }
    throw new Error(signUpError.message);
  }

  if (!signUpData.user) {
    throw new Error('Não foi possível criar a conta no Supabase Auth.');
  }

  const writerClient = accessToken
    ? client
    : signUpData.session
      ? tempClient
      : null;

  if (!writerClient) {
    throw new Error(
      'Conta criada no Auth, mas a confirmação de e-mail está ativa no Supabase. Confirme o e-mail antes de entrar ou configure SUPABASE_SERVICE_ROLE_KEY.',
    );
  }

  const { data: profileData, error: profileError } = await writerClient
    .from('profiles')
    .upsert({
      id: signUpData.user.id,
      full_name: fullName,
      email,
      phone,
      role: payload.role,
      active: true,
    })
    .select('id, full_name, email, phone, role, active, created_at')
    .single();

  if (profileError) {
    throw new Error(
      `Usuário criado no Auth, mas falhou ao salvar na tabela profiles (${profileError.message}).`,
    );
  }

  return {
    success: true,
    bootstrap: isBootstrap,
    user: (profileData as TeamProfile) ?? {
      id: signUpData.user.id,
      email,
      full_name: fullName,
      phone,
      role: payload.role,
      active: true,
      created_at: new Date().toISOString(),
    },
  };
}

export async function updateTeamUser(
  userId: string,
  updates: { active?: boolean; role?: TeamRole },
  accessToken: string,
): Promise<{ success: boolean; user?: TeamProfile }> {
  try {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(updates),
    });
    if (isJsonResponse(res) && res.status !== 404 && res.status !== 503) {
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
  } catch (err) {
    if (err instanceof Error && !err.message.includes('fetch')) {
      throw err;
    }
  }

  const client = await ensureSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const { data, error } = await client
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select('id, full_name, email, phone, role, active, created_at')
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return {
    success: true,
    user: data as TeamProfile,
  };
}

export async function deleteTeamUser(
  userId: string,
  accessToken: string,
): Promise<{ success: boolean }> {
  try {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (isJsonResponse(res) && res.status !== 404 && res.status !== 503) {
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao excluir usuário.');
      }
      return { success: Boolean(data.success) };
    }
  } catch (err) {
    if (err instanceof Error && !err.message.includes('fetch')) {
      throw err;
    }
  }

  const client = await ensureSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const { error } = await client.from('profiles').delete().eq('id', userId);
  if (error) {
    throw new Error(error.message);
  }

  return { success: true };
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
    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.toLowerCase().includes('application/json');

    if (isJson && res.status !== 404 && res.status !== 503) {
      const data = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean;
        user?: AdminSessionUser;
        error?: string;
      };

      if (res.ok && data.authenticated && data.user) {
        return { ok: true, user: data.user, status: 200 };
      }

      return {
        ok: false,
        error:
          data.error ||
          'Acesso restrito a administradores autenticados no Supabase.',
        status: res.status,
      };
    }
  } catch {
    // fallback when backend /api/admin/session is unavailable or returns non-JSON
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

export async function verifyTeamSession(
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
        error: 'Perfil não encontrado na tabela public.profiles.',
        status: 403,
      };
    }

    if (!profile.active) {
      return {
        ok: false,
        error: 'Esta conta da equipe está desativada.',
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
          : 'Erro ao verificar permissões da equipe.',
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
  index = 0,
): Promise<string> {
  const client = await ensureSupabaseClient();

  if (!client) {
    throw new Error(
      'Supabase Storage não configurado neste ambiente. Não foi possível enviar a foto.',
    );
  }

  const rawExt = file.name.split('.').pop()?.toLowerCase() ?? '';
  const cleanExt = rawExt.replace(/[^a-z0-9]/g, '') || 'jpg';
  const safeExt = cleanExt === 'jpeg' ? 'jpg' : cleanExt;
  const safePrefix = toyFolderId
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 12);
  const fileName = `${safePrefix ? `${safePrefix}_` : ''}toy_${Date.now()}_${index}.${safeExt}`;

  const { error: uploadError } = await client.storage
    .from(TOY_PHOTOS_BUCKET)
    .upload(fileName, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || 'image/jpeg',
    });

  if (uploadError) {
    throw new Error(
      `Erro ao enviar a foto "${file.name}" para o Storage (toy-photos): ${uploadError.message}`,
    );
  }

  const { data } = client.storage.from(TOY_PHOTOS_BUCKET).getPublicUrl(fileName);
  const publicUrl = data?.publicUrl?.trim() ?? '';
  if (!publicUrl || !publicUrl.startsWith('http')) {
    throw new Error(
      `Não foi possível gerar a URL pública da foto "${file.name}" no Storage.`,
    );
  }

  return publicUrl;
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

function getSignatureMetaFromDataUrl(dataUrl: string): {
  ext: string;
  contentType: string;
} {
  const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,/i.exec(dataUrl);
  if (!mimeMatch?.[1]) {
    throw new Error('Formato de assinatura inválido.');
  }
  const contentType = mimeMatch[1].toLowerCase();
  const ext =
    contentType === 'image/jpeg' || contentType === 'image/jpg'
      ? 'jpg'
      : contentType === 'image/webp'
        ? 'webp'
        : 'png';
  return { ext, contentType };
}

export async function uploadSignatureToStorage(
  dataUrl: string,
  rentalId: string,
): Promise<string> {
  const { ext, contentType } = getSignatureMetaFromDataUrl(dataUrl);

  const client = getSupabaseClient();
  if (!client) {
    return dataUrl;
  }

  const safeRentalId = rentalId.replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = `${safeRentalId}/signature-${Date.now()}.${ext}`;
  const blob = dataUrlToBlob(dataUrl);

  const { error: uploadError } = await client.storage
    .from(SIGNATURES_BUCKET)
    .upload(filePath, blob, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    return dataUrl;
  }

  const { data } = client.storage.from(SIGNATURES_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}

export async function uploadBrandAssetToStorage(
  file: File,
  assetType: 'logo' | 'signature' | 'ceo_photo',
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

export async function uploadSiteAssetToStorage(
  file: File,
  assetType: 'favicon' | 'og_image',
): Promise<string> {
  const client = await ensureSupabaseClient();
  if (!client) {
    return readFileAsDataUrl(file);
  }

  const rawExt = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
  const safeExt =
    rawExt === 'jpeg'
      ? 'jpg'
      : ['png', 'ico', 'svg', 'jpg', 'webp'].includes(rawExt)
        ? rawExt
        : assetType === 'favicon'
          ? 'png'
          : 'jpg';

  const mimeMap: Record<string, string> = {
    png: 'image/png',
    ico: 'image/x-icon',
    svg: 'image/svg+xml',
    jpg: 'image/jpeg',
    webp: 'image/webp',
  };
  const contentType = file.type || mimeMap[safeExt] || 'image/png';
  const filePath = `${assetType}/${assetType}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}.${safeExt}`;

  const { error: uploadError } = await client.storage
    .from(SITE_ASSETS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    throw new Error(
      `Erro ao enviar arquivo para o bucket site-assets: ${uploadError.message}. Execute a seção 20 do Script SQL Supabase para criar o bucket.`,
    );
  }

  const { data } = client.storage
    .from(SITE_ASSETS_BUCKET)
    .getPublicUrl(filePath);
  const publicUrl = data?.publicUrl?.trim() ?? '';
  if (!publicUrl || !publicUrl.startsWith('http')) {
    throw new Error(
      'Não foi possível gerar a URL pública do arquivo no bucket site-assets.',
    );
  }
  return publicUrl;
}

export async function uploadDeliverySignatureToStorage(
  dataUrl: string,
  rentalId: string,
  role: string,
): Promise<string> {
  const { ext, contentType } = getSignatureMetaFromDataUrl(dataUrl);

  const client = getSupabaseClient();
  if (!client) {
    return dataUrl;
  }

  const safeRentalId = rentalId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeRole = role.replace(/[^a-zA-Z0-9_-]/g, '') || 'operator';
  const filePath = `${safeRentalId}/${safeRole}-signature-${Date.now()}.${ext}`;
  const blob = dataUrlToBlob(dataUrl);

  const { error: uploadError } = await client.storage
    .from(DELIVERY_PROOFS_BUCKET)
    .upload(filePath, blob, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    return dataUrl;
  }

  const { data } = client.storage
    .from(DELIVERY_PROOFS_BUCKET)
    .getPublicUrl(filePath);
  return data.publicUrl;
}

export async function uploadDeliveryProofPhotoToStorage(
  file: File,
  rentalId: string,
  deliveryType?: string,
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    return readFileAsDataUrl(file);
  }

  const safeRentalId = rentalId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeType = deliveryType ? `${deliveryType.replace(/[^a-zA-Z0-9_-]/g, '')}-` : '';
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const filePath = `${safeRentalId}/proof-${safeType}${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}.${ext}`;

  const { error: uploadError } = await client.storage
    .from(DELIVERY_PROOFS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || 'image/jpeg',
    });

  if (uploadError) {
    return readFileAsDataUrl(file);
  }

  const { data } = client.storage
    .from(DELIVERY_PROOFS_BUCKET)
    .getPublicUrl(filePath);
  return data.publicUrl;
}

export async function uploadPaymentReceiptToStorage(
  file: File,
  rentalId: string,
): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
  const isImage = mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'].includes(ext);
  const isPdf = mime === 'application/pdf' || ext === 'pdf';

  if (!isImage && !isPdf) {
    throw new Error(
      'Formato inválido. Envie uma imagem (JPG, PNG, WEBP) ou arquivo PDF do comprovante.',
    );
  }

  if (file.size > 10 * 1024 * 1024) {
    throw new Error(
      'O arquivo do comprovante excede o limite de 10 MB. Envie um arquivo menor.',
    );
  }

  const client = await ensureSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase Storage não configurado neste ambiente. Não foi possível enviar o comprovante.',
    );
  }

  const safeRentalId =
    rentalId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'rental';
  const safeExt = isPdf ? 'pdf' : ext === 'jpeg' || !ext ? 'jpg' : ext;
  const contentType = isPdf ? 'application/pdf' : mime || 'image/jpeg';
  const filePath = `${safeRentalId}/receipt_${Date.now()}.${safeExt}`;

  const { error: uploadError } = await client.storage
    .from(PAYMENT_RECEIPTS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    throw new Error(
      `Erro ao enviar o comprovante para o Storage (payment-receipts): ${uploadError.message}`,
    );
  }

  const { data } = client.storage
    .from(PAYMENT_RECEIPTS_BUCKET)
    .getPublicUrl(filePath);
  const publicUrl = data?.publicUrl?.trim() ?? '';

  if (!publicUrl || !publicUrl.startsWith('http')) {
    throw new Error(
      'Não foi possível obter a URL pública do comprovante enviado.',
    );
  }

  return publicUrl;
}

export async function uploadPartnerPayoutReceiptToStorage(
  file: File,
  rentalId: string,
): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
  const isImage = mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'].includes(ext);
  const isPdf = mime === 'application/pdf' || ext === 'pdf';

  if (!isImage && !isPdf) {
    throw new Error(
      'Formato inválido. Envie uma imagem (JPG, PNG, WEBP) ou arquivo PDF do comprovante.',
    );
  }

  if (file.size > 10 * 1024 * 1024) {
    throw new Error(
      'O arquivo do comprovante excede o limite de 10 MB. Envie um arquivo menor.',
    );
  }

  const client = await ensureSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase Storage não configurado neste ambiente. Não foi possível enviar o comprovante.',
    );
  }

  const safeRentalId =
    rentalId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'rental';
  const safeExt = isPdf ? 'pdf' : ext === 'jpeg' || !ext ? 'jpg' : ext;
  const contentType = isPdf ? 'application/pdf' : mime || 'image/jpeg';
  const filePath = `repasse_${safeRentalId}_${Date.now()}.${safeExt}`;

  const { error: uploadError } = await client.storage
    .from(PAYMENT_RECEIPTS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    throw new Error(
      `Erro ao enviar o comprovante de repasse para o Storage (payment-receipts): ${uploadError.message}`,
    );
  }

  const { data } = client.storage
    .from(PAYMENT_RECEIPTS_BUCKET)
    .getPublicUrl(filePath);
  const publicUrl = data?.publicUrl?.trim() ?? '';

  if (!publicUrl || !publicUrl.startsWith('http')) {
    throw new Error(
      'Não foi possível obter a URL pública do comprovante de repasse.',
    );
  }

  return publicUrl;
}

export async function uploadOperationalSignatureToStorage(
  dataUrl: string,
  rentalId: string,
  stageRole: string,
): Promise<string> {
  const { ext, contentType } = getSignatureMetaFromDataUrl(dataUrl);

  const client = await ensureSupabaseClient();
  if (!client) {
    return dataUrl;
  }

  const safeRentalId =
    rentalId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'rental';
  const safeRole = stageRole.replace(/[^a-zA-Z0-9_-]/g, '') || 'sig';
  const filePath = `${safeRentalId}/${safeRole}-${Date.now()}.${ext}`;
  const blob = dataUrlToBlob(dataUrl);

  for (const bucket of [
    OPERATIONAL_PROOFS_BUCKET,
    DELIVERY_PROOFS_BUCKET,
    SIGNATURES_BUCKET,
  ]) {
    const { error: uploadError } = await client.storage
      .from(bucket)
      .upload(filePath, blob, {
        cacheControl: '3600',
        upsert: true,
        contentType,
      });
    if (!uploadError) {
      const { data } = client.storage.from(bucket).getPublicUrl(filePath);
      if (data?.publicUrl) return data.publicUrl;
    }
  }

  return dataUrl;
}

export async function uploadOperationalProofPhotoToStorage(
  file: File,
  rentalId: string,
  kind: 'setup' | 'damage' | 'receipt',
): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  const ext =
    file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  const isImage =
    mime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'].includes(ext);

  if (!isImage && !(kind === 'receipt' && isPdf)) {
    throw new Error(
      kind === 'receipt'
        ? 'Formato inválido. Envie uma imagem (JPG, PNG, WEBP) ou PDF.'
        : 'Formato inválido. Envie uma imagem (JPG, PNG ou WEBP).',
    );
  }

  if (file.size > 10 * 1024 * 1024) {
    throw new Error('O arquivo excede o limite de 10 MB.');
  }

  const client = await ensureSupabaseClient();
  if (!client) {
    return readFileAsDataUrl(file);
  }

  const safeRentalId =
    rentalId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || 'rental';
  const safeExt = isPdf ? 'pdf' : ext === 'jpeg' || !ext ? 'jpg' : ext;
  const contentType = isPdf ? 'application/pdf' : mime || 'image/jpeg';
  const filePath = `${safeRentalId}/${kind}_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 6)}.${safeExt}`;

  const { error: uploadError } = await client.storage
    .from(OPERATIONAL_PROOFS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    throw new Error(
      `Erro no Storage (${OPERATIONAL_PROOFS_BUCKET}): ${uploadError.message}`,
    );
  }

  const { data } = client.storage
    .from(OPERATIONAL_PROOFS_BUCKET)
    .getPublicUrl(filePath);
  const publicUrl = data?.publicUrl?.trim() ?? '';
  if (!publicUrl || !publicUrl.startsWith('http')) {
    throw new Error(
      `Não foi possível obter a URL pública do arquivo no bucket ${OPERATIONAL_PROOFS_BUCKET}.`,
    );
  }

  return publicUrl;
}


