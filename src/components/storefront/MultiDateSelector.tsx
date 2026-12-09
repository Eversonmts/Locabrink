import { Calendar, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import {
  getProgressiveDiscountBadge,
  getTodayLocalDateStr,
} from '../../lib/rentalScheduling';

interface MultiDateSelectorProps {
  compact?: boolean;
  idPrefix?: string;
}

export function MultiDateSelector({
  compact = false,
  idPrefix = 'event-date',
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

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="space-y-2">
        {eventDates.map((dateStr, idx) => {
          const isPrimary = idx === 0;
          const badgeLabel = getProgressiveDiscountBadge(idx);
          const hasDiscount = idx > 0;
          const inputId = `${idPrefix}-${idx}`;

          return (
            <div
              key={`${idx}-${dateStr}`}
              className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2"
            >
              <div className="min-w-0 flex-1">
                {isPrimary ? (
                  <label
                    htmlFor={inputId}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                  >
                    <Calendar
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--brand-primary, #2563eb)' }}
                    />
                    <span>Data do Evento</span>
                  </label>
                ) : (
                  <label
                    htmlFor={inputId}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"
                  >
                    <Calendar className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{idx + 1}ª Data (Sequencial)</span>
                  </label>
                )}

                <div className="mt-1 flex items-center gap-2">
                  <input
                    id={inputId}
                    type="date"
                    min={isPrimary ? today : dateStr}
                    max={isPrimary ? undefined : dateStr}
                    value={dateStr}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      if (isPrimary) {
                        setPrimaryEventDate(val);
                      } else {
                        updateEventDateAt(idx, val);
                      }
                    }}
                    className={`${
                      compact ? 'h-9 text-xs' : 'h-10 text-sm'
                    } min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 font-mono text-slate-900 focus:border-[var(--brand-primary,#2563eb)] focus:outline-none ${
                      isPrimary ? 'bg-white' : 'bg-slate-50/70'
                    }`}
                  />

                  <span
                    className={`inline-flex shrink-0 items-center rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
                      hasDiscount
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {badgeLabel}
                  </span>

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
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:border-[#ef4444]/40 hover:bg-[#ef4444]/5 hover:text-[#ef4444]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {dateFeedbackError && (
        <p
          role="alert"
          className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-3 py-2 text-xs font-medium text-[#ef4444]"
        >
          {dateFeedbackError}
        </p>
      )}

      <button
        type="button"
        onClick={() => addExtraEventDate()}
        className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-emerald-400 bg-emerald-50/70 font-semibold text-emerald-800 transition-colors hover:border-emerald-500 hover:bg-emerald-100/80 ${
          compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-sm'
        }`}
      >
        <Plus className="h-4 w-4 shrink-0 text-emerald-600" />
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-500" />
        <span>+ Adicionar outra data (Ganhe até 50% OFF)</span>
      </button>

      <p className="text-[11px] leading-snug text-slate-500">
        As datas adicionais precisam ser <strong>sequenciais</strong> (dias consecutivos a partir da Data do Evento).
      </p>
    </div>
  );
}
