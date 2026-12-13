import { formatShortDate, formatTimeRange } from './formatters';
import { getSupabaseClient } from './supabase';
import type {
  Customer,
  Rental,
  Toy,
  ToyUnavailableDate,
} from '../types/database';

export interface ToyPricingBreakdown {
  toyId: string;
  toyName: string;
  quantity: number;
  unitSubtotal: number;
  weekdayCount: number;
  weekendCount: number;
  weekdayRate: number;
  weekendRate: number;
  subtotalWithoutDiscount: number;
  discountAmount: number;
  subtotal: number;
}

export interface EventDateDiscountDetail {
  dateStr: string;
  dayIndex: number;
  isWeekend: boolean;
  discountPercent: number;
  multiplier: number;
  badgeLabel: string;
}

export interface RentalPricingSummary {
  totalDays: number;
  weekdayCount: number;
  weekendCount: number;
  perDate: EventDateDiscountDetail[];
  perToy: ToyPricingBreakdown[];
  subtotalWithoutDiscount: number;
  discountAmount: number;
  totalPrice: number;
}

export interface RentalConflict {
  toyId: string;
  toyName: string;
  reason: 'conflict' | 'manual_block' | 'maintenance' | 'inactive';
  conflictingRentalId?: string;
  customerName?: string;
  periodLabel?: string;
  conflictingDates?: string[];
  manualBlockedDates?: string[];
  manualBlockReason?: string;
  availableQuantity?: number;
  requestedQuantity?: number;
  message: string;
}

export interface ToyStockAvailability {
  toyId: string;
  totalStock: number;
  reservedOnPeakDate: number;
  blockedOnPeakDate: number;
  availableQuantity: number;
  available: boolean;
  reason?: 'conflict' | 'manual_block' | 'maintenance' | 'inactive';
  periodLabel?: string;
  conflictingDates?: string[];
  manualBlockedDates?: string[];
  manualBlockReason?: string;
  conflictingRentalId?: string;
  customerId?: string;
  message?: string;
}

function parseLocalDateParts(dateStr: string): {
  year: number;
  month: number;
  day: number;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(year, month - 1, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function getTodayLocalDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDefaultEventDateStr(): string {
  const now = new Date();
  const daysUntilSat = (6 - now.getDay() + 7) % 7;
  const offset = daysUntilSat === 0 ? 7 : daysUntilSat;
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + offset,
  );
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToYmd(dateStr: string, deltaDays: number): string {
  const parts = parseLocalDateParts(dateStr);
  if (!parts) return getDefaultEventDateStr();
  const d = new Date(parts.year, parts.month - 1, parts.day + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isValidYmdDate(dateStr: string): boolean {
  return parseLocalDateParts(dateStr) !== null;
}

export function isWeekendYmd(dateStr: string): boolean {
  const parts = parseLocalDateParts(dateStr);
  if (!parts) return false;
  const dayOfWeek = new Date(parts.year, parts.month - 1, parts.day).getDay();
  return dayOfWeek === 0 || dayOfWeek === 5 || dayOfWeek === 6;
}

export function sortUniqueDates(dates: string[]): string[] {
  const valid = dates
    .map((d) => d.trim())
    .filter((d) => isValidYmdDate(d));
  return Array.from(new Set(valid)).sort();
}

export function areDatesSequential(dates: string[]): boolean {
  if (dates.length === 0) return false;
  const sorted = sortUniqueDates(dates);
  if (sorted.length !== dates.length) return false;
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] !== addDaysToYmd(sorted[i - 1], 1)) {
      return false;
    }
  }
  return true;
}

export function buildSequentialDates(
  startYmd: string,
  count: number,
): string[] {
  if (!isValidYmdDate(startYmd)) return [];
  const safeCount = Math.max(1, Math.min(30, Math.floor(count)));
  const result: string[] = [startYmd];
  for (let i = 1; i < safeCount; i += 1) {
    result.push(addDaysToYmd(startYmd, i));
  }
  return result;
}

export function getProgressiveDiscountPercent(dayIndex: number): number {
  if (dayIndex <= 0) return 0;
  if (dayIndex === 1) return 25;
  return 50;
}

export function getProgressiveDiscountBadge(dayIndex: number): string {
  if (dayIndex <= 0) return 'Valor normal';
  if (dayIndex === 1) return '25% OFF aplicado!';
  return '50% OFF aplicado!';
}

/**
 * Classifica cada dia do intervalo [startDateStr, endDateStr] (inclusive):
 * - Sexta (5), Sábado (6), Domingo (0) => Fim de semana (price_weekend)
 * - Segunda (1) a Quinta (4) => Dia útil (price_weekday)
 */
export function countWeekdaysAndWeekends(
  startDateStr: string,
  endDateStr: string,
): { weekdayCount: number; weekendCount: number; totalDays: number } {
  const startParts = parseLocalDateParts(startDateStr);
  const endParts = parseLocalDateParts(endDateStr);
  if (!startParts || !endParts) {
    return { weekdayCount: 0, weekendCount: 0, totalDays: 0 };
  }

  const cursor = new Date(startParts.year, startParts.month - 1, startParts.day);
  const end = new Date(endParts.year, endParts.month - 1, endParts.day);

  if (end < cursor) {
    return { weekdayCount: 0, weekendCount: 0, totalDays: 0 };
  }

  let weekdayCount = 0;
  let weekendCount = 0;
  let safetyCounter = 0;

  while (cursor <= end && safetyCounter < 366) {
    const dayOfWeek = cursor.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 5 || dayOfWeek === 6) {
      weekendCount += 1;
    } else {
      weekdayCount += 1;
    }
    cursor.setDate(cursor.getDate() + 1);
    safetyCounter += 1;
  }

  return {
    weekdayCount,
    weekendCount,
    totalDays: weekdayCount + weekendCount,
  };
}

