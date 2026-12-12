import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  ChevronDown,
  Clock,
  CreditCard,
  Droplets,
  FileSignature,
  Instagram,
  MapPin,
  Menu,
  MessageCircle,
  PartyPopper,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import heroPartyImg from '../../assets/images/hero_locabrink_festa_1796783006560.jpg';
import {
  buildWhatsAppHref,
  formatBRL,
  formatShortDate,
  parseInstagramLink,
  slugifyToyName,
} from '../../lib/formatters';
import {
  combineDateAndTimeToIso,
  getDefaultEventDateStr,
  getToyStockAvailability,
} from '../../lib/rentalScheduling';
import type {
  Rental,
  Settings,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';
import {
  getBrandThemeStyle,
  StorefrontBrandLogo,
} from '../storefront/BrandIdentity';
import { FloatingWhatsAppButton } from '../storefront/FloatingWhatsAppButton';
import { ToyMedia } from '../ui/ToyMedia';

interface PublicLandingViewProps {
  toys: Toy[];
  rentals?: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  isToysLoading?: boolean;
  settings: Settings;
  onOpenCatalog: (preselectedToyId?: string) => void;
  onOpenToySlug: (slug: string) => void;
  onOpenClientPortal: () => void;
  onOpenPartnerPortal?: () => void;
  onOpenAdmin: () => void;
}

function resolveLandingToyPhoto(toy: Toy): string | undefined {
  const firstPhoto = toy.photos?.[0]?.trim();
  return firstPhoto || undefined;
}

const SERVICE_CITIES = [
  {
    name: 'Pinhais',
    note: 'Sede operacional · Entrega rápida em todos os bairros',
  },
  {
    name: 'Curitiba',
    note: 'Atendimento em toda a capital, salões e condomínios',
  },
  {
    name: 'Colombo',
    note: 'Cobertura residencial, chácaras e escolas',
  },
  {
    name: 'Piraquara',
    note: 'Festas ao ar livre, sítios e eventos familiares',
  },
  {
    name: 'São José dos Pinhais',
    note: 'Entrega pontual com montagem completa no local',
  },
] as const;

const DIFFERENTIALS = [
  {
    title: 'Higienização Rigorosa',
    description:
      'Brinquedos limpos e sanitizados antes de cada evento com produtos neutros seguros para crianças.',
    icon: Droplets,
    iconBgClass: 'bg-blue-50 text-[#2563eb]',
  },
  {
    title: 'Pontualidade na Entrega',
    description:
      'Entrega, montagem e retirada no horário combinado em Pinhais, Curitiba e Região Metropolitana.',
    icon: Clock,
    iconBgClass: 'bg-amber-50 text-amber-600',
  },
  {
    title: 'Segurança Total',
    description:
      'Equipamentos revisados, ancorados com segurança e com motores em perfeito estado de funcionamento.',
    icon: ShieldCheck,
    iconBgClass: 'bg-emerald-50 text-emerald-700',
  },
  {
    title: 'Reserva Fácil e Rápida',
    description:
      'Escolha online, assine o contrato digital pelo celular e pague via Pix ou Cartão (InfinitePay).',
    icon: CreditCard,
    iconBgClass: 'bg-orange-50 text-orange-600',
  },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    number: '01',
    title: 'Escolha o brinquedo no Catálogo Online',
    description:
      'Compare fotos reais, dimensões, indicação de idade e valores de diária para semana ou fim de semana.',
    icon: PartyPopper,
  },
  {
    number: '02',
    title: 'Selecione a data e preencha o endereço da festa',
    description:
      'Consulte a disponibilidade em tempo real para o dia do evento e informe o bairro em Pinhais, Curitiba ou região.',
    icon: CalendarCheck,
  },
  {
    number: '03',
    title: 'Assine o contrato digital e finalize o pagamento',
    description:
      'Receba seu contrato na tela, assine com o dedo pelo celular e conclua via Pix ou cartão pela InfinitePay.',
    icon: FileSignature,
  },
  {
    number: '04',
    title: 'Nossa equipe entrega, monta e garante a alegria da criançada!',
    description:
      'Chegamos antes do início da festa para instalar, testar a ancoragem e deixar tudo pronto para brincar.',
    icon: Truck,
  },
] as const;

