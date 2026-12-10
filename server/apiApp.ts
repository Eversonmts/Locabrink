import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import express, { type Express, type Request, type Response } from 'express';

const ALLOWED_ROLES = new Set([
  'admin',
  'vendedor',
  'gerente',
  'operador',
  'entregador',
]);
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

function getServerSupabaseEnv() {
  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '';
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  const isPlaceholderUrl =
    !url || url.includes('seu-projeto.supabase.co') || !/^https?:\/\//i.test(url);
  const isPlaceholderAnon =
    !anonKey || anonKey.includes('sua-chave-anon');
  const isPlaceholderService =
    !serviceRoleKey ||
    serviceRoleKey.includes('sua-chave-service-role') ||
    serviceRoleKey.includes('sua_chave_service_role');

  return {
    url: isPlaceholderUrl ? '' : url,
    anonKey: isPlaceholderAnon ? '' : anonKey,
    hasUrl: !isPlaceholderUrl,
    hasAnonKey: !isPlaceholderAnon,
    hasServiceRoleKey: !isPlaceholderService,
    serviceRoleKey: isPlaceholderService ? '' : serviceRoleKey,
  };
}

function createSupabaseAdmin(): SupabaseClient | null {
  const env = getServerSupabaseEnv();
  if (!env.url || !env.serviceRoleKey) {
    return null;
  }
  return createClient(env.url, env.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

async function getCallerProfile(
  req: Request,
  supabaseAdmin: SupabaseClient,
): Promise<{
  userId: string;
  email: string;
  fullName: string;
  role: string;
  active: boolean;
} | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const { data: userData, error: userError } =
    await supabaseAdmin.auth.getUser(token);
  if (userError || !userData.user) {
    return null;
  }

  const { data: profileRow, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, email, role, active')
    .eq('id', userData.user.id)
    .maybeSingle();

  const fallbackName =
    typeof userData.user.user_metadata?.full_name === 'string' &&
    userData.user.user_metadata.full_name.trim()
      ? userData.user.user_metadata.full_name.trim()
      : (userData.user.email?.split('@')[0] ?? 'Administrador');

  if (profileError || !profileRow) {
    const appRole =
      typeof userData.user.app_metadata?.role === 'string'
        ? userData.user.app_metadata.role
        : 'operador';
    return {
      userId: userData.user.id,
      email: userData.user.email ?? '',
      fullName: fallbackName,
      role: appRole,
      active: true,
    };
  }

  return {
    userId: String(profileRow.id),
    email: String(profileRow.email),
    fullName:
      typeof profileRow.full_name === 'string' && profileRow.full_name.trim()
        ? profileRow.full_name.trim()
        : fallbackName,
    role: String(profileRow.role),
    active: Boolean(profileRow.active),
  };
}

const INFINITEPAY_LINKS_URL = 'https://api.checkout.infinitepay.io/links';
const INFINITEPAY_CHECK_URL = 'https://api.checkout.infinitepay.io/payment_check';

interface PendingInfinitePayOrder {
  rentalId: string;
  mode: 'deposit' | 'full';
  amountCents: number;
  createdAt: number;
}

const pendingInfinitePayOrders = new Map<string, PendingInfinitePayOrder>();

function normalizeInfinitePayHandle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^\$+/, '');
}

function isValidInfinitePayHandle(handle: string): boolean {
  return /^[a-zA-Z0-9._-]{2,80}$/.test(handle);
}

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{3,100}$/.test(value.trim());
}

function formatE164BrazilPhone(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) return undefined;
  if (digits.startsWith('55') && digits.length >= 12) {
    return `+${digits}`;
  }
  return `+55${digits}`;
}

function getSafeRequestOrigin(req: Request): string {
  const rawProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
      : req.protocol;
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
  const rawHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.get('host')?.trim()) || 'localhost:3000';
  const safeHost = /^[a-zA-Z0-9.:-]+$/.test(rawHost) ? rawHost : 'localhost:3000';
  return `${proto}://${safeHost}`;
}

interface ResolvedInfinitePayCredentials {
  enabled: boolean;
  handle: string;
  apiKey: string;
  source: 'env' | 'supabase' | 'client' | 'none';
}