function resolveToyQuantity(
  toyId: string,
  toyQuantities?: Record<string, number> | null,
): number {
  const raw = toyQuantities?.[toyId];
  if (raw === undefined || raw === null) return 1;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.round(num);
}

/**
 * Calcula valores com Desconto Progressivo Multidias sobre datas selecionadas
 * ordenadas cronologicamente:
 * - 1ª Data: 100% da diária (0% OFF - Valor normal)
 * - 2ª Data: 75% da diária (25% OFF aplicado!)
 * - 3ª Data em diante: 50% da diária (50% OFF aplicado!)
 * Multiplica automaticamente pela quantidade selecionada de cada produto.
 */
export function calculateMultiDateRentalPricing(
  selectedToys: Toy[],
  eventDates: string[],
  toyQuantities?: Record<string, number> | null,
): RentalPricingSummary {
  const sortedDates = sortUniqueDates(eventDates);

  let weekdayCount = 0;
  let weekendCount = 0;

  const perDate: EventDateDiscountDetail[] = sortedDates.map((dateStr, idx) => {
    const weekend = isWeekendYmd(dateStr);
    if (weekend) {
      weekendCount += 1;
    } else {
      weekdayCount += 1;
    }
    const discountPercent = getProgressiveDiscountPercent(idx);
    const multiplier = (100 - discountPercent) / 100;
    return {
      dateStr,
      dayIndex: idx,
      isWeekend: weekend,
      discountPercent,
      multiplier,
      badgeLabel: getProgressiveDiscountBadge(idx),
    };
  });

  const perToy: ToyPricingBreakdown[] = selectedToys.map((toy) => {
    const quantity = resolveToyQuantity(toy.id, toyQuantities);
    let unitRawTotal = 0;
    let unitDiscountedTotal = 0;

    for (const detail of perDate) {
      const dailyBase = detail.isWeekend
        ? Number(toy.price_weekend) || 0
        : Number(toy.price_weekday) || 0;
      unitRawTotal += dailyBase;
      unitDiscountedTotal += dailyBase * detail.multiplier;
    }

    const unitSubtotal = Number(unitDiscountedTotal.toFixed(2));
    const subtotalWithoutDiscount = Number((unitRawTotal * quantity).toFixed(2));
    const subtotal = Number((unitDiscountedTotal * quantity).toFixed(2));
    const discountAmount = Number(
      Math.max(0, subtotalWithoutDiscount - subtotal).toFixed(2),
    );

    return {
      toyId: toy.id,
      toyName: toy.name,
      quantity,
      unitSubtotal,
      weekdayCount,
      weekendCount,
      weekdayRate: toy.price_weekday,
      weekendRate: toy.price_weekend,
      subtotalWithoutDiscount,
      discountAmount,
      subtotal,
    };
  });

  const subtotalWithoutDiscount = Number(
    perToy
      .reduce((acc, item) => acc + item.subtotalWithoutDiscount, 0)
      .toFixed(2),
  );
  const totalPrice = Number(
    perToy.reduce((acc, item) => acc + item.subtotal, 0).toFixed(2),
  );
  const discountAmount = Number(
    Math.max(0, subtotalWithoutDiscount - totalPrice).toFixed(2),
  );

  return {
    totalDays: sortedDates.length,
    weekdayCount,
    weekendCount,
    perDate,
    perToy,
    subtotalWithoutDiscount,
    discountAmount,
    totalPrice,
  };
}

/**
 * Mantida para compatibilidade com seletores de intervalo no painel administrativo.
 */
export function calculateRentalPricing(
  selectedToys: Toy[],
  startDateStr: string,
  endDateStr: string,
  toyQuantities?: Record<string, number> | null,
): RentalPricingSummary {
  const startParts = parseLocalDateParts(startDateStr);
  const endParts = parseLocalDateParts(endDateStr);
  if (!startParts || !endParts) {
    return calculateMultiDateRentalPricing(selectedToys, [], toyQuantities);
  }

  const cursor = new Date(startParts.year, startParts.month - 1, startParts.day);
  const end = new Date(endParts.year, endParts.month - 1, endParts.day);
  if (end < cursor) {
    return calculateMultiDateRentalPricing(selectedToys, [], toyQuantities);
  }

  const expandedDates: string[] = [];
  let safetyCounter = 0;
  while (cursor <= end && safetyCounter < 366) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    expandedDates.push(`${y}-${m}-${d}`);
    cursor.setDate(cursor.getDate() + 1);
    safetyCounter += 1;
  }

  const { weekdayCount, weekendCount, totalDays } = countWeekdaysAndWeekends(
    startDateStr,
    endDateStr,
  );

  const perToy: ToyPricingBreakdown[] = selectedToys.map((toy) => {
    const quantity = resolveToyQuantity(toy.id, toyQuantities);
    const unitSubtotal = Number(
      (
        weekdayCount * toy.price_weekday +
        weekendCount * toy.price_weekend
      ).toFixed(2),
    );
    const subtotal = Number((unitSubtotal * quantity).toFixed(2));
    return {
      toyId: toy.id,
      toyName: toy.name,
      quantity,
      unitSubtotal,
      weekdayCount,
      weekendCount,
      weekdayRate: toy.price_weekday,
      weekendRate: toy.price_weekend,
      subtotalWithoutDiscount: subtotal,
      discountAmount: 0,
      subtotal,
    };
  });

  const totalPrice = Number(
    perToy.reduce((acc, item) => acc + item.subtotal, 0).toFixed(2),
  );

  return {
    totalDays,
    weekdayCount,
    weekendCount,
    perDate: expandedDates.map((dateStr, idx) => ({
      dateStr,
      dayIndex: idx,
      isWeekend: isWeekendYmd(dateStr),
      discountPercent: 0,
      multiplier: 1,
      badgeLabel: 'Valor normal',
    })),
    perToy,
    subtotalWithoutDiscount: totalPrice,
    discountAmount: 0,
    totalPrice,
  };
}