const OPERATIONAL_GUARANTEES = [
  {
    title: 'Contrato digital transparente',
    description:
      'Confira os itens da reserva, assine diretamente pelo celular e acompanhe a aprovação pelo Portal do Cliente.',
  },
  {
    title: 'Checklist de preparação e montagem',
    description:
      'Nossa equipe valida todos os componentes do kit no galpão, na entrega e na retirada com registro fotográfico.',
  },
  {
    title: 'Desconto progressivo para vários dias',
    description:
      'Adicione datas sequenciais no catálogo online e aproveite 25% OFF no 2º dia e 50% OFF a partir do 3º dia.',
  },
] as const;

const FAQ_ITEMS = [
  {
    question: 'A montagem e a desmontagem já estão inclusas no valor?',
    answer:
      'Sim. Nossa equipe entrega o brinquedo no local combinado, realiza toda a montagem, ancoragem e testes do soprador, e retorna ao término do evento para a retirada.',
  },
  {
    question: 'Qual ponto de energia é necessário para ligar os infláveis?',
    answer:
      'Todos os nossos infláveis acompanham motor soprador 110V ou 220V (confirmamos a voltagem no atendimento) e extensão elétrica. Basta uma tomada comum próxima à área de instalação.',
  },
  {
    question: 'Como funciona em caso de chuva no dia da festa?',
    answer:
      'Em caso de previsão de chuva forte ou ventania para eventos em área aberta sem cobertura, conversamos com você antecipadamente para reagendar a data sem perda do sinal ou adaptar para área coberta compatível.',
  },
  {
    question: 'Quais são as formas de pagamento aceitas na reserva online?',
    answer:
      'Você pode confirmar sua reserva com pagamento via Pix (com desconto configurado no checkout) ou cartão de crédito pelo link seguro da InfinitePay.',
  },
  {
    question: 'Com quanto tempo de antecedência devo reservar?',
    answer:
      'Para fins de semana e feriados em Pinhais e Curitiba, recomendamos reservar com pelo menos 7 a 15 dias de antecedência diretamente no Catálogo Online para garantir o modelo desejado.',
  },
] as const;

