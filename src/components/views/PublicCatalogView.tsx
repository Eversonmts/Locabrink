import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Instagram,
  MapPin,
  MessageCircle,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import {
  buildWhatsAppHref,
  formatBRL,
  formatShortDate,
  isValidCpfCnpjLength,
  maskCpfCnpj,
  parseInstagramLink,
  slugifyToyName,
} from '../../lib/formatters';
import {
  areDatesSequential,
  calculateMultiDateRentalPricing,
  checkToyAvailabilitySupabase,
  combineDateAndTimeToIso,
  getCatalogToyAvailabilityForDates,
  sortUniqueDates,
} from '../../lib/rentalScheduling';
import {
  type Customer,
  type CustomerFormValues,
  type Rental,
  type Settings,
  type Toy,
  type ToyCategoryRecord,
  type ToyUnavailableDate,
} from '../../types/database';
import {
  getBrandThemeStyle,
  StorefrontBrandLogo,
} from '../storefront/BrandIdentity';
import { CartDrawer } from '../storefront/CartDrawer';
import { FloatingWhatsAppButton } from '../storefront/FloatingWhatsAppButton';
import { MultiDateSelector } from '../storefront/MultiDateSelector';
import { PublicBookingModal } from '../storefront/PublicBookingModal';
import {
  type CatalogDateAvailabilityStatus,
  PublicCatalogCard,
} from '../storefront/PublicCatalogCard';

export { StorefrontBrandLogo };

interface PublicCatalogViewProps {
  toys: Toy[];
  categories?: ToyCategoryRecord[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  customers: Customer[];
  settings: Settings;
  onOpenHome?: () => void;
  onOpenToySlug: (slug: string) => void;
  onOpenClientPortal: (prefillCpf?: string, prefillPhone?: string) => void;
  onOpenPartnerPortal?: () => void;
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

export function PublicCatalogView({
  toys,
  categories = [],
  rentals,
  unavailableDates = [],
  customers,
  settings,
  onOpenHome,
  onOpenToySlug,
  onOpenClientPortal,
  onOpenPartnerPortal,
  onSubmitPublicPreBooking,
}: PublicCatalogViewProps) {
  const {
    eventDates,
    startDate,
    endDate,
    eventLocation,
    cartToyIds,
    cartQuantities,
    isCheckoutOpen,
    removedUnavailableNames,
    setEventLocation,
    setToyQuantity,
    toggleCartItem,
    reserveNow,
    clampCartQuantities,
    openDrawer,
    closeCheckout,
    clearCart,
    pruneUnavailableFromCart,
    dismissRemovedAlert,
  } = useCart();

  // Estado inicial exibe TODOS os brinquedos e inicia na categoria "Todos"
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const [cpfModalOpen, setCpfModalOpen] = useState(false);
  const [quickCpf, setQuickCpf] = useState('');
  const [quickCpfError, setQuickCpfError] = useState<string | null>(null);

  const [remoteUnavailableMap, setRemoteUnavailableMap] = useState<
    Record<string, { reason: string; status: CatalogDateAvailabilityStatus }>
  >({});

  const brandThemeStyle = useMemo(
    () => getBrandThemeStyle(settings.primary_color),
    [settings.primary_color],
  );
  const instagramMeta = useMemo(
    () => parseInstagramLink(settings.instagram_url),
    [settings.instagram_url],
  );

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

  const sortedCategories = useMemo(
    () =>
      [...categories].sort((a, b) => {
        const diff = Number(a.display_order ?? 0) - Number(b.display_order ?? 0);
        if (diff !== 0) return diff;
        return String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
      }),
    [categories],
  );

  const activeCatalogToys = useMemo(() => {
    const active = toys.filter((t) => t.status !== 'inactive');
    return [...active].sort((a, b) => {
      const orderDiff = Number(a.display_order ?? 0) - Number(b.display_order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
    });
  }, [toys]);

  const availableCategories = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    sortedCategories.forEach((c) => {
      const clean = c.name.trim();
      const key = clean.toLowerCase();
      if (clean && !seen.has(key)) {
        seen.add(key);
        ordered.push(clean);
      }
    });
    activeCatalogToys.forEach((t) => {
      const clean = t.category?.trim() || 'Outros Brinquedos';
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(clean);
      }
    });
    return ordered;
  }, [sortedCategories, activeCatalogToys]);