export function resolveRentalPricingForDisplay(
  selectedToys: Toy[],
  rental: Rental,
): RentalPricingSummary {
  if (Array.isArray(rental.event_dates) && rental.event_dates.length > 0) {
    return calculateMultiDateRentalPricing(
      selectedToys,
      rental.event_dates,
      rental.items_quantities ?? undefined,
    );
  }
  return calculateRentalPricing(
    selectedToys,
    extractLocalDateInput(rental.start_date),
    extractLocalDateInput(rental.end_date),
    rental.items_quantities ?? undefined,
  );
}

export function combineDateAndTimeToIso(dateStr: string, timeStr: string): string {
  const parts = parseLocalDateParts(dateStr);
  const [hoursRaw, minsRaw] = timeStr.split(':');
  const hours = Number(hoursRaw) || 0;
  const mins = Number(minsRaw) || 0;

  if (!parts) {
    return new Date().toISOString();
  }

  const localDate = new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    hours,
    mins,
    0,
    0,
  );
  return localDate.toISOString();
}

export function extractLocalDateInput(iso: string): string {
  const trimmed = String(iso ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return getDefaultEventDateStr();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function extractLocalTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '09:00';
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function resolveDefaultDurationHours(toys: Toy[]): number {
  if (toys.length === 0) return 4;
  return toys.reduce(
    (maxHours, toy) =>
      Math.max(maxHours, Math.max(1, Number(toy.default_duration_hours) || 4)),
    4,
  );
}

export function addHoursToDateAndTime(
  dateStr: string,
  timeStr: string,
  durationHours: number,
): { endDate: string; endTime: string } {
  const parts = parseLocalDateParts(dateStr);
  const [hoursRaw, minsRaw] = timeStr.split(':');
  const hours = Number(hoursRaw) || 0;
  const mins = Number(minsRaw) || 0;
  const safeDuration = Math.max(1, Number(durationHours) || 4);

  if (!parts) {
    return { endDate: dateStr, endTime: timeStr };
  }

  const startLocal = new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    hours,
    mins,
    0,
    0,
  );
  const endLocal = new Date(startLocal.getTime() + safeDuration * 3600 * 1000);
  const y = endLocal.getFullYear();
  const m = String(endLocal.getMonth() + 1).padStart(2, '0');
  const d = String(endLocal.getDate()).padStart(2, '0');
  const eh = String(endLocal.getHours()).padStart(2, '0');
  const em = String(endLocal.getMinutes()).padStart(2, '0');

  return {
    endDate: `${y}-${m}-${d}`,
    endTime: `${eh}:${em}`,
  };
}

export interface ContractAdjustedTotalBreakdown {
  baseTotal: number;
  extraHours: number;
  extraHourRate: number;
  extraSurcharge: number;
  discountAmount: number;
  finalTotal: number;
}

export function calculateContractAdjustedTotal(params: {
  baseTotal: number;
  extraHours: number;
  extraHourRate: number;
  discountAmount: number;
}): ContractAdjustedTotalBreakdown {
  const baseTotal = Math.max(0, Number(params.baseTotal) || 0);
  const extraHours = Math.max(0, Number(params.extraHours) || 0);
  const extraHourRate = Math.max(0, Number(params.extraHourRate) || 0);
  const discountAmount = Math.max(0, Number(params.discountAmount) || 0);

  const extraSurcharge = Number((extraHours * extraHourRate).toFixed(2));
  const finalTotal = Number(
    Math.max(0, baseTotal + extraSurcharge - discountAmount).toFixed(2),
  );

  return {
    baseTotal,
    extraHours,
    extraHourRate,
    extraSurcharge,
    discountAmount,
    finalTotal,
  };
}

/**
 * Retorna a lista de datas YMD efetivamente ocupadas por uma reserva.
 * Prioriza `rental.event_dates` quando presente; caso contrário usa o intervalo [start_date, end_date].
 */
export function getRentalOccupiedYmdDates(rental: Rental): string[] {
  if (Array.isArray(rental.event_dates) && rental.event_dates.length > 0) {
    const cleaned = sortUniqueDates(rental.event_dates);
    if (cleaned.length > 0) return cleaned;
  }

  const startYmd = extractLocalDateInput(rental.start_date);
  const endYmd = extractLocalDateInput(rental.end_date);
  const startParts = parseLocalDateParts(startYmd);
  const endParts = parseLocalDateParts(endYmd);
  if (!startParts || !endParts) return [];

  const cursor = new Date(startParts.year, startParts.month - 1, startParts.day);
  const end = new Date(endParts.year, endParts.month - 1, endParts.day);
  const dates: string[] = [];
  let guard = 0;

  while (cursor <= end && guard < 366) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return dates;
}

function parseRentalBoundaryMs(raw: string, bound: 'start' | 'end'): number {
  const trimmed = String(raw ?? '').trim();
  const dateOnlyParts = parseLocalDateParts(trimmed);
  if (dateOnlyParts) {
    return new Date(
      dateOnlyParts.year,
      dateOnlyParts.month - 1,
      dateOnlyParts.day,
      bound === 'start' ? 0 : 23,
      bound === 'start' ? 0 : 59,
      bound === 'start' ? 0 : 59,
      bound === 'start' ? 0 : 999,
    ).getTime();
  }
  return new Date(trimmed).getTime();
}

function extractNormalizedYmdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((d) => (typeof d === 'string' ? d.trim().slice(0, 10) : ''))
    .filter((d) => isValidYmdDate(d));
}

