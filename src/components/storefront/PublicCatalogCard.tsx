import { useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Link2,
  ShoppingCart,
  Zap,
} from 'lucide-react';
import {
  extractToyDimensions,
  formatBRL,
  getPublicCatalogToyUrl,
} from '../../lib/formatters';
import type { RentalPricingSummary } from '../../lib/rentalScheduling';
import type { Toy } from '../../types/database';
import { ToyMedia } from '../ui/ToyMedia';

interface PublicCatalogCardProps {
  toy: Toy;
  pricing: RentalPricingSummary;
  isAvailable: boolean;
  unavailableReason?: string;
  isInCart: boolean;
  onAddToCart: (toyId: string) => void;
  onReserveNow: (toyId: string) => void;
  onViewDetails: (toy: Toy) => void;
}

export function PublicCatalogCard({
  toy,
  pricing,
  isAvailable,
  unavailableReason,
  isInCart,
  onAddToCart,
  onReserveNow,
  onViewDetails,
}: PublicCatalogCardProps) {
  const photos = toy.photos.slice(0, 4);
  const [activeIndex, setActiveIndex] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  const safeIndex = photos.length > 0 ? activeIndex % photos.length : 0;
  const activePhoto = photos[safeIndex];
  const dimensions = extractToyDimensions(toy);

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
  const periodLabel = periodLabelParts.join(' · ') || 'Diária no período';

  return (
    <article
      style={
        isInCart
          ? {
              borderColor: 'var(--brand-primary, #2563eb)',
              boxShadow: '0 0 0 2px var(--brand-primary-soft, rgba(37,99,235,0.15))',
            }
          : undefined
      }
      className={`group flex flex-col overflow-hidden rounded-xl border bg-white transition-all duration-200 ${
        isInCart
          ? ''
          : isAvailable
            ? 'border-slate-200 hover:-translate-y-0.5 hover:border-slate-300'
            : 'border-[#ef4444]/30 bg-slate-50/40'
      }`}
    >
      {/* Carrossel / Galeria de até 4 fotos (clique abre página individual) */}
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
        className="relative aspect-[4/3] w-full cursor-pointer overflow-hidden border-b border-slate-100 bg-slate-100"
      >
        <ToyMedia
          src={activePhoto}
          alt={toy.name}
          category={toy.category}
          className={`h-full w-full ${!isAvailable ? 'grayscale-[35%] opacity-85' : ''}`}
        />

        {!isAvailable && (
          <div className="absolute top-3 left-3 rounded bg-[#ef4444] px-2.5 py-1 text-[11px] font-bold tracking-wider text-white uppercase shadow-sm">
            INDISPONÍVEL
          </div>
        )}

        {photos.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Foto anterior"
              className="absolute top-1/2 left-2.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm transition-opacity hover:bg-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Próxima foto"
              className="absolute top-1/2 right-2.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm transition-opacity hover:bg-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <div className="absolute inset-x-0 bottom-2.5 flex items-center justify-center gap-1.5">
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
                      ? 'w-5 bg-white'
                      : 'w-1.5 bg-white/60 hover:bg-white/90'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Corpo do Card */}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-medium tracking-wide text-slate-500">
            {toy.category}
            {toy.subcategory ? ` · ${toy.subcategory}` : ''} · {dimensions}
          </span>
          <span
            className={`shrink-0 font-semibold ${
              isAvailable ? 'text-emerald-700' : 'text-[#ef4444]'
            }`}
          >
            {isAvailable ? 'Disponível' : 'INDISPONÍVEL'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onViewDetails(toy)}
          className="mt-1.5 text-left font-display text-base font-semibold text-slate-900 hover:text-[#2563eb]"
        >
          {toy.name}
        </button>

        <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-slate-600">
          {toy.description ||
            'Equipamento higienizado com motor soprador e acompanhamento de montagem.'}
        </p>

        {(toy.included_items?.length ?? 0) > 0 && (
          <p className="mt-2 truncate text-[11px] font-medium text-slate-500">
            <span className="font-semibold text-slate-700">Acompanha:</span>{' '}
            {toy.included_items!
              .map((item) => `${item.quantity}x ${item.name}`)
              .join(', ')}
          </p>
        )}

        {!isAvailable && unavailableReason && (
          <p className="mt-2 text-xs font-medium text-[#ef4444]">
            {unavailableReason}
          </p>
        )}

        {/* Preço Dinâmico + Links Secundários */}
        <div className="mt-auto border-t border-slate-100 pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="block text-xs text-slate-500">
                {periodLabel}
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
                <span className="mt-1 inline-flex rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 tabular-nums">
                  Economia de {formatBRL(pricing.discountAmount)} ({pricing.totalDays} datas)
                </span>
              )}
            </div>

            <div className="text-right font-mono text-[11px] text-slate-500 tabular-nums">
              <div>Seg–Qui: {formatBRL(toy.price_weekday)}</div>
              <div>Sex–Dom: {formatBRL(toy.price_weekend)}</div>
            </div>
          </div>

          {/* Botão 1: Adicionar ao Carrinho | Botão 2: Reservar Agora */}
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={!isAvailable}
              onClick={() => onAddToCart(toy.id)}
              style={
                !isInCart
                  ? {
                      borderColor: 'var(--brand-primary-border, rgba(37,99,235,0.35))',
                      backgroundColor: 'var(--brand-primary-soft, rgba(37,99,235,0.06))',
                      color: 'var(--brand-primary, #2563eb)',
                    }
                  : undefined
              }
              className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${
                isInCart
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                  : ''
              }`}
            >
              {isInCart ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>No Carrinho</span>
                </>
              ) : (
                <>
                  <ShoppingCart className="h-3.5 w-3.5 shrink-0" />
                  <span>Adicionar ao Carrinho</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!isAvailable}
              onClick={() => onReserveNow(toy.id)}
              style={
                isAvailable
                  ? {
                      backgroundColor: 'var(--brand-primary, #2563eb)',
                      color: 'var(--brand-primary-contrast, #ffffff)',
                    }
                  : undefined
              }
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-opacity hover:opacity-95 whitespace-nowrap disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" />
              <span>{isAvailable ? 'Reservar Agora' : 'INDISPONÍVEL'}</span>
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
            <button
              type="button"
              onClick={() => onViewDetails(toy)}
              className="inline-flex items-center gap-1 font-medium hover:text-[#2563eb]"
            >
              <Eye className="h-3 w-3" />
              <span>Ver detalhes do brinquedo</span>
            </button>

            <button
              type="button"
              onClick={handleCopyDirectLink}
              className="inline-flex items-center gap-1 font-medium hover:text-[#2563eb]"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  <span className="text-emerald-700">Link copiado!</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3 w-3" />
                  <span>Copiar Link Direto</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