  const availableSubcategories = useMemo(() => {
    if (selectedCategory === 'all') return [];
    const matchedCat = categories.find(
      (c) => c.name.toLowerCase() === selectedCategory.toLowerCase(),
    );
    const set = new Set<string>(matchedCat?.subcategories ?? []);
    activeCatalogToys.forEach((t) => {
      if (t.category === selectedCategory && t.subcategory) {
        set.add(t.subcategory);
      }
    });
    return Array.from(set);
  }, [categories, selectedCategory, activeCatalogToys]);

  const handleSelectCategory = (cat: string) => {
    setSelectedCategory(cat);
    setSelectedSubcategory('all');
  };

  // Pré-seleciona o brinquedo no carrinho quando o cliente vem pelo botão "Reservar Agora" da Landing Page
  useEffect(() => {
    if (typeof window === 'undefined' || activeCatalogToys.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const preselectId = params.get('reservar');
    if (!preselectId) return;

    const matched = activeCatalogToys.find((t) => t.id === preselectId);
    if (matched) {
      reserveNow(matched.id);
    }
    params.delete('reservar');
    const cleanQuery = params.toString();
    window.history.replaceState(
      {},
      '',
      cleanQuery ? `/catalogo?${cleanQuery}` : '/catalogo',
    );
  }, [activeCatalogToys, reserveNow]);

  useEffect(() => {
    let cancelled = false;
    if (!isDateSelectionValid) return;

    void checkToyAvailabilitySupabase({
      toyIds: activeCatalogToys.map((t) => t.id),
      startIso,
      endIso,
      eventDates: sortedDates,
      toys: activeCatalogToys,
      rentals,
      unavailableDates,
      customers,
    })
      .then((conflicts) => {
        if (cancelled) return;
        const map: Record<
          string,
          { reason: string; status: CatalogDateAvailabilityStatus }
        > = {};
        conflicts.forEach((c) => {
          map[c.toyId] = {
            status: c.reason === 'maintenance' ? 'maintenance' : 'allocated',
            reason:
              c.reason === 'maintenance'
                ? 'Em manutenção preventiva'
                : c.reason === 'manual_block'
                  ? c.manualBlockReason
                    ? `Indisponível nesta data · ${c.manualBlockReason}`
                    : 'Indisponível nesta data'
                  : c.periodLabel
                    ? `Alocado em ${c.periodLabel}`
                    : `Alocado em ${formatShortDate(startIso)}`,
          };
        });
        setRemoteUnavailableMap(map);
      })
      .catch((err) => {
        console.warn(
          '[LocaBrink] Falha na verificação de disponibilidade do catálogo; mantendo estoque padrão:',
          err instanceof Error ? err.message : err,
        );
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeCatalogToys,
    startIso,
    endIso,
    sortedDates,
    isDateSelectionValid,
    rentals,
    unavailableDates,
    customers,
  ]);

  const availabilityByToyId = useMemo(() => {
    const map = new Map<
      string,
      {
        available: boolean;
        availableQuantity: number;
        status: CatalogDateAvailabilityStatus;
        reason?: string;
      }
    >();
    if (!isDateSelectionValid) {
      activeCatalogToys.forEach((t) =>
        map.set(t.id, {
          available: false,
          availableQuantity: 0,
          status: t.status === 'maintenance' ? 'maintenance' : 'allocated',
          reason: 'Selecione uma data válida',
        }),
      );
      return map;
    }

    activeCatalogToys.forEach((toy) => {
      const catalogAvail = getCatalogToyAvailabilityForDates({
        toy,
        eventDates: sortedDates,
        rentals,
        unavailableDates,
      });
      const stockInfo = catalogAvail.stockInfo;
      const remoteConflict = remoteUnavailableMap[toy.id];
      if (catalogAvail.available && !remoteConflict) {
        map.set(toy.id, {
          available: true,
          availableQuantity: catalogAvail.availableQuantity,
          status: 'available',
        });
      } else {
        const status: CatalogDateAvailabilityStatus =
          remoteConflict?.status ??
          (catalogAvail.status === 'maintenance' ? 'maintenance' : 'allocated');
        const reason =
          remoteConflict?.reason ??
          (catalogAvail.status === 'maintenance'
            ? stockInfo.manualBlockReason
              ? `Em manutenção · ${stockInfo.manualBlockReason}`
              : 'Em manutenção preventiva'
            : stockInfo.reason === 'manual_block'
              ? stockInfo.manualBlockReason
                ? `Alocado · ${stockInfo.manualBlockReason}`
                : 'Alocado nesta data'
              : stockInfo.periodLabel
                ? `Sem unidades livres em ${stockInfo.periodLabel}`
                : `Alocado em ${formatShortDate(startIso)}`);
        map.set(toy.id, {
          available: false,
          availableQuantity: 0,
          status,
          reason,
        });
      }
    });
    return map;
  }, [
    activeCatalogToys,
    startIso,
    endIso,
    sortedDates,
    isDateSelectionValid,
    rentals,
    unavailableDates,
    remoteUnavailableMap,
  ]);

  // Remove itens indisponíveis e ajusta quantidades no carrinho ao trocar as datas
  useEffect(() => {
    const unavailableIds = new Set<string>();
    const namesById = new Map<string, string>();
    const maxQtyById = new Map<string, number>();

    activeCatalogToys.forEach((toy) => {
      namesById.set(toy.id, toy.name);
      const info = availabilityByToyId.get(toy.id);
      if (!info || !info.available || info.availableQuantity <= 0) {
        unavailableIds.add(toy.id);
      } else {
        maxQtyById.set(toy.id, info.availableQuantity);
      }
    });

    if (unavailableIds.size > 0) {
      pruneUnavailableFromCart(unavailableIds, namesById);
    }
    if (maxQtyById.size > 0) {
      clampCartQuantities(maxQtyById);
    }
  }, [
    activeCatalogToys,
    availabilityByToyId,
    pruneUnavailableFromCart,
    clampCartQuantities,
  ]);

  const categoryCounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const counts = new Map<string, number>();
    let total = 0;

    activeCatalogToys.forEach((toy) => {
      const avail = availabilityByToyId.get(toy.id)?.available ?? false;
      if (onlyAvailable && !avail) return;
      if (
        q &&
        !toy.name.toLowerCase().includes(q) &&
        !toy.category.toLowerCase().includes(q) &&
        !(toy.subcategory ?? '').toLowerCase().includes(q) &&
        !(toy.description ?? '').toLowerCase().includes(q) &&
        !(toy.included_items ?? []).some((item) =>
          item.name.toLowerCase().includes(q),
        )
      ) {
        return;
      }
      total += 1;
      const key = (toy.category?.trim() || 'Outros Brinquedos').toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });

    return { total, counts };
  }, [activeCatalogToys, availabilityByToyId, onlyAvailable, searchQuery]);

  const displayedToys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const selectedCatKey = selectedCategory.trim().toLowerCase();
    return activeCatalogToys.filter((toy) => {
      const avail = availabilityByToyId.get(toy.id)?.available ?? false;
      if (onlyAvailable && !avail) return false;
      if (selectedCategory !== 'all') {
        const toyCatKey = (toy.category?.trim() || 'Outros Brinquedos').toLowerCase();
        if (toyCatKey !== selectedCatKey) return false;
      }
      if (
        selectedSubcategory !== 'all' &&
        (toy.subcategory ?? '') !== selectedSubcategory
      ) {
        return false;
      }
      if (
        q &&
        !toy.name.toLowerCase().includes(q) &&
        !toy.category.toLowerCase().includes(q) &&
        !(toy.subcategory ?? '').toLowerCase().includes(q) &&
        !(toy.description ?? '').toLowerCase().includes(q) &&
        !(toy.included_items ?? []).some((item) =>
          item.name.toLowerCase().includes(q),
        )
      ) {
        return false;
      }
      return true;
    });
  }, [
    activeCatalogToys,
    availabilityByToyId,
    onlyAvailable,
    selectedCategory,
    selectedSubcategory,
    searchQuery,
  ]);

  const groupedSections = useMemo(() => {
    const buckets = new Map<string, { categoryName: string; toys: Toy[] }>();
    displayedToys.forEach((toy) => {
      const rawCat = toy.category?.trim() || 'Outros Brinquedos';
      const key = rawCat.toLowerCase();
      const existing = buckets.get(key);
      if (existing) {
        existing.toys.push(toy);
      } else {
        buckets.set(key, { categoryName: rawCat, toys: [toy] });
      }
    });

    const orderedSections: Array<{
      categoryName: string;
      domId: string;
      toys: Toy[];
    }> = [];
    const consumedKeys = new Set<string>();

    availableCategories.forEach((catName) => {
      const key = catName.trim().toLowerCase();
      const bucket = buckets.get(key);
      if (bucket && bucket.toys.length > 0) {
        consumedKeys.add(key);
        orderedSections.push({
          categoryName: bucket.categoryName,
          domId: `cat-section-${slugifyToyName(bucket.categoryName)}`,
          toys: bucket.toys,
        });
      }
    });

    buckets.forEach((bucket, key) => {
      if (!consumedKeys.has(key) && bucket.toys.length > 0) {
        orderedSections.push({
          categoryName: bucket.categoryName,
          domId: `cat-section-${slugifyToyName(bucket.categoryName)}`,
          toys: bucket.toys,
        });
      }
    });

    return orderedSections;
  }, [displayedToys, availableCategories]);

  const cartToys = useMemo(() => {
    const toyMap = new Map(activeCatalogToys.map((t) => [t.id, t]));
    return cartToyIds
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [activeCatalogToys, cartToyIds]);

  const cartPricing = useMemo(
    () => calculateMultiDateRentalPricing(cartToys, sortedDates, cartQuantities),
    [cartToys, sortedDates, cartQuantities],
  );
  const cartTotal = cartPricing.totalPrice;

  const availableCount = useMemo(() => {
    let count = 0;
    availabilityByToyId.forEach((val) => {
      if (val.available) count += 1;
    });
    return count;
  }, [availabilityByToyId]);

  const adminWhatsAppHref = buildWhatsAppHref(settings.whatsapp_number ?? '');

  const handleQuickCpfSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidCpfCnpjLength(quickCpf)) {
      setQuickCpfError('Informe um CPF ou CNPJ válido.');
      return;
    }
    setQuickCpfError(null);
    setCpfModalOpen(false);
    onOpenClientPortal(quickCpf);
  };

  return (
    <div
      style={brandThemeStyle}
      className="min-h-screen bg-[#f8fafc] text-slate-900"
    >
      {/* Cabeçalho Fixo Enxuto: Logo LocaBrink + Instagram, Meus Contratos e Carrinho */}
      <header className="fixed inset-x-0 top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div
          className="h-1 w-full"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        />
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <a
            href={onOpenHome ? '/' : '/catalogo'}
            onClick={(e) => {
              e.preventDefault();
              if (onOpenHome) {
                onOpenHome();
              } else {
                setSelectedCategory('all');
                setSelectedSubcategory('all');
                setSearchQuery('');
              }
            }}
            className="flex min-w-0 shrink-0 items-center gap-2.5 whitespace-nowrap"
          >
            <StorefrontBrandLogo
              logoUrl={settings.logo_url}
              companyName={settings.company_name}
              primaryColor={settings.primary_color}
              size="sm"
            />
            <span className="max-w-[140px] truncate font-display text-base font-bold tracking-tight text-slate-900 sm:max-w-[220px] sm:text-lg">
              {settings.company_name}
            </span>
          </a>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {instagramMeta && (
              <a
                href={instagramMeta.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Instagram ${instagramMeta.handle}`}
                title={instagramMeta.handle}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 sm:h-10 sm:px-3"
              >
                <Instagram className="h-4 w-4 shrink-0 text-pink-600" />
                <span className="hidden md:inline">{instagramMeta.handle}</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => setCpfModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap sm:h-10 sm:px-3.5"
            >
              <FileText className="h-4 w-4 shrink-0 text-slate-500" />
              <span className="hidden sm:inline">Meus Contratos</span>
              <span className="sm:hidden">Contratos</span>
            </button>

            <button
              type="button"
              onClick={openDrawer}
              aria-label={`Abrir carrinho com ${cartToys.length} brinquedos`}
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--brand-primary-contrast)',
              }}
              className="relative inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold shadow-xs transition-opacity hover:opacity-95 whitespace-nowrap sm:h-10 sm:gap-2 sm:px-4"
            >
              <ShoppingCart className="h-4 w-4 shrink-0" />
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

      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-24 pb-12 sm:space-y-6 sm:px-6 sm:pt-28 lg:px-8">
        {/* Cabeçalho da Página + Barra de Filtros Integrada + Pills de Categoria */}
        <section className="space-y-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1
                className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl"
                style={{ textWrap: 'balance' }}
              >
                Catálogo de Brinquedos para Festas
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Selecione a data do evento, confira a disponibilidade em tempo real e monte seu combo.
              </p>
            </div>
          </div>

          {/* Barra de Filtros Compacta em Grid de 12 Colunas (1 linha no desktop, empilhada no mobile) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 md:grid-cols-12 md:items-start md:gap-3">
              {/* Coluna 1 (4 cols): Data do Evento */}
              <div className="sm:col-span-2 md:col-span-4">
                <MultiDateSelector
                  inlineFilter
                  idPrefix="store-event-date"
                  constrainedToys={cartToys}
                  toyQuantities={cartQuantities}
                  rentals={rentals}
                  unavailableDates={unavailableDates}
                />
              </div>

              {/* Coluna 2 (3 cols): Bairro / Cidade */}
              <div className="md:col-span-3">
                <label
                  htmlFor="store-location"
                  className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#ef4444]" />
                  <span>Bairro / Cidade</span>
                </label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="store-location"
                    type="text"
                    value={eventLocation}
                    onChange={(e) => setEventLocation(e.target.value)}
                    placeholder="Ex: Pinhais / Curitiba"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15 focus:outline-none"
                  />
                </div>
              </div>

              {/* Coluna 3 (3 cols): Buscar Brinquedo */}
              <div className="md:col-span-3">
                <label
                  htmlFor="store-search"
                  className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                >
                  <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>Buscar Brinquedo</span>
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="store-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nome ou tipo..."
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Limpar busca"
                      onClick={() => setSearchQuery('')}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Coluna 4 (2 cols): Disponibilidade (Toggle Switch + Contador Discreto) */}
              <div className="sm:col-span-2 md:col-span-2">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Disponibilidade
                </span>
                <div className="flex h-10 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3">
                  <label
                    htmlFor="store-only-available"
                    className="cursor-pointer truncate text-xs font-medium text-slate-700 select-none"
                  >
                    Ocultar indisponíveis
                  </label>
                  <button
                    id="store-only-available"
                    type="button"
                    role="switch"
                    aria-checked={onlyAvailable}
                    onClick={() => setOnlyAvailable((v) => !v)}
                    style={
                      onlyAvailable
                        ? { backgroundColor: 'var(--brand-primary, #2563eb)' }
                        : undefined
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      onlyAvailable ? '' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        onlyAvailable ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] font-medium text-slate-500 tabular-nums">
                  {availableCount} de {activeCatalogToys.length} disponíveis
                </p>
              </div>
            </div>
          </div>

          {/* Navegação Rápida de Categorias (Pills Interativas com Rolagem Horizontal Suave) */}
          <div className="space-y-2">
            <div
              role="tablist"
              aria-label="Categorias do catálogo"
              className="flex items-center gap-2 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCategory === 'all'}
                onClick={() => handleSelectCategory('all')}
                style={
                  selectedCategory === 'all'
                    ? {
                        backgroundColor: 'var(--brand-primary, #2563eb)',
                        color: 'var(--brand-primary-contrast, #ffffff)',
                      }
                    : undefined
                }
                className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all whitespace-nowrap ${
                  selectedCategory === 'all'
                    ? 'shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span>Todos</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                    selectedCategory === 'all'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {categoryCounts.total}
                </span>
              </button>

              {availableCategories.map((cat) => {
                const isActive =
                  selectedCategory.trim().toLowerCase() === cat.trim().toLowerCase();
                const catCount =
                  categoryCounts.counts.get(cat.trim().toLowerCase()) ?? 0;

                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleSelectCategory(cat)}
                    style={
                      isActive
                        ? {
                            backgroundColor: 'var(--brand-primary, #2563eb)',
                            color: 'var(--brand-primary-contrast, #ffffff)',
                          }
                        : undefined
                    }
                    className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all whitespace-nowrap ${
                      isActive
                        ? 'shadow-xs'
                        : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span>{cat}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {catCount}
                    </span>
                  </button>
                );
              })}
            </div>

            {availableSubcategories.length > 0 && (
              <div
                role="tablist"
                aria-label="Filtrar por subcategoria"
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
              >
                <span className="mr-1 shrink-0 text-[11px] font-semibold text-slate-500">
                  Subcategoria:
                </span>
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedSubcategory === 'all'}
                  onClick={() => setSelectedSubcategory('all')}
                  style={
                    selectedSubcategory === 'all'
                      ? {
                          backgroundColor: 'var(--brand-primary, #2563eb)',
                          color: 'var(--brand-primary-contrast, #ffffff)',
                        }
                      : undefined
                  }
                  className={`h-7 shrink-0 rounded-full px-3 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    selectedSubcategory === 'all'
                      ? ''
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Todas
                </button>
                {availableSubcategories.map((sub) => (
                  <button
                    key={sub}
                    type="button"
                    role="tab"
                    aria-selected={selectedSubcategory === sub}
                    onClick={() => setSelectedSubcategory(sub)}
                    style={
                      selectedSubcategory === sub
                        ? {
                            backgroundColor: 'var(--brand-primary, #2563eb)',
                            color: 'var(--brand-primary-contrast, #ffffff)',
                          }
                        : undefined
                    }
                    className={`h-7 shrink-0 rounded-full px-3 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      selectedSubcategory === sub
                        ? ''
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {sub}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Aviso caso item do carrinho tenha ficado indisponível ao trocar as datas */}
        {removedUnavailableNames.length > 0 && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-5 py-4 text-xs text-[#ef4444]"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">
                  Item removido do carrinho na nova data
                </p>
                <p className="mt-0.5 text-slate-700">
                  {removedUnavailableNames.join(', ')} não está disponível em{' '}
                  <strong className="font-mono">
                    {formatShortDate(startIso)}
                  </strong>
                  . Escolha outro brinquedo disponível abaixo.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissRemovedAlert}
              aria-label="Fechar aviso"
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Seções Agrupadas por Categoria (Ordenadas por display_order) */}
        <section aria-label="Brinquedos do catálogo" className="space-y-8">
          {!isDateSelectionValid ? (
            <div className="rounded-xl border border-[#ef4444]/30 bg-white p-8 text-center text-sm text-[#ef4444]">
              Selecione ao menos uma data válida para visualizar os brinquedos disponíveis.
            </div>
          ) : activeCatalogToys.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
              <p className="font-display text-base font-semibold text-slate-900">
                Nenhum brinquedo cadastrado no momento
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Cadastre brinquedos no painel administrativo para exibi-los no catálogo online.
              </p>
            </div>
          ) : displayedToys.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
              <p className="font-display text-base font-semibold text-slate-900">
                Nenhum brinquedo encontrado para este filtro
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Tente limpar a busca ou voltar para a categoria &ldquo;Todos&rdquo;.
              </p>
              {(selectedCategory !== 'all' ||
                selectedSubcategory !== 'all' ||
                searchQuery ||
                onlyAvailable) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    setSelectedSubcategory('all');
                    setSearchQuery('');
                    setOnlyAvailable(false);
                  }}
                  style={{
                    backgroundColor: 'var(--brand-primary)',
                    color: 'var(--brand-primary-contrast)',
                  }}
                  className="mt-4 inline-flex items-center rounded-lg px-4 py-2 text-xs font-semibold"
                >
                  Mostrar Todos os Brinquedos
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-8">
              {groupedSections.map((section) => (
                <section
                  key={section.domId}
                  id={section.domId}
                  aria-labelledby={`${section.domId}-title`}
                  className="scroll-mt-24 space-y-4"
                >
                  <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-2.5">
                    <h2
                      id={`${section.domId}-title`}
                      className="font-display text-lg font-bold tracking-tight text-slate-900 sm:text-xl"
                    >
                      {section.categoryName}
                    </h2>
                    <span className="font-mono text-xs font-medium text-slate-500 tabular-nums">
                      {section.toys.length}{' '}
                      {section.toys.length === 1 ? 'opção' : 'opções'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
                    {section.toys.map((toy) => {
                      const avail = availabilityByToyId.get(toy.id) ?? {
                        available: false,
                        availableQuantity: 0,
                        status: 'allocated' as CatalogDateAvailabilityStatus,
                      };

                      return (
                        <PublicCatalogCard
                          key={toy.id}
                          toy={toy}
                          sortedDates={sortedDates}
                          availabilityStatus={avail.status}
                          isAvailable={avail.available}
                          availableQuantity={avail.availableQuantity}
                          unavailableReason={avail.reason}
                          isInCart={cartToyIds.includes(toy.id)}
                          cartQuantity={cartQuantities[toy.id] ?? 1}
                          onAddToCart={toggleCartItem}
                          onReserveNow={reserveNow}
                          onSetQuantity={(toyId, nextQty) =>
                            setToyQuantity(
                              toyId,
                              nextQty,
                              avail.availableQuantity,
                            )
                          }
                          onViewDetails={(selected) =>
                            onOpenToySlug(slugifyToyName(selected.name))
                          }
                        />
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>

        {/* Barra Flutuante do Carrinho (com margem para o botão flutuante do WhatsApp) */}
        {cartToys.length > 0 && (
          <div
            style={{ borderColor: 'var(--brand-primary-border)' }}
            className="sticky bottom-4 z-20 mr-16 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3 shadow-lg sm:mr-20 sm:px-5"
          >
            <div className="flex items-center gap-3">
              <div
                style={{
                  backgroundColor: 'var(--brand-primary-soft)',
                  color: 'var(--brand-primary)',
                }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
              >
                <ShoppingCart className="h-4 w-4" />
              </div>
              <div className="text-xs sm:text-sm">
                <span className="font-semibold text-slate-900 tabular-nums">
                  {cartToys.length} item(ns)
                </span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span
                  style={{ color: 'var(--brand-primary)' }}
                  className="font-mono font-bold tabular-nums"
                >
                  {formatBRL(cartTotal)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={openDrawer}
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--brand-primary-contrast)',
              }}
              className="rounded-lg px-3.5 py-2 text-xs font-semibold hover:opacity-95 whitespace-nowrap"
            >
              Ver Carrinho e Finalizar
            </button>
          </div>
        )}
      </main>

      {/* Rodapé Público com Logotipo e Instagram configurados (Zero referências ao /admin) */}
      <footer className="mt-12 border-t border-slate-200 bg-white pb-20 pt-8 sm:pb-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-5 px-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <StorefrontBrandLogo
              logoUrl={settings.logo_url}
              companyName={settings.company_name}
              primaryColor={settings.primary_color}
              size="sm"
            />
            <div>
              <p className="font-semibold text-slate-800">
                {settings.company_name}
              </p>
              <p className="mt-0.5">
                {settings.domain ? `${settings.domain} · ` : ''}Reservas e contratos online
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            {instagramMeta && (
              <a
                href={instagramMeta.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-slate-900 hover:underline"
              >
                <Instagram className="h-3.5 w-3.5 text-pink-600" />
                <span>{instagramMeta.handle}</span>
              </a>
            )}
            {adminWhatsAppHref && (
              <a
                href={adminWhatsAppHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:underline"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>WhatsApp</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => onOpenClientPortal()}
              style={{ color: 'var(--brand-primary)' }}
              className="font-semibold hover:underline"
            >
              Portal do Cliente (Meus Contratos)
            </button>
            {onOpenPartnerPortal && (
              <a
                href="/parceiro"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenPartnerPortal();
                }}
                className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
              >
                Sou Parceiro / Equipe
              </a>
            )}
          </div>
        </div>
      </footer>

      {/* Botão Flutuante do WhatsApp (Canto Inferior Direito) */}
      <FloatingWhatsAppButton
        whatsappNumber={settings.whatsapp_number}
        companyName={settings.company_name}
      />

      {/* Drawer do Carrinho + Modal de Finalização Unificada */}
      <CartDrawer
        allToys={activeCatalogToys}
        availabilityByToyId={availabilityByToyId}
        rentals={rentals}
        unavailableDates={unavailableDates}
        settings={settings}
      />

      <PublicBookingModal
        isOpen={isCheckoutOpen}
        selectedToys={cartToys}
        toyQuantities={cartQuantities}
        eventDates={sortedDates}
        initialEventLocation={eventLocation}
        allToys={activeCatalogToys}
        rentals={rentals}
        unavailableDates={unavailableDates}
        customers={customers}
        settings={settings}
        onClose={closeCheckout}
        onSubmitPublicPreBooking={onSubmitPublicPreBooking}
        onSuccessResetSelection={clearCart}
        onOpenClientPortal={(cpf, phone) => onOpenClientPortal(cpf, phone)}
      />

      {/* Modal Rápido de CPF para Acesso ao Portal do Cliente */}
      {cpfModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-cpf-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <h2
                id="quick-cpf-title"
                className="font-display text-base font-bold text-slate-900"
              >
                Acessar Meus Contratos
              </h2>
              <button
                type="button"
                onClick={() => setCpfModalOpen(false)}
                aria-label="Fechar"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleQuickCpfSubmit} className="mt-4 space-y-4">
              <p className="text-xs leading-relaxed text-slate-600">
                Informe o CPF ou CNPJ utilizado na reserva para consultar o status da análise, assinar o contrato e acessar o Pix do sinal.
              </p>

              <div>
                <label
                  htmlFor="quick-cpf-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  CPF ou CNPJ *
                </label>
                <input
                  id="quick-cpf-input"
                  type="text"
                  inputMode="numeric"
                  value={quickCpf}
                  onChange={(e) => setQuickCpf(maskCpfCnpj(e.target.value))}
                  placeholder="000.000.000-00"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[var(--brand-primary)] focus:outline-none"
                />
                {quickCpfError && (
                  <p className="mt-1 text-xs text-[#ef4444]">{quickCpfError}</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCpfModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  style={{
                    backgroundColor: 'var(--brand-primary)',
                    color: 'var(--brand-primary-contrast)',
                  }}
                  className="rounded-lg px-4 py-2 text-xs font-semibold hover:opacity-95"
                >
                  Continuar para Portal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
