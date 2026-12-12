import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  ExternalLink,
  Handshake,
  Lock,
  LogOut,
  MapPin,
  Package,
  Phone,
  ShoppingBag,
  Sparkles,
  User,
  Wrench,
  X,
} from 'lucide-react';
import type { DesiredToyUnavailableBlock } from '../../hooks/useToyUnavailableDates';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  maskWhatsAppPhone,
  RENTAL_STATUS_META,
} from '../../lib/formatters';
import {
  isPartnerDirectRental,
  resolveEffectivePartnerSharePercentage,
} from '../../lib/partnerPayouts';
import {
  getCatalogToyAvailabilityForDates,
  getTodayLocalDateStr,
  isValidYmdDate,
  isWeekendYmd,
} from '../../lib/rentalScheduling';
import type {
  Customer,
  PartnerSession,
  Rental,
  Settings,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';
import { StorefrontBrandLogo } from '../storefront/BrandIdentity';
import { ToyAvailabilityCalendarPanel } from '../toys/ToyAvailabilityModal';
import { ToyMedia } from '../ui/ToyMedia';

export interface CreatePartnerCounterRentalInput {
  toyId: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  customerName: string;
  customerPhone: string;
  eventAddress: string;
  totalPrice: number;
  notes: string;
}

interface PartnerPortalViewProps {
  partner: PartnerSession;
  toys: Toy[];
  rentals: Rental[];
  customers: Customer[];
  unavailableDates: ToyUnavailableDate[];
  settings: Settings;
  isSavingAvailability?: boolean;
  onSaveToyAvailability: (
    toyId: string,
    desiredBlocks: DesiredToyUnavailableBlock[],
  ) => Promise<unknown>;
  onCreatePartnerRental: (
    input: CreatePartnerCounterRentalInput,
  ) => Promise<Rental>;
  onSignOut: () => void;
  onOpenCatalog: () => void;
}

type PartnerTab = 'toys' | 'block_dates' | 'new_rental' | 'my_rentals';

export function PartnerPortalView({
  partner,
  toys,
  rentals,
  customers,
  unavailableDates,
  settings,
  isSavingAvailability = false,
  onSaveToyAvailability,
  onCreatePartnerRental,
  onSignOut,
  onOpenCatalog,
}: PartnerPortalViewProps) {
  const isSeller = partner.role === 'seller';
  const [activeTab, setActiveTab] = useState<PartnerTab>(
    isSeller ? 'new_rental' : 'toys',
  );
  const [isRentalModalOpen, setIsRentalModalOpen] = useState(false);
  const [blockDatesToyId, setBlockDatesToyId] = useState<string>('');

  // Lançamento de Locação (Balcão do Parceiro / Vendedor)
  const ownedToys = useMemo(
    () =>
      isSeller
        ? toys.filter((t) => t.status !== 'inactive')
        : toys.filter((t) => t.owner_partner_id === partner.id),
    [toys, partner.id, isSeller],
  );

  const counterToys = useMemo(() => {
    const active = ownedToys.filter((t) => t.status !== 'inactive');
    return [...active].sort((a, b) => {
      if (a.status === 'available' && b.status !== 'available') return -1;
      if (a.status !== 'available' && b.status === 'available') return 1;
      return (Number(a.display_order ?? 0) || 0) - (Number(b.display_order ?? 0) || 0);
    });
  }, [ownedToys]);

  const [selectedToyId, setSelectedToyId] = useState<string>(
    () => counterToys[0]?.id ?? '',
  );
  const [eventDate, setEventDate] = useState<string>(() =>
    getTodayLocalDateStr(),
  );
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('19:00');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [eventAddress, setEventAddress] = useState('');
  const [totalPrice, setTotalPrice] = useState<string>(() => {
    const first = counterToys[0];
    if (!first) return '';
    return String(
      isWeekendYmd(getTodayLocalDateStr())
        ? first.price_weekend
        : first.price_weekday,
    );
  });
  const [notes, setNotes] = useState('');
  const [isSubmittingRental, setIsSubmittingRental] = useState(false);
  const [rentalError, setRentalError] = useState<string | null>(null);
  const [rentalSuccess, setRentalSuccess] = useState<string | null>(null);

  const effectiveToyId =
    counterToys.some((t) => t.id === selectedToyId)
      ? selectedToyId
      : counterToys[0]?.id ?? '';

  const selectedToy = useMemo(
    () => counterToys.find((t) => t.id === effectiveToyId) ?? null,
    [counterToys, effectiveToyId],
  );

  const effectiveBlockToyId =
    ownedToys.some((t) => t.id === blockDatesToyId)
      ? blockDatesToyId
      : counterToys[0]?.id ?? ownedToys[0]?.id ?? '';

  const selectedBlockToy = useMemo(
    () => ownedToys.find((t) => t.id === effectiveBlockToyId) ?? null,
    [ownedToys, effectiveBlockToyId],
  );

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const futureBlockedCountByToyId = useMemo(() => {
    const today = getTodayLocalDateStr();
    const map = new Map<string, number>();
    for (const block of unavailableDates) {
      const ymd = String(block.blocked_date ?? '').trim().slice(0, 10);
      if (ymd >= today) {
        map.set(block.toy_id, (map.get(block.toy_id) ?? 0) + 1);
      }
    }
    return map;
  }, [unavailableDates]);

  const myRentals = useMemo(() => {
    const ownedIds = new Set(ownedToys.map((t) => t.id));
    return rentals
      .filter((r) => {
        if (isSeller) {
          return r.seller_id === partner.id;
        }
        if (r.partner_id === partner.id) return true;
        return r.toy_ids.some((tid) => ownedIds.has(tid));
      })
      .sort(
        (a, b) =>
          new Date(b.start_date).getTime() - new Date(a.start_date).getTime(),
      );
  }, [rentals, ownedToys, partner.id, isSeller]);

  const resolveMatrixShareForRental = (rental: Rental): {
    pct: number;
    amount: number;
  } => {
    const gross = Number(rental.total_price ?? 0);
    if (isPartnerDirectRental(rental) && !isSeller) {
      return { pct: 0, amount: 0 };
    }

    const storedPct = Number(rental.partner_payout_percentage ?? 0);
    const storedAmt = Number(rental.partner_payout_amount ?? 0);
    if (storedAmt > 0 || storedPct > 0) {
      return {
        pct: storedPct,
        amount:
          storedAmt > 0
            ? Number(storedAmt.toFixed(2))
            : Number(((gross * storedPct) / 100).toFixed(2)),
      };
    }

    if (isSeller) {
      const sellerPct = Number(partner.commission_percentage ?? 0);
      return {
        pct: sellerPct,
        amount: Number(((gross * sellerPct) / 100).toFixed(2)),
      };
    }

    const ownedToyInRental = rental.toy_ids
      .map((tid) => toyMap.get(tid))
      .find((t) => t && t.owner_partner_id === partner.id);
    const fallbackPct = resolveEffectivePartnerSharePercentage(
      ownedToyInRental ?? null,
      partner,
    );
    return {
      pct: fallbackPct,
      amount: Number(((gross * fallbackPct) / 100).toFixed(2)),
    };
  };

  const summary = useMemo(() => {
    const activeList = myRentals.filter((r) => r.status !== 'cancelled');
    const pct = Number(partner.commission_percentage ?? 0);

    let matrixCount = 0;
    let matrixGrossTotal = 0;
    let matrixPayoutTotal = 0;
    let directCount = 0;
    let directGrossTotal = 0;

    for (const r of activeList) {
      const gross = Number(r.total_price ?? 0);
      if (!isSeller && isPartnerDirectRental(r)) {
        directCount += 1;
        directGrossTotal += gross;
      } else {
        matrixCount += 1;
        matrixGrossTotal += gross;
        const share = resolveMatrixShareForRental(r);
        matrixPayoutTotal += share.amount;
      }
    }

    return {
      count: activeList.length,
      matrixCount,
      matrixGrossTotal: Number(matrixGrossTotal.toFixed(2)),
      matrixPayoutTotal: Number(matrixPayoutTotal.toFixed(2)),
      directCount,
      directGrossTotal: Number(directGrossTotal.toFixed(2)),
      pct,
    };
  }, [myRentals, partner, isSeller, toyMap]);

  const normalizedEventDate = String(eventDate ?? '').trim().slice(0, 10);

  const selectedToyAvailability = useMemo(() => {
    if (!selectedToy || !normalizedEventDate || !isValidYmdDate(normalizedEventDate)) {
      return null;
    }
    return getCatalogToyAvailabilityForDates({
      toy: selectedToy,
      eventDates: [normalizedEventDate],
      rentals,
      unavailableDates,
    });
  }, [selectedToy, normalizedEventDate, rentals, unavailableDates]);

  const availabilityStatusBadge = useMemo(() => {
    if (!selectedToyAvailability) return null;

    if (selectedToyAvailability.status === 'available') {
      return {
        status: 'available' as const,
        label: 'Disponível',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
        Icon: CheckCircle2,
        iconClassName: 'text-emerald-600',
      };
    }

    if (selectedToyAvailability.status === 'maintenance') {
      return {
        status: 'maintenance' as const,
        label: 'Em Manutenção',
        className: 'border-orange-200 bg-orange-50 text-orange-800',
        Icon: Wrench,
        iconClassName: 'text-orange-600',
      };
    }

    return {
      status: 'rented' as const,
      label: 'Alocado',
      className: 'border-blue-200 bg-blue-50 text-[#1d4ed8]',
      Icon: AlertCircle,
      iconClassName: 'text-[#2563eb]',
    };
  }, [selectedToyAvailability]);

  const handleSelectToyForCounter = (toyId: string) => {
    setSelectedToyId(toyId);
    setRentalError(null);
    const matched = counterToys.find((t) => t.id === toyId);
    if (matched && normalizedEventDate && isValidYmdDate(normalizedEventDate)) {
      const suggested = isWeekendYmd(normalizedEventDate)
        ? matched.price_weekend
        : matched.price_weekday;
      setTotalPrice(String(suggested));
    }
  };

  const openNewRentalModalForToy = (toy: Toy) => {
    setSelectedToyId(toy.id);
    setRentalError(null);
    setRentalSuccess(null);
    const targetDate =
      normalizedEventDate && isValidYmdDate(normalizedEventDate)
        ? normalizedEventDate
        : getTodayLocalDateStr();
    const suggested = isWeekendYmd(targetDate)
      ? toy.price_weekend
      : toy.price_weekday;
    setTotalPrice(String(suggested));
    setIsRentalModalOpen(true);
  };

  const handleDateChangeForCounter = (nextDate: string) => {
    const cleanDate = String(nextDate ?? '').trim().slice(0, 10);
    setEventDate(cleanDate);
    setRentalError(null);
    if (selectedToy && cleanDate && isValidYmdDate(cleanDate)) {
      const suggested = isWeekendYmd(cleanDate)
        ? selectedToy.price_weekend
        : selectedToy.price_weekday;
      setTotalPrice(String(suggested));
    }
  };

  const handleCreateRentalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRentalError(null);
    setRentalSuccess(null);

    if (!effectiveToyId) {
      setRentalError('Selecione um brinquedo para lançar a locação.');
      return;
    }
    if (!normalizedEventDate || !isValidYmdDate(normalizedEventDate)) {
      setRentalError('Informe a data do evento.');
      return;
    }
    if (selectedToyAvailability && !selectedToyAvailability.available) {
      setRentalError(
        `Status do brinquedo na data: ${selectedToyAvailability.label}. Selecione outra data disponível.`,
      );
      return;
    }
    if (customerName.trim().length < 2) {
      setRentalError('Informe o nome completo do cliente.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 8) {
      setRentalError('Informe o WhatsApp do cliente com DDD.');
      return;
    }
    const parsedPrice = Number(totalPrice);
    if (Number.isNaN(parsedPrice) || parsedPrice <= 0) {
      setRentalError('Informe um valor válido maior que zero.');
      return;
    }

    setIsSubmittingRental(true);
    try {
      await onCreatePartnerRental({
        toyId: effectiveToyId,
        eventDate: normalizedEventDate,
        startTime: startTime || '13:00',
        endTime: endTime || '19:00',
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        eventAddress: eventAddress.trim(),
        totalPrice: parsedPrice,
        notes: notes.trim(),
      });
      setRentalSuccess(
        'Locação lançada com sucesso! A data já foi bloqueada automaticamente no catálogo do site.',
      );
      setCustomerName('');
      setCustomerPhone('');
      setEventAddress('');
      setNotes('');
      setIsRentalModalOpen(false);
      setActiveTab('my_rentals');
    } catch (err) {
      setRentalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível lançar a locação.',
      );
    } finally {
      setIsSubmittingRental(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900">
      {/* Cabeçalho simples e limpo do Portal */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <StorefrontBrandLogo
              logoUrl={settings.logo_url}
              companyName={settings.company_name || 'LocaBrink'}
              primaryColor={settings.primary_color}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate font-display text-base font-bold text-slate-900">
                  {partner.name}
                </span>
                <span className="hidden rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#2563eb] sm:inline-flex">
                  {isSeller ? 'Vendedor' : 'Portal do Parceiro'}
                </span>
              </div>
              <p className="truncate text-xs text-slate-500">
                {settings.company_name || 'LocaBrink'} ·{' '}
                {isSeller
                  ? `Comissão: ${summary.pct}%`
                  : `Repasse pela LocaBrink: ${summary.pct}% · Direta sua: Taxa 0%`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenCatalog}
              className="hidden h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:inline-flex"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#2563eb]" />
              <span>Ver Site</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-[#b91c1c] hover:bg-red-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {/* KPIs exclusivos deste parceiro / vendedor */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              {isSeller ? (
                <ShoppingBag className="h-4 w-4 text-[#2563eb]" />
              ) : (
                <Package className="h-4 w-4 text-[#2563eb]" />
              )}
              <span>
                {isSeller ? 'Brinquedos no Catálogo' : 'Meus Brinquedos'}
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {ownedToys.length}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <ClipboardList className="h-4 w-4 text-amber-600" />
              <span>
                {isSeller
                  ? 'Locações Ativas'
                  : 'Locações Diretas (100% Seu)'}
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {isSeller ? summary.count : formatBRL(summary.directGrossTotal)}
            </p>
            {!isSeller && (
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                {summary.directCount}{' '}
                {summary.directCount === 1 ? 'locação' : 'locações'} · Taxa 0%
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
              <DollarSign className="h-4 w-4 text-emerald-600" />
              <span>
                {isSeller
                  ? `Minha Comissão (${summary.pct}%)`
                  : 'Repasses pela LocaBrink'}
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {formatBRL(summary.matrixPayoutTotal)}
            </p>
            {!isSeller && (
              <p className="mt-1 text-[11px] font-medium text-emerald-800">
                {summary.matrixCount}{' '}
                {summary.matrixCount === 1
                  ? 'locação fechada pelo site/equipe'
                  : 'locações fechadas pelo site/equipe'}
              </p>
            )}
          </div>
        </section>

        {/* Navegação com Botões Grandes */}
        <nav
          aria-label="Menu do Portal"
          className={`grid gap-2.5 ${
            isSeller ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'
          }`}
        >
          {!isSeller && (
            <button
              type="button"
              onClick={() => setActiveTab('toys')}
              className={`flex min-h-[54px] items-center justify-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold transition-all ${
                activeTab === 'toys'
                  ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
              }`}
            >
              <Package className="h-5 w-5 shrink-0" />
              <span>Meus Brinquedos &amp; Agenda</span>
            </button>
          )}

          {isSeller ? (
            <button
              type="button"
              onClick={() => {
                setRentalSuccess(null);
                setActiveTab('new_rental');
              }}
              className={`flex min-h-[54px] items-center justify-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold transition-all ${
                activeTab === 'new_rental'
                  ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
              }`}
            >
              <CalendarPlus className="h-5 w-5 shrink-0" />
              <span>Lançar Nova Locação</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setRentalSuccess(null);
                setActiveTab('block_dates');
              }}
              className={`flex min-h-[54px] items-center justify-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold transition-all ${
                activeTab === 'block_dates'
                  ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
              }`}
            >
              <Lock className="h-5 w-5 shrink-0" />
              <span>Bloquear Data</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('my_rentals')}
            className={`flex min-h-[54px] items-center justify-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold transition-all ${
              activeTab === 'my_rentals'
                ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
            }`}
          >
            <Handshake className="h-5 w-5 shrink-0" />
            <span>
              {isSeller
                ? `Minhas Vendas (${myRentals.length})`
                : `Minhas Locações (${myRentals.length})`}
            </span>
          </button>
        </nav>

        {rentalSuccess && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-medium text-emerald-900">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <span>{rentalSuccess}</span>
          </div>
        )}

        {/* ABA 1: MEUS BRINQUEDOS VINCULADOS (CTA principal: Lançar Nova Locação) */}
        {!isSeller && activeTab === 'toys' && (
          <section className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Meus Brinquedos Vinculados
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Clique em &ldquo;Lançar Nova Locação&rdquo; no card do brinquedo para registrar uma reserva direta (taxa 0%) e bloquear a data no site.
              </p>
            </div>

            {ownedToys.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
                <Package className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 font-display text-base font-bold text-slate-900">
                  Nenhum brinquedo vinculado ao seu cadastro ainda
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Peça ao administrador para vincular seus brinquedos ao seu nome no Inventário.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {ownedToys.map((toy) => {
                  const blockedCount =
                    futureBlockedCountByToyId.get(toy.id) ?? 0;
                  const isInactiveToy = toy.status === 'inactive';
                  return (
                    <article
                      key={toy.id}
                      className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                    >
                      <div className="flex items-center gap-4 p-4">
                        <ToyMedia
                          src={toy.photos[0]}
                          alt={toy.name}
                          category={toy.category}
                          className="h-20 w-24 shrink-0 rounded-xl border border-slate-200"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              {toy.category}
                            </span>
                            {toy.status === 'maintenance' && (
                              <span className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-orange-700">
                                Em Manutenção
                              </span>
                            )}
                            {isInactiveToy && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                                Inativo
                              </span>
                            )}
                          </div>
                          <h3 className="truncate font-display text-base font-bold text-slate-900">
                            {toy.name}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                            <span className="font-mono font-semibold text-slate-800">
                              Seg–Qui: {formatBRL(toy.price_weekday)}
                            </span>
                            <span className="font-mono font-semibold text-[#2563eb]">
                              Sex–Dom: {formatBRL(toy.price_weekend)}
                            </span>
                          </div>
                          {blockedCount > 0 && (
                            <span className="mt-1.5 inline-block rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-[#b91c1c]">
                              {blockedCount}{' '}
                              {blockedCount === 1
                                ? 'data bloqueada'
                                : 'datas bloqueadas'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="border-t border-slate-100 bg-slate-50/60 p-3">
                        <button
                          type="button"
                          disabled={isInactiveToy}
                          onClick={() => openNewRentalModalForToy(toy)}
                          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 text-sm font-bold text-white transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          <CalendarPlus className="h-4 w-4" />
                          <span>
                            {isInactiveToy
                              ? 'Brinquedo Inativo'
                              : 'Lançar Nova Locação'}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ABA 2 (PARCEIRO): BLOQUEAR DATA */}
        {!isSeller && activeTab === 'block_dates' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="mb-5 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#2563eb]" />
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Bloquear Data Manualmente
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Selecione o brinquedo e clique nos dias do calendário para bloquear ou liberar datas (manutenção, uso próprio ou locação externa).
              </p>
            </div>

            {ownedToys.length === 0 || !selectedBlockToy ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
                Nenhum brinquedo vinculado ao seu cadastro para bloquear datas.
              </div>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-12 sm:items-center">
                  <div className="sm:col-span-7">
                    <label
                      htmlFor="pp-block-toy-select"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Selecione o Brinquedo
                    </label>
                    <select
                      id="pp-block-toy-select"
                      value={effectiveBlockToyId}
                      onChange={(e) => setBlockDatesToyId(e.target.value)}
                      className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    >
                      {ownedToys.map((toy) => (
                        <option key={toy.id} value={toy.id}>
                          {toy.name} ({toy.category})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 sm:col-span-5">
                    <ToyMedia
                      src={selectedBlockToy.photos[0]}
                      alt={selectedBlockToy.name}
                      category={selectedBlockToy.category}
                      className="h-12 w-14 shrink-0 rounded-lg border border-slate-200"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {selectedBlockToy.name}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        Estoque:{' '}
                        {Number.isFinite(Number(selectedBlockToy.stock_quantity)) &&
                        Number(selectedBlockToy.stock_quantity) >= 1
                          ? Math.round(Number(selectedBlockToy.stock_quantity))
                          : 1}{' '}
                        un.
                      </p>
                    </div>
                  </div>
                </div>

                <ToyAvailabilityCalendarPanel
                  toy={selectedBlockToy}
                  rentals={rentals}
                  unavailableDates={unavailableDates}
                  isSaving={isSavingAvailability}
                  defaultReasonValue="Uso próprio"
                  showBodyPadding={false}
                  onSave={onSaveToyAvailability}
                />
              </div>
            )}
          </section>
        )}

        {/* ABA 2 (VENDEDOR): LANÇAR NOVA LOCAÇÃO */}
        {isSeller && activeTab === 'new_rental' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="mb-5 border-b border-slate-100 pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {isSeller
                    ? 'Lançar Nova Locação (Balcão do Vendedor)'
                    : 'Lançar Nova Locação Direta (Seu Cliente)'}
                </h2>
                {!isSeller && (
                  <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    100% Seu · Taxa 0%
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {isSeller
                  ? 'Ao salvar esta locação, a data fica reservada no catálogo e a sua comissão é registrada.'
                  : 'Locações lançadas diretamente por você aqui têm taxa 0% na LocaBrink e servem para bloquear a data automaticamente no site.'}
              </p>
            </div>

            {counterToys.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
                Nenhum brinquedo ativo disponível para lançamento.
              </div>
            ) : (
              <form onSubmit={handleCreateRentalSubmit} className="space-y-4">
                {rentalError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-3.5 text-xs font-medium text-[#ef4444]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{rentalError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="pp-toy-select"
                      className="block text-xs font-bold text-slate-700"
                    >
                      1. Escolher Brinquedo *
                    </label>
                    <select
                      id="pp-toy-select"
                      value={effectiveToyId}
                      onChange={(e) => handleSelectToyForCounter(e.target.value)}
                      className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    >
                      {counterToys.map((toy) => (
                        <option key={toy.id} value={toy.id}>
                          {toy.name} (Seg–Qui {formatBRL(toy.price_weekday)} · Sex–Dom {formatBRL(toy.price_weekend)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="pp-event-date"
                      className="block text-xs font-bold text-slate-700"
                    >
                      2. Data do Evento *
                    </label>
                    <input
                      id="pp-event-date"
                      type="date"
                      required
                      value={eventDate}
                      onChange={(e) => handleDateChangeForCounter(e.target.value)}
                      onClick={(e) => {
                        const el = e.currentTarget;
                        if (typeof el.showPicker === 'function') {
                          try {
                            el.showPicker();
                          } catch {
                            // fallback padrão do input date
                          }
                        }
                      }}
                      className="mt-1.5 h-12 w-full cursor-pointer rounded-xl border border-slate-200 px-3.5 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                    {availabilityStatusBadge && selectedToyAvailability && (
                      <div className="mt-2 space-y-1">
                        <div
                          role="status"
                          aria-live="polite"
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${availabilityStatusBadge.className}`}
                        >
                          <availabilityStatusBadge.Icon
                            className={`h-3.5 w-3.5 shrink-0 ${availabilityStatusBadge.iconClassName}`}
                          />
                          <span>{availabilityStatusBadge.label}</span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          Estoque: {selectedToyAvailability.totalStock} | Reservados na data:{' '}
                          {selectedToyAvailability.reservedUnits} | Bloqueados:{' '}
                          {selectedToyAvailability.manualBlockedUnits} → Livres:{' '}
                          {selectedToyAvailability.availableQuantity}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="pp-start-time"
                        className="block text-xs font-bold text-slate-700"
                      >
                        Início
                      </label>
                      <input
                        id="pp-start-time"
                        type="time"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="pp-end-time"
                        className="block text-xs font-bold text-slate-700"
                      >
                        Término
                      </label>
                      <input
                        id="pp-end-time"
                        type="time"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pp-customer-name"
                      className="block text-xs font-bold text-slate-700"
                    >
                      3. Nome do Cliente *
                    </label>
                    <div className="relative mt-1.5">
                      <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="pp-customer-name"
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nome completo do cliente"
                        className="h-12 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pp-customer-phone"
                      className="block text-xs font-bold text-slate-700"
                    >
                      4. WhatsApp do Cliente *
                    </label>
                    <div className="relative mt-1.5">
                      <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="pp-customer-phone"
                        type="text"
                        required
                        value={customerPhone}
                        onChange={(e) =>
                          setCustomerPhone(maskWhatsAppPhone(e.target.value))
                        }
                        placeholder="(41) 99999-9999"
                        className="h-12 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pp-total-price"
                      className="block text-xs font-bold text-slate-700"
                    >
                      5. Valor Total da Locação (R$) *
                    </label>
                    <input
                      id="pp-total-price"
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={totalPrice}
                      onChange={(e) => setTotalPrice(e.target.value)}
                      className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 px-3.5 font-mono text-base font-bold text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                    {Number(totalPrice) > 0 && (
                      <p className="mt-1 text-xs font-semibold text-emerald-700">
                        {isSeller
                          ? `Sua comissão (${summary.pct}%): ${formatBRL((Number(totalPrice) * summary.pct) / 100)}`
                          : `Locação Direta Sua (100% Seu — Taxa 0%): ${formatBRL(Number(totalPrice))}`}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pp-address"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Endereço do Evento (opcional)
                    </label>
                    <div className="relative mt-1.5">
                      <MapPin className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="pp-address"
                        type="text"
                        value={eventAddress}
                        onChange={(e) => setEventAddress(e.target.value)}
                        placeholder="Rua, número e bairro"
                        className="h-12 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="pp-notes"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Observações (opcional)
                    </label>
                    <input
                      id="pp-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ex: Sinal recebido no balcão, portaria liberada..."
                      className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={
                      isSubmittingRental ||
                      (selectedToyAvailability !== null &&
                        !selectedToyAvailability.available)
                    }
                    className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-6 text-base font-bold text-white shadow-sm transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <Sparkles className="h-5 w-5" />
                    <span>
                      {isSubmittingRental
                        ? 'Salvando e bloqueando agenda...'
                        : 'Confirmar Locação e Bloquear Data'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* ABA 3: MINHAS LOCAÇÕES */}
        {activeTab === 'my_rentals' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {isSeller
                    ? 'Minhas Vendas e Comissões'
                    : 'Minhas Locações e Repasses'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Somente contratos vinculados aos seus brinquedos ou lançados por você.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isSeller) {
                    setActiveTab('new_rental');
                  } else if (counterToys[0]) {
                    openNewRentalModalForToy(counterToys[0]);
                  } else {
                    setActiveTab('toys');
                  }
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 text-xs font-bold text-white hover:bg-[#1d4ed8]"
              >
                <CalendarPlus className="h-4 w-4" />
                <span>Nova Locação</span>
              </button>
            </div>

            {myRentals.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
                <ClipboardList className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 font-display text-base font-bold text-slate-900">
                  Nenhuma locação vinculada até o momento
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Quando um cliente reservar pelo site ou você lançar no balcão, ela aparecerá aqui com seu repasse calculado.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {myRentals.map((rental) => {
                  const customer = customerMap.get(rental.customer_id);
                  const statusMeta = RENTAL_STATUS_META[rental.status];
                  const rentalToys = rental.toy_ids
                    .map((id) => toyMap.get(id)?.name)
                    .filter((n): n is string => Boolean(n));
                  const gross = Number(rental.total_price ?? 0);
                  const isDirectPartnerSale =
                    !isSeller && isPartnerDirectRental(rental);
                  const share = resolveMatrixShareForRental(rental);
                  const eventAddressText =
                    rental.event_address ||
                    customer?.event_address ||
                    customer?.address ||
                    'Endereço a confirmar';

                  return (
                    <article
                      key={rental.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-slate-400">
                              #{rental.id.slice(0, 8)}
                            </span>
                            <span
                              className={`text-xs font-bold ${statusMeta.colorClass}`}
                            >
                              {statusMeta.label}
                            </span>
                            {!isSeller &&
                              (isDirectPartnerSale ? (
                                <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                                  Locação Direta Sua (100% Seu — Taxa 0%)
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-[#2563eb]">
                                  Alugado pela LocaBrink (Repasse {share.pct}%:{' '}
                                  {formatBRL(share.amount)})
                                </span>
                              ))}
                          </div>
                          <h3 className="font-display text-base font-bold text-slate-900">
                            {customer?.full_name ?? 'Cliente'}
                            {customer?.phone && (
                              <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                                {customer.phone}
                              </span>
                            )}
                          </h3>
                          <p className="text-xs font-medium text-slate-700">
                            {rentalToys.length > 0
                              ? rentalToys.join(', ')
                              : 'Brinquedo vinculado'}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1.5 font-mono font-semibold">
                              <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                              {formatRentalDatesLabel(rental)} ·{' '}
                              {formatTimeRange(
                                rental.start_date,
                                rental.end_date,
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin className="h-3.5 w-3.5 text-[#ef4444]" />
                              {eventAddressText}
                            </span>
                          </div>
                        </div>

                        {isDirectPartnerSale ? (
                          <div className="flex shrink-0 flex-row items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 sm:flex-col sm:items-end">
                            <div className="text-left sm:text-right">
                              <span className="block text-[11px] font-semibold text-emerald-800">
                                Locação Direta (Taxa 0%)
                              </span>
                              <span className="font-mono text-xs font-medium text-emerald-700">
                                100% do valor com você
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                                {formatBRL(gross)}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="flex shrink-0 flex-row items-center justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-3 sm:flex-col sm:items-end">
                            <div className="text-left sm:text-right">
                              <span className="block text-[11px] font-medium text-slate-500">
                                Valor do Contrato
                              </span>
                              <span className="font-mono text-sm font-semibold text-slate-700 tabular-nums">
                                {formatBRL(gross)}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="block text-[11px] font-semibold text-[#2563eb]">
                                {isSeller ? 'Comissão' : 'Seu Repasse'} ({share.pct}%)
                              </span>
                              <span className="font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                                {formatBRL(share.amount)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Modal Rápido de Nova Locação Direta com Brinquedo Pré-Selecionado */}
      {!isSeller && isRentalModalOpen && selectedToy && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pp-rental-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
        >
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3.5">
                <ToyMedia
                  src={selectedToy.photos[0]}
                  alt={selectedToy.name}
                  category={selectedToy.category}
                  className="h-14 w-16 shrink-0 rounded-xl border border-slate-200"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[#2563eb]">
                      Lançar Nova Locação
                    </span>
                    <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      100% Seu · Taxa 0%
                    </span>
                  </div>
                  <h2
                    id="pp-rental-modal-title"
                    className="truncate font-display text-base font-bold text-slate-900 sm:text-lg"
                  >
                    {selectedToy.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Seg–Qui {formatBRL(selectedToy.price_weekday)} · Sex–Dom{' '}
                    {formatBRL(selectedToy.price_weekend)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsRentalModalOpen(false)}
                aria-label="Fechar lançamento de locação"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleCreateRentalSubmit}
              className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6"
            >
              {rentalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-3.5 text-xs font-medium text-[#ef4444]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{rentalError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="pp-modal-event-date"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Data do Evento *
                  </label>
                  <input
                    id="pp-modal-event-date"
                    type="date"
                    required
                    value={eventDate}
                    onChange={(e) => handleDateChangeForCounter(e.target.value)}
                    onClick={(e) => {
                      const el = e.currentTarget;
                      if (typeof el.showPicker === 'function') {
                        try {
                          el.showPicker();
                        } catch {
                          // fallback padrão do input date
                        }
                      }
                    }}
                    className="mt-1.5 h-12 w-full cursor-pointer rounded-xl border border-slate-200 px-3.5 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                  {availabilityStatusBadge && selectedToyAvailability && (
                    <div className="mt-2 space-y-1">
                      <div
                        role="status"
                        aria-live="polite"
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${availabilityStatusBadge.className}`}
                      >
                        <availabilityStatusBadge.Icon
                          className={`h-3.5 w-3.5 shrink-0 ${availabilityStatusBadge.iconClassName}`}
                        />
                        <span>{availabilityStatusBadge.label}</span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        Estoque: {selectedToyAvailability.totalStock} | Reservados na data:{' '}
                        {selectedToyAvailability.reservedUnits} | Bloqueados:{' '}
                        {selectedToyAvailability.manualBlockedUnits} → Livres:{' '}
                        {selectedToyAvailability.availableQuantity}
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="pp-modal-start-time"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Início
                    </label>
                    <input
                      id="pp-modal-start-time"
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pp-modal-end-time"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Término
                    </label>
                    <input
                      id="pp-modal-end-time"
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="pp-modal-customer-name"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Nome do Cliente *
                  </label>
                  <div className="relative mt-1.5">
                    <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="pp-modal-customer-name"
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Nome completo do cliente"
                      className="h-12 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="pp-modal-customer-phone"
                    className="block text-xs font-bold text-slate-700"
                  >
                    WhatsApp *
                  </label>
                  <div className="relative mt-1.5">
                    <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="pp-modal-customer-phone"
                      type="text"
                      required
                      value={customerPhone}
                      onChange={(e) =>
                        setCustomerPhone(maskWhatsAppPhone(e.target.value))
                      }
                      placeholder="(41) 99999-9999"
                      className="h-12 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="pp-modal-total-price"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Valor (R$) *
                  </label>
                  <input
                    id="pp-modal-total-price"
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={totalPrice}
                    onChange={(e) => setTotalPrice(e.target.value)}
                    className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 px-3.5 font-mono text-base font-bold text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                  />
                  {Number(totalPrice) > 0 && (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Locação Direta Sua (100% Seu — Taxa 0%):{' '}
                      {formatBRL(Number(totalPrice))}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pp-modal-address"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Endereço do Evento (opcional)
                  </label>
                  <div className="relative mt-1.5">
                    <MapPin className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="pp-modal-address"
                      type="text"
                      value={eventAddress}
                      onChange={(e) => setEventAddress(e.target.value)}
                      placeholder="Rua, número e bairro"
                      className="h-12 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="pp-modal-notes"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Observações (opcional)
                  </label>
                  <input
                    id="pp-modal-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex: Sinal recebido no balcão, portaria liberada..."
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setIsRentalModalOpen(false)}
                  disabled={isSubmittingRental}
                  className="h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingRental ||
                    (selectedToyAvailability !== null &&
                      !selectedToyAvailability.available)
                  }
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-6 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {isSubmittingRental
                      ? 'Salvando e bloqueando agenda...'
                      : 'Confirmar Locação e Bloquear Data'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