async function resolveInfinitePayCredentials(
  supabaseAdmin: SupabaseClient | null,
  fallback?: { enabled?: boolean; handle?: string; apiKey?: string },
): Promise<ResolvedInfinitePayCredentials> {
  const envHandle = normalizeInfinitePayHandle(process.env.INFINITEPAY_HANDLE);
  const envApiKey = (process.env.INFINITEPAY_API_KEY || '').trim();

  if (envHandle || envApiKey) {
    return {
      enabled: true,
      handle: envHandle,
      apiKey: envApiKey,
      source: 'env',
    };
  }

  if (supabaseAdmin) {
    try {
      const { data } = await supabaseAdmin
        .from('settings')
        .select(
          'payment_gateways_config, infinitepay_handle, infinitepay_api_key, enable_infinitepay, active_payment_methods',
        )
        .limit(1)
        .maybeSingle();

      if (data) {
        const ipCfg = (
          data.payment_gateways_config as
            | {
                infinitepay?: {
                  enabled?: boolean;
                  infinite_tap_handle?: string;
                  api_key?: string;
                };
              }
            | null
        )?.infinitepay;

        const activeMethods = data.active_payment_methods as
          | { infinitepay_checkout?: boolean }
          | null
          | undefined;

        const handle = normalizeInfinitePayHandle(
          ipCfg?.infinite_tap_handle || data.infinitepay_handle || '',
        );
        const apiKey = String(
          ipCfg?.api_key || data.infinitepay_api_key || '',
        ).trim();
        const enabled = Boolean(
          activeMethods?.infinitepay_checkout ??
            ipCfg?.enabled ??
            data.enable_infinitepay,
        );

        if (handle || apiKey || enabled) {
          return {
            enabled,
            handle,
            apiKey,
            source: 'supabase',
          };
        }
      }
    } catch {
      // ignore settings lookup failure and check fallback
    }
  }

  const fbHandle = normalizeInfinitePayHandle(fallback?.handle);
  const fbApiKey = typeof fallback?.apiKey === 'string' ? fallback.apiKey.trim() : '';
  const fbEnabled = Boolean(fallback?.enabled);

  if (fbHandle || fbApiKey) {
    return {
      enabled: fbEnabled,
      handle: fbHandle,
      apiKey: fbApiKey,
      source: 'client',
    };
  }

  return {
    enabled: false,
    handle: '',
    apiKey: '',
    source: 'none',
  };
}

function resolveModeFromOrderNsu(orderNsu: string): 'deposit' | 'full' {
  const cached = pendingInfinitePayOrders.get(orderNsu);
  if (cached) return cached.mode;
  return orderNsu.includes('_full_') ? 'full' : 'deposit';
}

function resolveRentalIdFromOrderNsu(orderNsu: string): string | null {
  const cached = pendingInfinitePayOrders.get(orderNsu);
  return cached?.rentalId ?? null;
}