export function doesRentalOccupyYmd(rental: Rental, ymd: string): boolean {
  const cleanYmd = String(ymd ?? '').trim().slice(0, 10);
  if (!isValidYmdDate(cleanYmd)) return false;

  const extra = rental as unknown as {
    selected_dates?: unknown;
    event_date?: unknown;
    rental_date?: unknown;
  };

  const explicitEventDates = extractNormalizedYmdList(rental.event_dates);
  if (explicitEventDates.length > 0) {
    return explicitEventDates.includes(cleanYmd);
  }

  const explicitSelectedDates = extractNormalizedYmdList(extra.selected_dates);
  if (explicitSelectedDates.length > 0) {
    return explicitSelectedDates.includes(cleanYmd);
  }

  const singleDateRaw =
    typeof extra.event_date === 'string' && extra.event_date.trim()
      ? extra.event_date.trim().slice(0, 10)
      : typeof extra.rental_date === 'string' && extra.rental_date.trim()
        ? extra.rental_date.trim().slice(0, 10)
        : '';
  if (isValidYmdDate(singleDateRaw)) {
    return singleDateRaw === cleanYmd;
  }

  const parts = parseLocalDateParts(cleanYmd);
  if (!parts) return false;
  const dayStart = new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    0,
    0,
    0,
    0,
  ).getTime();
  const dayEnd = new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    23,
    59,
    59,
    999,
  ).getTime();
  const rStart = parseRentalBoundaryMs(rental.start_date, 'start');
  const rEnd = parseRentalBoundaryMs(rental.end_date, 'end');
  return rStart <= dayEnd && rEnd >= dayStart;
}

const BLOCKING_CONFIRMED_STATUSES = new Set([
  'confirmed',
  'in_progress',
]);

export function isActiveRentalStatus(status: unknown): boolean {
  const clean = String(status ?? '').trim().toLowerCase();
  if (
    !clean ||
    clean === 'cancelled' ||
    clean === 'rejected' ||
    clean === 'completed'
  ) {
    return false;
  }
  return BLOCKING_CONFIRMED_STATUSES.has(clean);
}

/**
 * Regra estrita de disponibilidade:
 * Apenas reservas confirmadas (`confirmed`, `in_progress`) ou que já tenham sinal/pagamento
 * confirmado (`deposit_paid`, `partial`, `paid`) bloqueiam o estoque do brinquedo.
 * Solicitações pendentes (`pendente_analise`), contratos liberados aguardando sinal
 * (`approved_awaiting_payment` / `pending` com `unpaid` ou `receipt_submitted`) NÃO bloqueiam.
 */
export function isBlockingRental(rental: Rental): boolean {
  const cleanStatus = String(rental.status ?? '').trim().toLowerCase();
  if (
    !cleanStatus ||
    cleanStatus === 'cancelled' ||
    cleanStatus === 'rejected' ||
    cleanStatus === 'completed'
  ) {
    return false;
  }
  const cleanPayment = String(rental.payment_status ?? '').trim().toLowerCase();
  if (cleanPayment === 'refunded') {
    return false;
  }
  if (cleanStatus === 'pendente_analise' || cleanStatus === 'approved_awaiting_payment') {
    return (
      cleanPayment === 'deposit_paid' ||
      cleanPayment === 'partial' ||
      cleanPayment === 'paid'
    );
  }
  if (cleanStatus === 'pending') {
    return (
      cleanPayment === 'deposit_paid' ||
      cleanPayment === 'partial' ||
      cleanPayment === 'paid'
    );
  }
  return BLOCKING_CONFIRMED_STATUSES.has(cleanStatus);
}

function collectRentalItemEntries(
  rental: Rental,
): Array<{ toyId: string; quantity?: number }> {
  const entries: Array<{ toyId: string; quantity?: number }> = [];
  if (Array.isArray(rental.toy_ids)) {
    for (const id of rental.toy_ids) {
      const clean = String(id ?? '').trim();
      if (clean) entries.push({ toyId: clean });
    }
  }
  const extra = rental as unknown as {
    toy_id?: unknown;
    items?: unknown;
    toys?: unknown;
  };
  if (typeof extra.toy_id === 'string' && extra.toy_id.trim()) {
    entries.push({ toyId: extra.toy_id.trim() });
  }
  for (const arrCandidate of [extra.items, extra.toys]) {
    if (!Array.isArray(arrCandidate)) continue;
    for (const entry of arrCandidate) {
      if (typeof entry === 'string' && entry.trim()) {
        entries.push({ toyId: entry.trim() });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as {
          toy_id?: unknown;
          id?: unknown;
          quantity?: unknown;
          qty?: unknown;
        };
        const tid =
          typeof obj.toy_id === 'string'
            ? obj.toy_id.trim()
            : typeof obj.id === 'string'
              ? obj.id.trim()
              : '';
        if (tid) {
          const q = Number(obj.quantity ?? obj.qty);
          entries.push({
            toyId: tid,
            quantity: Number.isFinite(q) && q >= 1 ? Math.round(q) : undefined,
          });
        }
      }
    }
  }
  return entries;
}

export function rentalMatchesToyId(rental: Rental, toyId: string): boolean {
  const cleanToyId = String(toyId ?? '').trim();
  if (!cleanToyId) return false;
  return collectRentalItemEntries(rental).some((e) => e.toyId === cleanToyId);
}

export function getRentalQuantityForToy(rental: Rental, toyId: string): number {
  const cleanToyId = String(toyId ?? '').trim();
  const raw = rental.items_quantities?.[cleanToyId];
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 1) {
    return Math.round(parsed);
  }
  const matchedEntry = collectRentalItemEntries(rental).find(
    (e) => e.toyId === cleanToyId && e.quantity !== undefined,
  );
  if (matchedEntry?.quantity) {
    return matchedEntry.quantity;
  }
  return 1;
}

function getManualBlockOnDate(
  toyId: string,
  ymd: string,
  unavailableDates?: ToyUnavailableDate[],
): { blockedQuantity: number; reason?: string } {
  if (!unavailableDates || unavailableDates.length === 0) {
    return { blockedQuantity: 0 };
  }
  const cleanToyId = String(toyId ?? '').trim();
  const cleanYmd = String(ymd ?? '').trim().slice(0, 10);
  let blockedQuantity = 0;
  let reason: string | undefined;
  for (const row of unavailableDates) {
    if (String(row.toy_id ?? '').trim() !== cleanToyId) continue;
    const rowYmd = String(row.blocked_date ?? '').trim().slice(0, 10);
    if (rowYmd !== cleanYmd) continue;
    const q = Math.max(1, Math.round(Number(row.blocked_quantity ?? 1) || 1));
    blockedQuantity += q;
    if (!reason && row.reason?.trim()) {
      reason = row.reason.trim();
    }
  }
  return { blockedQuantity, reason };
}

