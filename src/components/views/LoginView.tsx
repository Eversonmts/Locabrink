import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Handshake,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Store,
  UserPlus,
} from 'lucide-react';
import { authenticatePartnerByPhoneAndPin } from '../../hooks/useTeamPartners';
import { maskWhatsAppPhone } from '../../lib/formatters';
import {
  createTeamUser,
  ensureSupabaseClient,
  verifyAdminSession,
  type AdminSessionUser,
  type VerifyAdminSessionResult,
} from '../../lib/supabase';
import type { PartnerSession } from '../../types/database';

interface LoginViewProps {
  companyName: string;
  initialError?: string | null;
  onAuthenticated: (user: AdminSessionUser) => void;
  onPartnerAuthenticated?: (partner: PartnerSession) => void;
  onOpenCatalog: () => void;
  defaultLoginTab?: 'partner_pin' | 'email_otp';
  redirectPath?: string;
  panelTitle?: string;
  panelSubtitle?: string;
  sidebarFooterLabel?: string;
  sessionVerifier?: (accessToken?: string) => Promise<VerifyAdminSessionResult>;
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
      <ellipse cx="210" cy="284" rx="156" ry="16" fill="#1e3a8a" fillOpacity="0.45" />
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
      <rect x="158" y="256" width="104" height="24" rx="10" fill="#ef4444" />
      <path
        d="M172 264H248"
        stroke="#ffffff"
        strokeOpacity="0.35"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <rect x="108" y="114" width="204" height="122" rx="18" fill="#1d4ed8" />
      <rect x="68" y="96" width="54" height="148" rx="22" fill="#ffffff" />
      <path
        d="M68 106C68 88 95 60 95 60C95 60 122 88 122 106H68Z"
        fill="#ef4444"
      />
      <path d="M95 42V62" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
      <path d="M95 44L115 51L95 58V44Z" fill="#f59e0b" />
      <rect x="298" y="96" width="54" height="148" rx="22" fill="#ffffff" />
      <path
        d="M298 106C298 88 325 60 325 60C325 60 352 88 352 106H298Z"
        fill="#ef4444"
      />
      <path d="M325 42V62" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
      <path d="M325 44L345 51L325 58V44Z" fill="#f59e0b" />
      <rect x="166" y="74" width="88" height="156" rx="26" fill="#eff6ff" />
      <path
        d="M166 86C166 64 210 34 210 34C210 34 254 64 254 86H166Z"
        fill="#f59e0b"
      />
      <path d="M210 18V36" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" />
      <path d="M210 20L234 27L210 34V20Z" fill="#ef4444" />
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
      <path
        d="M78 142H112M78 180H112M308 142H342M308 180H342"
        stroke="#cbd5e1"
        strokeWidth="3"
        strokeLinecap="round"
      />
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

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginView({
  companyName,
  initialError = null,
  onAuthenticated,
  onPartnerAuthenticated,
  onOpenCatalog,
  defaultLoginTab = 'partner_pin',
  redirectPath = '/admin',
  panelTitle = 'Entrar no painel',
  panelSubtitle = 'Acesse com seu WhatsApp + PIN (Parceiros e Equipe) ou e-mail administrativo.',
  sidebarFooterLabel,
  sessionVerifier = verifyAdminSession,
}: LoginViewProps) {
  const [loginTab, setLoginTab] = useState<'partner_pin' | 'email_otp'>(
    defaultLoginTab,
  );
  const [mode, setMode] = useState<'login' | 'bootstrap'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);

  const [partnerPhone, setPartnerPhone] = useState('');
  const [partnerPin, setPartnerPin] = useState('');
  const [showPartnerPin, setShowPartnerPin] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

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

  useEffect(() => {
    if (!sentToEmail) return;
    let active = true;

    async function checkCrossTabSession() {
      const client = await ensureSupabaseClient();
      if (!client || !active) return;
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token || !active) return;

      const verification = await sessionVerifier(token);
      if (!active) return;
      if (verification.ok && verification.user) {
        onAuthenticated(verification.user);
      }
    }

    const handleFocus = () => {
      void checkCrossTabSession();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('storage', handleFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('storage', handleFocus);
    };
  }, [sentToEmail, onAuthenticated, sessionVerifier]);

