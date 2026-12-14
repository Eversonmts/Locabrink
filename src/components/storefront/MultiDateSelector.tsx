import { useMemo } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { formatShortDate } from '../../lib/formatters';
import {
  combineDateAndTimeToIso,
  getProgressiveDiscountBadge,
  getTodayLocalDateStr,
  getToyStockAvailability,
} from '../../lib/rentalScheduling';
import type { Rental, Toy, ToyUnavailableDate } from '../../types/database';

interface MultiDateSelectorProps {
  compact?: boolean;
  inlineFilter?: boolean;
  idPrefix?: string;
  constrainedToys?: Toy[];
  toyQuantities?: Record<string, number>;
  rentals?: Rental[];
  unavailableDates?: ToyUnavailableDate[];
}

export function MultiDateSelector({
  compact = false,
  inlineFilter = false,
  idPrefix = 'event-date',
  constrainedToys = [],
  toyQuantities,
  rentals = [],
  unavailableDates = [],
}: MultiDateSelectorProps) {
  const {
    eventDates,
    dateFeedbackError,
    setPrimaryEventDate,
    addExtraEventDate,
    updateEventDateAt,
    removeEventDateAt,
  } = useCart();

  const today = getTodayLocalDateStr();

  const dateIssuesByDateStr = useMemo(() => {
    const map = new Map<string, string[]>();
    if (constrainedToys.length === 0) return map;

    eventDates.forEach((dateStr) => {
      const startIso = combineDateAndTimeToIso(dateStr, '09:00');
      const endIso = combineDateAndTimeToIso(dateStr, '19:00');
      const issues: string[] = [];

      constrainedToys.forEach((toy) => {
        const reqQty = Math.max(1, Math.round(toyQuantities?.[toy.id] ?? 1));
        const stockInfo = getToyStockAvailability({
          toy,
          eventDates: [dateStr],
          startIso,
          endIso,
          rentals,
          unavailableDates,
        });

        if (!stockInfo.available || stockInfo.availableQuantity < reqQty) {
          if (stockInfo.reason === 'manual_block') {
            issues.push(
              stockInfo.manualBlockReason
                ? `${toy.name} (${stockInfo.manualBlockReason})`
                : `${toy.name} (Bloqueado nesta data)`,
            );
          } else if (stockInfo.reason === 'maintenance') {
            issues.push(`${toy.name} (Em manutenção)`);
          } else {
            issues.push(`${toy.name} (Sem estoque na data)`);
          }
        }
      });

      if (issues.length > 0) {
        map.set(dateStr, issues);
      }
    });

    return map;
  }, [constrainedToys, toyQuantities, eventDates, rentals, unavailableDates]);

  const upcomingManualBlockedDates = useMemo(() => {
    if (constrainedToys.length === 0 || unavailableDates.length === 0) {
      return [];
    }
    const toyMap = new Map(constrainedToys.map((t) => [t.id, t]));
    const blockedYmds = new Set<string>();

    unavailableDates.forEach((row) => {
      const toy = toyMap.get(row.toy_id);
      if (!toy) return;
      const ymd = String(row.blocked_date ?? '').trim().slice(0, 10);
      if (!ymd || ymd < today) return;

      const reqQty = Math.max(1, Math.round(toyQuantities?.[toy.id] ?? 1));
      const stockInfo = getToyStockAvailability({
        toy,
        eventDates: [ymd],
        startIso: combineDateAndTimeToIso(ymd, '09:00'),
        endIso: combineDateAndTimeToIso(ymd, '19:00'),
        rentals,
        unavailableDates,
      });

      if (!stockInfo.available || stockInfo.availableQuantity < reqQty) {
        blockedYmds.add(ymd);
      }
    });

    return Array.from(blockedYmds).sort();
  }, [constrainedToys, unavailableDates, today, toyQuantities, rentals]);

  const handleOpenPicker = (inputEl: HTMLInputElement) => {
    if (typeof inputEl.showPicker === 'function') {
      try {
        inputEl.showPicker();
        return;
      } catch {
        // Fallback para foco caso o navegador bloqueie ou já esteja abrindo
      }
    }
    inputEl.focus();
  };

  if (inlineFilter) {
    return (
      <div className="space-y-1.5">
        <div className="space-y-1.5">
          {eventDates.map((dateStr, idx) => {
            const isPrimary = idx === 0;
            const badgeLabel = getProgressiveDiscountBadge(idx);
            const hasDiscount = idx > 0;
            const inputId = `${idPrefix}-${idx}`;
            const dateIssues = dateIssuesByDateStr.get(dateStr);
            const hasDateIssue = Boolean(dateIssues && dateIssues.length > 0);

            return (
              <div key={`${idx}-${dateStr}`}>
                {isPrimary && (
                  <label
                    htmlFor={inputId}
                    className="mb-1 inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                  >
                    <Calendar
                      className="h-3.5 w-3.5 shrink-0"
                      style={{
                        color: hasDateIssue
                          ? '#ef4444'
                          : 'var(--brand-primary, #2563eb)',
                      }}
                    />
                    <span>Data do Evento</span>
                  </label>
                )}

                <div className="flex items-center gap-1.5">
                  <div
                    className={`group relative flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 transition-colors ${
                      hasDateIssue
                        ? 'border-[#ef4444] bg-[#ef4444]/5 hover:border-[#ef4444]'
                        : `border-slate-200 hover:border-[var(--brand-primary,#2563eb)] focus-within:border-[var(--brand-primary,#2563eb)] focus-within:ring-2 focus-within:ring-[var(--brand-primary,#2563eb)]/15 ${
                            isPrimary ? 'bg-white' : 'bg-slate-50'
                          }`
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {!isPrimary && (
                        <span className="shrink-0 text-[10px] font-semibold text-emerald-700">
                          {idx + 1}º dia
                        </span>
                      )}
                      <span
                        className={`truncate font-mono text-sm font-semibold tabular-nums ${
                          hasDateIssue ? 'text-[#ef4444]' : 'text-slate-900'
                        }`}
                      >
                        {formatShortDate(dateStr)}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {hasDateIssue ? (
                        <span className="text-[11px] font-semibold text-[#ef4444] whitespace-nowrap">
                          Indisponível
                        </span>
                      ) : (
                        <span
                          className={`text-[11px] font-medium whitespace-nowrap ${
                            hasDiscount ? 'text-emerald-700 font-semibold' : 'text-slate-400'
                          }`}
                        >
                          {badgeLabel}
                        </span>
                      )}
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" />
                    </div>

                    <input
                      id={inputId}
                      type="date"
                      min={isPrimary ? today : dateStr}
                      max={isPrimary ? undefined : dateStr}
                      value={dateStr}
                      onClick={(e) => handleOpenPicker(e.currentTarget)}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (isPrimary) {
                          setPrimaryEventDate(val);
                        } else {
                          updateEventDateAt(idx, val);
                        }
                      }}
                      aria-label={
                        isPrimary ? 'Data do Evento' : `${idx + 1}ª Data (Sequencial)`
                      }
                      className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:hidden"
                    />
                  </div>

                  {!isPrimary && (
                    <button
                      type="button"
                      onClick={() => removeEventDateAt(idx)}
                      aria-label={`Remover ${idx + 1}ª data`}
                      className="flex h-10 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 transition-colors hover:border-[#ef4444]/40 hover:bg-[#ef4444]/5 hover:text-[#ef4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {hasDateIssue && dateIssues && (
                  <p
                    role="alert"
                    className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[#ef4444]"
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span className="truncate">{dateIssues.join(', ')}</span>
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {dateFeedbackError && (
          <p role="alert" className="text-[11px] font-medium text-[#ef4444]">
            {dateFeedbackError}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => addExtraEventDate()}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:text-emerald-800 hover:underline"
          >
            <Plus className="h-3 w-3 shrink-0" />
            <span>Adicionar diária extra (até 50% OFF)</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="space-y-2">
        {eventDates.map((dateStr, idx) => {
          const isPrimary = idx === 0;
          const badgeLabel = getProgressiveDiscountBadge(idx);
          const hasDiscount = idx > 0;
          const inputId = `${idPrefix}-${idx}`;
          const dateIssues = dateIssuesByDateStr.get(dateStr);
          const hasDateIssue = Boolean(dateIssues && dateIssues.length > 0);

          return (
            <div
              key={`${idx}-${dateStr}`}
              className="flex flex-col gap-1.5"
            >
              <div className="min-w-0 flex-1">
                {isPrimary ? (
                  <label
                    htmlFor={inputId}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                  >
                    <Calendar
                      className="h-3.5 w-3.5 shrink-0"
                      style={{
                        color: hasDateIssue
                          ? '#ef4444'
                          : 'var(--brand-primary, #2563eb)',
                      }}
                    />
                    <span>Data do Evento</span>
                  </label>
                ) : (
                  <label
                    htmlFor={inputId}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                  >
                    <Calendar
                      className={`h-3.5 w-3.5 shrink-0 ${
                        hasDateIssue ? 'text-[#ef4444]' : 'text-emerald-600'
                      }`}
                    />
                    <span>{idx + 1}ª Data (Sequencial)</span>
                  </label>
                )}

                <div className="mt-1 flex items-center gap-2">
                  <div
                    className={`group relative flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-2xl border px-3.5 transition-colors ${
                      compact ? 'h-10' : 'h-11'
                    } ${
                      hasDateIssue
                        ? 'border-[#ef4444] bg-[#ef4444]/5 hover:border-[#ef4444] focus-within:border-[#ef4444] focus-within:ring-2 focus-within:ring-[#ef4444]/15'
                        : `border-slate-200 hover:border-[var(--brand-primary,#2563eb)] focus-within:border-[var(--brand-primary,#2563eb)] focus-within:ring-2 focus-within:ring-[var(--brand-primary,#2563eb)]/15 ${
                            isPrimary ? 'bg-white' : 'bg-slate-50/70'
                          }`
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <Calendar
                        className="h-4 w-4 shrink-0 transition-colors"
                        style={{
                          color: hasDateIssue
                            ? '#ef4444'
                            : isPrimary
                              ? 'var(--brand-primary, #2563eb)'
                              : '#059669',
                        }}
                      />
                      <span
                        className={`truncate font-mono font-semibold tabular-nums ${
                          compact ? 'text-xs' : 'text-sm'
                        } ${hasDateIssue ? 'text-[#ef4444]' : 'text-slate-900'}`}
                      >
                        {formatShortDate(dateStr)}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {hasDateIssue ? (
                        <span className="inline-flex shrink-0 items-center rounded-xl border border-[#ef4444]/30 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#ef4444] whitespace-nowrap">
                          Indisponível
                        </span>
                      ) : (
                        <span
                          className={`inline-flex shrink-0 items-center rounded-xl border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                            hasDiscount
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-200 bg-slate-50 text-slate-600'
                          }`}
                        >
                          {badgeLabel}
                        </span>
                      )}
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" />
                    </div>

                    <input
                      id={inputId}
                      type="date"
                      min={isPrimary ? today : dateStr}
                      max={isPrimary ? undefined : dateStr}
                      value={dateStr}
                      onClick={(e) => handleOpenPicker(e.currentTarget)}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (isPrimary) {
                          setPrimaryEventDate(val);
                        } else {
                          updateEventDateAt(idx, val);
                        }
                      }}
                      aria-label={
                        isPrimary ? 'Data do Evento' : `${idx + 1}ª Data (Sequencial)`
                      }
                      className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:hidden"
                    />
                  </div>

                  {!isPrimary && (
                    <button
                      type="button"
                      onClick={() => removeEventDateAt(idx)}
                      aria-label={`Remover ${idx + 1}ª data`}
                      title={
                        idx < eventDates.length - 1
                          ? 'Remover esta data e as seguintes para manter a sequência'
                          : 'Remover data adicional'
                      }
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-500 transition-colors hover:border-[#ef4444]/40 hover:bg-[#ef4444]/5 hover:text-[#ef4444]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {hasDateIssue && dateIssues && (
                  <p
                    role="alert"
                    className="mt-1.5 flex items-start gap-1.5 rounded-xl border border-[#ef4444]/25 bg-[#ef4444]/5 px-2.5 py-1.5 text-[11px] font-medium text-[#ef4444]"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      <strong>Indisponível na data selecionada:</strong>{' '}
                      {dateIssues.join(', ')}. Escolha outra data disponível.
                    </span>
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {dateFeedbackError && (
        <p
          role="alert"
          className="rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-3 py-2 text-xs font-medium text-[#ef4444]"
        >
          {dateFeedbackError}
        </p>
      )}

      <button
        type="button"
        onClick={() => addExtraEventDate()}
        className={`inline-flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-emerald-400 bg-emerald-50/70 font-semibold text-emerald-800 transition-colors hover:border-emerald-500 hover:bg-emerald-100/80 ${
          compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm'
        }`}
      >
        <Plus className="h-4 w-4 shrink-0 text-emerald-600" />
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        <span>+ Adicionar outra data (Ganhe até 50% OFF)</span>
      </button>

      {upcomingManualBlockedDates.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-snug text-amber-900">
          <strong>Datas com bloqueio na agenda:</strong>{' '}
          <span className="font-mono">
            {upcomingManualBlockedDates
              .slice(0, 5)
              .map((d) => formatShortDate(d))
              .join(', ')}
            {upcomingManualBlockedDates.length > 5
              ? ` (+${upcomingManualBlockedDates.length - 5})`
              : ''}
          </span>
          . Todas as demais datas seguem livres para reserva.
        </p>
      )}

      <p className="text-[11px] leading-snug text-slate-500">
        As datas adicionais precisam ser <strong>sequenciais</strong> (dias consecutivos a partir da Data do Evento).
      </p>
    </div>
  );
}
