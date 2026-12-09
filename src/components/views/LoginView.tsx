import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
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

function BrandMark() {
  return (
    <svg
      width="36"
      height="36"
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="36" height="36" rx="9" fill="#ffffff" fillOpacity="0.16" />
      <path
        d="M9 24V15.5C9 12.1863 11.6863 9.5 15 9.5H21C24.3137 9.5 27 12.1863 27 15.5V24"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="14" cy="19.5" r="2.6" fill="#f59e0b" />
      <circle cx="22" cy="19.5" r="2.6" fill="#ef4444" />
      <path
        d="M7.5 25.5H28.5"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function InflatableCastleIllustration() {
  return (
    <svg
      viewBox="0 0 420 320"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="animate-castle-breathe w-full max-w-[380px] select-none"
    >
      {/* Sombra no chão */}
      <ellipse cx="210" cy="284" rx="156" ry="16" fill="#1e3a8a" fillOpacity="0.45" />

      {/* Colchão base frontal */}
      <rect x="64" y="224" width="292" height="54" rx="22" fill="#f59e0b" />
      <rect
        x="72"
        y="224"
        width="276"
        height="16"
        rx="8"
        fill="#fbbf24"
        fillOpacity="0.6"
      />

      {/* Degrau de entrada */}
      <rect x="158" y="256" width="104" height="24" rx="10" fill="#ef4444" />
      <path
        d="M172 264H248"
        stroke="#ffffff"
        strokeOpacity="0.35"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* Parede traseira interna */}
      <rect x="108" y="114" width="204" height="122" rx="18" fill="#1d4ed8" />

      {/* Torre esquerda */}
      <rect x="68" y="96" width="54" height="148" rx="22" fill="#ffffff" />
      <path
        d="M68 106C68 88 95 60 95 60C95 60 122 88 122 106H68Z"
        fill="#ef4444"
      />
      {/* Bandeira torre esquerda */}
      <path d="M95 42V62" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
      <path d="M95 44L115 51L95 58V44Z" fill="#f59e0b" />

      {/* Torre direita */}
      <rect x="298" y="96" width="54" height="148" rx="22" fill="#ffffff" />
      <path
        d="M298 106C298 88 325 60 325 60C325 60 352 88 352 106H298Z"
        fill="#ef4444"
      />
      {/* Bandeira torre direita */}
      <path d="M325 42V62" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
      <path d="M325 44L345 51L325 58V44Z" fill="#f59e0b" />

      {/* Torre central mais alta */}
      <rect x="166" y="74" width="88" height="156" rx="26" fill="#eff6ff" />
      <path
        d="M166 86C166 64 210 34 210 34C210 34 254 64 254 86H166Z"
        fill="#f59e0b"
      />
      <path d="M210 18V36" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
      <path d="M210 20L234 27L210 34V20Z" fill="#ef4444" />

      {/* Arco de entrada do pula-pula */}
      <path
        d="M148 230V166C148 138 176 116 210 116C244 116 272 138 272 166V230H148Z"
        fill="#1e40af"
      />
      <path
        d="M164 230V170C164 148 184 132 210 132C236 132 256 148 256 170V230"
        stroke="#f59e0b"
        strokeWidth="10"
        strokeLinecap="round"
      />

      {/* Rede de proteção lateral esquerda */}
      <rect
        x="114"
        y="148"
        width="34"
        height="72"
        rx="10"
        fill="#60a5fa"
        fillOpacity="0.22"
        stroke="#ffffff"
        strokeOpacity="0.55"
        strokeWidth="2"
      />
      <path
        d="M120 166H142M120 184H142M120 202H142M131 154V214"
        stroke="#ffffff"
        strokeOpacity="0.4"
        strokeWidth="1.5"
      />

      {/* Rede de proteção lateral direita */}
      <rect
        x="272"
        y="148"
        width="34"
        height="72"
        rx="10"
        fill="#60a5fa"
        fillOpacity="0.22"
        stroke="#ffffff"
        strokeOpacity="0.55"
        strokeWidth="2"
      />
      <path
        d="M278 166H300M278 184H300M278 202H300M289 154V214"
        stroke="#ffffff"
        strokeOpacity="0.4"
        strokeWidth="1.5"
      />

      {/* Detalhes infláveis / gomos das torres */}
      <path
        d="M78 142H112M78 180H112M308 142H342M308 180H342"
        stroke="#cbd5e1"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* Brilho suave no topo do arco */}
      <path
        d="M180 144C189 136 200 133 210 133"
        stroke="#ffffff"
        strokeOpacity="0.65"
        strokeWidth="3"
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
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.toLowerCase().includes('application/json')) {
          return;
        }
        const data = (await res.json()) as {
          hasServiceRoleKey?: boolean;
          adminCount?: number;
        };
        if (active && data.hasServiceRoleKey && (data.adminCount ?? 0) === 0) {
          setCanBootstrap(true);
        }
      } catch {
        // Servidor Express opcional ausente em hospedagem estática
      }
    }

    void checkAuthReadiness();
    return () => {
      active = false;
    };
  }, []);

  const mapAuthError = (message: string): string => {
    const lower = message.toLowerCase();
    if (lower.includes('email logins are disabled') || lower.includes('email_provider_disabled')) {
      return 'O login por e-mail está desativado no Supabase. Ative o provedor Email em Authentication → Providers no painel do Supabase.';
    }
    if (lower.includes('invalid login credentials')) {
      return 'E-mail ou senha incorretos. Confira os dados e tente novamente.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Seu e-mail ainda não foi confirmado no Supabase Auth. Confirme o cadastro antes de entrar.';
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
      setErrorMessage('Informe e-mail e senha para entrar.');
      return;
    }

    setIsSubmitting(true);
    try {
      const client = await ensureSupabaseClient();
      if (!client) {
        setErrorMessage(
          'Conexão com o Supabase ausente. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY para autenticar.',
        );
        return;
      }

      const { data, error } = await client.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error || !data.session) {
        setErrorMessage(
          mapAuthError(
            error?.message ||
              'Falha ao autenticar. Verifique e-mail e senha e tente novamente.',
          ),
        );
        return;
      }

      const verification = await verifyAdminSession(data.session.access_token);
      if (!verification.ok || !verification.user) {
        await client.auth.signOut();
        setErrorMessage(
          verification.error ||
            'Acesso restrito a administradores. Use uma conta com perfil admin ativo.',
        );
        return;
      }

      onAuthenticated(verification.user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Erro de conexão ao autenticar. Tente novamente.',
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
      setErrorMessage('Informe seu nome completo com pelo menos 2 caracteres.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Defina uma senha com no mínimo 6 caracteres.');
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
          'Administrador criado, mas faltam VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY neste navegador.',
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
          'Administrador cadastrado. Entre agora usando seu e-mail e senha.',
        );
        return;
      }

      const verification = await verifyAdminSession(data.session.access_token);
      if (!verification.ok || !verification.user) {
        await client.auth.signOut();
        setErrorMessage(
          verification.error ||
            'Administrador criado, mas o perfil admin não foi validado. Verifique a tabela public.profiles.',
        );
        return;
      }

      onAuthenticated(verification.user);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Não foi possível criar o primeiro administrador. Verifique o servidor e o Supabase.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-canvas font-sans text-slate-900 lg:grid lg:grid-cols-12">
      {/* Painel da Marca (faixa no topo no celular, coluna azul à esquerda no desktop) */}
      <aside className="bg-brand-primary text-white lg:col-span-5 lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:px-12 lg:py-10">
        <div className="flex items-center justify-between px-5 py-4 lg:p-0">
          <div className="flex items-center gap-3">
            <BrandMark />
            <div className="min-w-0">
              <span className="font-display block text-lg font-bold tracking-tight text-white lg:text-xl">
                LocaBrink
              </span>
              <span className="block truncate text-xs font-medium text-blue-100">
                {companyName}
              </span>
            </div>
          </div>
        </div>

        {/* Ilustração do castelo inflável visível no desktop */}
        <div className="hidden lg:flex lg:flex-col lg:items-center lg:justify-center lg:py-8">
          <InflatableCastleIllustration />
          <div className="mt-6 max-w-sm text-center">
            <p className="font-display text-lg font-semibold text-white">
              Agenda, contratos e cobranças em um só lugar
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-blue-100">
              Controle inventário de brinquedos, reservas e pagamentos da sua locadora com segurança.
            </p>
          </div>
        </div>

        <div className="hidden text-xs text-blue-100/90 lg:block">
          Painel administrativo · {companyName}
        </div>
      </aside>

      {/* Coluna do Formulário (alinhado à esquerda) */}
      <main className="flex flex-1 flex-col justify-center px-5 py-10 sm:px-10 lg:col-span-7 lg:px-16 xl:px-24">
        <div className="w-full max-w-md text-left">
          <header className="mb-7">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {mode === 'bootstrap'
                ? 'Criar primeiro administrador'
                : 'Entrar no painel'}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {mode === 'bootstrap'
                ? 'Cadastre a conta principal de administrador para liberar o acesso.'
                : 'Use seu e-mail e senha cadastrados no Supabase para acessar a gestão.'}
            </p>
          </header>

          {!supabaseReady && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-5 flex items-start gap-3 rounded-xl border border-brand-amber/40 bg-amber-50 p-3.5 text-sm text-amber-900"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-amber" />
              <span>
                Conexão com o Supabase não configurada. Defina{' '}
                <code className="font-mono text-xs font-semibold">
                  VITE_SUPABASE_URL
                </code>{' '}
                e{' '}
                <code className="font-mono text-xs font-semibold">
                  VITE_SUPABASE_ANON_KEY
                </code>{' '}
                nas variáveis de ambiente.
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              aria-live="assertive"
              className="mb-5 flex items-start gap-3 rounded-xl border border-brand-coral/35 bg-red-50 p-3.5 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-coral" />
              <span>{errorMessage}</span>
            </div>
          )}

          {canBootstrap && mode === 'login' && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-brand-primary/25 bg-blue-50/80 p-3.5 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 shrink-0 text-brand-primary" />
                <span>Nenhum administrador ativo encontrado.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setMode('bootstrap');
                }}
                className="shrink-0 rounded-md font-semibold text-brand-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
              >
                Criar primeiro admin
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
                  autoComplete="name"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nome do administrador"
                  disabled={isSubmitting}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 disabled:bg-slate-100"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="admin-email"
                className="mb-1.5 block text-sm font-semibold text-slate-700"
              >
                E-mail
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@suaempresa.com.br"
                  disabled={isSubmitting}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 disabled:bg-slate-100"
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
                  className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 disabled:bg-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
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
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-primary px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {mode === 'bootstrap' ? 'Cadastrando...' : 'Entrando...'}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {mode === 'bootstrap' ? 'Criar administrador' : 'Entrar'}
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
              className="mt-4 rounded-md text-xs font-semibold text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            >
              Voltar para o login
            </button>
          )}

          <div className="mt-8 border-t border-slate-200 pt-5">
            <button
              type="button"
              onClick={onOpenCatalog}
              className="inline-flex items-center gap-2 rounded-lg py-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
            >
              <Store className="h-4 w-4 text-brand-primary" />
              <span>Acessar catálogo público de brinquedos</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
