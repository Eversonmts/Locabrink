import {
  AlertCircle,
  CheckCircle2,
  Database,
  HardDrive,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { maskWhatsAppPhone } from '../../lib/formatters';
import {
  createTeamUser,
  ensureSupabaseClient,
  fetchTeamUsers,
  getSupabaseClient,
  testSupabaseConnection,
  updateTeamUser,
  type SupabaseDiagnosticReport,
} from '../../lib/supabase';
import type { TeamProfile, TeamRole } from '../../types/database';

interface SupabaseConnectionPanelProps {
  onOpenSqlTab: () => void;
  onSyncAllData?: () => Promise<void>;
}

const ROLE_LABELS: Record<TeamRole, string> = {
  admin: 'Administrador',
  vendedor: 'Vendedor',
  gerente: 'Gerente',
  operador: 'Operador',
  entregador: 'Entregador / Monitor',
};

export function SupabaseConnectionPanel({
  onOpenSqlTab,
  onSyncAllData,
}: SupabaseConnectionPanelProps) {
  const [report, setReport] = useState<SupabaseDiagnosticReport | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Sessão Supabase Auth (sem senha e sem código, via link no e-mail)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginLinkSentTo, setLoginLinkSentTo] = useState<string | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  // Equipe (public.profiles via /api/admin/users)
  const [teamUsers, setTeamUsers] = useState<TeamProfile[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  // Formulário de cadastro de usuário
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<TeamRole>('operador');
  const [isCreatingUser, setIsCreatingUser] = useState(false);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const runTest = useCallback(async () => {
    setIsTesting(true);
    try {
      const nextReport = await testSupabaseConnection();
      setReport(nextReport);
      if (nextReport.adminCount === 0) {
        setRole('admin');
      }
    } finally {
      setIsTesting(false);
    }
  }, []);

  const loadTeam = useCallback(async (token: string) => {
    setIsLoadingUsers(true);
    setUsersError(null);
    try {
      const users = await fetchTeamUsers(token);
      setTeamUsers(users);
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : 'Erro ao carregar equipe.',
      );
    } finally {
      setIsLoadingUsers(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      await runTest();
      const supabase = await ensureSupabaseClient();
      if (!active || !supabase) return;

      const { data } = await supabase.auth.getSession();
      if (!active) return;
      const sess = data.session;
      setAccessToken(sess?.access_token ?? null);
      setSessionEmail(sess?.user?.email ?? null);
      if (sess?.access_token) {
        void loadTeam(sess.access_token);
      }

      const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSess) => {
        setAccessToken(nextSess?.access_token ?? null);
        setSessionEmail(nextSess?.user?.email ?? null);
        if (nextSess?.access_token) {
          void loadTeam(nextSess.access_token);
        } else {
          setTeamUsers([]);
        }
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [runTest, loadTeam]);

  const handleSyncNow = async () => {
    if (!onSyncAllData) return;
    setIsSyncing(true);
    setSyncNotice(null);
    try {
      await onSyncAllData();
      setSyncNotice('Dados sincronizados com o Supabase com sucesso.');
      window.setTimeout(() => setSyncNotice(null), 3000);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) {
      setLoginError(
        'Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY antes de autenticar.',
      );
      return;
    }

    const cleanEmail = (loginLinkSentTo ?? loginEmail).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLoginError('Informe um e-mail válido.');
      return;
    }

    setIsSigningIn(true);
    setLoginError(null);
    setLoginNotice(null);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${window.location.origin}/admin`,
        },
      });
      if (error) {
        setLoginError(error.message);
        return;
      }
      setLoginLinkSentTo(cleanEmail);
      setLoginNotice(
        `Link de acesso enviado para ${cleanEmail}. Clique no link no seu e-mail para autenticar.`,
      );
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'Falha ao enviar link de acesso.',
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setTeamUsers([]);
    await runTest();
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);
    setIsCreatingUser(true);

    try {
      const result = await createTeamUser(
        {
          full_name: fullName.trim(),
          email: email.trim(),
          role: report?.adminCount === 0 ? 'admin' : role,
          phone: phone.trim() || undefined,
        },
        accessToken,
      );

      setCreateSuccess(
        result.bootstrap
          ? `Administrador inicial ${result.user?.email ?? email} criado com sucesso! Entre usando o e-mail acima.`
          : `Usuário ${result.user?.full_name ?? fullName} criado no Auth e na tabela profiles.`,
      );
      setFullName('');
      setEmail('');
      setPhone('');

      await runTest();
      if (accessToken) {
        await loadTeam(accessToken);
      }
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Erro ao cadastrar usuário.',
      );
    } finally {
      setIsCreatingUser(false);
    }
  };

  const handleToggleUserActive = async (member: TeamProfile) => {
    if (!accessToken) return;
    try {
      const res = await updateTeamUser(
        member.id,
        { active: !member.active },
        accessToken,
      );
      if (res.user) {
        setTeamUsers((prev) =>
          prev.map((u) => (u.id === member.id ? res.user! : u)),
        );
      }
    } catch (err) {
      setUsersError(
        err instanceof Error ? err.message : 'Erro ao atualizar perfil.',
      );
    }
  };

  const isBootstrapMode = (report?.adminCount ?? 0) === 0;
  const canSubmitNewUser = Boolean(
    (report?.hasServiceRoleKey && (isBootstrapMode || accessToken)) ||
      (report?.clientReachable && accessToken),
  );

  return (
    <div className="space-y-6">
      {/* Bloco 1: Diagnóstico de Conexão Cliente + Servidor */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Diagnóstico de Conexão Supabase
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Verificação em tempo real das variáveis de ambiente, Auth Admin, tabelas PostgreSQL e buckets de Storage.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {report?.clientReachable && onSyncAllData && (
              <button
                type="button"
                onClick={() => void handleSyncNow()}
                disabled={isSyncing}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                />
                <span>{isSyncing ? 'Sincronizando...' : 'Sincronizar Dados'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void runTest()}
              disabled={isTesting}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Database className="h-3.5 w-3.5" />
              <span>
                {isTesting ? 'Testando conexão...' : 'Testar Conexão Agora'}
              </span>
            </button>
          </div>
        </div>

        <div className="space-y-6 p-6">
          {syncNotice && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{syncNotice}</span>
            </div>
          )}

          {/* Status das Variáveis (sem exposição de segredos) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="border-b border-slate-100 pb-3 md:border-b-0 md:border-r md:pr-4 md:pb-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                <span>URL do Projeto</span>
              </div>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium">
                {report?.hasUrl ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-700">
                      Configurada (VITE_SUPABASE_URL / SUPABASE_URL)
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-4 w-4 text-amber-600" />
                    <span className="text-amber-700">
                      Pendente nas variáveis de ambiente
                    </span>
                  </>
                )}
              </p>
            </div>

            <div className="border-b border-slate-100 pb-3 md:border-b-0 md:border-r md:pr-4 md:pb-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <Database className="h-3.5 w-3.5 text-slate-400" />
                <span>Chave Pública (Anon Key)</span>
              </div>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium">
                {report?.clientReachable ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-700 tabular-nums">
                      Conectado ({report.clientLatencyMs ?? 0} ms)
                    </span>
                  </>
                ) : report?.hasAnonKey ? (
                  <>
                    <AlertCircle className="h-4 w-4 text-[#ef4444]" />
                    <span className="text-[#ef4444]">
                      {report.clientError || 'Falha ao consultar tabela toys'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-4 w-4 text-amber-600" />
                    <span className="text-amber-700">
                      VITE_SUPABASE_ANON_KEY não definida
                    </span>
                  </>
                )}
              </p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
                <span>Service Role (Servidor Express)</span>
              </div>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium">
                {report?.authAdminOk ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span className="text-emerald-700">
                      Auth Admin operacional
                    </span>
                  </>
                ) : report?.hasServiceRoleKey ? (
                  <>
                    <AlertCircle className="h-4 w-4 text-[#ef4444]" />
                    <span className="text-[#ef4444]">
                      {report.authError || 'Chave Service Role inválida'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-4 w-4 text-amber-600" />
                    <span className="text-amber-700">
                      SUPABASE_SERVICE_ROLE_KEY pendente
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Instrução objetiva quando faltar env var */}
          {(!report?.hasUrl ||
            !report?.hasAnonKey ||
            !report?.hasServiceRoleKey) && (
            <div className="border-t border-slate-200 pt-4 text-xs text-slate-600">
              <p className="font-semibold text-slate-900">
                Como conectar seu projeto Supabase:
              </p>
              <p className="mt-1 leading-relaxed">
                Adicione as variáveis{' '}
                <code className="font-mono text-slate-900">
                  VITE_SUPABASE_URL
                </code>
                ,{' '}
                <code className="font-mono text-slate-900">
                  VITE_SUPABASE_ANON_KEY
                </code>
                ,{' '}
                <code className="font-mono text-slate-900">SUPABASE_URL</code> e{' '}
                <code className="font-mono text-slate-900">
                  SUPABASE_SERVICE_ROLE_KEY
                </code>{' '}
                nas configurações de Secrets do ambiente (ou arquivo{' '}
                <code className="font-mono text-slate-900">.env</code>) e
                execute o script SQL completo no SQL Editor do Supabase.
              </p>
              <button
                type="button"
                onClick={onOpenSqlTab}
                className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563eb] hover:text-[#1d4ed8]"
              >
                <Database className="h-3.5 w-3.5" />
                <span>Abrir Script SQL (supabase/schema.sql)</span>
              </button>
            </div>
          )}

          {/* Tabelas e Buckets verificados */}
          {report && report.tables.length > 0 && (
            <div className="grid grid-cols-1 gap-6 border-t border-slate-200 pt-5 lg:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-700">
                  Tabelas do Banco (PostgreSQL)
                </h3>
                <div className="mt-2.5 divide-y divide-slate-100 border-t border-slate-100">
                  {report.tables.map((table) => (
                    <div
                      key={table.name}
                      className="flex items-center justify-between py-2 text-xs"
                    >
                      <span className="font-mono font-medium text-slate-800">
                        public.{table.name}
                      </span>
                      {table.ok ? (
                        <span className="flex items-center gap-1.5 font-medium text-emerald-700 tabular-nums">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{table.count ?? 0} registro(s)</span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-[#ef4444]">
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>Ausente ou bloqueada</span>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-700">
                  Buckets de Armazenamento (Storage)
                </h3>
                <div className="mt-2.5 divide-y divide-slate-100 border-t border-slate-100">
                  {report.buckets.map((bucket) => (
                    <div
                      key={bucket.name}
                      className="flex items-center justify-between py-2 text-xs"
                    >
                      <span className="flex items-center gap-2 font-mono font-medium text-slate-800">
                        <HardDrive className="h-3.5 w-3.5 text-slate-400" />
                        <span>{bucket.name}</span>
                      </span>
                      {bucket.ok ? (
                        <span className="flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {bucket.public ? 'Ativo · Público' : 'Ativo · Privado'}
                          </span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-amber-700">
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>Bucket não criado</span>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Bloco 2: Sessão Supabase Auth + Gestão de Equipe (/api/admin/users) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Sessão Administrativa (Supabase Auth)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Autentique sua conta de operador para gravar alterações protegidas por RLS e gerenciar usuários da equipe.
            </p>
          </div>

          <div className="p-6">
            {sessionEmail ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      Sessão conectada
                    </p>
                    <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                      {sessionEmail}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sair</span>
                  </button>
                </div>

                {/* Lista da Equipe */}
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      <span>Membros Cadastrados (public.profiles)</span>
                    </h3>
                    {accessToken && (
                      <button
                        type="button"
                        onClick={() => void loadTeam(accessToken)}
                        disabled={isLoadingUsers}
                        className="text-xs font-semibold text-[#2563eb] hover:text-[#1d4ed8]"
                      >
                        {isLoadingUsers ? 'Atualizando...' : 'Atualizar'}
                      </button>
                    )}
                  </div>

                  {usersError && (
                    <p className="mt-2 text-xs text-[#ef4444]">{usersError}</p>
                  )}

                  {teamUsers.length === 0 && !usersError ? (
                    <p className="mt-3 text-xs text-slate-500">
                      Nenhum membro carregado. Use o formulário ao lado para cadastrar usuários na equipe.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                      {teamUsers.map((member) => (
                        <div
                          key={member.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {member.full_name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {member.email} · {ROLE_LABELS[member.role]}
                              {member.phone ? ` · ${member.phone}` : ''}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleToggleUserActive(member)}
                            className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              member.active
                                ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            {member.active ? 'Ativo' : 'Inativo'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div>
                  <label
                    htmlFor="supabase_login_email"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    E-mail do Operador
                  </label>
                  <input
                    id="supabase_login_email"
                    type="email"
                    required
                    disabled={Boolean(loginLinkSentTo)}
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="admin@locabrink.com.br"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                {loginNotice && (
                  <p className="text-xs font-medium text-emerald-700">
                    {loginNotice}
                  </p>
                )}

                {loginError && (
                  <p className="text-xs font-medium text-[#ef4444]">
                    {loginError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={isSigningIn || !report?.hasAnonKey}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563eb] px-4 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 whitespace-nowrap"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    <span>
                      {isSigningIn
                        ? 'Enviando...'
                        : loginLinkSentTo
                          ? 'Reenviar link de acesso'
                          : 'Enviar link de acesso'}
                    </span>
                  </button>
                  {loginLinkSentTo && (
                    <button
                      type="button"
                      onClick={() => {
                        setLoginLinkSentTo(null);
                        setLoginNotice(null);
                      }}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                    >
                      Trocar e-mail
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </section>

        {/* Formulário: Criar Usuário na Equipe (/api/admin/users) */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {isBootstrapMode
                ? 'Criar Primeiro Administrador'
                : 'Cadastrar Membro da Equipe'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Cria a conta diretamente no Supabase Auth e registra o perfil em{' '}
              <code className="font-mono text-slate-700">public.profiles</code>{' '}
              via servidor sem encerrar sua sessão atual.
            </p>
          </div>

          <form onSubmit={handleCreateUser} className="space-y-4 p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="team_full_name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nome Completo *
                </label>
                <input
                  id="team_full_name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex: Mariana Oliveira"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="team_phone"
                  className="block text-xs font-semibold text-slate-700"
                >
                  WhatsApp / Telefone
                </label>
                <input
                  id="team_phone"
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(maskWhatsAppPhone(e.target.value))}
                  placeholder="(11) 99999-0000"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="team_email"
                  className="block text-xs font-semibold text-slate-700"
                >
                  E-mail de Acesso *
                </label>
                <input
                  id="team_email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="equipe@locabrink.com.br"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="team_role"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Perfil de Acesso *
                </label>
                <select
                  id="team_role"
                  value={isBootstrapMode ? 'admin' : role}
                  disabled={isBootstrapMode}
                  onChange={(e) => setRole(e.target.value as TeamRole)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="vendedor">Vendedor (vendedor)</option>
                  <option value="entregador">Entregador / Montagem</option>
                  <option value="gerente">Gerente (gerente)</option>
                  <option value="operador">Operador (operador)</option>
                  <option value="admin">Administrador (admin)</option>
                </select>
              </div>
            </div>

            <p className="text-xs text-slate-500">
              Acesso sem senha e sem código: o membro entra clicando no link enviado para o e-mail cadastrado pelo Supabase Auth.
            </p>

            {createError && (
              <div
                role="alert"
                className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-3.5 py-2.5 text-xs font-medium text-[#ef4444]"
              >
                {createError}
              </div>
            )}

            {createSuccess && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                {createSuccess}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-slate-500">
                {!report?.hasServiceRoleKey
                  ? accessToken
                    ? 'Modo direto via Supabase Auth (sem Service Role)'
                    : 'Faça login ou configure SUPABASE_SERVICE_ROLE_KEY'
                  : isBootstrapMode
                    ? 'Modo inicial: cria o primeiro administrador'
                    : accessToken
                      ? 'Autorizado via sessão Admin'
                      : 'Faça login como Admin ao lado para cadastrar'}
              </span>

              <button
                type="submit"
                disabled={isCreatingUser || !canSubmitNewUser}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563eb] px-4 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>
                  {isCreatingUser ? 'Cadastrando...' : 'Criar Usuário'}
                </span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
