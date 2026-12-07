import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Star, Trash2, UploadCloud, X } from 'lucide-react';
import {
  TOY_CATEGORIES,
  type Toy,
  type ToyFormValues,
  type ToyStatus,
} from '../../types/database';

interface ToyFormModalProps {
  isOpen: boolean;
  editingToy: Toy | null;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (values: ToyFormValues, newFiles: File[]) => Promise<void>;
}

interface PhotoSlot {
  id: string;
  previewUrl: string;
  file?: File;
}

const MAX_PHOTOS = 4;
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export function ToyFormModal({
  isOpen,
  editingToy,
  isSaving,
  onClose,
  onSubmit,
}: ToyFormModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>(TOY_CATEGORIES[0]);
  const [status, setStatus] = useState<ToyStatus>('available');
  const [priceWeekday, setPriceWeekday] = useState('280');
  const [priceWeekend, setPriceWeekend] = useState('390');
  const [defaultDurationHours, setDefaultDurationHours] = useState('4');
  const [photoSlots, setPhotoSlots] = useState<PhotoSlot[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    if (editingToy) {
      setName(editingToy.name);
      setDescription(editingToy.description ?? '');
      setCategory(editingToy.category);
      setStatus(editingToy.status);
      setPriceWeekday(String(editingToy.price_weekday));
      setPriceWeekend(String(editingToy.price_weekend));
      setDefaultDurationHours(String(editingToy.default_duration_hours ?? 4));
      setPhotoSlots(
        editingToy.photos.slice(0, MAX_PHOTOS).map((url, idx) => ({
          id: `existing-${idx}-${url}`,
          previewUrl: url,
        })),
      );
    } else {
      setName('');
      setDescription('');
      setCategory(TOY_CATEGORIES[0]);
      setStatus('available');
      setPriceWeekday('280');
      setPriceWeekend('390');
      setDefaultDurationHours('4');
      setPhotoSlots([]);
    }
    setErrors({});
    setSubmitError(null);
  }, [isOpen, editingToy]);

  useEffect(() => {
    return () => {
      photoSlots.forEach((slot) => {
        if (slot.file && slot.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(slot.previewUrl);
        }
      });
    };
  }, [photoSlots]);

  if (!isOpen) return null;

  const handleFilesAdded = (fileList: FileList | null) => {
    if (!fileList) return;
    const incoming = Array.from(fileList);
    const remainingSlots = MAX_PHOTOS - photoSlots.length;

    if (remainingSlots <= 0) {
      setErrors((prev) => ({
        ...prev,
        photos: 'Limite máximo de 4 fotos atingido.',
      }));
      return;
    }

    const nextSlots: PhotoSlot[] = [];
    for (const file of incoming.slice(0, remainingSlots)) {
      if (!file.type.startsWith('image/')) {
        setErrors((prev) => ({
          ...prev,
          photos: 'Selecione apenas arquivos de imagem (JPG, PNG, WEBP).',
        }));
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setErrors((prev) => ({
          ...prev,
          photos: `A imagem "${file.name}" excede o limite de 5 MB.`,
        }));
        continue;
      }

      nextSlots.push({
        id: `new-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        previewUrl: URL.createObjectURL(file),
        file,
      });
    }

    if (incoming.length > remainingSlots) {
      setErrors((prev) => ({
        ...prev,
        photos: `Apenas ${remainingSlots} foto(s) adicionada(s): o máximo é 4 fotos por brinquedo.`,
      }));
    } else if (nextSlots.length > 0) {
      setErrors((prev) => {
        const { photos: _, ...rest } = prev;
        return rest;
      });
    }

    if (nextSlots.length > 0) {
      setPhotoSlots((prev) => [...prev, ...nextSlots]);
    }
  };

  const handleRemovePhoto = (slotId: string) => {
    setPhotoSlots((prev) => {
      const target = prev.find((s) => s.id === slotId);
      if (target?.file && target.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((s) => s.id !== slotId);
    });
    setErrors((prev) => {
      const { photos: _, ...rest } = prev;
      return rest;
    });
  };

  const handleSetCover = (slotId: string) => {
    setPhotoSlots((prev) => {
      const target = prev.find((s) => s.id === slotId);
      if (!target) return prev;
      return [target, ...prev.filter((s) => s.id !== slotId)];
    });
  };

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};
    const trimmedName = name.trim();
    const weekdayVal = Number(priceWeekday);
    const weekendVal = Number(priceWeekend);
    const durationVal = Number(defaultDurationHours);

    if (trimmedName.length < 3) {
      nextErrors.name = 'Informe um nome com pelo menos 3 caracteres.';
    }
    if (!category.trim()) {
      nextErrors.category = 'Selecione uma categoria.';
    }
    if (Number.isNaN(weekdayVal) || weekdayVal <= 0) {
      nextErrors.priceWeekday = 'Informe um valor de dia útil maior que zero.';
    }
    if (Number.isNaN(weekendVal) || weekendVal <= 0) {
      nextErrors.priceWeekend =
        'Informe um valor de fim de semana maior que zero.';
    }
    if (
      Number.isNaN(durationVal) ||
      durationVal < 1 ||
      !Number.isInteger(durationVal)
    ) {
      nextErrors.defaultDurationHours =
        'Informe uma duração padrão inteira de pelo menos 1 hora.';
    }
    if (description.trim().length > 600) {
      nextErrors.description = 'A descrição deve ter no máximo 600 caracteres.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    const existingUrls = photoSlots
      .filter((s) => !s.file)
      .map((s) => s.previewUrl);
    const newFiles = photoSlots
      .map((s) => s.file)
      .filter((f): f is File => Boolean(f));

    try {
      await onSubmit(
        {
          name: name.trim(),
          description: description.trim(),
          category,
          price_weekday: Number(priceWeekday),
          price_weekend: Number(priceWeekend),
          default_duration_hours: Math.max(
            1,
            Math.round(Number(defaultDurationHours) || 4),
          ),
          status,
          photos: existingUrls,
        },
        newFiles,
      );
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar o brinquedo.',
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="toy-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="toy-form-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              {editingToy ? 'Editar Brinquedo' : 'Cadastrar Brinquedo'}
            </h2>
            <p className="text-xs text-slate-500">
              Preencha especificações, tarifas por período e até 4 fotos.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar formulário"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto p-6">
          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {submitError}
            </div>
          )}

          {/* Nome, Categoria e Status */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label
                htmlFor="toy-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Nome do Brinquedo *
              </label>
              <input
                id="toy-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Castelo Pula-Pula Imperial 4x4m"
                className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm text-slate-900 focus:outline-none ${
                  errors.name
                    ? 'border-[#ef4444] focus:border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.name && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.name}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="toy-category"
                className="block text-xs font-semibold text-slate-700"
              >
                Categoria *
              </label>
              <select
                id="toy-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                {TOY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.category}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="toy-status"
                className="block text-xs font-semibold text-slate-700"
              >
                Status Operacional *
              </label>
              <select
                id="toy-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ToyStatus)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                <option value="available">Disponível</option>
                <option value="rented">Em locação</option>
                <option value="maintenance">Manutenção</option>
                <option value="inactive">Inativo</option>
              </select>
            </div>
          </div>

          {/* Precificação Diferenciada e Duração Padrão */}
          <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
            <h3 className="font-display text-xs font-semibold text-slate-800">
              Precificação Diferenciada e Duração Padrão
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="price-weekday"
                  className="block text-xs font-medium text-slate-700"
                >
                  Segunda a Quinta — Dia Útil (R$) *
                </label>
                <input
                  id="price-weekday"
                  type="number"
                  min="0"
                  step="0.01"
                  value={priceWeekday}
                  onChange={(e) => setPriceWeekday(e.target.value)}
                  className={`mt-1.5 h-10 w-full rounded-lg border bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                    errors.priceWeekday
                      ? 'border-[#ef4444] focus:border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                {errors.priceWeekday && (
                  <p className="mt-1 text-xs text-[#ef4444]">
                    {errors.priceWeekday}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="price-weekend"
                  className="block text-xs font-medium text-slate-700"
                >
                  Sexta a Domingo / Feriado (R$) *
                </label>
                <input
                  id="price-weekend"
                  type="number"
                  min="0"
                  step="0.01"
                  value={priceWeekend}
                  onChange={(e) => setPriceWeekend(e.target.value)}
                  className={`mt-1.5 h-10 w-full rounded-lg border bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                    errors.priceWeekend
                      ? 'border-[#ef4444] focus:border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                {errors.priceWeekend && (
                  <p className="mt-1 text-xs text-[#ef4444]">
                    {errors.priceWeekend}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="default-duration-hours"
                  className="block text-xs font-medium text-slate-700"
                >
                  Duração Padrão da Locação (Horas) *
                </label>
                <input
                  id="default-duration-hours"
                  type="number"
                  min="1"
                  max="72"
                  step="1"
                  value={defaultDurationHours}
                  onChange={(e) => setDefaultDurationHours(e.target.value)}
                  className={`mt-1.5 h-10 w-full rounded-lg border bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                    errors.defaultDurationHours
                      ? 'border-[#ef4444] focus:border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                {errors.defaultDurationHours ? (
                  <p className="mt-1 text-xs text-[#ef4444]">
                    {errors.defaultDurationHours}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Padrão: 4 horas de evento
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Descrição */}
          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="toy-description"
                className="block text-xs font-semibold text-slate-700"
              >
                Descrição Técnica e Recomendações
              </label>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {description.length}/600
              </span>
            </div>
            <textarea
              id="toy-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Dimensões (C x L x A), capacidade de crianças, faixa etária e voltagem do motor..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
            {errors.description && (
              <p className="mt-1 text-xs text-[#ef4444]">{errors.description}</p>
            )}
          </div>

          {/* Upload de até 4 Fotos (Bucket toy-photos) */}
          <div>
            <div className="flex items-center justify-between">
              <span className="block text-xs font-semibold text-slate-700">
                Fotos do Brinquedo ({photoSlots.length}/{MAX_PHOTOS})
              </span>
              <span className="text-xs text-slate-500">
                Bucket: <code className="font-mono text-slate-700">toy-photos</code>
              </span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFilesAdded(e.dataTransfer.files);
              }}
              className={`mt-2 rounded-xl border border-dashed p-4 text-center transition-colors ${
                isDragging
                  ? 'border-[#2563eb] bg-[#2563eb]/5'
                  : 'border-slate-300 bg-slate-50/70'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                multiple
                onChange={(e) => {
                  handleFilesAdded(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />

              <div className="flex flex-col items-center gap-2">
                <UploadCloud className="h-6 w-6 text-[#2563eb]" />
                <p className="text-xs text-slate-600">
                  Arraste até 4 imagens aqui ou{' '}
                  <button
                    type="button"
                    disabled={photoSlots.length >= MAX_PHOTOS}
                    onClick={() => fileInputRef.current?.click()}
                    className="font-semibold text-[#2563eb] hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
                  >
                    selecione do computador
                  </button>
                </p>
                <p className="text-xs text-slate-400">
                  JPG, PNG ou WEBP até 5 MB por arquivo
                </p>
              </div>
            </div>

            {errors.photos && (
              <p className="mt-1.5 text-xs text-[#ef4444]">{errors.photos}</p>
            )}

            {photoSlots.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {photoSlots.map((slot, index) => (
                  <div
                    key={slot.id}
                    className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
                  >
                    <img
                      src={slot.previewUrl}
                      alt={`Prévia ${index + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />

                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-slate-900/70 px-2 py-1 text-white">
                      {index === 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#f59e0b]">
                          <Star className="h-3 w-3 fill-current" />
                          Capa
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetCover(slot.id)}
                          className="text-[11px] text-slate-200 hover:text-white"
                        >
                          Tornar capa
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(slot.id)}
                        aria-label={`Remover foto ${index + 1}`}
                        className="text-slate-200 hover:text-[#ef4444]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {Array.from({ length: MAX_PHOTOS - photoSlots.length }).map(
                  (_, emptyIdx) => (
                    <button
                      key={`empty-${emptyIdx}`}
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex aspect-[4/3] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-400 transition-colors hover:border-[#2563eb] hover:text-[#2563eb]"
                    >
                      <ImagePlus className="h-4 w-4" />
                      <span className="mt-1 text-[11px]">Adicionar</span>
                    </button>
                  ),
                )}
              </div>
            )}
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
                : editingToy
                  ? 'Salvar Alterações'
                  : 'Cadastrar Brinquedo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
