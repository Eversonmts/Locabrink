import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  FileText,
  Instagram,
  Link2,
  Minus,
  PackageCheck,
  Plus,
  Ruler,
  ShoppingCart,
  Sparkles,
  Tag,
  Zap,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import {
  formatBRL,
  formatShortDate,
  getPublicCatalogToyUrl,
  parseInstagramLink,
  slugifyToyName,
} from '../../lib/formatters';
import {
  areDatesSequential,
  calculateMultiDateRentalPricing,
  checkToyAvailabilityLocal,
  checkToyAvailabilitySupabase,
  combineDateAndTimeToIso,
  getToyStockAvailability,
  sortUniqueDates,
} from '../../lib/rentalScheduling';
import type {
  Customer,
  CustomerFormValues,
  Rental,
  Settings,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';
import {
  getBrandThemeStyle,
  StorefrontBrandLogo,
} from '../storefront/BrandIdentity';
import { CartDrawer } from '../storefront/CartDrawer';
import { FloatingWhatsAppButton } from '../storefront/FloatingWhatsAppButton';
import { MultiDateSelector } from '../storefront/MultiDateSelector';
import { PublicBookingModal } from '../storefront/PublicBookingModal';
import { ToyMedia } from '../ui/ToyMedia';

interface PublicToyDetailViewProps {
  slug: string;
  toys: Toy[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  customers: Customer[];
  settings: Settings;
  onBackToCatalog: () => void;
  onOpenClientPortal: (prefillCpf?: string, prefillPhone?: string) => void;
  onSubmitPublicPreBooking: (params: {
    customerValues: CustomerFormValues;
    toyIds: string[];
    itemsQuantities?: Record<string, number>;
    eventDates: string[];
    startIso: string;
    endIso: string;
    discountAmount: number;
    totalPrice: number;
  }) => Promise<Rental>;
}

export function PublicToyDetailView({
  slug,
  toys,
  rentals,
  unavailableDates = [],
  customers,
  settings,
  onBackToCatalog,
  onOpenClientPortal,
  onSubmitPublicPreBooking,
}: PublicToyDetailViewProps) {
  const {
    eventDates,
    startDate,
    endDate,
    eventLocation,
    cartToyIds,
    cartQuantities,
    isCheckoutOpen,
    setToyQuantity,
    toggleCartItem,
    reserveNow,
    clampCartQuantities,
    openDrawer,
    closeCheckout,
    clearCart,
    pruneUnavailableFromCart,
  } = useCart();

  const activeToys = useMemo(
    () => toys.filter((t) => t.status !== 'inactive'),
    [toys],
  );

  const toy = useMemo(() => {
    const normalized = slug.trim().toLowerCase();
    return (
      activeToys.find(
        (t) =>
          t.id.toLowerCase() === normalized ||
          slugifyToyName(t.name) === normalized,
      ) ?? null
    );
  }, [activeToys, slug]);

  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [pendingQty, setPendingQty] = useState(1);
  const [remoteConflictMsg, setRemoteConflictMsg] = useState<string | null>(
    null,
  );

  useEffect(() => {
    setSelectedPhotoIdx(0);
    setPendingQty(1);
  }, [toy?.id]);

  const sortedDates = useMemo(() => sortUniqueDates(eventDates), [eventDates]);

  const startIso = useMemo(
    () => combineDateAndTimeToIso(startDate, '09:00'),
    [startDate],
  );
  const endIso = useMemo(
    () => combineDateAndTimeToIso(endDate, '19:00'),
    [endDate],
  );

  const isDateSelectionValid =
    sortedDates.length > 0 && areDatesSequential(sortedDates);

  useEffect(() => {
    let cancelled = false;
    if (!toy || !isDateSelectionValid) {
      setRemoteConflictMsg(null);
      return;
    }
    void checkToyAvailabilitySupabase({
      toyIds: [toy.id],
      startIso,
      endIso,
      eventDates: sortedDates,
      toys: activeToys,
      rentals,
      unavailableDates,
      customers,
    })
      .then((conflicts) => {
        if (cancelled) return;
        setRemoteConflictMsg(conflicts[0]?.message ?? null);
      })
      .catch((err) => {
        console.warn(
          '[LocaBrink] Falha ao verificar disponibilidade do brinquedo; usando estoque padrão:',
          err instanceof Error ? err.message : err,
        );
      });
    return () => {
      cancelled = true;
    };
  }, [
    toy,
    isDateSelectionValid,
    startIso,
    endIso,
    sortedDates,
    activeToys,
    rentals,
    unavailableDates,
    customers,
  ]);

  const availabilityByToyId = useMemo(() => {
    const map = new Map<
      string,
      { available: boolean; availableQuantity: number; reason?: string }
    >();
    if (!isDateSelectionValid) return map;
    activeToys.forEach((t) => {
      const info = getToyStockAvailability({
        toy: t,
        eventDates: sortedDates,
        startIso,
        endIso,
        rentals,
        unavailableDates,
      });
      map.set(t.id, {
        available: info.available,
        availableQuantity: info.availableQuantity,
      });
    });
    return map;
  }, [
    activeToys,
    isDateSelectionValid,
    sortedDates,
    startIso,
    endIso,
    rentals,
    unavailableDates,
  ]);

  const availability = useMemo(() => {
    if (!toy) {
      return {
        available: false,
        availableQuantity: 0,
        reason: 'Brinquedo não encontrado',
      };
    }
    if (!isDateSelectionValid) {
      return {
        available: false,
        availableQuantity: 0,
        reason: 'Selecione uma data válida',
      };
    }
    const stockInfo = getToyStockAvailability({
      toy,
      eventDates: sortedDates,
      startIso,
      endIso,
      rentals,
      unavailableDates,
    });
    if (!stockInfo.available) {
      return {
        available: false,
        availableQuantity: 0,
        reason:
          toy.status === 'maintenance'
            ? `${toy.name} está em manutenção preventiva.`
            : stockInfo.reason === 'manual_block'
              ? stockInfo.message ?? `${toy.name} indisponível nesta data.`
              : stockInfo.periodLabel
                ? `${toy.name} sem unidades livres em ${stockInfo.periodLabel}.`
                : `${toy.name} indisponível nesta data.`,
      };
    }
    if (remoteConflictMsg) {
      return {
        available: false,
        availableQuantity: 0,
        reason: remoteConflictMsg,
      };
    }
    return {
      available: true,
      availableQuantity: stockInfo.availableQuantity,
    };
  }, [
    toy,
    isDateSelectionValid,
    startIso,
    endIso,
    sortedDates,
    rentals,
    unavailableDates,
    remoteConflictMsg,
  ]);

  useEffect(() => {
    if (!isDateSelectionValid) return;
    const allConflicts = checkToyAvailabilityLocal({
      toyIds: activeToys.map((t) => t.id),
      startIso,
      endIso,
      eventDates: sortedDates,
      toys: activeToys,
      rentals,
      unavailableDates,
      customers,
    });
    if (allConflicts.length > 0) {
      const blockedSet = new Set(allConflicts.map((c) => c.toyId));
      const namesById = new Map(activeToys.map((t) => [t.id, t.name]));
      pruneUnavailableFromCart(blockedSet, namesById);
    }
    const maxMap = new Map<string, number>();
    availabilityByToyId.forEach((v, id) => {
      if (v.availableQuantity > 0) maxMap.set(id, v.availableQuantity);
    });
    if (maxMap.size > 0) clampCartQuantities(maxMap);
  }, [
    activeToys,
    availabilityByToyId,
    startIso,
    endIso,
    sortedDates,
    isDateSelectionValid,
    rentals,
    unavailableDates,
    customers,
    pruneUnavailableFromCart,
    clampCartQuantities,
  ]);

  const cartToys = useMemo(() => {
    const toyMap = new Map(activeToys.map((t) => [t.id, t]));
    return cartToyIds
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [activeToys, cartToyIds]);

  const isToyInCart = toy ? cartToyIds.includes(toy.id) : false;
  const safeMaxQty = Math.max(1, availability.availableQuantity);
  const activeQty = toy
    ? isToyInCart
      ? Math.min(Math.max(1, Math.round(cartQuantities[toy.id] ?? 1)), safeMaxQty)
      : Math.min(Math.max(1, pendingQty), safeMaxQty)
    : 1;

  const pricing = useMemo(() => {
    if (!toy) return null;
    return calculateMultiDateRentalPricing([toy], sortedDates, {
      [toy.id]: activeQty,
    });
  }, [toy, sortedDates, activeQty]);

  if (!toy) {
    return (
      <div className="min-h-screen bg-[#f8fafc] px-4 py-16">
        <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="font-display text-xl font-bold text-slate-900">
            Brinquedo não encontrado
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Este link pode ter sido alterado ou o brinquedo não está mais ativo no catálogo.
          </p>
          <button
            type="button"
            onClick={onBackToCatalog}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Ver Todo o Catálogo</span>
          </button>
        </div>
      </div>
    );
  }

  const photos = toy.photos.slice(0, 4);
  const safePhotoIdx = photos.length > 0 ? selectedPhotoIdx % photos.length : 0;
  const activePhoto = photos[safePhotoIdx];
  const dimensions = toy.dimensions?.trim();
  const isInCart = cartToyIds.includes(toy.id);

  const instagramMeta = parseInstagramLink(settings.instagram_url);

  return (
    <div
      style={getBrandThemeStyle(settings.primary_color)}
      className="min-h-screen bg-[#f8fafc] text-slate-900"
    >
      {/* Header Público (Zero links administrativos) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div
          className="h-1 w-full"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        />
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={onBackToCatalog}
            className="flex min-w-0 items-center gap-2 text-left whitespace-nowrap shrink-0"
          >
            <StorefrontBrandLogo
              logoUrl={settings.logo_url}
              companyName={settings.company_name}
              primaryColor={settings.primary_color}
              size="sm"
            />
            <span className="truncate max-w-[140px] sm:max-w-[220px] font-display text-base font-bold tracking-tight text-slate-900 sm:text-lg">
              {settings.company_name}
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {instagramMeta && (
              <a
                href={instagramMeta.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Instagram ${instagramMeta.handle}`}
                className="hidden h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 sm:inline-flex"
              >
                <Instagram className="h-4 w-4" />
              </a>
            )}

            <button
              type="button"
              onClick={onBackToCatalog}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap sm:h-10 sm:px-3"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ver Todo o Catálogo</span>
              <span className="sm:hidden">Catálogo</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenClientPortal()}
              className="hidden h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap md:inline-flex"
            >
              <FileText className="h-3.5 w-3.5 text-slate-500" />
              <span>Meus Contratos</span>
            </button>

            <button
              type="button"
              onClick={openDrawer}
              aria-label={`Abrir carrinho com ${cartToys.length} brinquedos`}
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--brand-primary-contrast)',
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-opacity hover:opacity-95 whitespace-nowrap sm:h-10 sm:gap-2 sm:px-3.5"
            >
              <ShoppingCart className="h-4 w-4" />
              <span className="hidden sm:inline">Carrinho</span>
              <span
                style={{ color: 'var(--brand-primary)' }}
                className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-white px-1.5 font-mono text-[11px] font-bold tabular-nums"
              >
                {cartToys.length}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Coluna Esquerda: Galeria de até 4 fotos */}
          <div className="space-y-4 lg:col-span-7">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-white">
              <ToyMedia
                src={activePhoto}
                alt={toy.name}
                category={toy.category}
                className="h-full w-full"
              />
              {!availability.available && (
                <div className="absolute top-4 left-4 rounded bg-[#ef4444] px-3 py-1 text-xs font-bold tracking-wider text-white uppercase shadow-sm">
                  INDISPONÍVEL NA DATA
                </div>
              )}
            </div>

            {photos.length > 1 && (
              <div className="grid grid-cols-4 gap-3">
                {photos.map((photoUrl, idx) => (
                  <button
                    key={`${photoUrl}-${idx}`}
                    type="button"
                    onClick={() => setSelectedPhotoIdx(idx)}
                    className={`aspect-[4/3] overflow-hidden rounded-lg border bg-white transition-all ${
                      idx === safePhotoIdx
                        ? 'border-[#2563eb] ring-2 ring-[#2563eb]/20'
                        : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={photoUrl}
                      alt={`${toy.name} foto ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}

            {/* Especificações e Descrição */}
            <section className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Especificações do Brinquedo
              </h2>
              <div
                className={`mt-3 grid grid-cols-1 gap-3 border-b border-slate-100 pb-4 text-xs ${
                  toy.subcategory && dimensions
                    ? 'sm:grid-cols-3'
                    : toy.subcategory || dimensions
                      ? 'sm:grid-cols-2'
                      : 'sm:grid-cols-1'
                }`}
              >
                <div className="rounded-lg bg-[#f8fafc] p-3">
                  <span className="block text-slate-500">Categoria</span>
                  <span className="mt-0.5 block font-semibold text-slate-900">
                    {toy.category}
                  </span>
                </div>
                {toy.subcategory && (
                  <div className="rounded-lg bg-[#f8fafc] p-3">
                    <span className="block text-slate-500">Subcategoria</span>
                    <span className="mt-0.5 block font-semibold text-slate-900">
                      {toy.subcategory}
                    </span>
                  </div>
                )}
                {dimensions && (
                  <div className="rounded-lg bg-[#f8fafc] p-3">
                    <span className="flex items-center gap-1 text-slate-500">
                      <Ruler className="h-3.5 w-3.5" />
                      <span>Dimensões / Porte</span>
                    </span>
                    <span className="mt-0.5 block font-mono font-semibold text-slate-900">
                      {dimensions}
                    </span>
                  </div>
                )}
              </div>
              {toy.description?.trim() && (
                <p className="mt-4 text-sm leading-relaxed text-slate-700">
                  {toy.description}
                </p>
              )}

              {(toy.included_items?.length ?? 0) > 0 && (
                <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                  <h3 className="flex items-center gap-1.5 font-display text-xs font-bold text-slate-900">
                    <PackageCheck className="h-4 w-4 text-[#2563eb]" />
                    <span>O que acompanha este brinquedo:</span>
                  </h3>
                  <ul className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {toy.included_items!.map((item, idx) => (
                      <li
                        key={`${item.name}-${idx}`}
                        className="flex items-center gap-2 rounded-lg border border-blue-100 bg-white px-3 py-2 text-xs text-slate-700"
                      >
                        <span className="inline-flex min-w-[26px] items-center justify-center rounded bg-[#2563eb]/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#2563eb] tabular-nums">
                          {item.quantity}x
                        </span>
                        <span className="font-medium text-slate-900">
                          {item.name}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>

          {/* Coluna Direita: Preços, Seletor de Data e Ações de Carrinho */}
          <div className="space-y-5 lg:col-span-5">
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#2563eb]">
                    {toy.category}
                    {toy.subcategory ? ` · ${toy.subcategory}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          getPublicCatalogToyUrl(toy.name),
                        );
                        setCopiedLink(true);
                        setTimeout(() => setCopiedLink(false), 2200);
                      } catch {
                        setCopiedLink(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-[#2563eb]"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Link copiado</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Copiar link direto</span>
                      </>
                    )}
                  </button>
                </div>

                <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900">
                  {toy.name}
                </h1>
              </div>

              {/* Tabela de Diárias: Dia Útil vs Fim de Semana */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5">
                  <span className="block text-xs text-slate-500">
                    Segunda a Quinta
                  </span>
                  <span className="mt-1 block font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatBRL(toy.price_weekday)}
                  </span>
                  <span className="text-[11px] text-slate-500">por dia</span>
                </div>

                <div className="rounded-lg border border-[#2563eb]/25 bg-[#2563eb]/5 p-3.5">
                  <span className="block text-xs text-[#2563eb]">
                    Sex a Dom / Feriado
                  </span>
                  <span className="mt-1 block font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                    {formatBRL(toy.price_weekend)}
                  </span>
                  <span className="text-[11px] text-slate-600">por dia</span>
                </div>
              </div>

              {/* Escolha das Datas do Evento */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                  <span>Selecione as Datas do Evento</span>
                </h2>

                <MultiDateSelector
                  idPrefix="detail-event-date"
                  constrainedToys={[toy]}
                  toyQuantities={{ [toy.id]: activeQty }}
                  rentals={rentals}
                  unavailableDates={unavailableDates}
                />
              </div>

              {/* Checagem Instantânea de Disponibilidade */}
              {availability.available ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-semibold text-emerald-800 tabular-nums">
                      Disponível{' '}
                      {availability.availableQuantity > 1
                        ? `(${availability.availableQuantity} unidades) `
                        : ''}
                      {sortedDates.length > 1
                        ? `em todas as ${sortedDates.length} datas`
                        : `em ${formatShortDate(sortedDates[0] ?? startDate)}`}
                    </p>
                    <p className="mt-0.5 text-emerald-700">
                      Livre para adicionar ao carrinho ou reservar agora.
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-3.5 text-xs"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                  <div>
                    <p className="font-semibold text-[#ef4444]">
                      Indisponível nesta data
                    </p>
                    <p className="mt-0.5 text-slate-700">
                      {availability.reason} Escolha outra data ou clique em &ldquo;Ver Todo o Catálogo&rdquo;.
                    </p>
                  </div>
                </div>
              )}

              {/* Seletor de Quantidade quando disponível > 1 */}
              {availability.available && availability.availableQuantity > 1 && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#f8fafc] px-4 py-2.5">
                  <div className="text-xs">
                    <span className="font-semibold text-slate-800">
                      Quantidade desejada
                    </span>
                    <span className="mt-0.5 block text-[11px] text-slate-500 tabular-nums">
                      Disponível: {availability.availableQuantity} unidades
                    </span>
                  </div>

                  <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
                    <button
                      type="button"
                      disabled={activeQty <= 1}
                      onClick={() => {
                        const next = Math.max(1, activeQty - 1);
                        if (isInCart) {
                          setToyQuantity(
                            toy.id,
                            next,
                            availability.availableQuantity,
                          );
                        } else {
                          setPendingQty(next);
                        }
                      }}
                      aria-label="Diminuir quantidade"
                      className="flex h-8 w-8 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-8 text-center font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {activeQty}
                    </span>
                    <button
                      type="button"
                      disabled={activeQty >= availability.availableQuantity}
                      onClick={() => {
                        const next = Math.min(
                          availability.availableQuantity,
                          activeQty + 1,
                        );
                        if (isInCart) {
                          setToyQuantity(
                            toy.id,
                            next,
                            availability.availableQuantity,
                          );
                        } else {
                          setPendingQty(next);
                        }
                      }}
                      aria-label="Aumentar quantidade"
                      className="flex h-8 w-8 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Banner Dinâmico + Resumo do Cálculo Progressivo */}
              {pricing && isDateSelectionValid && (
                <div className="space-y-2.5">
                  {pricing.totalDays <= 1 ? (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      <p className="leading-snug">
                        <strong>Dica:</strong> Adicione uma 2ª data e ganhe{' '}
                        <strong>25% de desconto</strong> na diária extra (e{' '}
                        <strong>50%</strong> a partir da 3ª data)!
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                      <Tag className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <p className="leading-snug font-medium">
                        Parabéns! Você está economizando{' '}
                        <strong className="font-mono text-emerald-700 tabular-nums">
                          {formatBRL(pricing.discountAmount)}
                        </strong>{' '}
                        neste pacote!
                      </p>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>Subtotal sem desconto</span>
                      <span className="font-mono font-medium tabular-nums">
                        {formatBRL(pricing.subtotalWithoutDiscount)}
                      </span>
                    </div>
                    {pricing.discountAmount > 0 && (
                      <div className="flex items-center justify-between text-xs text-emerald-700">
                        <span className="font-medium">Desconto Multidias</span>
                        <span className="font-mono font-semibold tabular-nums">
                          - {formatBRL(pricing.discountAmount)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                      <span className="text-xs font-semibold text-slate-700 tabular-nums">
                        Total Final ({activeQty > 1 ? `${activeQty} un. · ` : ''}
                        {pricing.totalDays}{' '}
                        {pricing.totalDays === 1 ? 'data' : 'datas'})
                      </span>
                      <span className="font-mono text-2xl font-bold text-[#2563eb] tabular-nums">
                        {formatBRL(pricing.totalPrice)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Ações: 1. Adicionar ao Carrinho, 2. Reservar Agora, 3. Ver Todo o Catálogo */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={!availability.available}
                  onClick={() => toggleCartItem(toy.id, activeQty)}
                  style={
                    !isInCart
                      ? {
                          borderColor: 'var(--brand-primary-border)',
                          backgroundColor: 'var(--brand-primary-soft)',
                          color: 'var(--brand-primary)',
                        }
                      : undefined
                  }
                  className={`flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-3 text-sm font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 ${
                    isInCart
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : ''
                  }`}
                >
                  {isInCart ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>
                        No Carrinho{activeQty > 1 ? ` (${activeQty})` : ''} (Continuar Navegando)
                      </span>
                    </>
                  ) : (
                    <>
                      <ShoppingCart className="h-4 w-4" />
                      <span>Adicionar ao Carrinho</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!availability.available}
                  onClick={() => reserveNow(toy.id, activeQty)}
                  style={
                    availability.available
                      ? {
                          backgroundColor: 'var(--brand-primary)',
                          color: 'var(--brand-primary-contrast)',
                        }
                      : undefined
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
                >
                  <Zap className="h-4 w-4" />
                  <span>
                    {availability.available
                      ? 'Reservar Agora'
                      : 'Indisponível nesta data'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onBackToCatalog}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Ver Todo o Catálogo</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <FloatingWhatsAppButton
        whatsappNumber={settings.whatsapp_number}
        companyName={settings.company_name}
        customMessage={`Olá equipe ${settings.company_name}! Gostaria de informações sobre o brinquedo *${toy.name}*.`}
      />

      <CartDrawer
        allToys={activeToys}
        availabilityByToyId={availabilityByToyId}
        rentals={rentals}
        unavailableDates={unavailableDates}
        settings={settings}
        onBrowseCatalog={onBackToCatalog}
      />

      <PublicBookingModal
        isOpen={isCheckoutOpen}
        selectedToys={cartToys.length > 0 ? cartToys : [toy]}
        toyQuantities={
          cartToys.length > 0 ? cartQuantities : { [toy.id]: activeQty }
        }
        eventDates={sortedDates}
        initialEventLocation={eventLocation}
        allToys={activeToys}
        rentals={rentals}
        unavailableDates={unavailableDates}
        customers={customers}
        settings={settings}
        onClose={closeCheckout}
        onSubmitPublicPreBooking={onSubmitPublicPreBooking}
        onSuccessResetSelection={clearCart}
        onOpenClientPortal={(cpf, phone) => onOpenClientPortal(cpf, phone)}
      />
    </div>
  );
}
