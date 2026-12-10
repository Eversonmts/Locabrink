import { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  Link2,
  PowerOff,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatBRL,
  formatShortDate,
  getPublicCatalogToyUrl,
  TOY_STATUS_META,
} from '../../lib/formatters';
import type { Toy, ToyStatus } from '../../types/database';
import { ToyMedia } from '../ui/ToyMedia';

interface ToyDetailModalProps {
  toy: Toy | null;
  onClose: () => void;
  onEdit: (toy: Toy) => void;
  onUpdateStatus: (toyId: string, nextStatus: ToyStatus) => void;
  onDelete: (toyId: string) => void;
}

export function ToyDetailModal({
  toy,
  onClose,
  onEdit,
  onUpdateStatus,
  onDelete,
}: ToyDetailModalProps) {
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);

  useEffect(() => {
    setSelectedPhotoIndex(0);
    setConfirmDelete(false);
    setCopiedPublicLink(false);
  }, [toy?.id]);

  if (!toy) return null;

  const statusMeta = TOY_STATUS_META[toy.status];
  const activePhoto = toy.photos[selectedPhotoIndex] ?? toy.photos[0];
  const weekendDiffPct =
    toy.price_weekday > 0
      ? Math.round(
          ((toy.price_weekend - toy.price_weekday) / toy.price_weekday) * 100,
        )
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="toy-detail-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>
                {toy.category}
                {toy.subcategory ? ` · ${toy.subcategory}` : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${statusMeta.colorClass}`}>
                {statusMeta.label}
              </span>
            </div>
            <h2
              id="toy-detail-title"
              className="mt-0.5 truncate font-display text-lg font-bold text-slate-900"
            >
              {toy.name}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Galeria de Fotos */}
            <div className="space-y-3">
              <div className="aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                <ToyMedia
                  src={activePhoto}
                  alt={toy.name}
                  category={toy.category}
                  className="h-full w-full"
                />
              </div>

              {toy.photos.length > 0 && (
                <div className="grid grid-cols-4 gap-2">
                  {toy.photos.map((photoUrl, idx) => {
                    const isActive = idx === selectedPhotoIndex;
                    return (
                      <button
                        key={`${photoUrl}-${idx}`}
                        type="button"
                        onClick={() => setSelectedPhotoIndex(idx)}
                        className={`aspect-[4/3] overflow-hidden rounded-lg border transition-colors ${
                          isActive
                            ? 'border-[#2563eb] ring-2 ring-[#2563eb]/20'
                            : 'border-slate-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={photoUrl}
                          alt={`${toy.name} foto ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Informações e Valores por Período */}
            <div className="flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500">
                    Valores de Locação por Período
                  </h3>

                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5">
                      <span className="block text-xs text-slate-500">
                        Segunda a Quinta
                      </span>
                      <span className="mt-1 block font-mono text-xl font-bold text-slate-900 tabular-nums">
                        {formatBRL(toy.price_weekday)}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        Tarifa dia útil
                      </span>
                    </div>

                    <div className="rounded-lg border border-[#2563eb]/25 bg-[#2563eb]/5 p-3.5">
                      <span className="block text-xs text-[#2563eb]">
                        Sexta a Domingo / Feriado
                      </span>
                      <span className="mt-1 block font-mono text-xl font-bold text-[#2563eb] tabular-nums">
                        {formatBRL(toy.price_weekend)}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-slate-600 tabular-nums">
                        {weekendDiffPct > 0
                          ? `+${weekendDiffPct}% sobre dia útil`
                          : 'Tarifa especial'}
                      </span>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-500">
                    Descrição e Especificações
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                    {toy.description ||
                      'Nenhuma descrição técnica cadastrada para este brinquedo.'}
                  </p>
                </div>

                {toy.included_items && toy.included_items.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5">
                    <h3 className="text-xs font-semibold text-slate-700">
                      Itens Inclusos / Kit do Brinquedo
                    </h3>
                    <ul className="mt-2 space-y-1 text-xs text-slate-700">
                      {toy.included_items.map((item, idx) => (
                        <li
                          key={`${item.name}-${idx}`}
                          className="flex items-center gap-2"
                        >
                          <span className="font-mono font-semibold text-[#2563eb] tabular-nums">
                            {item.quantity}x
                          </span>
                          <span>{item.name}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(Number(toy.purchase_price ?? 0) > 0 || toy.purchase_date) && (
                  <div className="rounded-lg border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700">
                        Investimento (ROI Interno)
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        {formatBRL(Number(toy.purchase_price ?? 0))}
                        {toy.purchase_date
                          ? ` · adquirido em ${formatShortDate(toy.purchase_date)}`
                          : ''}
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Cadastrado em {formatShortDate(toy.created_at)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Duração padrão: {toy.default_duration_hours ?? 4}h
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-slate-700 tabular-nums">
                      Estoque: {Math.max(0, Number(toy.stock_quantity ?? 1))} un.
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {toy.photos.length} foto(s)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          getPublicCatalogToyUrl(toy.name),
                        );
                        setCopiedPublicLink(true);
                        setTimeout(() => setCopiedPublicLink(false), 2500);
                      } catch {
                        setCopiedPublicLink(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#2563eb] hover:underline"
                  >
                    {copiedPublicLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Link copiado</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Copiar link público</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Ações Rápidas */}
              <div className="space-y-2.5 border-t border-slate-200 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEdit(toy);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] whitespace-nowrap"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Editar Brinquedo</span>
                  </button>

                  {toy.status !== 'available' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(toy.id, 'available')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Marcar Disponível</span>
                    </button>
                  )}

                  {toy.status !== 'maintenance' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(toy.id, 'maintenance')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Wrench className="h-3.5 w-3.5 text-amber-600" />
                      <span>Manutenção</span>
                    </button>
                  )}

                  {toy.status !== 'inactive' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(toy.id, 'inactive')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <PowerOff className="h-3.5 w-3.5" />
                      <span>Inativar</span>
                    </button>
                  )}
                </div>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#ef4444] hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Excluir do inventário</span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-3 py-2 text-xs">
                    <span className="font-medium text-[#ef4444]">
                      Confirmar exclusão permanente?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="font-medium text-slate-600 hover:text-slate-900"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDelete(toy.id);
                          onClose();
                        }}
                        className="rounded bg-[#ef4444] px-2.5 py-1 font-semibold text-white hover:bg-red-600"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
