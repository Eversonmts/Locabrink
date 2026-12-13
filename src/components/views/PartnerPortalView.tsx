import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  DollarSign,
  ExternalLink,
  FileText,
  Handshake,
  Lock,
  LogOut,
  MapPin,
  Package,
  Phone,
  Receipt,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type { DesiredToyUnavailableBlock } from '../../hooks/useToyUnavailableDates';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatShortDate,
  formatTimeRange,
  isRentalDepositConfirmed,
  maskWhatsAppPhone,
  RENTAL_STATUS_META,
} from '../../lib/formatters';
import {
  isPartnerDirectRental,
  rentalMatchesYearMonth,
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

export interface CreatePartnerDirectBlockInput {
  toyId: string;
  dates: string[];
  partnerPrivateNote?: string | null;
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
  onCreatePartnerDirectBlocks?: (
    input: CreatePartnerDirectBlockInput,
  ) => Promise<void>;
  onRemovePartnerBlock?: (blockId: string) => Promise<void>;
  onCreatePartnerRental: (
    input: CreatePartnerCounterRentalInput,
  ) => Promise<Rental>;
  onSignOut: () => void;
  onOpenCatalog: () => void;
}

type PartnerTab =
  | 'toys'
  | 'block_dates'
  | 'earnings'
  | 'new_rental'
  | 'my_rentals';

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAY_HEADERS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getCurrentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

function formatMonthLabel(ym: string): string {
  if (!ym.trim()) return 'Todos os períodos';
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return ym;
  }
  return `${MONTH_NAMES_PT[m - 1]} ${y}`;
}