async function fetchInfinitePay(
  endpoint: string,
  payload: Record<string, unknown>,
  creds: ResolvedInfinitePayCredentials,
  timeoutMs = 10000,
): Promise<globalThis.Response> {
  const cleanPayload: Record<string, unknown> = {
    ...payload,
    ...(creds.handle ? { handle: creds.handle } : {}),
  };

  const hasNonPlaceholderKey =
    Boolean(creds.apiKey) && !/^inf_live_0+$/.test(creds.apiKey);

  if (hasNonPlaceholderKey) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': creds.apiKey,
      },
      body: JSON.stringify(cleanPayload),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if ((res.status === 401 || res.status === 403) && creds.handle) {
      return fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(cleanPayload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    }

    return res;
  }

  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(cleanPayload),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export function createApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');

  const jsonParser = express.json({ limit: '1mb' });
  app.use((req, res, next) => {
    if (req.body !== undefined) {
      next();
      return;
    }
    jsonParser(req, res, next);
  });

  app.get('/api/supabase/public-config', (_req: Request, res: Response) => {
    const env = getServerSupabaseEnv();
    return res.status(200).json({
      configured: env.hasUrl && env.hasAnonKey,
      url: env.url || null,
      anonKey: env.anonKey || null,
    });
  });

  app.get('/api/supabase/status', async (_req: Request, res: Response) => {
    const env = getServerSupabaseEnv();
    const supabaseAdmin = createSupabaseAdmin();

    if (!supabaseAdmin) {
      return res.status(200).json({
        hasUrl: env.hasUrl,
        hasAnonKey: env.hasAnonKey,
        hasServiceRoleKey: env.hasServiceRoleKey,
        connected: false,
        authAdminOk: false,
        adminCount: 0,
        profileCount: 0,
        tables: DIAGNOSTIC_TABLES.map((name) => ({
          name,
          ok: false,
          count: null,
          error: env.hasUrl
            ? 'SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.'
            : 'Variáveis do Supabase não configuradas.',
        })),
        buckets: DIAGNOSTIC_BUCKETS.map((name) => ({
          name,
          ok: false,
          public: null,
        })),
        checkedAt: new Date().toISOString(),
      });
    }

    try {
      const anonClient = env.hasAnonKey
        ? createClient(env.url, env.anonKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          })
        : null;

      const [authListRes, bucketsRes, openApiRes, ...tableResults] =
        await Promise.all([
          supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1 }),
          supabaseAdmin.storage.listBuckets(),
          fetch(`${env.url}/rest/v1/`, {
            headers: {
              apikey: env.serviceRoleKey,
              Authorization: `Bearer ${env.serviceRoleKey}`,
            },
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          ...DIAGNOSTIC_TABLES.map(async (tableName) => {
            const countSelect = tableName === 'toys' ? 'id' : '*';
            const [{ count, error }, anonRes] = await Promise.all([
              supabaseAdmin
                .from(tableName)
                .select(countSelect, { count: 'exact', head: true }),
              anonClient
                ? anonClient
                    .from(tableName)
                    .select(countSelect, { count: 'exact', head: true })
                : Promise.resolve({ count: null, error: null }),
            ]);
            return {
              name: tableName,
              ok: !error,
              count: error ? null : (count ?? 0),
              anonCount: anonRes.error ? null : (anonRes.count ?? 0),
              anonError: anonRes.error?.message ?? null,
              error: error ? error.message : null,
            };
          }),
        ]);

      const schemaTables: Record<string, string[]> = {};
      if (
        openApiRes &&
        typeof openApiRes === 'object' &&
        'definitions' in openApiRes &&
        openApiRes.definitions &&
        typeof openApiRes.definitions === 'object'
      ) {
        for (const [tableName, def] of Object.entries(
          openApiRes.definitions as Record<
            string,
            { properties?: Record<string, unknown> }
          >,
        )) {
          schemaTables[tableName] = Object.keys(def.properties ?? {});
        }
      }

      const bucketList = bucketsRes.data ?? [];
      const buckets = DIAGNOSTIC_BUCKETS.map((bucketName) => {
        const found = bucketList.find(
          (b) => b.name === bucketName || b.id === bucketName,
        );
        return {
          name: bucketName,
          ok: Boolean(found),
          public: found ? Boolean(found.public) : null,
        };
      });

      let adminCount = 0;
      let profileCount = 0;
      const profilesDiag = tableResults.find((t) => t.name === 'profiles');
      if (profilesDiag?.ok) {
        profileCount = profilesDiag.count ?? 0;
        const { count: admins } = await supabaseAdmin
          .from('profiles')
          .select('*', { count: 'exact', head: true })
          .eq('role', 'admin')
          .eq('active', true);
        adminCount = admins ?? 0;
      }

      const authAdminOk = !authListRes.error;
      const coreTablesOk = tableResults
        .filter((t) => t.name !== 'profiles')
        .every((t) => t.ok);

      return res.status(200).json({
        hasUrl: env.hasUrl,
        hasAnonKey: env.hasAnonKey,
        hasServiceRoleKey: env.hasServiceRoleKey,
        connected: authAdminOk && coreTablesOk,
        authAdminOk,
        authError: authListRes.error?.message ?? null,
        adminCount,
        profileCount,
        tables: tableResults,
        buckets,
        schemaTables,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(500).json({
        hasUrl: env.hasUrl,
        hasAnonKey: env.hasAnonKey,
        hasServiceRoleKey: env.hasServiceRoleKey,
        connected: false,
        authAdminOk: false,
        adminCount: 0,
        profileCount: 0,
        tables: [],
        buckets: [],
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao diagnosticar conexão com o Supabase.',
        checkedAt: new Date().toISOString(),
      });
    }
  });

  app.get('/api/admin/session', async (req: Request, res: Response) => {
    const supabaseAdmin = createSupabaseAdmin();
    if (!supabaseAdmin) {
      return res.status(503).json({
        error:
          'Servidor sem SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY configurada.',
      });
    }

    try {
      const caller = await getCallerProfile(req, supabaseAdmin);
      if (!caller) {
        return res.status(401).json({
          error: 'Sessão não autenticada ou token expirado.',
        });
      }

      if (!caller.active) {
        return res.status(403).json({
          error: 'Esta conta administrativa está desativada.',
        });
      }

      if (caller.role !== 'admin') {
        return res.status(403).json({
          error:
            'Acesso restrito a administradores. Seu usuário não possui perfil admin.',
        });
      }

      return res.status(200).json({
        authenticated: true,
        user: {
          id: caller.userId,
          email: caller.email,
          full_name: caller.fullName,
          role: caller.role,
          active: caller.active,
        },
      });
    } catch (err) {
      return res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erro interno ao validar sessão administrativa.',
      });
    }
  });

  app.get('/api/admin/users', async (req: Request, res: Response) => {
    const supabaseAdmin = createSupabaseAdmin();
    if (!supabaseAdmin) {
      return res.status(503).json({
        error:
          'Servidor sem SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY configurada.',
      });
    }

    try {
      const caller = await getCallerProfile(req, supabaseAdmin);
      if (!caller || !caller.active || !['admin', 'gerente'].includes(caller.role)) {
        return res.status(401).json({
          error: 'Faça login como administrador no Supabase para listar a equipe.',
        });
      }

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, email, phone, role, active, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        return res.status(400).json({ error: error.message });
      }

      return res.status(200).json({ users: data ?? [] });
    } catch (err) {
      return res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Erro interno ao listar usuários.',
      });
    }
  });

  const handleCreateTeamUser = async (req: Request, res: Response) => {
    const supabaseAdmin = createSupabaseAdmin();
    if (!supabaseAdmin) {
      return res.status(503).json({
        error:
          'Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis de ambiente do servidor.',
      });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const fullName =
      typeof body.full_name === 'string' ? body.full_name.trim() : '';
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const role = typeof body.role === 'string' ? body.role.trim() : '';
    const phone =
      typeof body.phone === 'string' && body.phone.trim()
        ? body.phone.trim().slice(0, 30)
        : null;

    if (!email || !fullName || !role) {
      return res.status(400).json({
        error: 'Nome completo, e-mail e perfil de acesso são obrigatórios.',
      });
    }

    if (fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({
        error: 'O nome completo deve ter entre 2 e 120 caracteres.',
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: 'Informe um e-mail válido.',
      });
    }

    if (password && (password.length < 6 || password.length > 128)) {
      return res.status(400).json({
        error: 'A senha deve ter entre 6 e 128 caracteres.',
      });
    }

    if (!ALLOWED_ROLES.has(role)) {
      return res.status(400).json({
        error: 'Perfil de acesso inválido.',
      });
    }

    try {
      const { count: existingAdminCount, error: countError } = await supabaseAdmin
        .from('profiles')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'admin');

      if (countError) {
        return res.status(400).json({
          error: `Tabela public.profiles indisponível (${countError.message}). Execute o supabase/schema.sql no Supabase.`,
        });
      }

      const isBootstrap = (existingAdminCount ?? 0) === 0;
      if (isBootstrap) {
        if (role !== 'admin') {
          return res.status(400).json({
            error:
              'O primeiro usuário cadastrado na base deve possuir o perfil Administrador (admin).',
          });
        }
      } else {
        const caller = await getCallerProfile(req, supabaseAdmin);
        if (!caller || !caller.active || caller.role !== 'admin') {
          return res.status(403).json({
            error:
              'Apenas administradores autenticados podem cadastrar novos membros da equipe.',
          });
        }
      }

      const { data: authUser, error: authError } =
        await supabaseAdmin.auth.admin.createUser({
          email,
          ...(password ? { password } : {}),
          email_confirm: true,
          user_metadata: { full_name: fullName, role },
        });

      if (authError || !authUser.user) {
        return res.status(400).json({
          error: authError?.message || 'Erro ao criar conta no Auth.',
        });
      }

      const { data: profileData, error: profileError } = await supabaseAdmin
        .from('profiles')
        .upsert({
          id: authUser.user.id,
          full_name: fullName,
          email,
          phone,
          role,
          active: true,
        })
        .select('id, full_name, email, phone, role, active, created_at')
        .single();

      if (profileError) {
        return res.status(400).json({
          error:
            'Usuário criado no Auth, mas falhou ao registrar na tabela profiles.',
        });
      }

      return res.status(200).json({
        success: true,
        bootstrap: isBootstrap,
        user: profileData ?? {
          id: authUser.user.id,
          email: authUser.user.email,
          full_name: fullName,
          phone,
          role,
          active: true,
        },
      });
    } catch (err) {
      return res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Erro interno no servidor.',
      });
    }
  };

  app.post('/api/admin/users', handleCreateTeamUser);
  app.post('/api/admin/create-user', handleCreateTeamUser);

  app.patch('/api/admin/users/:id', async (req: Request, res: Response) => {
    const supabaseAdmin = createSupabaseAdmin();
    if (!supabaseAdmin) {
      return res.status(503).json({
        error:
          'Servidor sem SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY configurada.',
      });
    }

    const rawId = req.params.id;
    const targetId = (Array.isArray(rawId) ? rawId[0] : rawId)?.trim();
    if (!targetId || !/^[0-9a-f-]{36}$/i.test(targetId)) {
      return res.status(400).json({ error: 'ID de usuário inválido.' });
    }

    try {
      const caller = await getCallerProfile(req, supabaseAdmin);
      if (!caller || !caller.active || caller.role !== 'admin') {
        return res.status(403).json({
          error: 'Apenas administradores autenticados podem alterar perfis.',
        });
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const updates: Record<string, unknown> = {};

      if (typeof body.active === 'boolean') {
        if (targetId === caller.userId && !body.active) {
          return res.status(400).json({
            error: 'Você não pode desativar sua própria conta administrativa.',
          });
        }
        updates.active = body.active;
      }

      if (typeof body.role === 'string' && ALLOWED_ROLES.has(body.role.trim())) {
        updates.role = body.role.trim();
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'Nenhuma alteração válida enviada.' });
      }

      const { data, error } = await supabaseAdmin
        .from('profiles')
        .update(updates)
        .eq('id', targetId)
        .select('id, full_name, email, phone, role, active, created_at')
        .single();

      if (error) {
        return res.status(400).json({ error: error.message });
      }

      return res.status(200).json({ success: true, user: data });
    } catch (err) {
      return res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Erro interno ao atualizar usuário.',
      });
    }
  });

  app.delete('/api/admin/users/:id', async (req: Request, res: Response) => {
    const supabaseAdmin = createSupabaseAdmin();
    if (!supabaseAdmin) {
      return res.status(503).json({
        error:
          'Servidor sem SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY configurada.',
      });
    }

    const rawId = req.params.id;
    const targetId = (Array.isArray(rawId) ? rawId[0] : rawId)?.trim();
    if (!targetId || !/^[0-9a-f-]{36}$/i.test(targetId)) {
      return res.status(400).json({ error: 'ID de usuário inválido.' });
    }

    try {
      const caller = await getCallerProfile(req, supabaseAdmin);
      if (!caller || !caller.active || caller.role !== 'admin') {
        return res.status(403).json({
          error: 'Apenas administradores autenticados podem excluir usuários.',
        });
      }

      if (targetId === caller.userId) {
        return res.status(400).json({
          error: 'Você não pode excluir sua própria conta administrativa.',
        });
      }

      await supabaseAdmin.from('profiles').delete().eq('id', targetId);
      const { error: deleteAuthError } =
        await supabaseAdmin.auth.admin.deleteUser(targetId);

      if (deleteAuthError) {
        return res.status(400).json({ error: deleteAuthError.message });
      }

      return res.status(200).json({ success: true, deletedId: targetId });
    } catch (err) {
      return res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Erro interno ao excluir usuário.',
      });
    }
  });

  /* --------------------------------------------------------------------------
   * INFINITEPAY CHECKOUT LINKS API (POST https://api.checkout.infinitepay.io/links)
   * -------------------------------------------------------------------------- */
  app.get('/api/payments/infinitepay/status', async (req: Request, res: Response) => {
    const supabaseAdmin = createSupabaseAdmin();
    const creds = await resolveInfinitePayCredentials(supabaseAdmin);
    const origin = getSafeRequestOrigin(req);

    return res.status(200).json({
      configured: Boolean(creds.handle || creds.apiKey),
      enabled: creds.enabled,
      hasHandle: Boolean(creds.handle),
      hasApiKey: Boolean(creds.apiKey),
      handlePreview: creds.handle ? `$${creds.handle}` : null,
      source: creds.source,
      endpoint: INFINITEPAY_LINKS_URL,
      webhookUrl: `${origin}/api/payments/infinitepay/webhook`,
    });
  });

  app.post('/api/payments/infinitepay/test', async (req: Request, res: Response) => {
    const supabaseAdmin = createSupabaseAdmin();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const creds = await resolveInfinitePayCredentials(supabaseAdmin, {
      enabled: true,
      handle: typeof body.handle === 'string' ? body.handle : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
    });

    if (!creds.handle && !creds.apiKey) {
      return res.status(400).json({
        ok: false,
        error:
          'Informe a InfiniteTag (handle) ou a API Key da InfinitePay (ou configure INFINITEPAY_HANDLE / INFINITEPAY_API_KEY no servidor).',
      });
    }

    if (creds.handle && !isValidInfinitePayHandle(creds.handle)) {
      return res.status(400).json({
        ok: false,
        error:
          'InfiniteTag inválida. Use apenas letras, números, ponto, hífen ou sublinhado (ex: $locabrink-festas).',
      });
    }

    try {
      const response = await fetchInfinitePay(
        INFINITEPAY_CHECK_URL,
        {
          order_nsu: 'locabrink_healthcheck',
          transaction_nsu: '00000000-0000-0000-0000-000000000000',
          slug: 'healthcheck',
        },
        creds,
        8000,
      );

      if (response.status === 401 || response.status === 403) {
        return res.status(400).json({
          ok: false,
          status: response.status,
          error:
            'A API InfinitePay recusou a autenticação (verifique a API Key ou a InfiniteTag).',
        });
      }

      if (response.status >= 500) {
        return res.status(502).json({
          ok: false,
          status: response.status,
          error: `Serviço InfinitePay indisponível no momento (HTTP ${response.status}).`,
        });
      }

      return res.status(200).json({
        ok: true,
        status: response.status,
        handlePreview: creds.handle ? `$${creds.handle}` : null,
        hasApiKey: Boolean(creds.apiKey),
        message:
          'Conexão com a API InfinitePay (api.checkout.infinitepay.io) validada com sucesso.',
      });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error:
          err instanceof Error
            ? `Falha de rede ao conectar à InfinitePay: ${err.message}`
            : 'Falha ao testar conexão com a InfinitePay.',
      });
    }
  });

  app.post('/api/payments/infinitepay/create-link', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawRentalId = typeof body.rentalId === 'string' ? body.rentalId.trim() : '';
    const mode = body.mode === 'full' ? 'full' : 'deposit';

    if (!isSafeId(rawRentalId)) {
      return res.status(400).json({ error: 'ID da locação inválido.' });
    }

    const supabaseAdmin = createSupabaseAdmin();
    const creds = await resolveInfinitePayCredentials(
      supabaseAdmin,
      supabaseAdmin
        ? undefined
        : {
            enabled: body.enabled === true,
            handle: typeof body.handle === 'string' ? body.handle : undefined,
            apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
          },
    );

    if (!creds.enabled && creds.source === 'supabase') {
      return res.status(400).json({
        error:
          'A integração InfinitePay está desativada (Standby). Ative-a em Financeiro → Integradores de Pagamento.',
      });
    }

    if (!creds.handle && !creds.apiKey) {
      return res.status(400).json({
        error:
          'Configure a InfiniteTag (handle) ou API Key da InfinitePay em Financeiro → Integradores de Pagamento ou no .env do servidor.',
      });
    }

    if (creds.handle && !isValidInfinitePayHandle(creds.handle)) {
      return res.status(400).json({
        error: 'InfiniteTag (handle) configurada possui formato inválido.',
      });
    }

    let amountCents = 0;
    let itemDescription = `Locação LocaBrink #${rawRentalId.slice(0, 8)}`;
    let customerInfo: { name?: string; email?: string; phone_number?: string } | undefined;

    if (supabaseAdmin) {
      const { data: rentalRow, error: rentalError } = await supabaseAdmin
        .from('rentals')
        .select('id, customer_id, toy_ids, total_price, down_payment, deposit_amount, deposit_percentage, status')
        .eq('id', rawRentalId)
        .maybeSingle();

      if (rentalError) {
        return res.status(400).json({ error: rentalError.message });
      }
      if (!rentalRow) {
        return res.status(404).json({ error: 'Locação não encontrada no banco de dados.' });
      }
      if (rentalRow.status === 'cancelled') {
        return res.status(400).json({ error: 'Não é possível gerar cobrança para locação cancelada.' });
      }

      const totalPrice = Number(rentalRow.total_price ?? 0);
      const depositPct = Number(rentalRow.deposit_percentage ?? 30) > 0
        ? Math.min(100, Number(rentalRow.deposit_percentage ?? 30))
        : 30;
      const downPayment = Number(
        rentalRow.deposit_amount ?? rentalRow.down_payment ?? 0,
      );
      if (!Number.isFinite(totalPrice) || totalPrice <= 0) {
        return res.status(400).json({ error: 'Valor da locação inválido.' });
      }

      const targetAmount =
        mode === 'deposit'
          ? downPayment > 0 && downPayment <= totalPrice
            ? downPayment
            : Number(((totalPrice * depositPct) / 100).toFixed(2))
          : totalPrice;

      amountCents = Math.round(targetAmount * 100);

      const toyIds = Array.isArray(rentalRow.toy_ids)
        ? rentalRow.toy_ids.filter((id): id is string => typeof id === 'string')
        : [];

      const [customerRes, toysRes] = await Promise.all([
        supabaseAdmin
          .from('customers')
          .select('full_name, email, phone')
          .eq('id', rentalRow.customer_id)
          .maybeSingle(),
        toyIds.length > 0
          ? supabaseAdmin.from('toys').select('name').in('id', toyIds)
          : Promise.resolve({ data: [] as Array<{ name: string }> }),
      ]);

      const toyNames = (toysRes.data ?? [])
        .map((t) => String(t.name || '').trim())
        .filter(Boolean);
      const modeLabel = mode === 'deposit' ? `Sinal ${depositPct}%` : 'Quitação Integral';
      const baseSummary =
        toyNames.length > 0
          ? toyNames.slice(0, 3).join(', ') +
            (toyNames.length > 3 ? ` (+${toyNames.length - 3})` : '')
          : `Reserva #${rawRentalId.slice(0, 8)}`;
      itemDescription = `${modeLabel} - ${baseSummary}`.slice(0, 120);

      if (customerRes.data) {
        const name = String(customerRes.data.full_name || '').trim().slice(0, 100);
        const email =
          typeof customerRes.data.email === 'string' &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerRes.data.email.trim())
            ? customerRes.data.email.trim()
            : undefined;
        const phoneNumber = formatE164BrazilPhone(customerRes.data.phone);
        if (name || email || phoneNumber) {
          customerInfo = {
            ...(name ? { name } : {}),
            ...(email ? { email } : {}),
            ...(phoneNumber ? { phone_number: phoneNumber } : {}),
          };
        }
      }
    } else {
      const totalPrice = Number(body.totalPrice ?? 0);
      if (!Number.isFinite(totalPrice) || totalPrice <= 0 || totalPrice > 1000000) {
        return res.status(400).json({ error: 'Valor da locação inválido.' });
      }
      const downPayment = Number(body.downPayment ?? 0);
      const targetAmount =
        mode === 'deposit'
          ? downPayment > 0 && downPayment <= totalPrice
            ? downPayment
            : Number((totalPrice * 0.3).toFixed(2))
          : totalPrice;
      amountCents = Math.round(targetAmount * 100);

      if (typeof body.description === 'string' && body.description.trim()) {
        itemDescription = body.description.trim().slice(0, 120);
      }

      const rawCust = body.customer as Record<string, unknown> | undefined;
      if (rawCust && typeof rawCust === 'object') {
        const name = typeof rawCust.name === 'string' ? rawCust.name.trim().slice(0, 100) : '';
        const email =
          typeof rawCust.email === 'string' &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawCust.email.trim())
            ? rawCust.email.trim()
            : undefined;
        const phoneNumber = formatE164BrazilPhone(rawCust.phone);
        if (name || email || phoneNumber) {
          customerInfo = {
            ...(name ? { name } : {}),
            ...(email ? { email } : {}),
            ...(phoneNumber ? { phone_number: phoneNumber } : {}),
          };
        }
      }
    }

    if (amountCents < 100) {
      return res.status(400).json({
        error: 'O valor mínimo para emissão de link InfinitePay é R$ 1,00.',
      });
    }

    const origin = getSafeRequestOrigin(req);
    const shortRental = rawRentalId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16) || 'rental';
    const orderNsu = `lb_${shortRental}_${mode === 'full' ? 'full' : 'dep'}_${Date.now().toString(36)}`;
    const redirectUrl = `${origin}/sign/${encodeURIComponent(rawRentalId)}?gateway=infinitepay&mode=${mode}`;
    const webhookUrl = `${origin}/api/payments/infinitepay/webhook`;

    const infinitePayPayload: Record<string, unknown> = {
      ...(creds.handle ? { handle: creds.handle } : {}),
      order_nsu: orderNsu,
      redirect_url: redirectUrl,
      webhook_url: webhookUrl,
      items: [
        {
          quantity: 1,
          price: amountCents,
          description: itemDescription,
        },
      ],
      ...(customerInfo ? { customer: customerInfo } : {}),
    };

    try {
      const apiRes = await fetchInfinitePay(
        INFINITEPAY_LINKS_URL,
        infinitePayPayload,
        creds,
        12000,
      );

      const responseData = (await apiRes.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;

      if (!apiRes.ok) {
        const apiErrorMessage =
          (typeof responseData.message === 'string' && responseData.message) ||
          (typeof responseData.error === 'string' && responseData.error) ||
          `InfinitePay retornou erro HTTP ${apiRes.status}.`;
        return res.status(apiRes.status >= 400 && apiRes.status < 500 ? 400 : 502).json({
          error: apiErrorMessage,
        });
      }

      const rawUrl =
        (typeof responseData.url === 'string' && responseData.url) ||
        (typeof responseData.link === 'string' && responseData.link) ||
        (typeof responseData.checkout_url === 'string' && responseData.checkout_url) ||
        '';

      let safeUrl = '';
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === 'https:') {
          safeUrl = parsed.toString();
        }
      } catch {
        safeUrl = '';
      }

      if (!safeUrl) {
        return res.status(502).json({
          error: 'A API InfinitePay não retornou uma URL HTTPS válida de checkout.',
        });
      }

      pendingInfinitePayOrders.set(orderNsu, {
        rentalId: rawRentalId,
        mode,
        amountCents,
        createdAt: Date.now(),
      });

      if (supabaseAdmin) {
        await supabaseAdmin
          .from('rentals')
          .update({
            payment_link_url: safeUrl,
            payment_gateway_id: orderNsu,
            payment_provider: 'infinitepay',
          })
          .eq('id', rawRentalId);
      }

      return res.status(200).json({
        url: safeUrl,
        orderNsu,
        amountCents,
        mode,
        provider: 'infinitepay',
      });
    } catch (err) {
      return res.status(502).json({
        error:
          err instanceof Error
            ? `Erro ao comunicar com a API InfinitePay: ${err.message}`
            : 'Falha ao gerar link de pagamento na InfinitePay.',
      });
    }
  });

  app.post('/api/payments/infinitepay/verify', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawRentalId = typeof body.rentalId === 'string' ? body.rentalId.trim() : '';
    const orderNsu = typeof body.orderNsu === 'string' ? body.orderNsu.trim() : '';
    const transactionNsu =
      typeof body.transactionNsu === 'string' ? body.transactionNsu.trim() : '';
    const slug = typeof body.slug === 'string' ? body.slug.trim() : '';

    if (!isSafeId(rawRentalId) || !orderNsu || !transactionNsu || !slug) {
      return res.status(400).json({
        paid: false,
        error: 'Parâmetros de verificação InfinitePay incompletos.',
      });
    }

    const supabaseAdmin = createSupabaseAdmin();
    const creds = await resolveInfinitePayCredentials(
      supabaseAdmin,
      supabaseAdmin
        ? undefined
        : {
            enabled: true,
            handle: typeof body.handle === 'string' ? body.handle : undefined,
            apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
          },
    );

    if (!creds.handle && !creds.apiKey) {
      return res.status(400).json({
        paid: false,
        error: 'Credenciais InfinitePay não configuradas para verificação.',
      });
    }

    try {
      const apiRes = await fetchInfinitePay(
        INFINITEPAY_CHECK_URL,
        {
          order_nsu: orderNsu,
          transaction_nsu: transactionNsu,
          slug,
        },
        creds,
        10000,
      );

      const checkData = (await apiRes.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;

      if (!apiRes.ok) {
        return res.status(400).json({
          paid: false,
          error:
            (typeof checkData.message === 'string' && checkData.message) ||
            'Não foi possível confirmar o pagamento junto à InfinitePay.',
        });
      }

      const isPaid = Boolean(checkData.paid);
      const mode = resolveModeFromOrderNsu(orderNsu);
      const nextPaymentStatus = mode === 'full' ? 'paid' : 'deposit_paid';

      if (isPaid && supabaseAdmin) {
        await supabaseAdmin
          .from('rentals')
          .update({
            payment_status: nextPaymentStatus,
            status: 'confirmed',
            payment_provider: 'infinitepay',
            payment_gateway_id: orderNsu,
          })
          .eq('id', rawRentalId);

        await supabaseAdmin.from('notifications').insert({
          type: 'pix_paid',
          title:
            mode === 'full'
              ? 'Pagamento Integral InfinitePay Confirmado'
              : 'Sinal InfinitePay Confirmado',
          message: `Pagamento confirmado via InfinitePay para a reserva #${rawRentalId.slice(0, 8)}.`,
          link: `/admin/rentals/${rawRentalId}/edit`,
          rental_id: rawRentalId,
          read: false,
        });
      }

      return res.status(200).json({
        paid: isPaid,
        mode,
        paymentStatus: isPaid ? nextPaymentStatus : null,
        amount: checkData.amount ?? null,
        paidAmount: checkData.paid_amount ?? null,
        captureMethod: checkData.capture_method ?? null,
        installments: checkData.installments ?? null,
      });
    } catch (err) {
      return res.status(502).json({
        paid: false,
        error:
          err instanceof Error
            ? `Erro ao verificar pagamento na InfinitePay: ${err.message}`
            : 'Erro ao consultar status na InfinitePay.',
      });
    }
  });

  app.post('/api/payments/infinitepay/webhook', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const orderNsu = typeof body.order_nsu === 'string' ? body.order_nsu.trim() : '';
    const transactionNsu =
      typeof body.transaction_nsu === 'string' ? body.transaction_nsu.trim() : '';
    const slug =
      (typeof body.invoice_slug === 'string' && body.invoice_slug.trim()) ||
      (typeof body.slug === 'string' && body.slug.trim()) ||
      '';

    if (!orderNsu || !transactionNsu || !slug) {
      return res.status(200).json({ received: true, verified: false });
    }

    const supabaseAdmin = createSupabaseAdmin();
    const creds = await resolveInfinitePayCredentials(supabaseAdmin);

    if (!creds.handle && !creds.apiKey) {
      return res.status(200).json({ received: true, verified: false });
    }

    try {
      const checkRes = await fetchInfinitePay(
        INFINITEPAY_CHECK_URL,
        {
          order_nsu: orderNsu,
          transaction_nsu: transactionNsu,
          slug,
        },
        creds,
        8000,
      );

      const checkData = (await checkRes.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;

      if (checkRes.ok && Boolean(checkData.paid)) {
        const mode = resolveModeFromOrderNsu(orderNsu);
        const nextPaymentStatus = mode === 'full' ? 'paid' : 'deposit_paid';
        let rentalId = resolveRentalIdFromOrderNsu(orderNsu);

        if (!rentalId && supabaseAdmin) {
          const { data: rentalMatch } = await supabaseAdmin
            .from('rentals')
            .select('id')
            .eq('payment_gateway_id', orderNsu)
            .maybeSingle();
          if (rentalMatch?.id) {
            rentalId = String(rentalMatch.id);
          }
        }

        if (rentalId && supabaseAdmin) {
          await supabaseAdmin
            .from('rentals')
            .update({
              payment_status: nextPaymentStatus,
              status: 'confirmed',
              payment_provider: 'infinitepay',
            })
            .eq('id', rentalId);

          await supabaseAdmin.from('notifications').insert({
            type: 'pix_paid',
            title:
              mode === 'full'
                ? 'Pagamento Integral InfinitePay (Webhook)'
                : 'Sinal InfinitePay Confirmado (Webhook)',
            message: `Webhook InfinitePay confirmou pagamento da reserva #${rentalId.slice(0, 8)}.`,
            link: `/admin/rentals/${rentalId}/edit`,
            rental_id: rentalId,
            read: false,
          });
        }

        return res.status(200).json({ received: true, verified: true, paid: true });
      }

      return res.status(200).json({ received: true, verified: false });
    } catch {
      return res.status(200).json({ received: true, verified: false });
    }
  });

  return app;
}
