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
  subtotal: number;
}

export interface RentalPricingSummary {
  totalDays: number;
  weekdayCount: number;
  weekendCount: number;
  perToy: ToyPricingBreakdown[];
  totalPrice: number;
}

export interface RentalConflict {
  toyId: string;
  toyName: string;
  reason: 'conflict' | 'maintenance' | 'inactive';
  conflictingRentalId?: string;
  customerName?: string;
  periodLabel?: string;
  message: string;
}

function parseLocalDateParts(dateStr: string): {
  year: number;
  month: number;
  day: number;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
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

export function calculateRentalPricing(
  selectedToys: Toy[],
  startDateStr: string,
  endDateStr: string,
): RentalPricingSummary {
  const { weekdayCount, weekendCount, totalDays } = countWeekdaysAndWeekends(
    startDateStr,
    endDateStr,
  );

  const perToy: ToyPricingBreakdown[] = selectedToys.map((toy) => {
    const subtotal =
      weekdayCount * toy.price_weekday + weekendCount * toy.price_weekend;
    return {
      toyId: toy.id,
      toyName: toy.name,
      weekdayCount,
      weekendCount,
      weekdayRate: toy.price_weekday,
      weekendRate: toy.price_weekend,
      subtotal,
    };
  });

  const totalPrice = perToy.reduce((acc, item) => acc + item.subtotal, 0);

  return {
    totalDays,
    weekdayCount,
    weekendCount,
    perToy,
    totalPrice,
  };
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
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function extractLocalTimeInput(iso: string): string {
  const d = new Date(iso);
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
 * Validação síncrona de conflitos de agenda sobre o array `rentals`
 * e bloqueio operacional de brinquedos em manutenção ou inativos.
 */
export function checkToyAvailabilityLocal(params: {
  toyIds: string[];
  startIso: string;
  endIso: string;
  toys: Toy[];
  rentals: Rental[];
  customers: Customer[];
  excludeRentalId?: string | null;
}): RentalConflict[] {
  const {
    toyIds,
    startIso,
    endIso,
    toys,
    rentals,
    customers,
    excludeRentalId,
  } = params;

  const reqStart = new Date(startIso).getTime();
  const reqEnd = new Date(endIso).getTime();
  if (Number.isNaN(reqStart) || Number.isNaN(reqEnd) || reqEnd <= reqStart) {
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

    const overlappingRental = rentals.find((r) => {
      if (excludeRentalId && r.id === excludeRentalId) return false;
      if (!activeStatuses.has(r.status)) return false;
      if (!r.toy_ids.includes(toyId)) return false;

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
 * quando conectado ao banco, com fallback imediato para validação local.
 */
export async function checkToyAvailabilitySupabase(params: {
  toyIds: string[];
  startIso: string;
  endIso: string;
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

  try {
    const { data, error } = await supabase.rpc('check_toys_availability', {
      p_toy_ids: params.toyIds,
      p_start_date: params.startIso,
      p_end_date: params.endIso,
      p_exclude_rental_id: params.excludeRentalId ?? null,
    });

    if (error || !Array.isArray(data)) {
      return localConflicts;
    }

    const toyMap = new Map(params.toys.map((t) => [t.id, t]));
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
