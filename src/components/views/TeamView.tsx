import {
  AlertCircle,
  CheckCircle2,
  Search,
  Shield,
  ShoppingBag,
  Trash2,
  Truck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { maskWhatsAppPhone } from '../../lib/formatters';
import {
  createTeamUser,
  deleteTeamUser,
  ensureSupabaseClient,
  fetchTeamUsers,
  testSupabaseConnection,
  updateTeamUser,
} from '../../lib/supabase';
import type { TeamProfile, TeamRole } from '../../types/database';

interface TeamViewProps {
  onOpenSupabaseSettings?: () => void;
}

const ROLE_META: Record<
  TeamRole,
  { label: string; colorClass: string }
> = {
  admin: { label: 'Administrador', colorClass: 'text-[#2563eb]' },
  vendedor: { label: 'Vendedor', colorClass: 'text-emerald-700' },
  gerente: { label: 'Gerente', colorClass: 'text-indigo-700' },
  operador: { label: 'Operador', colorClass: 'text-slate-700' },
  entregador: { label: 'Entregador / Montagem', colorClass: 'text-amber-700' },
};

export function TeamView({ onOpenSupabaseSettings }: TeamViewProps) {
  const [team, setTeam] = useState<TeamProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [adminCount, setAdminCount] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | TeamRole>('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Form states
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<TeamRole>('vendedor');
  const [errorMessage, setErrorMessage] = useState('');

  const fetchTeam = useCallback(async (tokenOverride?: string | null) => {
    setLoading(true);
    setBannerError(null);
    const supabase = await ensureSupabaseClient();

    try {
      const diag = await testSupabaseConnection();
      setAdminCount(diag.adminCount);
      if (diag.adminCount === 0) {
        setRole('admin');
      }

      if (!supabase) {
        setTeam([]);
        return;
      }

      const activeToken =
        tokenOverride ??
        (await supabase.auth.getSession()).data.session?.access_token ??
        null;

      if (activeToken) {
        try {
          const serverUsers = await fetchTeamUsers(activeToken);
          setTeam(serverUsers);
          return;
        } catch {
          // Fallback para consulta direta RLS caso o usuário seja vendedor/entregador
        }
      }

      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .returns<TeamProfile[]>();

      if (!error && data) {
        setTeam(data);
      }
    } catch (err) {
      setBannerError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os membros da equipe.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      const supabase = await ensureSupabaseClient();
      if (!active) return;
      if (!supabase) {
        void fetchTeam(null);
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (!active) return;
      const token = data.session?.access_token ?? null;
      setAccessToken(token);
      void fetchTeam(token);

      const { data: sub } = supabase.auth.onAuthStateChange((_event, sess) => {
        const nextToken = sess?.access_token ?? null;
        setAccessToken(nextToken);
        void fetchTeam(nextToken);
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [fetchTeam]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMessage('');
    setBannerMessage(null);

    try {
      const isBootstrap = adminCount === 0;
      const result = await createTeamUser(
        {
          full_name: fullName.trim(),
          email: email.trim(),
          password,
          phone: phone.trim() || undefined,
          role: isBootstrap ? 'admin' : role,
        },
        accessToken,
      );

      setBannerMessage(
        result.bootstrap
          ? `Administrador inicial ${result.user?.full_name ?? fullName} cadastrado! Realize o login na aba Conexão & Equipe.`
          : `Membro ${result.user?.full_name ?? fullName} cadastrado com sucesso e pronto para acessar o sistema.`,
      );
      setIsModalOpen(false);
      setFullName('');
      setEmail('');
      setPassword('');
      setPhone('');
      setRole('vendedor');
      await fetchTeam(accessToken);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Erro ao criar usuário.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (member: TeamProfile) => {
    if (!accessToken) {
      setBannerError(
        'Faça login como administrador em Configurações → Conexão & Equipe para alterar status.',
      );
      return;
    }

    setBannerError(null);
    try {
      const res = await updateTeamUser(
        member.id,
        { active: !member.active },
        accessToken,
      );
      if (res.user) {
        setTeam((prev) =>
          prev.map((u) => (u.id === member.id ? res.user! : u)),
        );
      }
    } catch (err) {
      setBannerError(
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar status do usuário.',
      );
    }
  };

  const handleDeleteMember = async (member: TeamProfile) => {
    if (!accessToken) {
      setBannerError(
        'Faça login como administrador para excluir membros da equipe.',
      );
      return;
    }
    setBannerError(null);
    setBannerMessage(null);
    try {
      await deleteTeamUser(member.id, accessToken);
      setTeam((prev) => prev.filter((u) => u.id !== member.id));
      setBannerMessage(`Usuário ${member.full_name} excluído com sucesso.`);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Erro ao excluir usuário.',
      );
    }
  };

  const filteredTeam = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return team.filter((member) => {
      if (roleFilter !== 'all' && member.role !== roleFilter) return false;
      if (!query) return true;
      return (
        member.full_name.toLowerCase().includes(query) ||
        member.email.toLowerCase().includes(query) ||
        (member.phone ?? '').toLowerCase().includes(query)
      );
    });
  }, [team, searchQuery, roleFilter]);

  const isBootstrapMode = adminCount === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Gestão de Equipe
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Cadastre administradores, vendedores e responsáveis pela entrega e montagem.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {!accessToken && onOpenSupabaseSettings && (
            <button
              type="button"
              onClick={onOpenSupabaseSettings}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <span>Autenticar Sessão Admin</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setErrorMessage('');
              setIsModalOpen(true);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563eb] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1d4ed8] whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            <span>Adicionar Membro</span>
          </button>
        </div>
      </div>

      {bannerMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{bannerMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-emerald-700 hover:text-emerald-900"
            aria-label="Fechar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {bannerError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{bannerError}</span>
        </div>
      )}

      {/* Lista de Usuários */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nome, e-mail ou telefone..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'admin', label: 'Admin' },
                { id: 'vendedor', label: 'Vendedor' },
                { id: 'entregador', label: 'Entregador' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  roleFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-11 animate-pulse rounded-lg bg-slate-100"
              />
            ))}
          </div>
        ) : filteredTeam.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Users className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {team.length === 0
                ? 'Nenhum membro cadastrado na equipe'
                : 'Nenhum membro encontrado com este filtro'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {isBootstrapMode
                ? 'Cadastre o primeiro administrador clicando em "Adicionar Membro" para habilitar o acesso da equipe.'
                : !accessToken
                  ? 'Autentique-se como operador em Configurações → Conexão & Equipe para visualizar todos os perfis protegidos por RLS.'
                  : 'Tente limpar a busca ou adicionar um novo membro.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Nome / E-mail</th>
                  <th className="px-4 py-3">Telefone</th>
                  <th className="px-4 py-3">Função / Acesso</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTeam.map((user) => {
                  const roleMeta = ROLE_META[user.role] ?? {
                    label: user.role,
                    colorClass: 'text-slate-700',
                  };
                  return (
                    <tr
                      key={user.id}
                      className="h-11 transition-colors hover:bg-slate-50"
                    >
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">
                          {user.full_name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {user.email}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {user.phone || '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${roleMeta.colorClass}`}
                        >
                          {user.role === 'admin' && (
                            <Shield className="h-3.5 w-3.5" />
                          )}
                          {(user.role === 'vendedor' ||
                            user.role === 'gerente' ||
                            user.role === 'operador') && (
                            <ShoppingBag className="h-3.5 w-3.5" />
                          )}
                          {user.role === 'entregador' && (
                            <Truck className="h-3.5 w-3.5" />
                          )}
                          <span>{roleMeta.label}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {user.active ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Ativo</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#ef4444]">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Inativo</span>
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(user)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {user.active ? 'Desativar' : 'Reativar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMember(user)}
                            aria-label={`Excluir ${user.full_name}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#ef4444] hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Excluir</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal de Cadastro */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="team-modal-title"
                className="font-display text-lg font-bold text-slate-900"
              >
                {isBootstrapMode
                  ? 'Criar Administrador Inicial'
                  : 'Novo Membro da Equipe'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Fechar modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 p-3 text-xs font-medium text-[#ef4444]"
              >
                {errorMessage}
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-4">
              <div>
                <label
                  htmlFor="modal_team_name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nome Completo *
                </label>
                <input
                  id="modal_team_name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  placeholder="Ex: João da Silva"
                />
              </div>

              <div>
                <label
                  htmlFor="modal_team_email"
                  className="block text-xs font-semibold text-slate-700"
                >
                  E-mail (Login) *
                </label>
                <input
                  id="modal_team_email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  placeholder="joao@locabrink.com.br"
                />
              </div>

              <div>
                <label
                  htmlFor="modal_team_password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Senha Provisória *
                </label>
                <input
                  id="modal_team_password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  placeholder="Mínimo 6 caracteres"
                />
              </div>

              <div>
                <label
                  htmlFor="modal_team_phone"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Telefone / WhatsApp
                </label>
                <input
                  id="modal_team_phone"
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(maskWhatsAppPhone(e.target.value))}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  placeholder="(41) 99999-9999"
                />
              </div>

              <div>
                <label
                  htmlFor="modal_team_role"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Função / Permissão *
                </label>
                <select
                  id="modal_team_role"
                  value={isBootstrapMode ? 'admin' : role}
                  disabled={isBootstrapMode}
                  onChange={(e) => setRole(e.target.value as TeamRole)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="vendedor">
                    Vendedor (Clientes, Reservas e Orçamentos)
                  </option>
                  <option value="entregador">
                    Responsável pela Entrega / Montagem (Agenda & Rotas)
                  </option>
                  <option value="gerente">Gerente Operacional</option>
                  <option value="operador">Operador de Sistema</option>
                  <option value="admin">Administrador (Acesso Total)</option>
                </select>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {saving ? 'Criando...' : 'Cadastrar Membro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