  const mapMagicLinkError = (message: string): string => {
    const lower = message.toLowerCase();
    if (
      lower.includes('signups not allowed for otp') ||
      lower.includes('user not found')
    ) {
      return 'E-mail não cadastrado como administrador. Use o e-mail de uma conta ativa na tabela profiles.';
    }
    if (
      lower.includes('too many requests') ||
      lower.includes('for security purposes') ||
      lower.includes('rate limit')
    ) {
      return 'Aguarde alguns segundos antes de solicitar um novo link de acesso.';
    }
    if (
      lower.includes('email logins are disabled') ||
      lower.includes('email_provider_disabled')
    ) {
      return 'O envio por e-mail está desativado no Supabase. Ative o provedor Email em Authentication → Providers.';
    }
    return message;
  };

  const sendMagicLinkToEmail = async (targetEmail: string) => {
    const client = await ensureSupabaseClient();
    if (!client) {
      setErrorMessage(
        'Conexão com o Supabase ausente. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY para autenticar.',
      );
      return false;
    }

    const redirectUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${redirectPath}`
        : undefined;

    const { error } = await client.auth.signInWithOtp({
      email: targetEmail,
      options: {
        shouldCreateUser: false,
        ...(redirectUrl ? { emailRedirectTo: redirectUrl } : {}),
      },
    });

    if (error) {
      setErrorMessage(mapMagicLinkError(error.message));
      return false;
    }

    setSentToEmail(targetEmail);
    setInfoMessage(
      `Enviamos um link de acesso direto para ${targetEmail}. Abra o e-mail e clique no botão para entrar no painel.`,
    );
    return true;
  };

  const handleSendEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }

    setIsSubmitting(true);
    try {
      await sendMagicLinkToEmail(trimmedEmail);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Erro de conexão ao enviar link de acesso. Tente novamente.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setErrorMessage('Informe seu nome completo com pelo menos 2 caracteres.');
      return;
    }
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }

    setIsSubmitting(true);
    try {
      await createTeamUser({
        full_name: trimmedName,
        email: trimmedEmail,
        role: 'admin',
      });

      setMode('login');
      await sendMagicLinkToEmail(trimmedEmail);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Não foi possível criar o primeiro administrador. Verifique o Supabase.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePartnerPinSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);
    setIsSubmitting(true);

    try {
      const result = await authenticatePartnerByPhoneAndPin(
        partnerPhone,
        partnerPin,
      );
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      onPartnerAuthenticated?.(result.session);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Erro ao validar acesso com WhatsApp e PIN.',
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

        <div className="hidden lg:flex lg:flex-col lg:items-center lg:justify-center lg:py-8">
          <InflatableCastleIllustration />
          <div className="mt-6 max-w-sm text-center">
            <p className="font-display text-lg font-semibold text-white">
              Agenda, contratos e cobranças em um só lugar
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-blue-100">
              Controle inventário de brinquedos, reservas e pagamentos da sua locadora sem depender de senha fixa.
            </p>
          </div>
        </div>

        <div className="hidden text-xs text-blue-100/90 lg:block">
          {sidebarFooterLabel || `Painel administrativo · ${companyName}`}
        </div>
      </aside>

      {/* Coluna do Formulário (alinhado à esquerda) */}
      <main className="flex flex-1 flex-col justify-center px-5 py-10 sm:px-10 lg:col-span-7 lg:px-16 xl:px-24">
        <div className="w-full max-w-md text-left">
          <header className="mb-7">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {mode === 'bootstrap'
                ? 'Criar primeiro administrador'
                : panelTitle}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {mode === 'bootstrap'
                ? 'Cadastre o e-mail principal de administrador para liberar o acesso.'
                : sentToEmail
                  ? 'Link enviado. Basta clicar no link recebido no seu e-mail para entrar — sem senha e sem código.'
                  : panelSubtitle}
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

          {infoMessage && (
            <div
              role="status"
              aria-live="polite"
              className="mb-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{infoMessage}</span>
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

          {onPartnerAuthenticated && mode === 'login' && !sentToEmail && (
            <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setInfoMessage(null);
                  setLoginTab('partner_pin');
                }}
                className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors ${
                  loginTab === 'partner_pin'
                    ? 'bg-brand-primary text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Handshake className="h-3.5 w-3.5 shrink-0" />
                <span>Sou Parceiro / Equipe</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setInfoMessage(null);
                  setLoginTab('email_otp');
                }}
                className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors ${
                  loginTab === 'email_otp'
                    ? 'bg-brand-primary text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span>Login por E-mail</span>
              </button>
            </div>
          )}

          {canBootstrap && loginTab === 'email_otp' && mode === 'login' && !sentToEmail && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-brand-primary/25 bg-blue-50/80 p-3.5 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 shrink-0 text-brand-primary" />
                <span>Nenhum administrador ativo encontrado.</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setInfoMessage(null);
                  setMode('bootstrap');
                }}
                className="shrink-0 rounded-md font-semibold text-brand-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
              >
                Criar primeiro admin
              </button>
            </div>
          )}

          {mode === 'bootstrap' ? (
            <form onSubmit={handleBootstrapSubmit} className="space-y-4" noValidate>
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

              <div>
                <label
                  htmlFor="admin-bootstrap-email"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="admin-bootstrap-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@suaempresa.com.br"
                    disabled={isSubmitting}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 disabled:bg-slate-100"
                  />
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
                    <span>Cadastrando...</span>
                  </>
                ) : (
                  <>
                    <span>Criar administrador</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setInfoMessage(null);
                  setMode('login');
                }}
                className="mt-2 rounded-md text-xs font-semibold text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
              >
                Voltar para o login
              </button>
            </form>
          ) : sentToEmail ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
                <p className="font-semibold text-slate-900">
                  Verifique sua caixa de entrada
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Clique no link enviado para{' '}
                  <span className="font-semibold text-slate-900">
                    {sentToEmail}
                  </span>{' '}
                  para acessar o painel imediatamente, sem digitar senha ou código.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setErrorMessage(null);
                    setInfoMessage(null);
                    setSentToEmail(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Alterar e-mail</span>
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setErrorMessage(null);
                    setInfoMessage(null);
                    setIsSubmitting(true);
                    void sendMagicLinkToEmail(sentToEmail).finally(() =>
                      setIsSubmitting(false),
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md text-xs font-semibold text-brand-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSubmitting ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {isSubmitting ? 'Reenviando...' : 'Reenviar link'}
                  </span>
                </button>
              </div>
            </div>
          ) : loginTab === 'partner_pin' && onPartnerAuthenticated ? (
            <form onSubmit={handlePartnerPinSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="partner-login-phone"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  WhatsApp cadastrado
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="partner-login-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    value={partnerPhone}
                    onChange={(e) =>
                      setPartnerPhone(maskWhatsAppPhone(e.target.value))
                    }
                    placeholder="(41) 99999-9999"
                    disabled={isSubmitting}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-white pr-3.5 pl-10 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="partner-login-pin"
                  className="mb-1.5 block text-sm font-semibold text-slate-700"
                >
                  PIN / Senha simples
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="partner-login-pin"
                    type={showPartnerPin ? 'text' : 'password'}
                    required
                    value={partnerPin}
                    onChange={(e) => setPartnerPin(e.target.value)}
                    placeholder="Digite seu PIN de 4 a 6 dígitos"
                    disabled={isSubmitting}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-white pr-11 pl-10 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 disabled:bg-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPartnerPin((v) => !v)}
                    aria-label={showPartnerPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                    className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPartnerPin ? (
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
                className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-primary px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Validando acesso...</span>
                  </>
                ) : (
                  <>
                    <span>Entrar no Portal</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSendEmailSubmit} className="space-y-4" noValidate>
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
                    inputMode="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@suaempresa.com.br"
                    disabled={isSubmitting}
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/20 disabled:bg-slate-100"
                  />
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
                    <span>Enviando acesso...</span>
                  </>
                ) : (
                  <>
                    <span>Entrar</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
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
