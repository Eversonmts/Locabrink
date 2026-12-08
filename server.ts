import 'dotenv/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_ROLES = new Set([
  'admin',
  'vendedor',
  'gerente',
  'operador',
  'entregador',
]);
const DIAGNOSTIC_TABLES = [
  'toys',
  'customers',
  'rentals',
  'settings',
  'notifications',
  'profiles',
] as const;
const DIAGNOSTIC_BUCKETS = [
  'toy-photos',
  'signatures',
  'brand-assets',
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
    .select('id, email, role, active')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileError || !profileRow) {
    const metadataRole =
      typeof userData.user.user_metadata?.role === 'string'
        ? userData.user.user_metadata.role
        : 'operador';
    return {
      userId: userData.user.id,
      email: userData.user.email ?? '',
      role: metadataRole,
      active: true,
    };
  }

  return {
    userId: String(profileRow.id),
    email: String(profileRow.email),
    role: String(profileRow.role),
    active: Boolean(profileRow.active),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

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
        ? createClient(env.url, process.env.VITE_SUPABASE_ANON_KEY?.trim() || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || '', {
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
            const [{ count, error }, anonRes] = await Promise.all([
              supabaseAdmin
                .from(tableName)
                .select('*', { count: 'exact', head: true }),
              anonClient
                ? anonClient
                    .from(tableName)
                    .select('*', { count: 'exact', head: true })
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

    if (!email || !password || !fullName || !role) {
      return res.status(400).json({
        error: 'Todos os campos obrigatórios devem ser preenchidos.',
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

    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({
        error: 'A senha deve ter no mínimo 6 caracteres.',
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

      // 1. Cria o usuário diretamente no Auth do Supabase sem deslogar o Admin
      const { data: authUser, error: authError } =
        await supabaseAdmin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: fullName, role },
        });

      if (authError || !authUser.user) {
        return res.status(400).json({
          error: authError?.message || 'Erro ao criar conta no Auth.',
        });
      }

      // 2. Insere/Atualiza o perfil na tabela 'public.profiles'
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

    const targetId = req.params.id?.trim();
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

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`LocaBrink server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