export function PublicLandingView({
  toys,
  rentals = [],
  unavailableDates = [],
  isToysLoading = false,
  settings,
  onOpenCatalog,
  onOpenToySlug,
  onOpenClientPortal,
  onOpenPartnerPortal,
  onOpenAdmin,
}: PublicLandingViewProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const defaultEventDate = useMemo(() => getDefaultEventDateStr(), []);

  const brandThemeStyle = useMemo(
    () => getBrandThemeStyle(settings.primary_color),
    [settings.primary_color],
  );

  const instagramMeta = useMemo(
    () => parseInstagramLink(settings.instagram_url),
    [settings.instagram_url],
  );

  const whatsappHref = useMemo(() => {
    const base = buildWhatsAppHref(settings.whatsapp_number ?? '');
    if (!base) return null;
    const text = `Olá ${settings.company_name || 'LocaBrink'}! Gostaria de solicitar um orçamento para festa em Pinhais/Curitiba.`;
    return `${base}?text=${encodeURIComponent(text)}`;
  }, [settings.whatsapp_number, settings.company_name]);

  const featuredToys = useMemo(() => {
    const active = toys.filter((toy) => toy.status !== 'inactive');
    const sorted = [...active].sort((a, b) => {
      if (a.status === 'available' && b.status !== 'available') return -1;
      if (a.status !== 'available' && b.status === 'available') return 1;
      return (Number(a.display_order ?? 0) || 0) - (Number(b.display_order ?? 0) || 0);
    });
    return sorted.slice(0, 6);
  }, [toys]);

  const defaultDateAvailabilityByToyId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getToyStockAvailability>>();
    const startIso = combineDateAndTimeToIso(defaultEventDate, '09:00');
    const endIso = combineDateAndTimeToIso(defaultEventDate, '19:00');
    featuredToys.forEach((toy) => {
      map.set(
        toy.id,
        getToyStockAvailability({
          toy,
          eventDates: [defaultEventDate],
          startIso,
          endIso,
          rentals,
          unavailableDates,
        }),
      );
    });
    return map;
  }, [featuredToys, defaultEventDate, rentals, unavailableDates]);

  const heroShowcaseItems = useMemo(() => {
    if (featuredToys.length === 0) return [];
    return featuredToys.slice(0, 3).map((toy) => ({
      label: toy.name,
      category: toy.category,
      src: resolveLandingToyPhoto(toy),
      slug: slugifyToyName(toy.name),
    }));
  }, [featuredToys]);

  const paymentSummaryText = useMemo(() => {
    const pixOn = settings.active_payment_methods?.pix_manual ?? true;
    const ipOn =
      settings.active_payment_methods?.infinitepay_checkout ??
      settings.enable_infinitepay;
    if (pixOn && ipOn) return 'Pix ou Cartão via InfinitePay';
    if (pixOn) return 'Pagamento via Pix';
    if (ipOn) return 'Cartão via InfinitePay';
    return 'Pagamento combinado na reserva';
  }, [settings.active_payment_methods, settings.enable_infinitepay]);

  return (
    <div
      id="topo"
      style={brandThemeStyle}
      className="min-h-screen bg-[#f8fafc] font-sans text-slate-900"
    >
      {/* Header Fixo: 3 zonas estritas (Marca — 4 Links — 1 CTA Principal) */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-xs">
        <div
          className="h-1 w-full"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        />
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#topo"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brand-primary)]"
          >
            <StorefrontBrandLogo
              logoUrl={settings.logo_url}
              companyName={settings.company_name}
              primaryColor={settings.primary_color}
              size="sm"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
              LocaBrink
            </span>
          </a>

          <nav
            aria-label="Navegação principal"
            className="hidden items-center gap-7 text-sm font-medium text-slate-600 lg:flex"
          >
            <a
              href="#brinquedos"
              className="whitespace-nowrap shrink-0 underline-offset-8 decoration-2 hover:text-slate-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brand-primary)]"
            >
              Brinquedos
            </a>
            <a
              href="#como-funciona"
              className="whitespace-nowrap shrink-0 underline-offset-8 decoration-2 hover:text-slate-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brand-primary)]"
            >
              Como Funciona
            </a>
            <a
              href="#duvidas"
              className="whitespace-nowrap shrink-0 underline-offset-8 decoration-2 hover:text-slate-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brand-primary)]"
            >
              Dúvidas
            </a>
            <a
              href="#area-atendimento"
              className="whitespace-nowrap shrink-0 underline-offset-8 decoration-2 hover:text-slate-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brand-primary)]"
            >
              Área de Atendimento
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenCatalog()}
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--brand-primary-contrast)',
              }}
              className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-bold shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)] whitespace-nowrap shrink-0 sm:px-5 sm:text-sm"
            >
              <span className="hidden sm:inline">Ver Catálogo e Reservar</span>
              <span className="sm:hidden">Ver Catálogo</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>

            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Menu Mobile Compacto */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden">
            <nav
              aria-label="Navegação mobile"
              className="flex flex-col gap-1 text-sm font-semibold text-slate-700"
            >
              <a
                href="#brinquedos"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 hover:bg-slate-50"
              >
                Brinquedos
              </a>
              <a
                href="#como-funciona"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 hover:bg-slate-50"
              >
                Como Funciona
              </a>
              <a
                href="#duvidas"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 hover:bg-slate-50"
              >
                Dúvidas
              </a>
              <a
                href="#area-atendimento"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 hover:bg-slate-50"
              >
                Área de Atendimento
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenCatalog();
                }}
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-primary-contrast)',
                }}
                className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold"
              >
                <span>Ver Catálogo e Reservar</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* 1. Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200/80 bg-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-full bg-gradient-to-br from-blue-50/80 via-white to-amber-50/60"
          />
          <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
            <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-10">
              <div className="flex flex-col justify-center lg:col-span-6">
                <p className="text-xs font-semibold tracking-wide text-[#2563eb] sm:text-sm">
                  Pinhais · Curitiba · Região Metropolitana
                </p>

                <h1
                  className="font-display mt-3 font-extrabold tracking-tight text-slate-900"
                  style={{
                    fontSize: 'clamp(2.15rem, 4vw, 3.35rem)',
                    lineHeight: 1.08,
                    textWrap: 'balance',
                  }}
                >
                  A diversão garantida da sua festa em Pinhais e Curitiba!
                </h1>

                <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
                  Aluguel de brinquedos infláveis, tobogãs, futebol de sabão e
                  cama elástica higienizados, seguros e com montagem inclusa.
                </p>

                <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <button
                    type="button"
                    onClick={() => onOpenCatalog()}
                    style={{
                      backgroundColor: 'var(--brand-primary)',
                      color: 'var(--brand-primary-contrast)',
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold shadow-md shadow-blue-600/20 transition-all duration-200 hover:-translate-y-0.5 hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)] whitespace-nowrap shrink-0 sm:text-base"
                  >
                    <span>Acessar Catálogo Online</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>

                  {whatsappHref && (
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-bold text-slate-800 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 whitespace-nowrap shrink-0 sm:text-base"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0 text-[#25D366]" />
                      <span>Falar no WhatsApp</span>
                    </a>
                  )}
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-slate-200/90 pt-5 text-xs font-medium text-slate-600 sm:text-sm">
                  <span>Montagem e retirada inclusas</span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>Contrato digital no celular</span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>{paymentSummaryText}</span>
                </div>
              </div>

              {/* Vitrine Visual do Hero */}
              <div className="lg:col-span-6">
                <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="relative aspect-[16/10] w-full flex-1 overflow-hidden bg-slate-100">
                    <img
                      src={heroPartyImg}
                      alt="Festa infantil ao ar livre com castelo pula-pula e tobogã inflável LocaBrink"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent px-5 pb-4 pt-12">
                      <p className="font-display text-sm font-bold text-white sm:text-base">
                        Eventos em casas, salões, condomínios e chácaras
                      </p>
                      <p className="mt-0.5 text-xs text-slate-200">
                        Equipamentos higienizados com soprador e ancoragem completos
                      </p>
                    </div>
                  </div>

                  {heroShowcaseItems.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 border-t border-slate-200 bg-slate-50 p-2.5">
                      {heroShowcaseItems.map((item, idx) => (
                        <button
                          key={`${item.label}-${idx}`}
                          type="button"
                          onClick={() => onOpenToySlug(item.slug)}
                          className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]"
                        >
                          <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                            <ToyMedia
                              src={item.src}
                              alt={item.label}
                              category={item.category}
                              className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>
                          <div className="px-2 py-1.5">
                            <p className="truncate text-[11px] font-semibold text-slate-800 sm:text-xs">
                              {item.label}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Vitrine de Brinquedos em Destaque (Integrada ao Supabase) */}
        <section
          id="brinquedos"
          className="scroll-mt-20 mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold tracking-wide text-[#2563eb] sm:text-sm">
                Catálogo em Tempo Real
              </p>
              <h2
                className="font-display mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
                style={{ textWrap: 'balance' }}
              >
                Brinquedos em destaque para sua festa
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-slate-600 sm:text-base">
                Confira dimensões, faixa etária e valores da diária. Clique em
                reservar para escolher a data e montar seu pedido no catálogo.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onOpenCatalog()}
              className="hidden items-center gap-1.5 text-sm font-bold text-[#2563eb] hover:underline whitespace-nowrap shrink-0 sm:inline-flex"
            >
              <span>Abrir catálogo completo</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {isToysLoading && featuredToys.length === 0 ? (
            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4].map((skeleton) => (
                <div
                  key={skeleton}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                >
                  <div className="aspect-[4/3] animate-pulse bg-slate-200" />
                  <div className="space-y-3 p-5">
                    <div className="h-3 w-1/2 animate-pulse rounded bg-slate-200" />
                    <div className="h-5 w-3/4 animate-pulse rounded bg-slate-200" />
                    <div className="h-10 w-full animate-pulse rounded-xl bg-slate-200" />
                  </div>
                </div>
              ))}
            </div>
          ) : featuredToys.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <p className="font-display text-lg font-bold text-slate-900">
                Nenhum brinquedo cadastrado no momento
              </p>
              <p className="mt-1 text-sm text-slate-600">
                Assim que novos brinquedos forem cadastrados no sistema, eles aparecerão aqui automaticamente.
              </p>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {featuredToys.map((toy) => {
                const photoUrl = resolveLandingToyPhoto(toy);
                const dimensions = toy.dimensions?.trim();
                const defaultAvail = defaultDateAvailabilityByToyId.get(toy.id);
                const isBlockedOnDefaultDate =
                  defaultAvail !== undefined && !defaultAvail.available;

                return (
                  <article
                    key={toy.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition-all duration-200 hover:-translate-y-1 hover:border-slate-300"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenToySlug(slugifyToyName(toy.name))}
                      className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--brand-primary)]"
                    >
                      <ToyMedia
                        src={photoUrl}
                        alt={toy.name}
                        category={toy.category}
                        className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      {isBlockedOnDefaultDate && (
                        <span className="absolute top-3 left-3 rounded-lg bg-[#ef4444]/95 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
                          Indisponível em {formatShortDate(defaultEventDate)}
                        </span>
                      )}
                    </button>

                    <div className="flex flex-1 flex-col p-5">
                      <p className="text-xs font-medium text-slate-500">
                        {toy.category}
                        {toy.subcategory ? ` · ${toy.subcategory}` : ''}
                        {dimensions ? ` · ${dimensions}` : ''}
                      </p>

                      <h3 className="font-display mt-1.5 text-lg font-bold tracking-tight text-slate-900">
                        <button
                          type="button"
                          onClick={() => onOpenToySlug(slugifyToyName(toy.name))}
                          className="text-left hover:text-[var(--brand-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)]"
                        >
                          {toy.name}
                        </button>
                      </h3>

                      {toy.description?.trim() && (
                        <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600">
                          {toy.description}
                        </p>
                      )}

                      {(toy.included_items?.length ?? 0) > 0 && (
                        <p className="mt-2 truncate text-xs font-medium text-slate-500">
                          <span className="font-semibold text-slate-700">Acompanha:</span>{' '}
                          {toy.included_items!
                            .map((item) => `${item.quantity}x ${item.name}`)
                            .join(', ')}
                        </p>
                      )}

                      <div className="mt-auto pt-5">
                        <div className="flex items-baseline justify-between gap-2 border-t border-slate-100 pt-4">
                          <div>
                            <span className="block text-[11px] font-medium text-slate-500">
                              Diária seg–qui ({toy.default_duration_hours}h)
                            </span>
                            <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                              {formatBRL(toy.price_weekday)}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="block text-[11px] font-medium text-slate-500">
                              Sex–dom / feriado
                            </span>
                            <span className="font-mono text-sm font-semibold text-slate-700 tabular-nums">
                              {formatBRL(toy.price_weekend)}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            isBlockedOnDefaultDate
                              ? onOpenToySlug(slugifyToyName(toy.name))
                              : onOpenCatalog(toy.id)
                          }
                          style={{
                            backgroundColor: 'var(--brand-primary)',
                            color: 'var(--brand-primary-contrast)',
                          }}
                          className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all duration-200 hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-primary)] whitespace-nowrap"
                        >
                          <span>
                            {isBlockedOnDefaultDate
                              ? 'Consultar Outras Datas'
                              : 'Reservar Agora'}
                          </span>
                          <ArrowRight className="h-4 w-4 shrink-0" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <div className="mt-10 flex justify-center">
            <button
              type="button"
              onClick={() => onOpenCatalog()}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#2563eb] bg-white px-7 py-3 text-sm font-bold text-[#2563eb] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#2563eb] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb] whitespace-nowrap sm:text-base"
            >
              <span>Ver Todos os Brinquedos no Catálogo</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </section>

        {/* 3. Diferenciais LocaBrink */}
        <section className="border-y border-slate-200/80 bg-white py-14 sm:py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-bold tracking-wide text-orange-600 sm:text-sm">
                Por que escolher a LocaBrink
              </p>
              <h2
                className="font-display mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
                style={{ textWrap: 'balance' }}
              >
                Segurança, limpeza e pontualidade para você aproveitar a festa
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {DIFFERENTIALS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex flex-col rounded-2xl border border-slate-200 bg-[#f8fafc] p-6 transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl ${item.iconBgClass}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="font-display mt-4 text-base font-bold text-slate-900">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. Como Funciona */}
        <section
          id="como-funciona"
          className="scroll-mt-20 mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8"
        >
          <div className="max-w-2xl">
            <p className="text-xs font-bold tracking-wide text-[#2563eb] sm:text-sm">
              Passo a passo sem burocracia
            </p>
            <h2
              className="font-display mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
              style={{ textWrap: 'balance' }}
            >
              Como funciona a locação online
            </h2>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS_STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.number}
                  className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-2xl font-extrabold text-[#2563eb] tabular-nums">
                      {step.number}.
                    </span>
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                      <Icon className="h-5 w-5" />
                    </div>
                  </div>
                  <h3 className="font-display mt-4 text-base font-bold text-slate-900">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {step.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. Área de Atendimento e Prova Social */}
        <section
          id="area-atendimento"
          className="scroll-mt-20 border-y border-slate-200/80 bg-white py-14 sm:py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
              <div className="rounded-2xl bg-[#2563eb] p-7 text-white sm:p-8 lg:col-span-5">
                <div className="flex items-center gap-2 text-amber-300">
                  <MapPin className="h-5 w-5 shrink-0" />
                  <span className="text-xs font-bold tracking-wide uppercase">
                    Área de Atendimento
                  </span>
                </div>
                <h2
                  className="font-display mt-2 text-2xl font-extrabold tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  Pinhais, Curitiba e Região Metropolitana
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-blue-100">
                  Entregamos, montamos e retiramos no horário agendado em casas,
                  salões de festas, condomínios, escolas e chácaras.
                </p>

                <ul className="mt-6 divide-y divide-white/15 border-t border-white/15">
                  {SERVICE_CITIES.map((city) => (
                    <li key={city.name} className="py-3">
                      <p className="font-display text-sm font-bold text-white">
                        {city.name}
                      </p>
                      <p className="mt-0.5 text-xs text-blue-100">{city.note}</p>
                    </li>
                  ))}
                </ul>

                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => onOpenCatalog()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#f59e0b] px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-[#fbbf24] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
                  >
                    <span>Consultar Data no Catálogo</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7">
                <p className="text-xs font-bold tracking-wide text-orange-600 sm:text-sm">
                  Compromisso com seu evento
                </p>
                <h2
                  className="font-display mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
                  style={{ textWrap: 'balance' }}
                >
                  Organização do primeiro clique até a retirada
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Cada locação segue um fluxo padronizado com contrato digital, conferência do kit e acompanhamento da equipe em Pinhais, Curitiba e região.
                </p>

                <div className="mt-6 space-y-4">
                  {OPERATIONAL_GUARANTEES.map((item) => (
                    <div
                      key={item.title}
                      className="rounded-2xl border border-slate-200 bg-[#f8fafc] p-5 sm:p-6"
                    >
                      <h3 className="font-display text-base font-bold text-slate-900">
                        {item.title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                        {item.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Dúvidas Frequentes */}
        <section
          id="duvidas"
          className="scroll-mt-20 mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8"
        >
          <div className="text-center">
            <p className="text-xs font-bold tracking-wide text-[#2563eb] sm:text-sm">
              Tire suas dúvidas antes de reservar
            </p>
            <h2
              className="font-display mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"
              style={{ textWrap: 'balance' }}
            >
              Perguntas frequentes
            </h2>
          </div>

          <div className="mt-8 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {FAQ_ITEMS.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={faq.question}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="flex min-h-[56px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--brand-primary)] sm:px-6"
                  >
                    <span className="font-display text-sm font-bold text-slate-900 sm:text-base">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#2563eb]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 text-sm leading-relaxed text-slate-600 sm:px-6">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 7. Banner Final de Conversão */}
        <section className="mx-auto max-w-6xl px-4 pb-14 sm:px-6 sm:pb-16 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 rounded-2xl bg-slate-900 px-6 py-8 text-white sm:px-10 sm:py-10 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <h2
                className="font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl"
                style={{ textWrap: 'balance' }}
              >
                Pronto para garantir os brinquedos da sua festa?
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300 sm:text-base">
                Veja a disponibilidade em tempo real no Catálogo Online ou fale
                com nossa equipe pelo WhatsApp.
              </p>
            </div>

            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <button
                type="button"
                onClick={() => onOpenCatalog()}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#f59e0b] px-6 py-3 text-sm font-bold text-slate-950 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fbbf24] whitespace-nowrap"
              >
                <span>Ver Catálogo e Reservar</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-slate-700 whitespace-nowrap"
                >
                  <MessageCircle className="h-4 w-4 shrink-0 text-[#25D366]" />
                  <span>Chamar no WhatsApp</span>
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white pb-20 pt-10 sm:pb-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-8 border-b border-slate-100 pb-8 md:flex-row md:items-center">
            <div className="flex items-center gap-3">
              <StorefrontBrandLogo
                logoUrl={settings.logo_url}
                companyName={settings.company_name}
                primaryColor={settings.primary_color}
                size="md"
              />
              <div>
                <p className="font-display text-base font-bold text-slate-900">
                  {settings.company_name || 'LocaBrink'}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Locação de brinquedos infláveis em Pinhais, Curitiba e Região
                  Metropolitana
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-sm">
              <a
                href="/catalogo"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenCatalog();
                }}
                className="font-semibold text-[#2563eb] hover:underline whitespace-nowrap"
              >
                Catálogo Online
              </a>

              <button
                type="button"
                onClick={onOpenClientPortal}
                className="font-medium text-slate-700 hover:text-slate-900 hover:underline whitespace-nowrap"
              >
                Meus Contratos
              </button>

              {instagramMeta && (
                <a
                  href={instagramMeta.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-slate-900 hover:underline whitespace-nowrap"
                >
                  <Instagram className="h-4 w-4 text-pink-600" />
                  <span>{instagramMeta.handle}</span>
                </a>
              )}

              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:underline whitespace-nowrap"
                >
                  <MessageCircle className="h-4 w-4 text-[#25D366]" />
                  <span>WhatsApp</span>
                </a>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
            <p>
              © {new Date().getFullYear()} {settings.company_name || 'LocaBrink'} · Todos os direitos
              reservados.
            </p>
            <div className="flex items-center gap-4">
              {onOpenPartnerPortal && (
                <a
                  href="/parceiro"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenPartnerPortal();
                  }}
                  className="font-medium text-slate-500 transition-colors hover:text-[#2563eb] hover:underline"
                >
                  Sou Parceiro / Equipe
                </a>
              )}
              <a
                href="/admin"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenAdmin();
                }}
                className="text-slate-400 transition-colors hover:text-slate-700 hover:underline"
              >
                Acesso Restrito
              </a>
            </div>
          </div>
        </div>
      </footer>

      <FloatingWhatsAppButton
        whatsappNumber={settings.whatsapp_number}
        companyName={settings.company_name || 'LocaBrink'}
        customMessage="Olá equipe LocaBrink! Vi a página inicial e gostaria de tirar uma dúvida sobre locação de brinquedos."
      />
    </div>
  );
}
