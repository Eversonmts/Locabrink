import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, X } from 'lucide-react';
import {
  FINANCIAL_NATURE_META,
  FINANCIAL_PAYMENT_METHOD_LABELS,
  formatShortDate,
} from '../../lib/formatters';
import type {
  Customer,
  FinancialPaymentMethod,
  FinancialTransaction,
  FinancialTransactionFormValues,
  FinancialTransactionNature,
  FinancialTransactionStatus,
  FinancialTransactionType,
  Rental,
  Toy,
} from '../../types/database';

interface TransactionFormModalProps {
  isOpen: boolean;
  editingTransaction: FinancialTransaction | null;
  prefill?: Partial<FinancialTransactionFormValues> | null;
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (values: FinancialTransactionFormValues) => Promise<void>;
}

const INCOME_CATEGORIES = [
  'Locação de Brinquedos',
  'Sinal / Reserva',
  'Hora Adicional / Extra',
  'Frete Cobrado',
  'Outros Recebimentos',
];

const EXPENSE_CATEGORIES = [
  'Manutenção de Brinquedo',
  'Monitor / Equipe',
  'Combustível / Frete',
  'Despesas Fixas',
  'Marketing / Anúncios',
  'Impostos / Taxas',
  'Pró-labore / Retirada',
  'Outras Despesas',
];

const INCOME_NATURES: FinancialTransactionNature[] = [
  'rental_deposit',
  'rental_balance',
  'extra_fee',
  'operational',
];

const EXPENSE_NATURES: FinancialTransactionNature[] = [
  'variable_cost',
  'asset_maintenance',
  'fixed_expense',
  'owner_draw',
  'operational',
];