function buildMonthGrid(year: number, monthIndex: number): Array<{
  ymd: string;
  day: number;
  inCurrentMonth: boolean;
}> {
  const firstDay = new Date(year, monthIndex, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: Array<{ ymd: string; day: number; inCurrentMonth: boolean }> =
    [];

  for (let i = startWeekday - 1; i >= 0; i -= 1) {
    const day = prevMonthDays - i;
    const prevDate = new Date(year, monthIndex - 1, day);
    cells.push({
      ymd: `${prevDate.getFullYear()}-${pad2(prevDate.getMonth() + 1)}-${pad2(
        prevDate.getDate(),
      )}`,
      day,
      inCurrentMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({
      ymd: `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`,
      day,
      inCurrentMonth: true,
    });
  }

  const remainder = cells.length % 7;
  if (remainder !== 0) {
    const trailing = 7 - remainder;
    for (let day = 1; day <= trailing; day += 1) {
      const nextDate = new Date(year, monthIndex + 1, day);
      cells.push({
        ymd: `${nextDate.getFullYear()}-${pad2(nextDate.getMonth() + 1)}-${pad2(
          nextDate.getDate(),
        )}`,
        day,
        inCurrentMonth: false,
      });
    }
  }

  return cells;
}

function isPdfUrl(url?: string | null): boolean {
  if (!url) return false;
  return /\.pdf($|\?)/i.test(url);
}

function isSafeHttpOrHttpsUrl(rawUrl?: string | null): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function PartnerPortalView({
  partner,
  toys,
  rentals,
  customers,
  unavailableDates,
  settings,
  isSavingAvailability = false,
  onSaveToyAvailability,
  onCreatePartnerDirectBlocks,
  onRemovePartnerBlock,
  onCreatePartnerRental,
  onSignOut,
  onOpenCatalog,
}: PartnerPortalViewProps) {
  const isSeller = partner.role === 'seller';
  const [activeTab, setActiveTab] = useState<PartnerTab>(
    isSeller ? 'new_rental' : 'toys',
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getCurrentYearMonth(),
  );
  const [receiptViewerUrl, setReceiptViewerUrl] = useState<string | null>(null);
  const [isRentalModalOpen, setIsRentalModalOpen] = useState(false);
  const [blockDatesToyId, setBlockDatesToyId] = useState<string>('');
  const [releasingBlockId, setReleasingBlockId] = useState<string | null>(null);

  // Lançamento de Locação (Parceiro multi-data sem campos obrigatórios / Vendedor)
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
      return (
        (Number(a.display_order ?? 0) || 0) -
        (Number(b.display_order ?? 0) || 0)
      );
    });
  }, [ownedToys]);

  const [selectedToyId, setSelectedToyId] = useState<string>(
    () => counterToys[0]?.id ?? '',
  );
  // Para parceiro: seleção multi-datas no calendário
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [modalCalYear, setModalCalYear] = useState<number>(() =>
    new Date().getFullYear(),
  );
  const [modalCalMonth, setModalCalMonth] = useState<number>(() =>
    new Date().getMonth(),
  );

  // Para vendedor: data única + campos completos
  const [eventDate, setEventDate] = useState<string>(() =>
    getTodayLocalDateStr(),
  );
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('19:00');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [eventAddress, setEventAddress] = useState('');
  const [totalPrice, setTotalPrice] = useState<string>(() => {
    if (isSeller) {
      const first = counterToys[0];
      if (!first) return '';
      return String(
        isWeekendYmd(getTodayLocalDateStr())
          ? first.price_weekend
          : first.price_weekday,
      );
    }
    return '';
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
  const ownedToyIdsSet = useMemo(
    () => new Set(ownedToys.map((t) => t.id)),
    [ownedToys],
  );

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
    return rentals
      .filter((r) => {
        if (isSeller) {
          return r.seller_id === partner.id;
        }
        if (r.partner_id === partner.id) return true;
        return r.toy_ids.some((tid) => ownedToyIdsSet.has(tid));
      })
      .sort(
        (a, b) =>
          new Date(b.start_date).getTime() - new Date(a.start_date).getTime(),
      );
  }, [rentals, ownedToyIdsSet, partner.id, isSeller]);

  // Reservas diretas privadas do parceiro gravadas exclusivamente em toy_unavailable_dates
  const partnerDirectBlocks = useMemo(() => {
    if (isSeller) return [];
    return unavailableDates
      .filter(
        (row) =>
          ownedToyIdsSet.has(row.toy_id) &&
          (row.reason ?? '').trim().toLowerCase() ===
            'reservado pelo parceiro',
      )
      .sort((a, b) => b.blocked_date.localeCompare(a.blocked_date));
  }, [unavailableDates, ownedToyIdsSet, isSeller]);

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

  // Reservas confirmadas da matriz no período selecionado (exclusivo para o financeiro do parceiro)
  const monthlyMatrixRentals = useMemo(() => {
    return myRentals.filter(
      (r) =>
        r.status !== 'cancelled' &&
        r.status !== 'pendente_analise' &&
        r.payment_status !== 'refunded' &&
        !isPartnerDirectRental(r) &&
        (isRentalDepositConfirmed(r) || r.partner_payout_status === 'paid') &&
        rentalMatchesYearMonth(r, selectedMonth),
    );
  }, [myRentals, selectedMonth]);

  const monthlyEarnings = useMemo(() => {
    let totalPayout = 0;
    let paidPayout = 0;
    let pendingPayout = 0;
    let paidCount = 0;
    let pendingCount = 0;

    for (const r of monthlyMatrixRentals) {
      const share = resolveMatrixShareForRental(r);
      totalPayout += share.amount;
      if (r.partner_payout_status === 'paid') {
        paidPayout += share.amount;
        paidCount += 1;
      } else {
        pendingPayout += share.amount;
        pendingCount += 1;
      }
    }

    return {
      count: monthlyMatrixRentals.length,
      totalPayout: Number(totalPayout.toFixed(2)),
      paidPayout: Number(paidPayout.toFixed(2)),
      pendingPayout: Number(pendingPayout.toFixed(2)),
      paidCount,
      pendingCount,
    };
  }, [monthlyMatrixRentals, toyMap, partner, isSeller]);

  const summary = useMemo(() => {
    const activeList = myRentals.filter((r) => r.status !== 'cancelled');
    const pct = Number(partner.commission_percentage ?? 0);

    let matrixCount = 0;
    let matrixGrossTotal = 0;
    let matrixPayoutTotal = 0;
    let directCount = partnerDirectBlocks.length;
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
  }, [myRentals, partnerDirectBlocks.length, partner, isSeller, toyMap]);

  // Disponibilidade em tempo real no calendário multi-data do modal do Parceiro
  const modalMonthCells = useMemo(
    () => buildMonthGrid(modalCalYear, modalCalMonth),
    [modalCalYear, modalCalMonth],
  );

  const modalCellAvailabilityMap = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof getCatalogToyAvailabilityForDates>
    >();
    if (!selectedToy) return map;
    for (const cell of modalMonthCells) {
      map.set(
        cell.ymd,
        getCatalogToyAvailabilityForDates({
          toy: selectedToy,
          eventDates: [cell.ymd],
          rentals,
          unavailableDates,
        }),
      );
    }
    return map;
  }, [selectedToy, modalMonthCells, rentals, unavailableDates]);

  const selectedDatesAvailability = useMemo(() => {
    if (!selectedToy || selectedDates.length === 0) return null;
    return getCatalogToyAvailabilityForDates({
      toy: selectedToy,
      eventDates: selectedDates,
      rentals,
      unavailableDates,
    });
  }, [selectedToy, selectedDates, rentals, unavailableDates]);

  // Disponibilidade para formulário do Vendedor
  const normalizedEventDate = String(eventDate ?? '').trim().slice(0, 10);
  const selectedToyAvailability = useMemo(() => {
    if (
      !selectedToy ||
      !normalizedEventDate ||
      !isValidYmdDate(normalizedEventDate)
    ) {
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
    const targetAvail = isSeller
      ? selectedToyAvailability
      : selectedDatesAvailability;
    if (!targetAvail) return null;

    if (targetAvail.status === 'available') {
      return {
        status: 'available' as const,
        label: 'Disponível',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
        Icon: CheckCircle2,
        iconClassName: 'text-emerald-600',
      };
    }

    if (targetAvail.status === 'maintenance') {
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
  }, [isSeller, selectedToyAvailability, selectedDatesAvailability]);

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
    const now = new Date();
    setSelectedToyId(toy.id);
    setModalCalYear(now.getFullYear());
    setModalCalMonth(now.getMonth());
    setSelectedDates([]);
    setCustomerName('');
    setCustomerPhone('');
    setEventAddress('');
    setTotalPrice('');
    setNotes('');
    setRentalError(null);
    setRentalSuccess(null);
    setIsRentalModalOpen(true);
  };

  const handleToggleModalDate = (ymd: string) => {
    setRentalError(null);
    const avail = modalCellAvailabilityMap.get(ymd);
    if (avail && !avail.available) {
      setRentalError(
        `A data ${formatShortDate(ymd)} está com status "${avail.label}" para este brinquedo.`,
      );
      return;
    }
    setSelectedDates((prev) =>
      prev.includes(ymd)
        ? prev.filter((d) => d !== ymd)
        : [...prev, ymd].sort(),
    );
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

  const handlePartnerDirectBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRentalError(null);
    setRentalSuccess(null);

    if (!effectiveToyId || !selectedToy) {
      setRentalError('Selecione um brinquedo.');
      return;
    }
    if (selectedDates.length === 0) {
      setRentalError('Selecione pelo menos uma data disponível no calendário.');
      return;
    }
    if (selectedDatesAvailability && !selectedDatesAvailability.available) {
      setRentalError(
        `Status do brinquedo na(s) data(s): ${selectedDatesAvailability.label}. Selecione apenas datas disponíveis.`,
      );
      return;
    }

    const noteParts: string[] = [];
    if (customerName.trim()) {
      noteParts.push(`Cliente: ${customerName.trim()}`);
    }
    if (customerPhone.trim()) {
      noteParts.push(`Tel: ${customerPhone.trim()}`);
    }
    if (eventAddress.trim()) {
      noteParts.push(`Endereço: ${eventAddress.trim()}`);
    }
    const parsedOptionalPrice = Number(totalPrice);
    if (totalPrice.trim() && Number.isFinite(parsedOptionalPrice) && parsedOptionalPrice > 0) {
      noteParts.push(`Valor: ${formatBRL(parsedOptionalPrice)}`);
    }
    if (notes.trim()) {
      noteParts.push(`Obs: ${notes.trim()}`);
    }
    const partnerPrivateNote =
      noteParts.length > 0 ? noteParts.join(' · ') : null;

    setIsSubmittingRental(true);
    try {
      if (onCreatePartnerDirectBlocks) {
        await onCreatePartnerDirectBlocks({
          toyId: effectiveToyId,
          dates: selectedDates,
          partnerPrivateNote,
        });
      } else {
        const existingBlocks = unavailableDates
          .filter((b) => b.toy_id === effectiveToyId)
          .map((b) => ({
            blocked_date: b.blocked_date,
            blocked_quantity: b.blocked_quantity,
            reason: b.reason,
            partner_private_note: b.partner_private_note,
          }));
        const selectedSet = new Set(selectedDates);
        const mergedBlocks: DesiredToyUnavailableBlock[] = [
          ...existingBlocks.filter((b) => !selectedSet.has(b.blocked_date)),
          ...selectedDates.map((ymd) => ({
            blocked_date: ymd,
            blocked_quantity: 1,
            reason: 'Reservado pelo parceiro',
            partner_private_note: partnerPrivateNote,
          })),
        ];
        await onSaveToyAvailability(effectiveToyId, mergedBlocks);
      }

      setRentalSuccess(
        selectedDates.length === 1
          ? `Reserva confirmada para ${formatShortDate(selectedDates[0])}! O brinquedo já foi bloqueado no catálogo do site.`
          : `Reserva confirmada para ${selectedDates.length} datas! O brinquedo já foi bloqueado no catálogo do site.`,
      );
      setSelectedDates([]);
      setCustomerName('');
      setCustomerPhone('');
      setEventAddress('');
      setTotalPrice('');
      setNotes('');
      setIsRentalModalOpen(false);
      setActiveTab('my_rentals');
    } catch (err) {
      setRentalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar a reserva nas datas selecionadas.',
      );
    } finally {
      setIsSubmittingRental(false);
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

  const handleReleaseDirectBlock = async (blockId: string) => {
    if (!onRemovePartnerBlock) return;
    setReleasingBlockId(blockId);
    setRentalError(null);
    try {
      await onRemovePartnerBlock(blockId);
      setRentalSuccess('Data liberada novamente no catálogo do site.');
    } catch (err) {
      setRentalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível liberar a data selecionada.',
      );
    } finally {
      setReleasingBlockId(null);
    }
  };

  const partnerBookingsCount =
    partnerDirectBlocks.length +
    myRentals.filter((r) => isPartnerDirectRental(r)).length;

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
        {/* KPIs iniciais */}
        {isSeller ? (
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <ShoppingBag className="h-4 w-4 text-[#2563eb]" />
                <span>Brinquedos no Catálogo</span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {ownedToys.length}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <ClipboardList className="h-4 w-4 text-amber-600" />
                <span>Locações Ativas</span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {summary.count}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                <DollarSign className="h-4 w-4 text-emerald-600" />
                <span>Minha Comissão ({summary.pct}%)</span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(summary.matrixPayoutTotal)}
              </p>
            </div>
          </section>
        ) : (
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Package className="h-4 w-4 text-[#2563eb]" />
                <span>Meus Brinquedos</span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {ownedToys.length}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Lock className="h-4 w-4 text-amber-600" />
                <span>Reservas Diretas (Taxa 0%)</span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {partnerBookingsCount}
              </p>
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                Datas reservadas direto por você · Isolado da matriz
              </p>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('earnings')}
              className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-left transition-colors hover:bg-emerald-50"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-800">
                <span className="inline-flex items-center gap-1.5">
                  <DollarSign className="h-4 w-4 text-emerald-600" />
                  <span>Ganhos no Site ({formatMonthLabel(selectedMonth)})</span>
                </span>
                <span className="text-[11px] underline">Ver extrato</span>
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(monthlyEarnings.totalPayout)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-emerald-800 tabular-nums">
                Pago {formatBRL(monthlyEarnings.paidPayout)} · A receber{' '}
                {formatBRL(monthlyEarnings.pendingPayout)}
              </p>
            </button>
          </section>
        )}

        {/* Navegação com Botões Grandes */}
        <nav
          aria-label="Menu do Portal"
          className={`grid gap-2.5 ${
            isSeller ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {!isSeller && (
            <button
              type="button"
              onClick={() => setActiveTab('toys')}
              className={`flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border px-3.5 py-3 text-xs font-bold transition-all sm:text-sm ${
                activeTab === 'toys'
                  ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
              }`}
            >
              <Package className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
              <span>Meus Brinquedos</span>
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
              className={`flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border px-3.5 py-3 text-xs font-bold transition-all sm:text-sm ${
                activeTab === 'block_dates'
                  ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
              }`}
            >
              <Lock className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
              <span>Bloquear Data</span>
            </button>
          )}

          {!isSeller && (
            <button
              type="button"
              onClick={() => setActiveTab('earnings')}
              className={`flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border px-3.5 py-3 text-xs font-bold transition-all sm:text-sm ${
                activeTab === 'earnings'
                  ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
              }`}
            >
              <Wallet className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
              <span>Financeiro / Ganhos</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('my_rentals')}
            className={`flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border px-3.5 py-3 text-xs font-bold transition-all sm:text-sm ${
              activeTab === 'my_rentals'
                ? 'border-[#2563eb] bg-[#2563eb] text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-700 hover:border-[#2563eb]/40 hover:bg-blue-50/40'
            }`}
          >
            <Handshake className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
            <span>
              {isSeller
                ? `Minhas Vendas (${myRentals.length})`
                : `Minhas Reservas (${partnerBookingsCount})`}
            </span>
          </button>
        </nav>

        {rentalSuccess && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-medium text-emerald-900">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
            <span>{rentalSuccess}</span>
          </div>
        )}

        {/* ABA 1 (PARCEIRO): MEUS BRINQUEDOS VINCULADOS */}
        {!isSeller && activeTab === 'toys' && (
          <section className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Meus Brinquedos Vinculados
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Clique em &ldquo;Lançar Nova Locação&rdquo; no card do brinquedo para selecionar 1 ou mais datas e bloquear automaticamente no site (taxa 0%).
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
                  isPartnerPortal
                  onSave={onSaveToyAvailability}
                />
              </div>
            )}
          </section>
        )}

        {/* ABA 3 (PARCEIRO): FINANCEIRO / GANHOS COM O SITE LOCABRINK */}
        {!isSeller && activeTab === 'earnings' && (
          <section className="space-y-5">
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Financeiro — Rendimentos com o Site LocaBrink
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Acompanhe os repasses das locações fechadas pela matriz LocaBrink para seus brinquedos e baixe seus comprovantes em tempo real.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-end gap-2">
                <div>
                  <label
                    htmlFor="pp-earnings-month"
                    className="block text-[11px] font-semibold text-slate-500"
                  >
                    Período
                  </label>
                  <input
                    id="pp-earnings-month"
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="mt-1 h-10 rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm font-semibold text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMonth((cur) =>
                      cur ? '' : getCurrentYearMonth(),
                    )
                  }
                  className={`h-10 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    selectedMonth === ''
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {selectedMonth === '' ? 'Todos os períodos' : 'Ver todos'}
                </button>
              </div>
            </div>

            {/* 3 Cards Sincronizados Diretamente com rentals */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-blue-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-600">
                    Ganhos no Período (Total)
                  </p>
                  <Wallet className="h-4 w-4 text-[#2563eb]" />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-[#2563eb] tabular-nums">
                  {formatBRL(monthlyEarnings.totalPayout)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                  {monthlyEarnings.count}{' '}
                  {monthlyEarnings.count === 1
                    ? 'locação da matriz'
                    : 'locações da matriz'}{' '}
                  · {formatMonthLabel(selectedMonth)}
                </p>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-amber-900">
                    Saldo a Receber
                  </p>
                  <Clock className="h-4 w-4 text-amber-600" />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                  {formatBRL(monthlyEarnings.pendingPayout)}
                </p>
                <p className="mt-1.5 text-xs text-amber-800 tabular-nums">
                  {monthlyEarnings.pendingCount}{' '}
                  {monthlyEarnings.pendingCount === 1
                    ? 'repasse aguardando pagamento'
                    : 'repasses aguardando pagamento'}
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-emerald-800">
                    Saldo Recebido
                  </p>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                  {formatBRL(monthlyEarnings.paidPayout)}
                </p>
                <p className="mt-1.5 text-xs text-emerald-800 tabular-nums">
                  {monthlyEarnings.paidCount}{' '}
                  {monthlyEarnings.paidCount === 1
                    ? 'repasse quitado'
                    : 'repasse(s) quitados'}
                </p>
              </div>
            </div>

            {/* Extrato Detalhado dos Repasses */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="font-display text-base font-bold text-slate-900">
                  Extrato Detalhado dos Repasses ({monthlyMatrixRentals.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Somente locações da matriz LocaBrink ({formatMonthLabel(selectedMonth)}). Itens pagos com comprovante anexado liberam o botão &ldquo;Ver Comprovante&rdquo;.
                </p>
              </div>

              {monthlyMatrixRentals.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <Wallet className="mx-auto h-9 w-9 text-slate-300" />
                  <p className="mt-2 font-display text-sm font-bold text-slate-900">
                    Nenhum repasse da matriz em {formatMonthLabel(selectedMonth)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Selecione outro mês acima ou aguarde novas locações dos seus brinquedos pelo site LocaBrink.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {monthlyMatrixRentals.map((rental) => {
                    const share = resolveMatrixShareForRental(rental);
                    const isPaid = rental.partner_payout_status === 'paid';
                    const hasReceipt = isSafeHttpOrHttpsUrl(
                      rental.partner_payout_receipt_url,
                    );
                    const rentalToyNames = rental.toy_ids
                      .map((id) => toyMap.get(id)?.name)
                      .filter((n): n is string => Boolean(n));

                    return (
                      <article
                        key={rental.id}
                        className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-slate-400">
                              #{rental.id.slice(0, 8)}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                                isPaid
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                              }`}
                            >
                              {isPaid ? (
                                <>
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>Pago</span>
                                </>
                              ) : (
                                <>
                                  <Clock className="h-3 w-3" />
                                  <span>Pendente</span>
                                </>
                              )}
                            </span>
                            {isPaid && rental.partner_payout_paid_at && (
                              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                em {formatShortDate(rental.partner_payout_paid_at)}
                              </span>
                            )}
                          </div>

                          <p className="text-sm font-bold text-slate-900">
                            {rentalToyNames.length > 0
                              ? rentalToyNames.join(', ')
                              : 'Brinquedo vinculado'}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1.5 font-mono font-semibold tabular-nums">
                              <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                              {formatRentalDatesLabel(rental)}
                            </span>
                            <span className="font-mono tabular-nums text-slate-500">
                              Contrato: {formatBRL(Number(rental.total_price ?? 0))} · Repasse {share.pct}%
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                          <div className="text-left sm:text-right">
                            <span className="block text-[11px] font-medium text-slate-500">
                              Seu Repasse
                            </span>
                            <span
                              className={`font-mono text-lg font-bold tabular-nums ${
                                isPaid ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {formatBRL(share.amount)}
                            </span>
                          </div>

                          {isPaid && hasReceipt && (
                            <button
                              type="button"
                              onClick={() =>
                                setReceiptViewerUrl(
                                  rental.partner_payout_receipt_url!,
                                )
                              }
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-100"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              <span>Ver Comprovante</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ABA (VENDEDOR): LANÇAR NOVA LOCAÇÃO */}
        {isSeller && activeTab === 'new_rental' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="mb-5 border-b border-slate-100 pb-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Lançar Nova Locação (Balcão do Vendedor)
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Ao salvar esta locação, a data fica reservada no catálogo e a sua comissão é registrada.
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
                        Sua comissão ({summary.pct}%):{' '}
                        {formatBRL((Number(totalPrice) * summary.pct) / 100)}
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

        {/* ABA 4: MINHAS RESERVAS DIRETAS (PARCEIRO) / MINHAS VENDAS (VENDEDOR) */}
        {activeTab === 'my_rentals' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {isSeller
                    ? 'Minhas Vendas e Comissões'
                    : 'Minhas Reservas Diretas (Privado · Taxa 0%)'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {isSeller
                    ? 'Somente contratos vinculados às suas vendas.'
                    : 'Datas reservadas diretamente por você. Suas anotações privadas ficam visíveis apenas aqui e nunca aparecem no painel admin da matriz.'}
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

            {isSeller ? (
              myRentals.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
                  <ClipboardList className="mx-auto h-9 w-9 text-slate-300" />
                  <p className="mt-2 font-display text-base font-bold text-slate-900">
                    Nenhuma venda registrada até o momento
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
                                Comissão ({share.pct}%)
                              </span>
                              <span className="font-mono text-lg font-bold text-[#2563eb] tabular-nums">
                                {formatBRL(share.amount)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )
            ) : partnerBookingsCount === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
                <CalendarPlus className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 font-display text-base font-bold text-slate-900">
                  Nenhuma reserva direta registrada até o momento
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Use o botão &ldquo;Lançar Nova Locação&rdquo; em seus brinquedos para reservar 1 ou mais datas diretamente sem gerar contratos na matriz.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {partnerDirectBlocks.map((block) => {
                  const toy = toyMap.get(block.toy_id);
                  const isReleasing = releasingBlockId === block.id;
                  return (
                    <article
                      key={block.id}
                      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                    >
                      <div className="flex min-w-0 items-start gap-3.5">
                        {toy && (
                          <ToyMedia
                            src={toy.photos[0]}
                            alt={toy.name}
                            category={toy.category}
                            className="h-14 w-16 shrink-0 rounded-xl border border-slate-200"
                          />
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                              Taxa 0% · Bloqueado no site
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-slate-900 tabular-nums">
                              <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                              {formatShortDate(block.blocked_date)}
                            </span>
                          </div>
                          <h3 className="truncate font-display text-base font-bold text-slate-900">
                            {toy?.name ?? 'Brinquedo'}
                          </h3>
                          {block.partner_private_note ? (
                            <p className="text-xs text-slate-600">
                              {block.partner_private_note}
                            </p>
                          ) : (
                            <p className="text-xs italic text-slate-400">
                              Reserva rápida sem anotações privadas
                            </p>
                          )}
                        </div>
                      </div>

                      {onRemovePartnerBlock && (
                        <button
                          type="button"
                          disabled={isReleasing}
                          onClick={() => void handleReleaseDirectBlock(block.id)}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-[#b91c1c] transition-colors hover:bg-red-100 disabled:opacity-60"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>
                            {isReleasing ? 'Liberando...' : 'Liberar Data'}
                          </span>
                        </button>
                      )}
                    </article>
                  );
                })}

                {/* Caso exista alguma reserva direta anterior em rentals */}
                {myRentals
                  .filter((r) => isPartnerDirectRental(r))
                  .map((rental) => {
                    const customer = customerMap.get(rental.customer_id);
                    const rentalToyNames = rental.toy_ids
                      .map((id) => toyMap.get(id)?.name)
                      .filter((n): n is string => Boolean(n));
                    return (
                      <article
                        key={rental.id}
                        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                              Locação Direta (Taxa 0%)
                            </span>
                            <span className="font-mono text-xs text-slate-400">
                              #{rental.id.slice(0, 8)}
                            </span>
                          </div>
                          <h3 className="font-display text-base font-bold text-slate-900">
                            {customer?.full_name ?? 'Cliente'} ·{' '}
                            {rentalToyNames.join(', ')}
                          </h3>
                          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-600 tabular-nums">
                            <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                            {formatRentalDatesLabel(rental)}
                          </p>
                        </div>
                        <span className="font-mono text-base font-bold text-emerald-700 tabular-nums">
                          {formatBRL(Number(rental.total_price ?? 0))}
                        </span>
                      </article>
                    );
                  })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Modal Multi-Datas de Nova Locação Direta (Sem Campos Obrigatórios e Isolada da Matriz) */}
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
              onSubmit={handlePartnerDirectBookingSubmit}
              className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6"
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

              {/* Calendário Multi-Datas Interativo */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="block text-xs font-bold text-slate-800">
                      1. Selecione 1 ou mais datas no calendário
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Toque nos dias disponíveis para selecioná-los e bloquear automaticamente no site.
                    </p>
                  </div>
                  {selectedDates.length > 0 && (
                    <span className="rounded-lg bg-[#2563eb]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#2563eb] tabular-nums">
                      {selectedDates.length}{' '}
                      {selectedDates.length === 1
                        ? 'data selecionada'
                        : 'datas selecionadas'}
                    </span>
                  )}
                </div>

                {/* Legenda oficial */}
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2 text-[11px] font-medium">
                  <span className="inline-flex items-center gap-1.5 text-emerald-800">
                    <span className="h-2.5 w-2.5 rounded border border-emerald-300 bg-emerald-100" />
                    <span>Disponível</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#1d4ed8]">
                    <span className="h-2.5 w-2.5 rounded border border-blue-300 bg-blue-100" />
                    <span>Alocado</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-orange-800">
                    <span className="h-2.5 w-2.5 rounded border border-orange-300 bg-orange-100" />
                    <span>Em Manutenção</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#2563eb] font-bold">
                    <span className="h-2.5 w-2.5 rounded bg-[#2563eb]" />
                    <span>Selecionada</span>
                  </span>
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-200 bg-[#f8fafc] px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (modalCalMonth === 0) {
                          setModalCalYear((y) => y - 1);
                          setModalCalMonth(11);
                        } else {
                          setModalCalMonth((m) => m - 1);
                        }
                      }}
                      aria-label="Mês anterior"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>

                    <span className="font-display text-sm font-bold text-slate-900">
                      {MONTH_NAMES_PT[modalCalMonth]} {modalCalYear}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        if (modalCalMonth === 11) {
                          setModalCalYear((y) => y + 1);
                          setModalCalMonth(0);
                        } else {
                          setModalCalMonth((m) => m + 1);
                        }
                      }}
                      aria-label="Próximo mês"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50/70 text-center text-[11px] font-semibold text-slate-500">
                    {WEEKDAY_HEADERS.map((label) => (
                      <div key={label} className="py-1.5">
                        {label}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 gap-1 p-2">
                    {modalMonthCells.map((cell) => {
                      const avail = modalCellAvailabilityMap.get(cell.ymd);
                      const isSelected = selectedDates.includes(cell.ymd);
                      const isUnavailable = Boolean(avail && !avail.available);

                      let cellStyle =
                        'border-emerald-200 bg-emerald-50/50 text-slate-900 hover:border-[#2563eb] hover:bg-blue-50/60';
                      if (!cell.inCurrentMonth && !isSelected) {
                        cellStyle =
                          'border-transparent bg-slate-50/50 text-slate-400 hover:border-slate-200';
                      }
                      if (avail?.status === 'maintenance') {
                        cellStyle =
                          'border-orange-200 bg-orange-50 text-orange-800 cursor-not-allowed opacity-85';
                      } else if (avail?.status === 'rented') {
                        cellStyle =
                          'border-blue-200 bg-blue-50 text-[#1d4ed8] cursor-not-allowed opacity-85';
                      }
                      if (isSelected) {
                        cellStyle =
                          'border-[#2563eb] bg-[#2563eb] text-white font-bold shadow-xs';
                      }

                      return (
                        <button
                          key={cell.ymd}
                          type="button"
                          disabled={isUnavailable}
                          onClick={() => handleToggleModalDate(cell.ymd)}
                          title={`${formatShortDate(cell.ymd)} · ${avail?.label ?? 'Disponível'}`}
                          className={`flex min-h-[48px] flex-col items-center justify-between rounded-lg border p-1.5 text-xs transition-colors ${cellStyle}`}
                        >
                          <span className="font-mono text-xs tabular-nums">
                            {cell.day}
                          </span>
                          <span className="w-full truncate text-center text-[9px] font-semibold">
                            {isSelected
                              ? 'Marcado'
                              : avail?.status === 'maintenance'
                                ? 'Manut.'
                                : avail?.status === 'rented'
                                  ? 'Alocado'
                                  : cell.inCurrentMonth
                                    ? 'Livre'
                                    : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedDates.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedDates.map((ymd) => (
                        <button
                          key={ymd}
                          type="button"
                          onClick={() => handleToggleModalDate(ymd)}
                          className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#2563eb] hover:bg-red-50 hover:text-[#b91c1c]"
                          title="Clique para remover data"
                        >
                          <span>{formatShortDate(ymd)}</span>
                          <X className="h-3 w-3" />
                        </button>
                      ))}
                    </div>
                    {availabilityStatusBadge && (
                      <span
                        role="status"
                        aria-live="polite"
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${availabilityStatusBadge.className}`}
                      >
                        <availabilityStatusBadge.Icon
                          className={`h-3 w-3 ${availabilityStatusBadge.iconClassName}`}
                        />
                        <span>{availabilityStatusBadge.label}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Campos 100% Opcionais (Anotações Privadas do Parceiro) */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div>
                  <h3 className="text-xs font-bold text-slate-800">
                    2. Anotações Privadas (100% Opcional)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Todos os campos abaixo são opcionais — você pode confirmar apenas selecionando a(s) data(s). Essas notas ficam visíveis somente no seu portal.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="pp-modal-customer-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Nome do Cliente (opcional)
                    </label>
                    <div className="relative mt-1">
                      <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="pp-modal-customer-name"
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nome do cliente (opcional)"
                        className="h-11 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pp-modal-customer-phone"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Telefone / WhatsApp (opcional)
                    </label>
                    <div className="relative mt-1">
                      <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="pp-modal-customer-phone"
                        type="text"
                        value={customerPhone}
                        onChange={(e) =>
                          setCustomerPhone(maskWhatsAppPhone(e.target.value))
                        }
                        placeholder="(41) 99999-9999 (opcional)"
                        className="h-11 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="pp-modal-total-price"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Valor Combinado R$ (opcional)
                    </label>
                    <input
                      id="pp-modal-total-price"
                      type="number"
                      step="0.01"
                      value={totalPrice}
                      onChange={(e) => setTotalPrice(e.target.value)}
                      placeholder="Ex: 250,00 (opcional)"
                      className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3.5 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="pp-modal-address"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Endereço do Evento (opcional)
                    </label>
                    <div className="relative mt-1">
                      <MapPin className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="pp-modal-address"
                        type="text"
                        value={eventAddress}
                        onChange={(e) => setEventAddress(e.target.value)}
                        placeholder="Rua, número e bairro (opcional)"
                        className="h-11 w-full rounded-xl border border-slate-200 pr-3.5 pl-10 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="pp-modal-notes"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Observação (opcional)
                    </label>
                    <input
                      id="pp-modal-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ex: Horário, contato de portaria ou lembrete pessoal (opcional)"
                      className="mt-1 h-11 w-full rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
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
                    selectedDates.length === 0 ||
                    (selectedDatesAvailability !== null &&
                      !selectedDatesAvailability.available)
                  }
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-6 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {isSubmittingRental
                      ? 'Confirmando reserva...'
                      : 'Confirmar Reserva'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Limpo de Visualização de Comprovante de Repasse (Imagem ou PDF) */}
      {receiptViewerUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Comprovante de pagamento de repasse"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-[1px]"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-emerald-600" />
                <span className="font-display text-sm font-bold text-slate-900">
                  Comprovante de Pagamento do Repasse
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={receiptViewerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#2563eb] hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Abrir em nova aba</span>
                </a>
                <button
                  type="button"
                  onClick={() => setReceiptViewerUrl(null)}
                  aria-label="Fechar comprovante"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-50 p-4">
              {isPdfUrl(receiptViewerUrl) ? (
                <iframe
                  title="Comprovante de repasse em PDF"
                  src={receiptViewerUrl}
                  className="h-[70vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={receiptViewerUrl}
                  alt="Comprovante de pagamento do repasse"
                  referrerPolicy="no-referrer"
                  className="mx-auto max-h-[70vh] w-auto rounded-lg border border-slate-200 bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
