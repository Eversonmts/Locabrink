import { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Link2,
  Minus,
  Plus,
  ShoppingCart,
  Zap,
} from 'lucide-react';
import {
  formatBRL,
  getPublicCatalogToyUrl,
} from '../../lib/formatters';
import { calculateMultiDateRentalPricing } from '../../lib/rentalScheduling';
import type { Toy } from '../../types/database';
import { ToyMedia } from '../ui/ToyMedia';

export type CatalogDateAvailabilityStatus =
  | 'available'
  | 'allocated'
  | 'maintenance';

interface PublicCatalogCardProps {
  toy: Toy;
  sortedDates: string[];
  availabilityStatus?: CatalogDateAvailabilityStatus;
  isAvailable: boolean;
  availableQuantity: number;
  unavailableReason?: string;
  isInCart: boolean;
  cartQuantity: number;
  onAddToCart: (toyId: string, qty?: number) => void;
  onReserveNow: (toyId: string, qty?: number) => void;
  onSetQuantity: (toyId: string, nextQty: number) => void;
  onViewDetails: (toy: Toy) => void;
}

export function PublicCatalogCard({
  toy,
  sortedDates,
  availabilityStatus,
  isAvailable,
  availableQuantity,
  unavailableReason,
  isInCart,
  cartQuantity,
  onAddToCart,
  onReserveNow,
  onSetQuantity,
  onViewDetails,
}: PublicCatalogCardProps) {
  const photos = toy.photos.slice(0, 4);
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [pendingQty, setPendingQty] = useState(1);

  const safeIndex = photos.length > 0 ? activeIndex % photos.length : 0;
  const activePhoto = photos[safeIndex];
  const dimensions = toy.dimensions?.trim();

  const resolvedStatus: CatalogDateAvailabilityStatus =
    availabilityStatus ??
    (isAvailable
      ? 'available'
      : /manuten/i.test(unavailableReason ?? '') || toy.status === 'maintenance'
        ? 'maintenance'
        : 'allocated');

  const statusBadge = useMemo(() => {
    if (resolvedStatus === 'available') {
      return {
        label: 'Disponível',
        containerClass:
          'border-emerald-200/90 bg-emerald-50/95 text-emerald-700',
        dotClass: 'bg-emerald-500',
      };
    }
    if (resolvedStatus === 'maintenance') {
      return {
        label: 'Em manutenção',
        containerClass:
          'border-orange-200/90 bg-orange-50/95 text-orange-800',
        dotClass: 'bg-orange-500',
      };
    }
    return {
      label: 'Alocado nesta data',
      containerClass: 'border-amber-200/90 bg-amber-50/95 text-amber-800',
      dotClass: 'bg-amber-500',
    };
  }, [resolvedStatus]);

  const safeMaxQty = Math.max(1, availableQuantity);
  const activeQty = isInCart
    ? Math.min(Math.max(1, Math.round(cartQuantity || 1)), safeMaxQty)
    : Math.min(Math.max(1, pendingQty), safeMaxQty);

  const pricing = useMemo(
    () =>
      calculateMultiDateRentalPricing([toy], sortedDates, {
        [toy.id]: activeQty,
      }),
    [toy, sortedDates, activeQty],
  );

  const showQuantityStepper = isAvailable && availableQuantity > 1;

  const handleStepQty = (delta: number) => {
    const next = Math.min(safeMaxQty, Math.max(1, activeQty + delta));
    if (isInCart) {
      onSetQuantity(toy.id, next);
    } else {
      setPendingQty(next);
    }
  };

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photos.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photos.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % photos.length);
  };

  const handleCopyDirectLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(getPublicCatalogToyUrl(toy.name));
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  const periodLabelParts: string[] = [];
  if (pricing.weekdayCount > 0) {
    periodLabelParts.push(`${pricing.weekdayCount} dia(s) útil`);
  }
  if (pricing.weekendCount > 0) {
    periodLabelParts.push(`${pricing.weekendCount} dia(s) fim de semana`);
  }
  const periodLabel = periodLabelParts.join(' · ') || 'Diária';

  const secondarySpecParts: string[] = [];
  if (dimensions) {
    secondarySpecParts.push(dimensions);
  }
  if (isAvailable && availableQuantity > 1) {
    secondarySpecParts.push(`${availableQuantity} un. disponíveis`);
  } else if (toy.default_duration_hours > 0) {
    secondarySpecParts.push(`Diária ${toy.default_duration_hours}h`);
  }
  const secondarySpecsText = secondarySpecParts.join(' · ');

  return (
    <article
      style={
        isInCart
          ? {
              borderColor: 'var(--brand-primary, #2563eb)',
              boxShadow:
                '0 0 0 2px var(--brand-primary-soft, rgba(37,99,235,0.14))',
            }
          : undefined
      }
      className={`group flex flex-col overflow-hidden rounded-2xl border bg-white transition-all duration-200 ${
        isInCart
          ? ''
          : isAvailable
            ? 'border-slate-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md'
            : 'border-slate-200/90 bg-slate-50/40'
      }`}
    >
      {/* Container uniforme aspect-[4/3] bg-slate-50 com object-contain p-3 */}
      <div
        onClick={() => onViewDetails(toy)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onViewDetails(toy);
          }
        }}
        className="relative aspect-[4/3] w-full cursor-pointer overflow-hidden border-b border-slate-100 bg-slate-50"
      >
        <ToyMedia
          src={activePhoto}
          alt={toy.name}
          category={toy.category}
          fit="contain"
          className={`h-full w-full p-3 transition-transform duration-300 group-hover:scale-[1.02] ${
            !isAvailable ? 'opacity-80 grayscale-[25%]' : ''
          }`}
        />

        {/* Selo discreto no canto superior esquerdo apenas para o status da data */}
        <div
          className={`absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shadow-2xs backdrop-blur-xs ${statusBadge.containerClass}`}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusBadge.dotClass}`}
          />
          <span>{statusBadge.label}</span>
        </div>

        {photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Foto anterior"
              className="absolute top-1/2 left-2.5 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200/80 bg-white/90 text-slate-700 shadow-xs transition-opacity hover:bg-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Próxima foto"
              className="absolute top-1/2 right-2.5 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200/80 bg-white/90 text-slate-700 shadow-xs transition-opacity hover:bg-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <div className="absolute inset-x-0 bottom-2.5 z-10 flex items-center justify-center gap-1.5">
              {photos.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex(idx);
                  }}
                  aria-label={`Ver foto ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeIndex
                      ? 'w-5 bg-slate-700'
                      : 'w-1.5 bg-slate-400/60 hover:bg-slate-600'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Corpo Padronizado do Card */}
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <span className="truncate text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
          {toy.category}
          {toy.subcategory ? ` · ${toy.subcategory}` : ''}
        </span>

        <button
          type="button"
          onClick={() => onViewDetails(toy)}
          className="mt-1 line-clamp-1 text-left font-display text-base font-bold text-slate-900 transition-colors hover:text-[var(--brand-primary,#2563eb)]"
        >
          {toy.name}
        </button>

        {secondarySpecsText && (
          <p className="mt-1 truncate text-xs font-medium text-slate-500">
            {secondarySpecsText}
          </p>
        )}

        {toy.description?.trim() && (
          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">
            {toy.description}
          </p>
        )}

        {(toy.included_items?.length ?? 0) > 0 && (
          <p className="mt-2 truncate text-[11px] text-slate-500">
            <span className="font-semibold text-slate-600">Acompanha:</span>{' '}
            {toy.included_items!
              .map((item) => `${item.quantity}x ${item.name}`)
              .join(', ')}
          </p>
        )}

        {/* Preço da Diária em Destaque + Ação */}
        <div className="mt-auto border-t border-slate-100 pt-3.5">
          <div className="flex items-end justify-between gap-2">
            <div>
              <span className="block text-[11px] font-medium text-slate-500 tabular-nums">
                {periodLabel}
                {activeQty > 1 ? ` · ${activeQty} un.` : ''}
              </span>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {formatBRL(pricing.totalPrice)}
                </span>
                {pricing.discountAmount > 0 && (
                  <span className="font-mono text-xs text-slate-400 line-through tabular-nums">
                    {formatBRL(pricing.subtotalWithoutDiscount)}
                  </span>
                )}
              </div>
              {pricing.discountAmount > 0 && (
                <span className="mt-0.5 inline-block text-[11px] font-semibold text-emerald-700 tabular-nums">
                  Economia de {formatBRL(pricing.discountAmount)} ({pricing.totalDays} datas)
                </span>
              )}
            </div>

            <div className="text-right font-mono text-[11px] leading-tight text-slate-400 tabular-nums">
              <div>Seg–Qui: {formatBRL(toy.price_weekday)}</div>
              <div>Sex–Dom: {formatBRL(toy.price_weekend)}</div>
            </div>
          </div>

          {showQuantityStepper && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5">
              <div className="text-xs">
                <span className="font-semibold text-slate-700">Quantidade</span>
                <span className="ml-1.5 text-[11px] text-slate-500 tabular-nums">
                  ({availableQuantity} un.)
                </span>
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  disabled={activeQty <= 1}
                  onClick={() => handleStepQty(-1)}
                  aria-label={`Diminuir quantidade de ${toy.name}`}
                  className="flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span
                  aria-label="Quantidade selecionada"
                  className="min-w-7 text-center font-mono text-xs font-bold text-slate-900 tabular-nums"
                >
                  {activeQty}
                </span>
                <button
                  type="button"
                  disabled={activeQty >= availableQuantity}
                  onClick={() => handleStepQty(1)}
                  aria-label={`Aumentar quantidade de ${toy.name}`}
                  className="flex h-7 w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* CTA Principal */}
          <div className="mt-3">
            {isAvailable ? (
              <button
                type="button"
                onClick={() => onAddToCart(toy.id, activeQty)}
                style={
                  !isInCart
                    ? {
                        backgroundColor: 'var(--brand-primary, #2563eb)',
                        color: 'var(--brand-primary-contrast, #ffffff)',
                      }
                    : undefined
                }
                className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap ${
                  isInCart
                    ? 'border border-emerald-600 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80'
                    : 'shadow-xs hover:opacity-95'
                }`}
              >
                {isInCart ? (
                  <>
                    <Check className="h-4 w-4 shrink-0" />
                    <span>
                      {activeQty > 1 ? `No Carrinho (${activeQty})` : 'No Carrinho'}
                    </span>
                  </>
                ) : (
                  <>
                    <ShoppingCart className="h-4 w-4 shrink-0" />
                    <span>Adicionar ao Carrinho</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex h-10 w-full cursor-not-allowed items-center justify-center rounded-xl border border-slate-200 bg-slate-100 px-4 text-xs font-semibold text-slate-400 whitespace-nowrap"
              >
                Indisponível na data
              </button>
            )}
          </div>

          {/* Ações secundárias discretas */}
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <button
              type="button"
              onClick={() => onViewDetails(toy)}
              className="inline-flex items-center gap-1 font-medium hover:text-[var(--brand-primary,#2563eb)]"
            >
              <Eye className="h-3 w-3 shrink-0" />
              <span>Ver detalhes</span>
            </button>

            {isAvailable && (
              <button
                type="button"
                onClick={() => onReserveNow(toy.id, activeQty)}
                style={{ color: 'var(--brand-primary, #2563eb)' }}
                className="inline-flex items-center gap-1 font-semibold hover:underline"
              >
                <Zap className="h-3 w-3 shrink-0" />
                <span>Reservar agora</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyDirectLink}
              className="inline-flex items-center gap-1 font-medium hover:text-[var(--brand-primary,#2563eb)]"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3 w-3 shrink-0 text-emerald-600" />
                  <span className="text-emerald-700">Copiado!</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3 w-3 shrink-0" />
                  <span>Link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
