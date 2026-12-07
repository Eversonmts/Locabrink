import { useMemo } from 'react';
import {
  ArrowRight,
  Calendar,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { formatBRL, formatShortDate } from '../../lib/formatters';
import {
  calculateRentalPricing,
  combineDateAndTimeToIso,
} from '../../lib/rentalScheduling';
import type { Settings, Toy } from '../../types/database';
import { getBrandThemeStyle } from './BrandIdentity';
import { ToyMedia } from '../ui/ToyMedia';

interface CartDrawerProps {
  allToys: Toy[];
  settings?: Settings;
  onBrowseCatalog?: () => void;
}

export function CartDrawer({
  allToys,
  settings,
  onBrowseCatalog,
}: CartDrawerProps) {
  const {
    startDate,
    endDate,
    cartToyIds,
    isDrawerOpen,
    removeFromCart,
    clearCart,
    closeDrawer,
    proceedToCheckout,
  } = useCart();

  const cartToys = useMemo(() => {
    const toyMap = new Map(allToys.map((t) => [t.id, t]));
    return cartToyIds
      .map((id) => toyMap.get(id))
      .filter((t): t is Toy => Boolean(t));
  }, [allToys, cartToyIds]);

  const pricing = useMemo(
    () => calculateRentalPricing(cartToys, startDate, endDate),
    [cartToys, startDate, endDate],
  );

  if (!isDrawerOpen) return null;

  const startIso = combineDateAndTimeToIso(startDate, '09:00');
  const endIso = combineDateAndTimeToIso(endDate, '19:00');

  const themeVars = getBrandThemeStyle(settings?.primary_color);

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
                {cartToys.length} brinquedo(s) selecionado(s)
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

        {/* Data Selecionada do Evento */}
        <div className="border-b border-slate-100 bg-[#f8fafc] px-6 py-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
              <span>Data do Evento:</span>
            </span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {formatShortDate(startIso)}
              {startDate !== endDate ? ` até ${formatShortDate(endIso)}` : ''}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {pricing.weekdayCount > 0 &&
              `${pricing.weekdayCount} dia(s) útil (Seg–Qui)`}
            {pricing.weekdayCount > 0 && pricing.weekendCount > 0 && ' · '}
            {pricing.weekendCount > 0 &&
              `${pricing.weekendCount} dia(s) fim de semana/feriado (Sex–Dom)`}
          </p>
        </div>

        {/* Lista de Itens do Carrinho */}
        <div className="flex-1 overflow-y-auto p-6">
          {cartToys.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <ShoppingCart className="h-10 w-10 text-slate-300" />
              <p className="mt-3 font-display text-base font-semibold text-slate-900">
                Seu carrinho está vazio
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Adicione um ou mais brinquedos disponíveis na data escolhida para montar o combo da sua festa.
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

                      <div className="mt-auto flex items-baseline justify-between gap-2 pt-2">
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {pricing.weekendCount > 0 &&
                          pricing.weekdayCount === 0
                            ? `${formatBRL(toy.price_weekend)}/dia (FDS)`
                            : pricing.weekdayCount > 0 &&
                                pricing.weekendCount === 0
                              ? `${formatBRL(toy.price_weekday)}/dia (Útil)`
                              : `Útil ${formatBRL(toy.price_weekday)} · FDS ${formatBRL(toy.price_weekend)}`}
                        </span>
                        <span
                          style={{ color: 'var(--brand-primary)' }}
                          className="font-mono text-sm font-bold tabular-nums"
                        >
                          {formatBRL(subtotal)}
                        </span>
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

        {/* Rodapé com Total Acumulado e Checkout */}
        {cartToys.length > 0 && (
          <div className="space-y-3 border-t border-slate-200 bg-[#f8fafc] px-6 py-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold text-slate-600">
                Total Acumulado do Combo ({cartToys.length} item(ns))
              </span>
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {formatBRL(pricing.totalPrice)}
              </span>
            </div>

            <button
              type="button"
              onClick={proceedToCheckout}
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--brand-primary-contrast)',
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold hover:opacity-95"
            >
              <span>Avançar para Cadastro / Solicitar Reserva</span>
              <ArrowRight className="h-4 w-4" />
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
