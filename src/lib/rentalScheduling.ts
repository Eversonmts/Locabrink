import { formatShortDate, formatTimeRange } from './formatters';
import { getSupabaseClient } from './supabase';
import type { Customer, Rental, Toy } from '../types/database';

export interface ToyPricingBreakdown {
  toyId: string;
  toyName: string;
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
  reason: 'conflict' | 'maintenance' | 'inactive';
  conflictingRentalId?: string;
  customerName?: string;
  periodLabel?: string;
  conflictingDates?: string[];
  message: string;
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

/**
 * Calcula valores com Desconto Progressivo Multidias sobre datas selecionadas
 * ordenadas cronologicamente:
 * - 1ª Data: 100% da diária (0% OFF - Valor normal)
 * - 2ª Data: 75% da diária (25% OFF aplicado!)
 * - 3ª Data em diante: 50% da diária (50% OFF aplicado!)
 */
export function calculateMultiDateRentalPricing(
  selectedToys: Toy[],
  eventDates: string[],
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
    let rawTotal = 0;
    let discountedTotal = 0;

    for (const detail of perDate) {
      const dailyBase = detail.isWeekend
        ? Number(toy.price_weekend) || 0
        : Number(toy.price_weekday) || 0;
      rawTotal += dailyBase;
      discountedTotal += dailyBase * detail.multiplier;
    }

    const subtotalWithoutDiscount = Number(rawTotal.toFixed(2));
    const subtotal = Number(discountedTotal.toFixed(2));
    const discountAmount = Number(
      Math.max(0, subtotalWithoutDiscount - subtotal).toFixed(2),
    );

    return {
      toyId: toy.id,
      toyName: toy.name,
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
): RentalPricingSummary {
  const startParts = parseLocalDateParts(startDateStr);
  const endParts = parseLocalDateParts(endDateStr);
  if (!startParts || !endParts) {
    return calculateMultiDateRentalPricing(selectedToys, []);
  }

  const cursor = new Date(startParts.year, startParts.month - 1, startParts.day);
  const end = new Date(endParts.year, endParts.month - 1, endParts.day);
  if (end < cursor) {
    return calculateMultiDateRentalPricing(selectedToys, []);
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
    const subtotal = Number(
      (
        weekdayCount * toy.price_weekday +
        weekendCount * toy.price_weekend
      ).toFixed(2),
    );
    return {
      toyId: toy.id,
      toyName: toy.name,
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
    return calculateMultiDateRentalPricing(selectedToys, rental.event_dates);
  }
  return calculateRentalPricing(
    selectedToys,
    extractLocalDateInput(rental.start_date),
    extractLocalDateInput(rental.end_date),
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
  const d = new Date(iso);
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

export function doesRentalOccupyYmd(rental: Rental, ymd: string): boolean {
  if (Array.isArray(rental.event_dates) && rental.event_dates.length > 0) {
    const cleaned = sortUniqueDates(rental.event_dates);
    if (cleaned.length > 0) {
      return cleaned.includes(ymd);
    }
  }
  const parts = parseLocalDateParts(ymd);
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
  const rStart = new Date(rental.start_date).getTime();
  const rEnd = new Date(rental.end_date).getTime();
  return rStart <= dayEnd && rEnd >= dayStart;
}

/**
 * Validação síncrona de conflitos de agenda sobre o array `rentals`
 * e bloqueio operacional de brinquedos em manutenção ou inativos.
 * Suporta `eventDates` (array de datas avulsas) ou intervalo [startIso, endIso].
 */
export function checkToyAvailabilityLocal(params: {
  toyIds: string[];
  startIso: string;
  endIso: string;
  eventDates?: string[];
  toys: Toy[];
  rentals: Rental[];
  customers: Customer[];
  excludeRentalId?: string | null;
}): RentalConflict[] {
  const {
    toyIds,
    startIso,
    endIso,
    eventDates,
    toys,
    rentals,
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
  const activeStatuses = new Set([
    'pending',
    'pendente_analise',
    'confirmed',
    'in_progress',
  ]);
  const conflicts: RentalConflict[] = [];

  for (const toyId of toyIds) {
    const toy = toyMap.get(toyId);
    if (!toy) continue;

    if (toy.status === 'maintenance') {
      conflicts.push({
        toyId,
        toyName: toy.name,
        reason: 'maintenance',
        message: `${toy.name} está em manutenção preventiva e indisponível para locação.`,
      });
      continue;
    }

    if (toy.status === 'inactive') {
      conflicts.push({
        toyId,
        toyName: toy.name,
        reason: 'inactive',
        message: `${toy.name} está marcado como inativo no inventário.`,
      });
      continue;
    }

    if (hasMultiDates) {
      const matchingRentals = rentals.filter((r) => {
        if (excludeRentalId && r.id === excludeRentalId) return false;
        if (!activeStatuses.has(r.status)) return false;
        if (!r.toy_ids.includes(toyId)) return false;
        return requestedDates.some((d) => doesRentalOccupyYmd(r, d));
      });

      if (matchingRentals.length > 0) {
        const firstConflictRental = matchingRentals[0];
        const conflictingDates = requestedDates.filter((d) =>
          matchingRentals.some((r) => doesRentalOccupyYmd(r, d)),
        );
        const custName =
          customerMap.get(firstConflictRental.customer_id)?.full_name ??
          'outro cliente';
        const formattedDates = conflictingDates.map((d) => formatShortDate(d));
        const periodLabel = formattedDates.join(', ');

        conflicts.push({
          toyId,
          toyName: toy.name,
          reason: 'conflict',
          conflictingRentalId: firstConflictRental.id,
          customerName: custName,
          periodLabel,
          conflictingDates,
          message: `${toy.name} já possui reserva ativa em ${periodLabel}.`,
        });
      }
      continue;
    }

    const overlappingRental = rentals.find((r) => {
      if (excludeRentalId && r.id === excludeRentalId) return false;
      if (!activeStatuses.has(r.status)) return false;
      if (!r.toy_ids.includes(toyId)) return false;

      if (Array.isArray(r.event_dates) && r.event_dates.length > 0) {
        const rentalDates = sortUniqueDates(r.event_dates);
        const reqDatesInRange = calculateRentalPricing(
          [],
          extractLocalDateInput(startIso),
          extractLocalDateInput(endIso),
        ).perDate.map((p) => p.dateStr);
        return rentalDates.some((d) => reqDatesInRange.includes(d));
      }

      const existStart = new Date(r.start_date).getTime();
      const existEnd = new Date(r.end_date).getTime();
      return existStart < reqEnd && existEnd > reqStart;
    });

    if (overlappingRental) {
      const custName =
        customerMap.get(overlappingRental.customer_id)?.full_name ?? 'outro cliente';
      const periodLabel = `${formatShortDate(overlappingRental.start_date)} (${formatTimeRange(
        overlappingRental.start_date,
        overlappingRental.end_date,
      )})`;

      conflicts.push({
        toyId,
        toyName: toy.name,
        reason: 'conflict',
        conflictingRentalId: overlappingRental.id,
        customerName: custName,
        periodLabel,
        message: `${toy.name} já possui reserva ativa para ${custName} em ${periodLabel}.`,
      });
    }
  }

  return conflicts;
}

/**
 * Validação assíncrona via função RPC `check_toys_availability` no Supabase
 * quando conectado ao banco, com suporte a múltiplas datas avulsas (`eventDates`)
 * e verificação precisa contra `event_dates` para não bloquear dias livres entre datas não consecutivas.
 */
export async function checkToyAvailabilitySupabase(params: {
  toyIds: string[];
  startIso: string;
  endIso: string;
  eventDates?: string[];
  toys: Toy[];
  rentals: Rental[];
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
  const toyMap = new Map(params.toys.map((t) => [t.id, t]));

  try {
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
        return localConflicts;
      }

      const conflictDatesByToy = new Map<
        string,
        { dates: Set<string>; rentalId: string }
      >();

      for (const res of rpcResponses) {
        const rows = res.data as Array<{
          conflicting_rental_id: string;
          conflicting_toy_id: string;
          start_date: string;
          end_date: string;
        }>;
        for (const row of rows) {
          const knownRental = rentalById.get(row.conflicting_rental_id);
          if (
            knownRental &&
            Array.isArray(knownRental.event_dates) &&
            knownRental.event_dates.length > 0 &&
            !doesRentalOccupyYmd(knownRental, res.dateStr)
          ) {
            continue;
          }
          const existing = conflictDatesByToy.get(row.conflicting_toy_id);
          if (existing) {
            existing.dates.add(res.dateStr);
          } else {
            conflictDatesByToy.set(row.conflicting_toy_id, {
              dates: new Set([res.dateStr]),
              rentalId: row.conflicting_rental_id,
            });
          }
        }
      }

      const remoteConflicts: RentalConflict[] = [];
      conflictDatesByToy.forEach((info, toyId) => {
        const toyName = toyMap.get(toyId)?.name ?? 'Brinquedo';
        const sortedConflictDates = Array.from(info.dates).sort();
        const periodLabel = sortedConflictDates
          .map((d) => formatShortDate(d))
          .join(', ');
        remoteConflicts.push({
          toyId,
          toyName,
          reason: 'conflict',
          conflictingRentalId: info.rentalId,
          conflictingDates: sortedConflictDates,
          periodLabel,
          message: `${toyName} já possui reserva ativa em ${periodLabel}.`,
        });
      });

      const seenToyIds = new Set(remoteConflicts.map((c) => c.toyId));
      const operationalBlocks = localConflicts.filter(
        (c) => c.reason !== 'conflict' && !seenToyIds.has(c.toyId),
      );
      return [...operationalBlocks, ...remoteConflicts];
    }

    const { data, error } = await supabase.rpc('check_toys_availability', {
      p_toy_ids: params.toyIds,
      p_start_date: params.startIso,
      p_end_date: params.endIso,
      p_exclude_rental_id: params.excludeRentalId ?? null,
    });

    if (error || !Array.isArray(data)) {
      return localConflicts;
    }

    const remoteConflicts: RentalConflict[] = data.map(
      (row: {
        conflicting_rental_id: string;
        conflicting_toy_id: string;
        start_date: string;
        end_date: string;
      }) => {
        const toyName = toyMap.get(row.conflicting_toy_id)?.name ?? 'Brinquedo';
        const periodLabel = `${formatShortDate(row.start_date)} (${formatTimeRange(
          row.start_date,
          row.end_date,
        )})`;
        return {
          toyId: row.conflicting_toy_id,
          toyName,
          reason: 'conflict',
          conflictingRentalId: row.conflicting_rental_id,
          periodLabel,
          message: `${toyName} já possui reserva no Supabase em ${periodLabel}.`,
        };
      },
    );

    const seenToyIds = new Set(remoteConflicts.map((c) => c.toyId));
    const operationalBlocks = localConflicts.filter(
      (c) => c.reason !== 'conflict' && !seenToyIds.has(c.toyId),
    );
    return [...operationalBlocks, ...remoteConflicts];
  } catch {
    return localConflicts;
  }
}
