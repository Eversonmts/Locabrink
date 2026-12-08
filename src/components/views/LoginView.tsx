import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Store,
  UserPlus,
} from 'lucide-react';
import {
  createTeamUser,
  ensureSupabaseClient,
  verifyAdminSession,
  type AdminSessionUser,
} from '../../lib/supabase';

interface LoginViewProps {
  companyName: string;
  initialError?: string | null;
  onAuthenticated: (user: AdminSessionUser) => void;
  onOpenCatalog: () => void;
}

function BrandLogoMark() {
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#2563eb" />
      <path
        d="M8 21V13.5C8 10.7386 10.2386 8.5 13 8.5H19C21.7614 8.5 24 10.7386 24 13.5V21"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="12.5" cy="17.5" r="2.5" fill="#f59e0b" />
      <circle cx="19.5" cy="17.5" r="2.5" fill="#ef4444" />
      <path
        d="M7 22.5H25"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function LoginView({
  companyName,
  initialError = null,
  onAuthenticated,
  onOpenCatalog,
}: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'bootstrap'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);

  const [canBootstrap, setCanBootstrap] = useState(false);
  const [supabaseReady, setSupabaseReady] = useState(true);

  useEffect(() => {
    setErrorMessage(initialError);
  }, [initialError]);

  useEffect(() => {
    let active = true;
    async function checkAuthReadiness() {
      const client = await ensureSupabaseClient();
      if (active) {
        setSupabaseReady(Boolean(client));
      }

      try {
        const res = await fetch('/api/supabase/status');
        if (!res.ok) return;
        const data = (await res.json()) as {
          hasServiceRoleKey?: boolean;
          adminCount?: number;
        };
        if (active && data.hasServiceRoleKey && (data.adminCount ?? 0) === 0) {
          setCanBootstrap(true);
        }
      } catch {
        // Ignora falha silenciosa de status opcional
      }
    }

    void checkAuthReadiness();
    return () => {
      active = false;
    };
  }, []);

  const mapAuthError = (message: string): string => {
    const lower = message.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'E-mail ou senha inválidos.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Seu e-mail ainda não foi confirmado no Supabase Auth.';
    }
    if (lower.includes('too many requests')) {
      return 'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.';
    }
    return message;
  };

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setErrorMessage('Informe o e-mail e a senha do administrador.');
      return;
    }

    setIsSubmitting(true);
    try {
      const client = await ensureSupabaseClient();
      if (!client) {
        setErrorMessage(
          'Autenticação indisponível: configure as credenciais do Supabase no ambiente.',
        );
        return;
      }

      const { data, error } = await client.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error || !data.session) {
        setErrorMessage(
          mapAuthError(error?.message || 'Não foi possível autenticar sua conta.'),
        );
        return;
      }

      const verification = await verifyAdminSession(data.session.access_token);
      if (!verification.ok || !verification.user) {
        await client.auth.signOut();
        setErrorMessage(
          verification.error ||
            'Acesso negado. Apenas usuários com perfil administrador ativo podem acessar o painel.',
        );
        return;
      }

      onAuthenticated(verification.user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Erro inesperado ao realizar login administrativo.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setErrorMessage('Informe seu nome completo para o perfil administrador.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Informe um e-mail válido.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('A senha deve ter no mínimo 6 caracteres.');
      return;
    }

    setIsSubmitting(true);
    try {
      await createTeamUser({
        full_name: trimmedName,
        email: trimmedEmail,
        password,
        role: 'admin',
      });

      const client = await ensureSupabaseClient();
      if (!client) {
        setErrorMessage(
          'Administrador criado, mas o cliente Supabase não está disponível neste navegador.',
        );
        return;
      }

      const { data, error } = await client.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error || !data.session) {
        setMode('login');
        setErrorMessage(
          'Administrador cadastrado! Faça login com seu e-mail e senha.',
        );
        return;
      }

      const verification = await verifyAdminSession(data.session.access_token);
      if (!verification.ok || !verification.user) {
        await client.auth.signOut();
        setErrorMessage(
          verification.error ||
            'Administrador criado, mas a verificação de perfil falhou.',
        );
        return;
      }

      onAuthenticated(verification.user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Falha ao cadastrar o primeiro administrador.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#f8fafc] px-4 py-10 text-slate-900 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex items-center gap-3">
            <BrandLogoMark />
            <div className="text-left">
              <span className="font-display block text-2xl font-bold tracking-tight text-slate-900">
                LocaBrink
              </span>
              <span className="block text-xs font-medium text-slate-500">
                {companyName}
              </span>
            </div>
          </div>

          <h1 className="font-display text-xl font-bold text-slate-900 sm:text-2xl">
            {mode === 'bootstrap'
              ? 'Configurar Primeiro Administrador'
              : 'Acesso ao Painel Administrativo'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {mode === 'bootstrap'
              ? 'Nenhum administrador cadastrado ainda. Crie o acesso principal via Supabase Auth.'
              : 'Entre com sua conta de administrador autenticada no Supabase.'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {!supabaseReady && (
            <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Variáveis de conexão com o Supabase não detectadas. Configure
                VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY para autenticar.
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {canBootstrap && mode === 'login' && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-blue-800">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 shrink-0 text-[#2563eb]" />
                <span>Primeiro acesso? Nenhum administrador ativo ainda.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setMode('bootstrap');
                }}
                className="shrink-0 font-semibold text-[#2563eb] underline-offset-2 hover:underline"
              >
                Criar Admin
              </button>
            </div>
          )}

          <form
            onSubmit={mode === 'bootstrap' ? handleBootstrapSubmit : handleLoginSubmit}
            className="space-y-4"
            noValidate
          >
            {mode === 'bootstrap' && (
              <div>
                <label
                  htmlFor="admin-full-name"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  Nome completo
                </label>
                <input
                  id="admin-full-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex.: Administrador LocaBrink"
                  disabled={isSubmitting}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/15 disabled:bg-slate-50"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="admin-email"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                E-mail do Administrador
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@suaempresa.com.br"
                  disabled={isSubmitting}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/15 disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                Senha
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'bootstrap' ? 'new-password' : 'current-password'
                  }
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={isSubmitting}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/15 disabled:bg-slate-50"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !supabaseReady}
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#1d4ed8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {mode === 'bootstrap'
                      ? 'Criando administrador...'
                      : 'Autenticando...'}
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>
                    {mode === 'bootstrap'
                      ? 'Cadastrar e Entrar'
                      : 'Entrar no Painel'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {mode === 'bootstrap' && (
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setMode('login');
              }}
              className="mt-4 w-full text-center text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              Voltar para o login padrão
            </button>
          )}
        </div>

        <div className="mt-6 flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenCatalog}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
          >
            <Store className="h-4 w-4 text-slate-500" />
            <span>Acessar Catálogo Público de Brinquedos</span>
          </button>
        </div>
      </div>
    </div>
  );
}
