import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { DesiredToyUnavailableBlock } from '../../hooks/useToyUnavailableDates';
import { formatShortDate } from '../../lib/formatters';
import {
  doesRentalOccupyYmd,
  getRentalQuantityForToy,
  getTodayLocalDateStr,
  isActiveRentalStatus,
  rentalMatchesToyId,
} from '../../lib/rentalScheduling';
import type { Rental, Toy, ToyUnavailableDate } from '../../types/database';

interface ToyAvailabilityModalProps {
  isOpen: boolean;
  toy: Toy | null;
  rentals: Rental[];
  unavailableDates: ToyUnavailableDate[];
  isSaving?: boolean;
  onClose: () => void;
  onSave: (
    toyId: string,
    desiredBlocks: DesiredToyUnavailableBlock[],
  ) => Promise<unknown>;
}

interface DraftBlockEntry {
  blocked_quantity: number;
  reason: string;
}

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

const REASON_SUGGESTIONS = [
  'Uso próprio',
  'Manutenção',
  'Locado por parceiro',
  'Locação externa',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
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

export interface ToyAvailabilityCalendarPanelProps {
  toy: Toy;
  rentals: Rental[];
  unavailableDates: ToyUnavailableDate[];
  isSaving?: boolean;
  onSave: (
    toyId: string,
    desiredBlocks: DesiredToyUnavailableBlock[],
  ) => Promise<unknown>;
  onAfterSave?: () => void;
  onCancel?: () => void;
  submitLabel?: string;
  defaultReasonValue?: string;
  showBodyPadding?: boolean;
  isPartnerPortal?: boolean;
}

export function ToyAvailabilityCalendarPanel({
  toy,
  rentals,
  unavailableDates,
  isSaving = false,
  onSave,
  onAfterSave,
  onCancel,
  submitLabel = 'Salvar Disponibilidade',
  defaultReasonValue = 'Locado por parceiro',
  showBodyPadding = true,
  isPartnerPortal = false,
}: ToyAvailabilityCalendarPanelProps) {
  const todayYmd = getTodayLocalDateStr();
  const [viewYear, setViewYear] = useState<number>(() =>
    new Date().getFullYear(),
  );
  const [viewMonth, setViewMonth] = useState<number>(() =>
    new Date().getMonth(),
  );

  const [draftBlocks, setDraftBlocks] = useState<Record<string, DraftBlockEntry>>(
    {},
  );
  const [defaultQtyToBlock, setDefaultQtyToBlock] = useState<number>(1);
  const [defaultReason, setDefaultReason] = useState<string>(defaultReasonValue);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const parsedStock = Number(toy.stock_quantity);
  const totalStock =
    Number.isFinite(parsedStock) && parsedStock >= 1
      ? Math.round(parsedStock)
      : 1;

  useEffect(() => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setDefaultQtyToBlock(1);
    setDefaultReason(defaultReasonValue);
    setSaveError(null);
    setSaveSuccess(null);
  }, [toy.id, defaultReasonValue]);

  useEffect(() => {
    const cleanToyId = String(toy.id ?? '').trim();
    const parsedToyStock = Number(toy.stock_quantity);
    const safeMaxStock =
      Number.isFinite(parsedToyStock) && parsedToyStock >= 1
        ? Math.round(parsedToyStock)
        : 1;
    const initialDraft: Record<string, DraftBlockEntry> = {};
    for (const row of unavailableDates) {
      if (String(row.toy_id ?? '').trim() !== cleanToyId) continue;
      const ymd = String(row.blocked_date ?? '').trim().slice(0, 10);
      if (!ymd) continue;
      initialDraft[ymd] = {
        blocked_quantity: Math.min(
          Math.max(1, Math.round(Number(row.blocked_quantity ?? 1) || 1)),
          safeMaxStock,
        ),
        reason: row.reason?.trim() || 'Locação Externa / Indisponível',
      };
    }

    setDraftBlocks(initialDraft);
  }, [toy.id, toy.stock_quantity, unavailableDates]);

  const monthCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const reservedByYmd = useMemo(() => {
    const map = new Map<string, number>();
    const cleanToyId = String(toy.id ?? '').trim();

    const relevantRentals = rentals.filter(
      (r) => isActiveRentalStatus(r.status) && rentalMatchesToyId(r, cleanToyId),
    );

    if (relevantRentals.length === 0) return map;

    for (const cell of monthCells) {
      let reservedQty = 0;
      for (const r of relevantRentals) {
        if (doesRentalOccupyYmd(r, cell.ymd)) {
          reservedQty += getRentalQuantityForToy(r, cleanToyId);
        }
      }
      if (reservedQty > 0) {
        map.set(cell.ymd, reservedQty);
      }
    }
    return map;
  }, [toy.id, rentals, monthCells]);

  const sortedDraftDates = useMemo(
    () => Object.keys(draftBlocks).sort(),
    [draftBlocks],
  );

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleToggleDay = (ymd: string) => {
    setSaveError(null);
    setSaveSuccess(null);
    const reservedQty = reservedByYmd.get(ymd) ?? 0;
    const isAlreadyBlocked = Boolean(draftBlocks[ymd]);

    if (isAlreadyBlocked) {
      setDraftBlocks((prev) => {
        const next = { ...prev };
        delete next[ymd];
        return next;
      });
      return;
    }

    if (reservedQty >= totalStock) {
      setSaveError(
        `O dia ${formatShortDate(ymd)} já está totalmente reservado por contrato no site.`,
      );
      return;
    }

    const maxAllowedToBlock = Math.max(1, totalStock - reservedQty);
    const qtyToUse = Math.min(
      Math.max(1, defaultQtyToBlock),
      maxAllowedToBlock,
    );
    const reasonText =
      defaultReason.trim() || 'Locação Externa / Indisponível';

    setDraftBlocks((prev) => ({
      ...prev,
      [ymd]: {
        blocked_quantity: qtyToUse,
        reason: reasonText,
      },
    }));
  };

  const handleUpdateBlockedDayQty = (ymd: string, nextQty: number) => {
    const reservedQty = reservedByYmd.get(ymd) ?? 0;
    const maxAllowed = Math.max(1, totalStock - reservedQty);
    const clamped = Math.max(1, Math.min(maxAllowed, Math.round(nextQty)));
    setDraftBlocks((prev) => {
      const existing = prev[ymd];
      if (!existing) return prev;
      return {
        ...prev,
        [ymd]: {
          ...existing,
          blocked_quantity: clamped,
        },
      };
    });
  };

  const handleUpdateBlockedDayReason = (ymd: string, reason: string) => {
    setDraftBlocks((prev) => {
      const existing = prev[ymd];
      if (!existing) return prev;
      return {
        ...prev,
        [ymd]: {
          ...existing,
          reason,
        },
      };
    });
  };

  const handleRemoveBlockedDay = (ymd: string) => {
    setDraftBlocks((prev) => {
      const next = { ...prev };
      delete next[ymd];
      return next;
    });
  };

  const handleSave = async () => {
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const desiredList: DesiredToyUnavailableBlock[] = Object.entries(
        draftBlocks,
      ).map(([ymd, entry]) => ({
        blocked_date: ymd,
        blocked_quantity: entry.blocked_quantity,
        reason: entry.reason.trim() || 'Locação Externa / Indisponível',
      }));

      await onSave(toy.id, desiredList);
      setSaveSuccess('Disponibilidade salva com sucesso!');
      onAfterSave?.();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar os bloqueios no banco.',
      );
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className={`flex-1 space-y-4 overflow-y-auto ${showBodyPadding ? 'p-6' : ''}`}>
          {/* Controles rápidos de Motivo e Quantidade */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-12">
            <div className={totalStock > 1 ? 'sm:col-span-7' : 'sm:col-span-12'}>
              <label
                htmlFor="block-reason-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Motivo do Bloqueio (opcional)
              </label>
              <input
                id="block-reason-input"
                type="text"
                maxLength={150}
                value={defaultReason}
                onChange={(e) => setDefaultReason(e.target.value)}
                placeholder="Ex: Locado por parceiro, Manutenção..."
                className="mt-1.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none sm:text-sm"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {REASON_SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setDefaultReason(suggestion)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      defaultReason === suggestion
                        ? 'border-[#2563eb] bg-[#2563eb]/10 text-[#2563eb]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>

            {totalStock > 1 && (
              <div className="sm:col-span-5">
                <span className="block text-xs font-semibold text-slate-700">
                  Quantidade a bloquear neste dia
                </span>
                <div className="mt-1.5 flex h-9 items-center justify-between rounded-lg border border-slate-200 bg-white px-2">
                  <button
                    type="button"
                    disabled={defaultQtyToBlock <= 1}
                    onClick={() =>
                      setDefaultQtyToBlock((q) => Math.max(1, q - 1))
                    }
                    aria-label="Diminuir quantidade a bloquear"
                    className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {defaultQtyToBlock} / {totalStock}
                  </span>
                  <button
                    type="button"
                    disabled={defaultQtyToBlock >= totalStock}
                    onClick={() =>
                      setDefaultQtyToBlock((q) => Math.min(totalStock, q + 1))
                    }
                    aria-label="Aumentar quantidade a bloquear"
                    className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Aplicado ao marcar novos dias.
                </p>
              </div>
            )}
          </div>

          {/* Legenda Visual */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-50" />
              <span>Disponível</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#ef4444] font-medium">
              <span className="h-3 w-3 rounded border border-[#ef4444] bg-[#ef4444]/15" />
              <span>Bloqueado manualmente (Parceiro / Externo)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#2563eb] font-medium">
              <span className="h-3 w-3 rounded border border-[#2563eb]/50 bg-[#2563eb]/15" />
              <span>Reservado via contrato no site</span>
            </span>
          </div>

          {/* Calendário Mensal Navegável */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#f8fafc] px-4 py-3">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Mês anterior"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <span className="font-display text-sm font-bold text-slate-900">
                {MONTH_NAMES_PT[viewMonth]} {viewYear}
              </span>

              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Próximo mês"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50/70 text-center text-[11px] font-semibold text-slate-500">
              {WEEKDAY_HEADERS.map((label) => (
                <div key={label} className="py-2">
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 p-2">
              {monthCells.map((cell) => {
                const manualBlock = draftBlocks[cell.ymd];
                const reservedQty = reservedByYmd.get(cell.ymd) ?? 0;
                const isManualBlocked = Boolean(manualBlock);
                const isSiteReserved = reservedQty > 0;
                const isFullyReservedBySite = reservedQty >= totalStock;
                const isToday = cell.ymd === todayYmd;

                let cellClass =
                  'border-emerald-200/70 bg-emerald-50/40 text-slate-900 hover:border-[#2563eb] hover:bg-slate-50';
                if (!cell.inCurrentMonth) {
                  cellClass =
                    'border-transparent bg-slate-50/40 text-slate-400 hover:border-slate-200';
                }
                if (isSiteReserved && !isManualBlocked) {
                  cellClass =
                    'border-[#2563eb]/40 bg-[#2563eb]/10 text-[#1d4ed8]';
                }
                if (isManualBlocked) {
                  cellClass =
                    'border-[#ef4444] bg-[#ef4444]/12 text-[#b91c1c] ring-1 ring-[#ef4444]/30 hover:bg-[#ef4444]/20';
                }

                const freeUnits = Math.max(
                  0,
                  totalStock - reservedQty - (manualBlock?.blocked_quantity ?? 0),
                );

                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    onClick={() => handleToggleDay(cell.ymd)}
                    title={
                      isManualBlocked
                        ? manualBlock.reason.trim().toLowerCase() ===
                            'reservado pelo parceiro' && !isPartnerPortal
                          ? `Brinquedo reservado pelo parceiro para a data ${formatShortDate(cell.ymd)}. Clique para desbloquear.`
                          : `Bloqueado (${manualBlock.blocked_quantity} un.) · ${manualBlock.reason}. Clique para desbloquear.`
                        : isFullyReservedBySite
                          ? `Reservado via contrato no site (${reservedQty} un.)`
                          : `Livre: ${freeUnits} de ${totalStock} un. Clique para bloquear.`
                    }
                    className={`relative flex min-h-[54px] flex-col items-center justify-between rounded-lg border p-1.5 text-xs transition-colors ${cellClass} ${
                      isToday ? 'font-bold underline decoration-2 underline-offset-2' : ''
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-mono text-xs tabular-nums">
                        {cell.day}
                      </span>
                      {isManualBlocked ? (
                        <Lock className="h-3 w-3 shrink-0 text-[#ef4444]" />
                      ) : isSiteReserved ? (
                        <span className="h-2 w-2 rounded-full bg-[#2563eb]" />
                      ) : null}
                    </div>

                    <div className="w-full text-left text-[10px] leading-tight font-semibold tabular-nums">
                      {isManualBlocked ? (
                        <span className="block truncate text-[#b91c1c]">
                          {totalStock > 1
                            ? `-${manualBlock.blocked_quantity} blq`
                            : 'Bloq.'}
                        </span>
                      ) : isSiteReserved ? (
                        <span className="block truncate text-[#2563eb]">
                          {totalStock > 1 ? `${reservedQty} site` : 'Site'}
                        </span>
                      ) : cell.inCurrentMonth && totalStock > 1 ? (
                        <span className="block truncate font-normal text-emerald-700">
                          {freeUnits} lv
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lista resumida das datas bloqueadas manualmente (permite ajuste fino por dia) */}
          <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Datas bloqueadas manualmente ({sortedDraftDates.length})
              </span>
              {sortedDraftDates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftBlocks({})}
                  className="text-[11px] font-semibold text-[#ef4444] hover:underline"
                >
                  Desbloquear todas
                </button>
              )}
            </div>

            {sortedDraftDates.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Nenhum dia bloqueado manualmente. Clique nos dias do calendário acima para bloquear datas específicas.
              </p>
            ) : (
              <div className="mt-2.5 max-h-44 space-y-2 overflow-y-auto pr-1">
                {sortedDraftDates.map((ymd) => {
                  const entry = draftBlocks[ymd];
                  const reservedQty = reservedByYmd.get(ymd) ?? 0;
                  const maxAllowed = Math.max(1, totalStock - reservedQty);
                  const isPartnerReservedBlock =
                    entry.reason.trim().toLowerCase() ===
                    'reservado pelo parceiro';
                  return (
                    <div
                      key={ymd}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ef4444]/25 bg-white px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="rounded bg-[#ef4444]/10 px-2 py-0.5 font-mono font-bold text-[#b91c1c] tabular-nums">
                          {formatShortDate(ymd)}
                        </span>
                        {isPartnerReservedBlock && !isPartnerPortal ? (
                          <span className="min-w-0 flex-1 truncate font-medium text-slate-700">
                            Brinquedo reservado pelo parceiro para a data{' '}
                            {formatShortDate(ymd)}
                          </span>
                        ) : (
                          <input
                            type="text"
                            value={entry.reason}
                            maxLength={150}
                            onChange={(e) =>
                              handleUpdateBlockedDayReason(ymd, e.target.value)
                            }
                            aria-label={`Motivo do bloqueio em ${formatShortDate(ymd)}`}
                            className="h-7 min-w-0 flex-1 rounded border border-slate-200 px-2 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
                          />
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {totalStock > 1 && (
                          <div className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1 py-0.5">
                            <button
                              type="button"
                              disabled={entry.blocked_quantity <= 1}
                              onClick={() =>
                                handleUpdateBlockedDayQty(
                                  ymd,
                                  entry.blocked_quantity - 1,
                                )
                              }
                              aria-label={`Diminuir bloqueio em ${formatShortDate(ymd)}`}
                              className="flex h-5 w-5 items-center justify-center rounded text-slate-600 hover:bg-white disabled:opacity-35"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="min-w-8 text-center font-mono text-[11px] font-bold text-slate-900 tabular-nums">
                              {entry.blocked_quantity}/{totalStock}
                            </span>
                            <button
                              type="button"
                              disabled={entry.blocked_quantity >= maxAllowed}
                              onClick={() =>
                                handleUpdateBlockedDayQty(
                                  ymd,
                                  entry.blocked_quantity + 1,
                                )
                              }
                              aria-label={`Aumentar bloqueio em ${formatShortDate(ymd)}`}
                              className="flex h-5 w-5 items-center justify-center rounded text-slate-600 hover:bg-white disabled:opacity-35"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => handleRemoveBlockedDay(ymd)}
                          aria-label={`Desbloquear ${formatShortDate(ymd)}`}
                          title="Desbloquear data"
                          className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-[#ef4444]/10 hover:text-[#ef4444]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {saveError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-2.5 text-xs font-medium text-[#ef4444]"
            >
              {saveError}
            </div>
          )}
          {saveSuccess && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700">
              {saveSuccess}
            </div>
          )}
        </div>

        {/* Footer */}
      <div
        className={`flex items-center justify-end gap-2.5 border-t border-slate-200 ${
          showBodyPadding ? 'px-6 py-4' : 'mt-4 pt-4'
        }`}
      >
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Cancelar
          </button>
        )}
        <button
          type="button"
          disabled={isSaving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          <span>{isSaving ? 'Salvando...' : submitLabel}</span>
        </button>
      </div>
    </div>
  );
}

export function ToyAvailabilityModal({
  isOpen,
  toy,
  rentals,
  unavailableDates,
  isSaving = false,
  onClose,
  onSave,
}: ToyAvailabilityModalProps) {
  if (!isOpen || !toy) return null;

  const parsedStock = Number(toy.stock_quantity);
  const totalStock =
    Number.isFinite(parsedStock) && parsedStock >= 1
      ? Math.round(parsedStock)
      : 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="toy-availability-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#2563eb]">
              <Calendar className="h-3.5 w-3.5" />
              <span>Bloqueio Manual de Disponibilidade</span>
            </div>
            <h2
              id="toy-availability-title"
              className="mt-0.5 truncate font-display text-lg font-bold text-slate-900"
            >
              {toy.name}
            </h2>
            <p className="text-xs text-slate-500 tabular-nums">
              Estoque total cadastrado:{' '}
              <strong className="text-slate-800">
                {totalStock} {totalStock === 1 ? 'unidade' : 'unidades'}
              </strong>{' '}
              · Clique nos dias para bloquear ou desbloquear.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar calendário de disponibilidade"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ToyAvailabilityCalendarPanel
          toy={toy}
          rentals={rentals}
          unavailableDates={unavailableDates}
          isSaving={isSaving}
          onSave={onSave}
          onAfterSave={onClose}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}
