import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Minus,
  Plus,
  ShoppingCart,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { formatBRL, formatShortDate } from '../../lib/formatters';
import { calculateMultiDateRentalPricing } from '../../lib/rentalScheduling';
import type {
  Rental,
  Settings,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';
import { getBrandThemeStyle } from './BrandIdentity';
import { MultiDateSelector } from './MultiDateSelector';
import { ToyMedia } from '../ui/ToyMedia';

interface CartDrawerProps {
  allToys: Toy[];
  availabilityByToyId?: Map<
    string,
    { available: boolean; availableQuantity: number; reason?: string }
  >;
  rentals?: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  settings?: Settings;
  onBrowseCatalog?: () => void;
}

export function CartDrawer({
  allToys,
  availabilityByToyId,
  rentals = [],
  unavailableDates = [],
  settings,
  onBrowseCatalog,
}: CartDrawerProps) {
  const {
    eventDates,
    cartToyIds,
    cartQuantities,
    isDrawerOpen,
    removedUnavailableNames,
    setToyQuantity,
    removeFromCart,
    clearCart,
    closeDrawer,
    proceedToCheckout,
    dismissRemovedAlert,
  } = useCart();

  const cartToys = useMemo(() => {
    const toyMap = new Map(allToys.map((t) => [t.id, t]));
    return cartToyIds
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [allToys, cartToyIds]);

  const pricing = useMemo(
    () => calculateMultiDateRentalPricing(cartToys, eventDates, cartQuantities),
    [cartToys, eventDates, cartQuantities],
  );

  const totalUnits = useMemo(
    () =>
      cartToys.reduce(
        (sum, toy) => sum + Math.max(1, Math.round(cartQuantities[toy.id] ?? 1)),
        0,
      ),
    [cartToys, cartQuantities],
  );

  const hasUnavailableCartItem = useMemo(
    () =>
      cartToys.some((toy) => {
        const info = availabilityByToyId?.get(toy.id);
        if (!info) return false;
        const reqQty = Math.max(1, Math.round(cartQuantities[toy.id] ?? 1));
        return !info.available || info.availableQuantity < reqQty;
      }),
    [cartToys, availabilityByToyId, cartQuantities],
  );

  if (!isDrawerOpen) return null;

  const themeVars = getBrandThemeStyle(settings?.primary_color);
  const hasMultiDayDiscount =
    pricing.totalDays >= 2 && pricing.discountAmount > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      style={themeVars}
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-[1px]"
    >
      <div
        className="flex-1"
        onClick={closeDrawer}
        aria-hidden="true"
      />

      <aside className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
        {/* Cabeçalho do Carrinho */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div
              style={{
                backgroundColor: 'var(--brand-primary-soft)',
                color: 'var(--brand-primary)',
              }}
              className="flex h-9 w-9 items-center justify-center rounded-lg"
            >
              <ShoppingCart className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="cart-drawer-title"
                className="font-display text-base font-bold text-slate-900"
              >
                Carrinho de Locação
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {totalUnits} {totalUnits === 1 ? 'unidade' : 'unidades'} ·{' '}
                {pricing.totalDays}{' '}
                {pricing.totalDays === 1 ? 'data' : 'datas'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Fechar carrinho"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Datas Selecionadas do Evento com Desconto Progressivo */}
        <div className="border-b border-slate-100 bg-[#f8fafc] px-6 py-4">
          <div className="mb-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
              <span>Datas do Evento ({pricing.totalDays})</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {pricing.perDate.map((d) => formatShortDate(d.dateStr)).join(' · ')}
            </span>
          </div>

          <MultiDateSelector
            compact
            idPrefix="drawer-date"
            constrainedToys={cartToys}
            toyQuantities={cartQuantities}
            rentals={rentals}
            unavailableDates={unavailableDates}
          />
        </div>

        {/* Lista de Itens do Carrinho */}
        <div className="flex-1 overflow-y-auto p-6">
          {removedUnavailableNames.length > 0 && (
            <div
              role="alert"
              className="mb-4 flex items-start justify-between gap-2 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-3.5 py-2.5 text-xs text-[#ef4444]"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Indisponível na data selecionada
                  </p>
                  <p className="mt-0.5 text-slate-700">
                    {removedUnavailableNames.join(', ')} foi removido do carrinho porque não tem estoque disponível na nova data escolhida.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissRemovedAlert}
                aria-label="Fechar aviso"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {cartToys.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <ShoppingCart className="h-10 w-10 text-slate-300" />
              <p className="mt-3 font-display text-base font-semibold text-slate-900">
                Seu carrinho está vazio
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Adicione um ou mais brinquedos disponíveis nas datas escolhidas para montar o combo da sua festa.
              </p>
              <button
                type="button"
                onClick={() => {
                  closeDrawer();
                  onBrowseCatalog?.();
                }}
                className="mt-5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
              >
                Explorar Catálogo
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {cartToys.map((toy) => {
                const breakdown = pricing.perToy.find(
                  (p) => p.toyId === toy.id,
                );
                const subtotal = breakdown?.subtotal ?? toy.price_weekend;
                const rawSubtotal =
                  breakdown?.subtotalWithoutDiscount ?? subtotal;
                const maxAvail =
                  availabilityByToyId?.get(toy.id)?.availableQuantity ??
                  Math.max(1, Number(toy.stock_quantity ?? 1));
                const currentQty = Math.min(
                  Math.max(1, Math.round(cartQuantities[toy.id] ?? 1)),
                  Math.max(1, maxAvail),
                );

                return (
                  <div
                    key={toy.id}
                    className="flex gap-3.5 rounded-xl border border-slate-200 p-3.5"
                  >
                    <ToyMedia
                      src={toy.photos[0]}
                      alt={toy.name}
                      category={toy.category}
                      className="h-20 w-24 shrink-0 rounded-lg border border-slate-100"
                    />

                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="block text-[11px] font-medium text-slate-500">
                            {toy.category}
                          </span>
                          <h3 className="truncate text-sm font-semibold text-slate-900">
                            {toy.name}
                          </h3>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeFromCart(toy.id)}
                          aria-label={`Remover ${toy.name}`}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-[#ef4444]/10 hover:text-[#ef4444]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {maxAvail > 1 && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            Disp.: {maxAvail} un.
                          </span>
                          <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[#f8fafc] p-0.5">
                            <button
                              type="button"
                              disabled={currentQty <= 1}
                              onClick={() =>
                                setToyQuantity(toy.id, currentQty - 1, maxAvail)
                              }
                              aria-label={`Diminuir quantidade de ${toy.name}`}
                              className="flex h-6 w-6 items-center justify-center rounded text-slate-700 hover:bg-white disabled:opacity-35"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="min-w-6 text-center font-mono text-xs font-bold text-slate-900 tabular-nums">
                              {currentQty}
                            </span>
                            <button
                              type="button"
                              disabled={currentQty >= maxAvail}
                              onClick={() =>
                                setToyQuantity(toy.id, currentQty + 1, maxAvail)
                              }
                              aria-label={`Aumentar quantidade de ${toy.name}`}
                              className="flex h-6 w-6 items-center justify-center rounded text-slate-700 hover:bg-white disabled:opacity-35"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-auto flex items-baseline justify-between gap-2 pt-2">
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {currentQty > 1 ? `${currentQty}x · ` : ''}
                          {pricing.weekendCount > 0 &&
                          pricing.weekdayCount === 0
                            ? `${formatBRL(toy.price_weekend)}/dia`
                            : pricing.weekdayCount > 0 &&
                                pricing.weekendCount === 0
                              ? `${formatBRL(toy.price_weekday)}/dia`
                              : `Útil ${formatBRL(toy.price_weekday)}`}
                        </span>
                        <div className="text-right">
                          {rawSubtotal > subtotal && (
                            <span className="mr-1.5 font-mono text-[11px] text-slate-400 line-through tabular-nums">
                              {formatBRL(rawSubtotal)}
                            </span>
                          )}
                          <span
                            style={{ color: 'var(--brand-primary)' }}
                            className="font-mono text-sm font-bold tabular-nums"
                          >
                            {formatBRL(subtotal)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {cartToys.length > 1 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-xs font-medium text-slate-500 hover:text-[#ef4444]"
                  >
                    Limpar carrinho
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Rodapé com Banner Dinâmico de Economia, Breakdown e Checkout */}
        {cartToys.length > 0 && (
          <div className="space-y-3 border-t border-slate-200 bg-[#f8fafc] px-6 py-4">
            {/* Banner Dinâmico de Incentivo / Economia */}
            {pricing.totalDays <= 1 ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <p className="leading-snug">
                  <strong>Dica:</strong> Adicione uma 2ª data e ganhe{' '}
                  <strong>25% de desconto</strong> na diária extra (e{' '}
                  <strong>50%</strong> a partir da 3ª data)!
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                <Tag className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <p className="leading-snug font-medium">
                  Parabéns! Você está economizando{' '}
                  <strong className="font-mono text-emerald-700 tabular-nums">
                    {formatBRL(pricing.discountAmount)}
                  </strong>{' '}
                  neste pacote!
                </p>
              </div>
            )}

            {/* Resumo Financeiro Detalhado */}
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>Subtotal sem desconto</span>
                <span className="font-mono font-medium tabular-nums">
                  {formatBRL(pricing.subtotalWithoutDiscount)}
                </span>
              </div>
              {hasMultiDayDiscount && (
                <div className="flex items-center justify-between text-emerald-700">
                  <span className="font-medium">Desconto Multidias</span>
                  <span className="font-mono font-semibold tabular-nums">
                    - {formatBRL(pricing.discountAmount)}
                  </span>
                </div>
              )}
              <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                <span className="text-xs font-bold text-slate-800">
                  Total Final a Pagar ({totalUnits}{' '}
                  {totalUnits === 1 ? 'un.' : 'uns.'})
                </span>
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {formatBRL(pricing.totalPrice)}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={hasUnavailableCartItem}
              onClick={proceedToCheckout}
              style={
                !hasUnavailableCartItem
                  ? {
                      backgroundColor: 'var(--brand-primary)',
                      color: 'var(--brand-primary-contrast)',
                    }
                  : undefined
              }
              className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold hover:opacity-95 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              <span>
                {hasUnavailableCartItem
                  ? 'Indisponível na data selecionada'
                  : 'Avançar para Cadastro / Solicitar Reserva'}
              </span>
              {!hasUnavailableCartItem && <ArrowRight className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                closeDrawer();
                onBrowseCatalog?.();
              }}
              className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Continuar Escolhendo Brinquedos
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