/**
 * Calcula a disponibilidade real em unidades:
 * `availableQuantity = (stock_quantity || 1) - reservasAtivasNaData - bloqueiosManuaisNaData`
 */
export function getToyStockAvailability(params: {
  toy: Toy;
  startIso: string;
  endIso: string;
  eventDates?: string[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  excludeRentalId?: string | null;
}): ToyStockAvailability {
  const {
    toy,
    startIso,
    endIso,
    eventDates,
    rentals,
    unavailableDates,
    excludeRentalId,
  } = params;
  const parsedStock = Number(toy.stock_quantity);
  const totalStock =
    Number.isFinite(parsedStock) && parsedStock >= 1
      ? Math.round(parsedStock)
      : 1;

  const requestedDates = eventDates ? sortUniqueDates(eventDates) : [];
  const hasMultiDates = requestedDates.length > 0;
  const reqStart = new Date(startIso).getTime();
  const reqEnd = new Date(endIso).getTime();

  const cleanToyId = String(toy.id ?? '').trim();
  const relevantRentals = rentals.filter((r) => {
    if (excludeRentalId && r.id === excludeRentalId) return false;
    if (!isBlockingRental(r)) return false;
    return rentalMatchesToyId(r, cleanToyId);
  });

  if (toy.status === 'maintenance' || toy.status === 'inactive') {
    let realReserved = 0;
    let realBlocked = 0;
    for (const dateStr of requestedDates) {
      let dayRes = 0;
      for (const r of relevantRentals) {
        if (doesRentalOccupyYmd(r, dateStr)) {
          dayRes += getRentalQuantityForToy(r, cleanToyId);
        }
      }
      const dayBlk = getManualBlockOnDate(
        cleanToyId,
        dateStr,
        unavailableDates,
      ).blockedQuantity;
      if (dayRes + dayBlk > realReserved + realBlocked) {
        realReserved = dayRes;
        realBlocked = dayBlk;
      }
    }
    return {
      toyId: toy.id,
      totalStock,
      reservedOnPeakDate: realReserved,
      blockedOnPeakDate: realBlocked,
      availableQuantity: 0,
      available: false,
      reason: toy.status === 'maintenance' ? 'maintenance' : 'inactive',
      message:
        toy.status === 'maintenance'
          ? `${toy.name} está em manutenção preventiva e indisponível para locação.`
          : `${toy.name} está marcado como inativo no inventário.`,
    };
  }

  if (hasMultiDates) {
    let peakOccupied = 0;
    let peakReserved = 0;
    let peakBlocked = 0;
    const conflictingDates: string[] = [];
    const manualBlockedDates: string[] = [];
    let firstManualReason: string | undefined;
    let firstConflictRental: Rental | undefined;

    for (const dateStr of requestedDates) {
      let reservedOnDay = 0;
      for (const r of relevantRentals) {
        if (doesRentalOccupyYmd(r, dateStr)) {
          reservedOnDay += getRentalQuantityForToy(r, toy.id);
          if (!firstConflictRental) {
            firstConflictRental = r;
          }
        }
      }

      const manualInfo = getManualBlockOnDate(
        toy.id,
        dateStr,
        unavailableDates,
      );
      const blockedOnDay = manualInfo.blockedQuantity;
      const occupiedOnDay = reservedOnDay + blockedOnDay;

      if (occupiedOnDay > peakOccupied) {
        peakOccupied = occupiedOnDay;
        peakReserved = reservedOnDay;
        peakBlocked = blockedOnDay;
      }
      if (reservedOnDay > 0) {
        conflictingDates.push(dateStr);
      }
      if (blockedOnDay > 0) {
        manualBlockedDates.push(dateStr);
        if (!firstManualReason && manualInfo.reason) {
          firstManualReason = manualInfo.reason;
        }
      }
    }

    const availableQuantity = Math.max(0, totalStock - peakOccupied);
    const affectedDates = sortUniqueDates([
      ...conflictingDates,
      ...manualBlockedDates,
    ]);
    const periodLabel = affectedDates.map((d) => formatShortDate(d)).join(', ');

    if (availableQuantity <= 0) {
      const isManualPrimary =
        manualBlockedDates.length > 0 &&
        (conflictingDates.length === 0 || peakBlocked >= peakReserved);
      const manualPeriodLabel = manualBlockedDates
        .map((d) => formatShortDate(d))
        .join(', ');

      if (isManualPrimary) {
        return {
          toyId: toy.id,
          totalStock,
          reservedOnPeakDate: peakReserved,
          blockedOnPeakDate: peakBlocked,
          availableQuantity: 0,
          available: false,
          reason: 'manual_block',
          conflictingDates,
          manualBlockedDates,
          manualBlockReason: firstManualReason,
          conflictingRentalId: firstConflictRental?.id,
          customerId: firstConflictRental?.customer_id,
          periodLabel: manualPeriodLabel || periodLabel,
          message: firstManualReason
            ? `Indisponível em ${manualPeriodLabel || periodLabel} (${firstManualReason}).`
            : `${toy.name} está bloqueado manualmente em ${manualPeriodLabel || periodLabel}.`,
        };
      }

      return {
        toyId: toy.id,
        totalStock,
        reservedOnPeakDate: peakReserved,
        blockedOnPeakDate: peakBlocked,
        availableQuantity: 0,
        available: false,
        reason: 'conflict',
        conflictingDates,
        manualBlockedDates,
        manualBlockReason: firstManualReason,
        conflictingRentalId: firstConflictRental?.id,
        customerId: firstConflictRental?.customer_id,
        periodLabel,
        message:
          totalStock > 1
            ? `${toy.name} está com todas as ${totalStock} unidades ocupadas em ${periodLabel}.`
            : `${toy.name} já possui reserva ativa em ${periodLabel}.`,
      };
    }

    return {
      toyId: toy.id,
      totalStock,
      reservedOnPeakDate: peakReserved,
      blockedOnPeakDate: peakBlocked,
      availableQuantity,
      available: true,
      conflictingDates,
      manualBlockedDates,
      manualBlockReason: firstManualReason,
      periodLabel,
    };
  }

  if (Number.isNaN(reqStart) || Number.isNaN(reqEnd) || reqEnd <= reqStart) {
    return {
      toyId: toy.id,
      totalStock,
      reservedOnPeakDate: 0,
      blockedOnPeakDate: 0,
      availableQuantity: totalStock,
      available: true,
    };
  }

  const startYmd = extractLocalDateInput(startIso);
  const endYmd = extractLocalDateInput(endIso);
  const rangeDates = calculateRentalPricing([], startYmd, endYmd).perDate.map(
    (p) => p.dateStr,
  );

  let peakOccupied = 0;
  let peakReserved = 0;
  let peakBlocked = 0;
  const manualBlockedDates: string[] = [];
  let firstManualReason: string | undefined;
  let firstOverlapping: Rental | undefined;

  if (rangeDates.length > 0) {
    for (const dateStr of rangeDates) {
      let reservedOnDay = 0;
      for (const r of relevantRentals) {
        if (Array.isArray(r.event_dates) && r.event_dates.length > 0) {
          if (doesRentalOccupyYmd(r, dateStr)) {
            reservedOnDay += getRentalQuantityForToy(r, toy.id);
            if (!firstOverlapping) firstOverlapping = r;
          }
        } else {
          const existStart = new Date(r.start_date).getTime();
          const existEnd = new Date(r.end_date).getTime();
          if (
            existStart < reqEnd &&
            existEnd > reqStart &&
            doesRentalOccupyYmd(r, dateStr)
          ) {
            reservedOnDay += getRentalQuantityForToy(r, toy.id);
            if (!firstOverlapping) firstOverlapping = r;
          }
        }
      }

      const manualInfo = getManualBlockOnDate(
        toy.id,
        dateStr,
        unavailableDates,
      );
      const blockedOnDay = manualInfo.blockedQuantity;
      const occupiedOnDay = reservedOnDay + blockedOnDay;

      if (blockedOnDay > 0) {
        manualBlockedDates.push(dateStr);
        if (!firstManualReason && manualInfo.reason) {
          firstManualReason = manualInfo.reason;
        }
      }

      if (occupiedOnDay > peakOccupied) {
        peakOccupied = occupiedOnDay;
        peakReserved = reservedOnDay;
        peakBlocked = blockedOnDay;
      }
    }
  } else {
    for (const r of relevantRentals) {
      const existStart = new Date(r.start_date).getTime();
      const existEnd = new Date(r.end_date).getTime();
      if (existStart < reqEnd && existEnd > reqStart) {
        peakReserved += getRentalQuantityForToy(r, toy.id);
        if (!firstOverlapping) firstOverlapping = r;
      }
    }
    const manualInfo = getManualBlockOnDate(
      toy.id,
      startYmd,
      unavailableDates,
    );
    peakBlocked = manualInfo.blockedQuantity;
    if (peakBlocked > 0) {
      manualBlockedDates.push(startYmd);
      firstManualReason = manualInfo.reason;
    }
    peakOccupied = peakReserved + peakBlocked;
  }

  const availableQuantity = Math.max(0, totalStock - peakOccupied);
  const manualPeriodLabel = manualBlockedDates
    .map((d) => formatShortDate(d))
    .join(', ');
  const periodLabel = firstOverlapping
    ? `${formatShortDate(firstOverlapping.start_date)} (${formatTimeRange(
        firstOverlapping.start_date,
        firstOverlapping.end_date,
      )})`
    : manualPeriodLabel || undefined;

  if (availableQuantity <= 0) {
    const isManualPrimary =
      manualBlockedDates.length > 0 &&
      (!firstOverlapping || peakBlocked >= peakReserved);
    if (isManualPrimary) {
      return {
        toyId: toy.id,
        totalStock,
        reservedOnPeakDate: peakReserved,
        blockedOnPeakDate: peakBlocked,
        availableQuantity: 0,
        available: false,
        reason: 'manual_block',
        manualBlockedDates,
        manualBlockReason: firstManualReason,
        conflictingRentalId: firstOverlapping?.id,
        customerId: firstOverlapping?.customer_id,
        periodLabel: manualPeriodLabel || periodLabel,
        message: firstManualReason
          ? `${toy.name} bloqueado manualmente em ${manualPeriodLabel} (${firstManualReason}).`
          : `${toy.name} bloqueado manualmente em ${manualPeriodLabel}.`,
      };
    }

    return {
      toyId: toy.id,
      totalStock,
      reservedOnPeakDate: peakReserved,
      blockedOnPeakDate: peakBlocked,
      availableQuantity: 0,
      available: false,
      reason: 'conflict',
      manualBlockedDates,
      manualBlockReason: firstManualReason,
      conflictingRentalId: firstOverlapping?.id,
      customerId: firstOverlapping?.customer_id,
      periodLabel,
      message: `${toy.name} já possui reserva ativa em ${periodLabel ?? 'na data escolhida'}.`,
    };
  }

  return {
    toyId: toy.id,
    totalStock,
    reservedOnPeakDate: peakReserved,
    blockedOnPeakDate: peakBlocked,
    availableQuantity,
    available: true,
    manualBlockedDates,
    manualBlockReason: firstManualReason,
    periodLabel,
  };
}

export type CatalogToyAvailabilityStatus =
  | 'available'
  | 'rented'
  | 'maintenance';

export interface CatalogToyAvailabilityResult {
  status: CatalogToyAvailabilityStatus;
  label: 'Disponível' | 'Alocado' | 'Em Manutenção';
  available: boolean;
  totalStock: number;
  reservedUnits: number;
  manualBlockedUnits: number;
  availableQuantity: number;
  stockInfo: ToyStockAvailability;
}

/**
 * Função unificada de disponibilidade por data usada tanto nos cards do Catálogo Público
 * quanto no Portal do Parceiro, garantindo comparação pura YYYY-MM-DD sem deslocamento UTC.
 */
export function getCatalogToyAvailabilityForDates(params: {
  toy: Toy;
  eventDates: string[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  excludeRentalId?: string | null;
}): CatalogToyAvailabilityResult {
  const sortedDates = sortUniqueDates(params.eventDates);
  const firstDate = sortedDates[0] ?? getDefaultEventDateStr();
  const lastDate = sortedDates[sortedDates.length - 1] ?? firstDate;
  const startIso = combineDateAndTimeToIso(firstDate, '09:00');
  const endIso = combineDateAndTimeToIso(lastDate, '19:00');

  const stockInfo = getToyStockAvailability({
    toy: params.toy,
    eventDates: sortedDates,
    startIso,
    endIso,
    rentals: params.rentals,
    unavailableDates: params.unavailableDates,
    excludeRentalId: params.excludeRentalId,
  });

  const totalStock = stockInfo.totalStock;
  const reservedUnits = stockInfo.reservedOnPeakDate;
  const manualBlockedUnits = stockInfo.blockedOnPeakDate;

  const cleanToyId = String(params.toy.id ?? '').trim();
  const dateSet = new Set(sortedDates);
  const matchingDateBlocks = (params.unavailableDates ?? []).filter(
    (row) =>
      String(row.toy_id ?? '').trim() === cleanToyId &&
      dateSet.has(String(row.blocked_date ?? '').trim().slice(0, 10)),
  );

  const isMaintenance =
    params.toy.status === 'maintenance' ||
    stockInfo.reason === 'maintenance' ||
    /manuten[cç][aã]o|manuten/i.test(stockInfo.manualBlockReason ?? '') ||
    matchingDateBlocks.some((b) =>
      /manuten[cç][aã]o|manuten/i.test(b.reason ?? ''),
    );

  if (isMaintenance) {
    return {
      status: 'maintenance',
      label: 'Em Manutenção',
      available: false,
      totalStock,
      reservedUnits,
      manualBlockedUnits,
      availableQuantity: 0,
      stockInfo,
    };
  }

  const computedAvailable = Math.max(
    0,
    totalStock - reservedUnits - manualBlockedUnits,
  );
  if (stockInfo.available && computedAvailable > 0) {
    return {
      status: 'available',
      label: 'Disponível',
      available: true,
      totalStock,
      reservedUnits,
      manualBlockedUnits,
      availableQuantity: computedAvailable,
      stockInfo,
    };
  }

  return {
    status: 'rented',
    label: 'Alocado',
    available: false,
    totalStock,
    reservedUnits,
    manualBlockedUnits,
    availableQuantity: 0,
    stockInfo,
  };
}

/**
 * Validação síncrona de conflitos de agenda sobre `rentals` e `unavailableDates`
 * considerando estoque multi-unidade (`stock_quantity`) e quantidades (`items_quantities`).
 */
export function checkToyAvailabilityLocal(params: {
  toyIds: string[];
  requestedQuantities?: Record<string, number>;
  startIso: string;
  endIso: string;
  eventDates?: string[];
  toys: Toy[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  customers: Customer[];
  excludeRentalId?: string | null;
}): RentalConflict[] {
  const {
    toyIds,
    requestedQuantities,
    startIso,
    endIso,
    eventDates,
    toys,
    rentals,
    unavailableDates,
    customers,
    excludeRentalId,
  } = params;

  const requestedDates = eventDates ? sortUniqueDates(eventDates) : [];
  const hasMultiDates = requestedDates.length > 0;

  const reqStart = new Date(startIso).getTime();
  const reqEnd = new Date(endIso).getTime();
  if (
    !hasMultiDates &&
    (Number.isNaN(reqStart) || Number.isNaN(reqEnd) || reqEnd <= reqStart)
  ) {
    return [];
  }

  const toyMap = new Map(toys.map((t) => [t.id, t]));
  const customerMap = new Map(customers.map((c) => [c.id, c]));
  const conflicts: RentalConflict[] = [];

  for (const toyId of toyIds) {
    const toy = toyMap.get(toyId);
    if (!toy) continue;

    const reqQty = resolveToyQuantity(toyId, requestedQuantities);
    const stockAvail = getToyStockAvailability({
      toy,
      startIso,
      endIso,
      eventDates,
      rentals,
      unavailableDates,
      excludeRentalId,
    });

    if (stockAvail.reason === 'maintenance' || stockAvail.reason === 'inactive') {
      conflicts.push({
        toyId,
        toyName: toy.name,
        reason: stockAvail.reason,
        availableQuantity: 0,
        requestedQuantity: reqQty,
        message: stockAvail.message ?? `${toy.name} indisponível.`,
      });
      continue;
    }

    if (stockAvail.availableQuantity < reqQty) {
      const custName = stockAvail.customerId
        ? customerMap.get(stockAvail.customerId)?.full_name ?? 'outro cliente'
        : undefined;
      const periodLabel = stockAvail.periodLabel || formatShortDate(startIso);
      const isManualBlock =
        stockAvail.reason === 'manual_block' ||
        ((stockAvail.manualBlockedDates?.length ?? 0) > 0 &&
          stockAvail.reservedOnPeakDate === 0);

      let message: string;
      if (isManualBlock) {
        const blockDatesText =
          stockAvail.manualBlockedDates && stockAvail.manualBlockedDates.length > 0
            ? stockAvail.manualBlockedDates.map((d) => formatShortDate(d)).join(', ')
            : periodLabel;
        if (stockAvail.availableQuantity === 0) {
          message = stockAvail.manualBlockReason
            ? `${toy.name} está indisponível em ${blockDatesText} (${stockAvail.manualBlockReason}).`
            : `${toy.name} está bloqueado manualmente em ${blockDatesText}.`;
        } else {
          message = `${toy.name} possui apenas ${stockAvail.availableQuantity} unidade(s) livre(s) em ${blockDatesText} devido a bloqueio manual.`;
        }
      } else if (stockAvail.availableQuantity === 0) {
        if (stockAvail.totalStock > 1) {
          message = `${toy.name} já está com todas as ${stockAvail.totalStock} unidades reservadas em ${periodLabel}.`;
        } else if (!hasMultiDates && custName) {
          message = `${toy.name} já possui reserva ativa para ${custName} em ${periodLabel}.`;
        } else {
          message = `${toy.name} já possui reserva ativa em ${periodLabel}.`;
        }
      } else {
        message = `${toy.name} possui apenas ${stockAvail.availableQuantity} unidade(s) disponível(is) em ${periodLabel}.`;
      }

      conflicts.push({
        toyId,
        toyName: toy.name,
        reason: isManualBlock ? 'manual_block' : 'conflict',
        conflictingRentalId: stockAvail.conflictingRentalId,
        customerName: custName,
        periodLabel: stockAvail.periodLabel,
        conflictingDates: stockAvail.conflictingDates,
        manualBlockedDates: stockAvail.manualBlockedDates,
        manualBlockReason: stockAvail.manualBlockReason,
        availableQuantity: stockAvail.availableQuantity,
        requestedQuantity: reqQty,
        message,
      });
    }
  }

  return conflicts;
}

/**
 * Validação assíncrona via função RPC `check_toys_availability` e tabela
 * `toy_unavailable_dates` no Supabase, combinada com `items_quantities` e `stock_quantity`.
 */
export async function checkToyAvailabilitySupabase(params: {
  toyIds: string[];
  requestedQuantities?: Record<string, number>;
  startIso: string;
  endIso: string;
  eventDates?: string[];
  toys: Toy[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  customers: Customer[];
  excludeRentalId?: string | null;
}): Promise<RentalConflict[]> {
  const localConflicts = checkToyAvailabilityLocal(params);
  const supabase = getSupabaseClient();
  if (!supabase || params.toyIds.length === 0) {
    return localConflicts;
  }

  const requestedDates = params.eventDates
    ? sortUniqueDates(params.eventDates)
    : [];
  const rentalById = new Map(params.rentals.map((r) => [r.id, r]));

  try {
    const discoveredRentalIds = new Set<string>();

    const rpcExecution = (async () => {
      const blocksPromise = supabase
        .from('toy_unavailable_dates')
        .select('id, toy_id, blocked_date, blocked_quantity, reason, created_at')
        .in('toy_id', params.toyIds)
        .returns<ToyUnavailableDate[]>();

      let rpcFailed = false;

      if (requestedDates.length > 0) {
        const rpcResponses = await Promise.all(
          requestedDates.map(async (dateStr) => {
            const dayStartIso = combineDateAndTimeToIso(dateStr, '09:00');
            const dayEndIso = combineDateAndTimeToIso(dateStr, '19:00');
            const { data, error } = await supabase.rpc('check_toys_availability', {
              p_toy_ids: params.toyIds,
              p_start_date: dayStartIso,
              p_end_date: dayEndIso,
              p_exclude_rental_id: params.excludeRentalId ?? null,
            });
            return { dateStr, data, error };
          }),
        );

        if (rpcResponses.some((res) => res.error || !Array.isArray(res.data))) {
          rpcFailed = true;
        } else {
          for (const res of rpcResponses) {
            const rows = res.data as Array<{
              conflicting_rental_id: string;
              conflicting_toy_id: string;
            }>;
            for (const row of rows) {
              if (row.conflicting_rental_id) {
                discoveredRentalIds.add(row.conflicting_rental_id);
              }
            }
          }
        }
      } else {
        const { data, error } = await supabase.rpc('check_toys_availability', {
          p_toy_ids: params.toyIds,
          p_start_date: params.startIso,
          p_end_date: params.endIso,
          p_exclude_rental_id: params.excludeRentalId ?? null,
        });

        if (error || !Array.isArray(data)) {
          rpcFailed = true;
        } else {
          for (const row of data as Array<{ conflicting_rental_id: string }>) {
            if (row.conflicting_rental_id) {
              discoveredRentalIds.add(row.conflicting_rental_id);
            }
          }
        }
      }

      const { data: remoteBlocksData, error: blocksErr } = await blocksPromise;
      const mergedUnavailableDates =
        !blocksErr && Array.isArray(remoteBlocksData)
          ? remoteBlocksData
          : params.unavailableDates;

      if (rpcFailed) {
        return checkToyAvailabilityLocal({
          ...params,
          unavailableDates: mergedUnavailableDates,
        });
      }

      const missingIds = Array.from(discoveredRentalIds).filter(
        (id) => !rentalById.has(id),
      );

      let mergedRentals = params.rentals;
      if (missingIds.length > 0) {
        const { data: extraRentals, error: extraErr } = await supabase
          .from('rentals')
          .select('*')
          .in('id', missingIds)
          .returns<Rental[]>();

        if (!extraErr && Array.isArray(extraRentals) && extraRentals.length > 0) {
          mergedRentals = [...params.rentals, ...extraRentals];
        }
      }

      return checkToyAvailabilityLocal({
        ...params,
        rentals: mergedRentals,
        unavailableDates: mergedUnavailableDates,
      });
    })();

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error('Tempo limite na verificação de disponibilidade.')),
        5000,
      );
    });

    return await Promise.race([rpcExecution, timeoutPromise]);
  } catch (err) {
    console.warn(
      '[LocaBrink] Falha ou lentidão ao consultar disponibilidade em rentals; mantendo estoque padrão:',
      err instanceof Error ? err.message : err,
    );
    return localConflicts;
  }
}