function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function TransactionFormModal({
  isOpen,
  editingTransaction,
  prefill,
  rentals,
  customers,
  toys,
  isSaving,
  onClose,
  onSubmit,
}: TransactionFormModalProps) {
  const [type, setType] = useState<FinancialTransactionType>('income');
  const [nature, setNature] =
    useState<FinancialTransactionNature>('rental_balance');
  const [category, setCategory] = useState('Locação de Brinquedos');
  const [description, setDescription] = useState('');
  const [grossAmount, setGrossAmount] = useState('');
  const [feeAmount, setFeeAmount] = useState('0');
  const [netAmount, setNetAmount] = useState('');
  const [netManuallyEdited, setNetManuallyEdited] = useState(false);
  const [paymentMethod, setPaymentMethod] =
    useState<FinancialPaymentMethod>('pix');
  const [status, setStatus] = useState<FinancialTransactionStatus>('paid');
  const [dueDate, setDueDate] = useState(todayYmd());
  const [paidDate, setPaidDate] = useState(todayYmd());
  const [rentalId, setRentalId] = useState('');
  const [toyId, setToyId] = useState('');
  const [responsiblePerson, setResponsiblePerson] = useState('');
  const [notes, setNotes] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );

  useEffect(() => {
    if (!isOpen) return;

    const source = editingTransaction ?? prefill ?? null;
    const nextType: FinancialTransactionType =
      source?.type === 'expense' ? 'expense' : 'income';
    const nextNature: FinancialTransactionNature =
      source?.nature ??
      (nextType === 'income' ? 'rental_balance' : 'variable_cost');
    const nextCategory =
      source?.category ??
      (nextType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
    const nextGross =
      source?.gross_amount !== undefined && source.gross_amount !== null
        ? String(source.gross_amount)
        : '';
    const nextFee =
      source?.fee_amount !== undefined && source.fee_amount !== null
        ? String(source.fee_amount)
        : '0';
    const computedNet =
      source?.net_amount !== undefined && source.net_amount !== null
        ? String(source.net_amount)
        : nextGross
          ? String(
              Math.max(
                0,
                Number((Number(nextGross) - Number(nextFee || 0)).toFixed(2)),
              ),
            )
          : '';
    const nextStatus: FinancialTransactionStatus = source?.status ?? 'paid';
    const nextDue = source?.due_date ?? todayYmd();

    setType(nextType);
    setNature(nextNature);
    setCategory(nextCategory);
    setDescription(source?.description ?? '');
    setGrossAmount(nextGross);
    setFeeAmount(nextFee);
    setNetAmount(computedNet);
    setNetManuallyEdited(Boolean(editingTransaction));
    setPaymentMethod(source?.payment_method ?? 'pix');
    setStatus(nextStatus);
    setDueDate(nextDue);
    setPaidDate(
      source?.paid_date ?? (nextStatus === 'paid' ? nextDue : ''),
    );
    setRentalId(source?.rental_id ?? '');
    setToyId(source?.toy_id ?? '');
    setResponsiblePerson(source?.responsible_person ?? '');
    setNotes(source?.notes ?? '');
    setSubmitError(null);
  }, [isOpen, editingTransaction, prefill]);

  if (!isOpen) return null;

  const handleTypeSwitch = (nextType: FinancialTransactionType) => {
    setType(nextType);
    if (nextType === 'income') {
      if (!INCOME_NATURES.includes(nature)) setNature('rental_balance');
      if (EXPENSE_CATEGORIES.includes(category)) {
        setCategory(INCOME_CATEGORIES[0]);
      }
    } else {
      if (!EXPENSE_NATURES.includes(nature)) setNature('variable_cost');
      if (INCOME_CATEGORIES.includes(category)) {
        setCategory(EXPENSE_CATEGORIES[0]);
      }
    }
  };

  const syncCalculatedNet = (nextGrossStr: string, nextFeeStr: string) => {
    if (netManuallyEdited) return;
    const g = Number(nextGrossStr || 0);
    const f = Number(nextFeeStr || 0);
    if (!Number.isFinite(g)) {
      setNetAmount('');
      return;
    }
    const calc = Math.max(0, Number((g - (Number.isFinite(f) ? f : 0)).toFixed(2)));
    setNetAmount(String(calc));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const trimmedDesc = description.trim();
    const trimmedCat = category.trim();
    const gross = Number(grossAmount);
    const fee = Number(feeAmount || 0);
    const net = Number(netAmount || 0);

    if (trimmedDesc.length < 2) {
      setSubmitError('Informe uma descrição com pelo menos 2 caracteres.');
      return;
    }
    if (!trimmedCat) {
      setSubmitError('Informe a categoria do lançamento.');
      return;
    }
    if (!Number.isFinite(gross) || gross <= 0) {
      setSubmitError('Informe um valor bruto maior que zero.');
      return;
    }
    if (!Number.isFinite(fee) || fee < 0) {
      setSubmitError('A taxa não pode ser negativa.');
      return;
    }
    if (!Number.isFinite(net) || net < 0) {
      setSubmitError('O valor líquido não pode ser negativo.');
      return;
    }
    if (!dueDate) {
      setSubmitError('Informe a data de vencimento / competência.');
      return;
    }

    try {
      await onSubmit({
        type,
        nature,
        category: trimmedCat,
        description: trimmedDesc,
        gross_amount: Number(gross.toFixed(2)),
        fee_amount: Number(fee.toFixed(2)),
        net_amount: Number(net.toFixed(2)),
        payment_method: paymentMethod,
        status,
        due_date: dueDate,
        paid_date: status === 'paid' ? paidDate || dueDate : paidDate || null,
        rental_id: rentalId || null,
        toy_id: toyId || null,
        responsible_person: responsiblePerson.trim() || null,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a movimentação financeira.',
      );
    }
  };

  const categorySuggestions =
    type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const natureOptions = type === 'income' ? INCOME_NATURES : EXPENSE_NATURES;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="tx-modal-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              {editingTransaction
                ? 'Editar Movimentação Financeira'
                : 'Nova Movimentação no Caixa'}
            </h2>
            <p className="text-xs text-slate-500">
              Registre entradas, despesas operacionais, manutenções ou retiradas vinculadas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal financeiro"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-5 overflow-y-auto p-6"
        >
          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {submitError}
            </div>
          )}

          {/* Tipo: Receita vs Despesa */}
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-[#f8fafc] p-1">
            <button
              type="button"
              onClick={() => handleTypeSwitch('income')}
              className={`inline-flex h-10 items-center justify-center gap-2 rounded-md text-xs font-semibold transition-colors ${
                type === 'income'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              <ArrowDownLeft className="h-4 w-4" />
              <span>Receita (Entrada)</span>
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch('expense')}
              className={`inline-flex h-10 items-center justify-center gap-2 rounded-md text-xs font-semibold transition-colors ${
                type === 'expense'
                  ? 'bg-[#ef4444] text-white'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              <ArrowUpRight className="h-4 w-4" />
              <span>Despesa (Saída)</span>
            </button>
          </div>

          {type === 'expense' && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-2">
              <span className="text-[11px] font-semibold text-slate-500">
                Atalhos de custo operacional:
              </span>
              {(
                [
                  {
                    label: 'Mão de obra / Monitor',
                    nature: 'variable_cost' as FinancialTransactionNature,
                    category: 'Monitor / Equipe',
                  },
                  {
                    label: 'Combustível / Frete',
                    nature: 'variable_cost' as FinancialTransactionNature,
                    category: 'Combustível / Frete',
                  },
                  {
                    label: 'Manutenção',
                    nature: 'asset_maintenance' as FinancialTransactionNature,
                    category: 'Manutenção de Brinquedo',
                  },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.category}
                  type="button"
                  onClick={() => {
                    setNature(preset.nature);
                    setCategory(preset.category);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    category === preset.category
                      ? 'border-[#2563eb] bg-blue-50 text-[#2563eb]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="tx-nature"
                className="block text-xs font-semibold text-slate-700"
              >
                Natureza *
              </label>
              <select
                id="tx-nature"
                value={nature}
                onChange={(e) => {
                  const next = e.target.value as FinancialTransactionNature;
                  setNature(next);
                  if (next === 'asset_maintenance') {
                    setCategory('Manutenção de Brinquedo');
                  } else if (next === 'owner_draw') {
                    setCategory('Pró-labore / Retirada');
                  }
                }}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                {natureOptions.map((key) => (
                  <option key={key} value={key}>
                    {FINANCIAL_NATURE_META[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tx-category"
                className="block text-xs font-semibold text-slate-700"
              >
                Categoria *
              </label>
              <input
                id="tx-category"
                type="text"
                list="tx-category-suggestions"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Ex: Locação, Manutenção, Monitor..."
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
              <datalist id="tx-category-suggestions">
                {categorySuggestions.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="tx-description"
                className="block text-xs font-semibold text-slate-700"
              >
                Descrição *
              </label>
              <input
                id="tx-description"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Sinal 30% festa Maria Clara / Troca de motor soprador"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </div>

          {/* Valores: Bruto, Taxa, Líquido */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="tx-gross"
                className="block text-xs font-semibold text-slate-700"
              >
                Valor Bruto (R$) *
              </label>
              <input
                id="tx-gross"
                type="number"
                min="0"
                step="0.01"
                value={grossAmount}
                onChange={(e) => {
                  const val = e.target.value;
                  setGrossAmount(val);
                  syncCalculatedNet(val, feeAmount);
                }}
                placeholder="0.00"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="tx-fee"
                className="block text-xs font-semibold text-slate-700"
              >
                Taxa / Desconto (R$)
              </label>
              <input
                id="tx-fee"
                type="number"
                min="0"
                step="0.01"
                value={feeAmount}
                onChange={(e) => {
                  const val = e.target.value;
                  setFeeAmount(val);
                  syncCalculatedNet(grossAmount, val);
                }}
                placeholder="0.00"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="tx-net"
                className="block text-xs font-semibold text-slate-700"
              >
                Valor Líquido (R$) *
              </label>
              <input
                id="tx-net"
                type="number"
                min="0"
                step="0.01"
                value={netAmount}
                onChange={(e) => {
                  setNetManuallyEdited(true);
                  setNetAmount(e.target.value);
                }}
                placeholder="0.00"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="tx-method"
                className="block text-xs font-semibold text-slate-700"
              >
                Forma de Pagamento
              </label>
              <select
                id="tx-method"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as FinancialPaymentMethod)
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                {(
                  Object.entries(FINANCIAL_PAYMENT_METHOD_LABELS) as Array<
                    [FinancialPaymentMethod, string]
                  >
                ).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tx-status"
                className="block text-xs font-semibold text-slate-700"
              >
                Status *
              </label>
              <select
                id="tx-status"
                value={status}
                onChange={(e) => {
                  const next = e.target.value as FinancialTransactionStatus;
                  setStatus(next);
                  if (next === 'paid' && !paidDate) {
                    setPaidDate(dueDate || todayYmd());
                  }
                }}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                <option value="paid">Pago / Liquidado</option>
                <option value="pending">Pendente</option>
                <option value="overdue">Atrasado</option>
                <option value="cancelled">Cancelado</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="tx-due-date"
                className="block text-xs font-semibold text-slate-700"
              >
                Vencimento *
              </label>
              <input
                id="tx-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="tx-paid-date"
                className="block text-xs font-semibold text-slate-700"
              >
                Data Pagamento
              </label>
              <input
                id="tx-paid-date"
                type="date"
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </div>

          {/* Vínculos Operacionais */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="tx-rental"
                className="block text-xs font-semibold text-slate-700"
              >
                Vincular Locação (opcional)
              </label>
              <select
                id="tx-rental"
                value={rentalId}
                onChange={(e) => setRentalId(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                <option value="">Sem vínculo de locação</option>
                {rentals.map((r) => {
                  const cust = customerMap.get(r.customer_id);
                  return (
                    <option key={r.id} value={r.id}>
                      #{r.id.slice(0, 8)} · {cust?.full_name ?? 'Cliente'} (
                      {formatShortDate(r.start_date)})
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label
                htmlFor="tx-toy"
                className="block text-xs font-semibold text-slate-700"
              >
                Vincular Brinquedo (ROI)
              </label>
              <select
                id="tx-toy"
                value={toyId}
                onChange={(e) => setToyId(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                <option value="">Sem brinquedo específico</option>
                {toys.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tx-responsible"
                className="block text-xs font-semibold text-slate-700"
              >
                Responsável (Motorista / Monitor)
              </label>
              <input
                id="tx-responsible"
                type="text"
                value={responsiblePerson}
                onChange={(e) => setResponsiblePerson(e.target.value)}
                placeholder="Ex: Carlos (Motorista)"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="tx-notes"
              className="block text-xs font-semibold text-slate-700"
            >
              Observações (opcional)
            </label>
            <textarea
              id="tx-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalhes adicionais, número de NSU, nota fiscal ou observação..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
            >
              {isSaving
                ? 'Salvando...'
                : editingTransaction
                  ? 'Salvar Alterações'
                  : 'Registrar Movimentação'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
