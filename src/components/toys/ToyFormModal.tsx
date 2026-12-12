import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Edit3,
  FolderCog,
  ImagePlus,
  PackagePlus,
  Plus,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  TeamPartner,
  Toy,
  ToyCategoryRecord,
  ToyFormValues,
  ToyIncludedItem,
  ToyStatus,
} from '../../types/database';

interface ToyFormModalProps {
  isOpen: boolean;
  editingToy: Toy | null;
  categories: ToyCategoryRecord[];
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (values: ToyFormValues, newFiles: File[]) => Promise<void>;
  onCreateCategory: (
    name: string,
    subcategories?: string[],
  ) => Promise<ToyCategoryRecord>;
  onUpdateCategory: (
    id: string,
    updates: { name?: string; subcategories?: string[]; display_order?: number },
  ) => Promise<ToyCategoryRecord>;
  onMoveCategoryOrder?: (
    id: string,
    direction: 'up' | 'down',
  ) => Promise<void> | void;
  onDeleteCategory: (id: string) => Promise<void>;
  onAddSubcategory: (
    categoryId: string,
    subcategoryName: string,
  ) => Promise<ToyCategoryRecord>;
  onRemoveSubcategory: (
    categoryId: string,
    subcategoryName: string,
  ) => Promise<ToyCategoryRecord>;
  partners?: TeamPartner[];
  futureBlockedCount?: number;
  onOpenAvailability?: (toy: Toy) => void;
}

interface PhotoSlot {
  id: string;
  previewUrl: string;
  file?: File;
}

interface IncludedItemRow {
  id: string;
  name: string;
  quantity: string;
}

const MAX_PHOTOS = 4;
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

const QUICK_KIT_PRESETS = [
  'Motor Soprador',
  'Extensão Elétrica 10m',
  'Lona de Proteção',
  'Pacote de Bolinhas Coloridas',
  'Kit Ancoragem / Estacas',
];

export function ToyFormModal({
  isOpen,
  editingToy,
  categories,
  isSaving,
  onClose,
  onSubmit,
  onCreateCategory,
  onUpdateCategory,
  onMoveCategoryOrder,
  onDeleteCategory,
  onAddSubcategory,
  onRemoveSubcategory,
  partners = [],
  futureBlockedCount = 0,
  onOpenAvailability,
}: ToyFormModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('');
  const [subcategory, setSubcategory] = useState<string>('');
  const [includedItems, setIncludedItems] = useState<IncludedItemRow[]>([]);
  const [status, setStatus] = useState<ToyStatus>('available');
  const [stockQuantity, setStockQuantity] = useState('1');
  const [ownerPartnerId, setOwnerPartnerId] = useState<string>('');
  const [partnerSharePercentage, setPartnerSharePercentage] = useState<string>('');
  const [priceWeekday, setPriceWeekday] = useState('280');
  const [priceWeekend, setPriceWeekend] = useState('390');
  const [defaultDurationHours, setDefaultDurationHours] = useState('4');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [photoSlots, setPhotoSlots] = useState<PhotoSlot[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Quick-add & Manage Categories/Subcategories state
  const [showNewCategoryInput, setShowNewCategoryInput] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);

  const [showNewSubcategoryInput, setShowNewSubcategoryInput] = useState(false);
  const [newSubcategoryName, setNewSubcategoryName] = useState('');
  const [isCreatingSubcategory, setIsCreatingSubcategory] = useState(false);

  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(
    null,
  );
  const [renamingCategoryValue, setRenamingCategoryValue] = useState('');
  const [categoryFeedback, setCategoryFeedback] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const defaultCategory = categories[0]?.name ?? 'Infláveis';

    if (editingToy) {
      setName(editingToy.name);
      setDescription(editingToy.description ?? '');
      setCategory(editingToy.category || defaultCategory);
      setSubcategory(editingToy.subcategory ?? '');
      const existingKit = Array.isArray(editingToy.included_items)
        ? editingToy.included_items.map((item, idx) => ({
            id: `kit-${idx}-${Date.now()}`,
            name: item.name,
            quantity: String(Math.max(1, Number(item.quantity) || 1)),
          }))
        : [];
      setIncludedItems(existingKit);
      setStatus(editingToy.status);
      setStockQuantity(String(Math.max(1, Number(editingToy.stock_quantity ?? 1))));
      setOwnerPartnerId(editingToy.owner_partner_id ?? '');
      setPartnerSharePercentage(
        editingToy.partner_share_percentage !== null &&
          editingToy.partner_share_percentage !== undefined
          ? String(editingToy.partner_share_percentage)
          : '',
      );
      setPriceWeekday(String(editingToy.price_weekday));
      setPriceWeekend(String(editingToy.price_weekend));
      setDefaultDurationHours(String(editingToy.default_duration_hours ?? 4));
      setPurchasePrice(
        editingToy.purchase_price !== null &&
          editingToy.purchase_price !== undefined
          ? String(editingToy.purchase_price)
          : '0',
      );
      setPurchaseDate(editingToy.purchase_date ?? '');
      setPhotoSlots(
        editingToy.photos
          .map((url) => url.trim())
          .filter((url) => url.startsWith('http'))
          .slice(0, MAX_PHOTOS)
          .map((url, idx) => ({
            id: `existing-${idx}-${url}`,
            previewUrl: url,
          })),
      );
    } else {
      setName('');
      setDescription('');
      setCategory(defaultCategory);
      setSubcategory('');
      setIncludedItems([
        {
          id: `kit-init-${Date.now()}`,
          name: 'Motor Soprador',
          quantity: '1',
        },
      ]);
      setStatus('available');
      setStockQuantity('1');
      setOwnerPartnerId('');
      setPartnerSharePercentage('');
      setPriceWeekday('280');
      setPriceWeekend('390');
      setDefaultDurationHours('4');
      setPurchasePrice('0');
      setPurchaseDate('');
      setPhotoSlots([]);
    }
    setErrors({});
    setSubmitError(null);
    setShowNewCategoryInput(false);
    setNewCategoryName('');
    setShowNewSubcategoryInput(false);
    setNewSubcategoryName('');
    setShowCategoryManager(false);
    setRenamingCategoryId(null);
    setCategoryFeedback(null);
    setCategoryError(null);
  }, [isOpen, editingToy]);

  const latestPhotoSlotsRef = useRef<PhotoSlot[]>([]);
  latestPhotoSlotsRef.current = photoSlots;

  useEffect(() => {
    return () => {
      latestPhotoSlotsRef.current.forEach((slot) => {
        if (slot.file && slot.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(slot.previewUrl);
        }
      });
    };
  }, []);

  const categoryOptions = useMemo(() => {
    const names = categories.map((c) => c.name);
    if (category && !names.some((n) => n.toLowerCase() === category.toLowerCase())) {
      return [...names, category];
    }
    return names;
  }, [categories, category]);

  const selectedCategoryRecord = useMemo(
    () =>
      categories.find(
        (c) => c.name.toLowerCase() === category.trim().toLowerCase(),
      ) ?? null,
    [categories, category],
  );

  const subcategoryOptions = useMemo(() => {
    const list = selectedCategoryRecord?.subcategories ?? [];
    if (
      subcategory &&
      !list.some((s) => s.toLowerCase() === subcategory.toLowerCase())
    ) {
      return [...list, subcategory];
    }
    return list;
  }, [selectedCategoryRecord, subcategory]);

  const partnerOwners = useMemo(
    () => partners.filter((p) => p.role === 'partner'),
    [partners],
  );
  const selectedOwnerPartner = useMemo(
    () => partnerOwners.find((p) => p.id === ownerPartnerId) ?? null,
    [partnerOwners, ownerPartnerId],
  );

  if (!isOpen) return null;

  const handleCreateNewCategory = async () => {
    setCategoryError(null);
    setCategoryFeedback(null);
    const trimmed = newCategoryName.trim();
    if (trimmed.length < 2) {
      setCategoryError('Informe um nome de categoria com pelo menos 2 caracteres.');
      return;
    }
    setIsCreatingCategory(true);
    try {
      const created = await onCreateCategory(trimmed);
      setCategory(created.name);
      setSubcategory('');
      setNewCategoryName('');
      setShowNewCategoryInput(false);
      setCategoryFeedback(`Categoria "${created.name}" salva no banco.`);
    } catch (err) {
      setCategoryError(
        err instanceof Error ? err.message : 'Erro ao criar categoria.',
      );
    } finally {
      setIsCreatingCategory(false);
    }
  };

  const handleCreateNewSubcategory = async () => {
    setCategoryError(null);
    setCategoryFeedback(null);
    if (!selectedCategoryRecord) {
      setCategoryError(
        'Salve ou selecione uma categoria cadastrada antes de adicionar subcategorias.',
      );
      return;
    }
    const trimmed = newSubcategoryName.trim();
    if (trimmed.length < 2) {
      setCategoryError('Informe um nome de subcategoria com pelo menos 2 caracteres.');
      return;
    }
    setIsCreatingSubcategory(true);
    try {
      await onAddSubcategory(selectedCategoryRecord.id, trimmed);
      setSubcategory(trimmed);
      setNewSubcategoryName('');
      setShowNewSubcategoryInput(false);
      setCategoryFeedback(`Subcategoria "${trimmed}" adicionada em ${selectedCategoryRecord.name}.`);
    } catch (err) {
      setCategoryError(
        err instanceof Error ? err.message : 'Erro ao criar subcategoria.',
      );
    } finally {
      setIsCreatingSubcategory(false);
    }
  };

  const handleRenameCategorySave = async (cat: ToyCategoryRecord) => {
    setCategoryError(null);
    setCategoryFeedback(null);
    const trimmed = renamingCategoryValue.trim();
    if (trimmed.length < 2) {
      setCategoryError('Informe um nome válido para a categoria.');
      return;
    }
    try {
      const updated = await onUpdateCategory(cat.id, { name: trimmed });
      if (category.toLowerCase() === cat.name.toLowerCase()) {
        setCategory(updated.name);
      }
      setRenamingCategoryId(null);
      setRenamingCategoryValue('');
      setCategoryFeedback(`Categoria renomeada para "${updated.name}".`);
    } catch (err) {
      setCategoryError(
        err instanceof Error ? err.message : 'Erro ao renomear categoria.',
      );
    }
  };

  const handleDeleteCategoryItem = async (cat: ToyCategoryRecord) => {
    setCategoryError(null);
    setCategoryFeedback(null);
    try {
      await onDeleteCategory(cat.id);
      if (category.toLowerCase() === cat.name.toLowerCase()) {
        const remaining = categories.filter((c) => c.id !== cat.id);
        setCategory(remaining[0]?.name ?? '');
        setSubcategory('');
      }
      setCategoryFeedback(`Categoria "${cat.name}" removida.`);
    } catch (err) {
      setCategoryError(
        err instanceof Error ? err.message : 'Erro ao excluir categoria.',
      );
    }
  };

  const handleAddKitRow = (presetName = '') => {
    setIncludedItems((prev) => [
      ...prev,
      {
        id: `kit-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        name: presetName,
        quantity: '1',
      },
    ]);
  };

  const handleUpdateKitRow = (
    rowId: string,
    field: 'name' | 'quantity',
    value: string,
  ) => {
    setIncludedItems((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row)),
    );
  };

  const handleRemoveKitRow = (rowId: string) => {
    setIncludedItems((prev) => prev.filter((row) => row.id !== rowId));
  };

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
    const stockVal = Number(stockQuantity);

    if (trimmedName.length < 3) {
      nextErrors.name = 'Informe um nome com pelo menos 3 caracteres.';
    }
    if (!category.trim()) {
      nextErrors.category = 'Selecione ou cadastre uma categoria.';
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
    if (Number.isNaN(stockVal) || stockVal < 1 || !Number.isInteger(stockVal)) {
      nextErrors.stockQuantity =
        'Informe uma quantidade inteira em estoque de pelo menos 1 unidade.';
    }
    const purchaseVal = Number(purchasePrice || 0);
    if (Number.isNaN(purchaseVal) || purchaseVal < 0) {
      nextErrors.purchasePrice =
        'O valor de aquisição não pode ser negativo.';
    }
    if (ownerPartnerId.trim() && partnerSharePercentage.trim() !== '') {
      const shareVal = Number(partnerSharePercentage);
      if (Number.isNaN(shareVal) || shareVal < 0 || shareVal > 100) {
        nextErrors.partnerSharePercentage =
          'Informe um repasse válido entre 0% e 100%.';
      }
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
    if (!validate()) {
      setSubmitError('Verifique os campos obrigatórios destacados em vermelho acima antes de salvar.');
      return;
    }

    const existingUrls = photoSlots
      .filter((s) => !s.file)
      .map((s) => s.previewUrl.trim())
      .filter((url) => url.startsWith('http'));
    const newFiles = photoSlots
      .map((s) => s.file)
      .filter((f): f is File => Boolean(f));

    const parsedKit: ToyIncludedItem[] = includedItems
      .map((row) => ({
        name: row.name.trim(),
        quantity: Math.max(1, Math.round(Number(row.quantity) || 1)),
      }))
      .filter((item) => item.name.length > 0);

    try {
      await onSubmit(
        {
          name: name.trim(),
          description: description.trim(),
          category: category.trim(),
          subcategory: subcategory.trim() || null,
          included_items: parsedKit,
          price_weekday: Number(priceWeekday),
          price_weekend: Number(priceWeekend),
          default_duration_hours: Math.max(
            1,
            Math.round(Number(defaultDurationHours) || 4),
          ),
          purchase_price: Math.max(0, Number(purchasePrice) || 0),
          purchase_date: purchaseDate.trim() || null,
          owner_partner_id: ownerPartnerId.trim() || null,
          partner_share_percentage:
            ownerPartnerId.trim() && partnerSharePercentage.trim() !== ''
              ? Number(Number(partnerSharePercentage).toFixed(2))
              : null,
          stock_quantity: Math.max(1, Math.round(Number(stockQuantity) || 1)),
          display_order: editingToy?.display_order,
          status,
          photos: existingUrls,
        },
        newFiles,
      );
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error && err.message.trim()
          ? err.message
          : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
            ? String((err as { message: string }).message)
            : 'Não foi possível salvar o brinquedo.';
      setSubmitError(msg);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="toy-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="toy-form-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              {editingToy ? 'Editar Brinquedo' : 'Cadastrar Brinquedo'}
            </h2>
            <p className="text-xs text-slate-500">
              Preencha categoria/subcategoria, itens inclusos no kit, tarifas e até 4 fotos.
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

          {/* Nome, Categoria, Subcategoria e Status */}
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
                placeholder="Ex: Piscina de Bolinhas Inflável 4x4m"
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

            {/* Campo Categoria Dinâmico + Nova Categoria + Gerenciar */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="toy-category"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Categoria *
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewCategoryInput((v) => !v);
                      setCategoryError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:underline"
                  >
                    <Plus className="h-3 w-3" />
                    <span>+ Nova Categoria</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCategoryManager((v) => !v)}
                    title="Gerenciar categorias e subcategorias"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
                  >
                    <FolderCog className="h-3 w-3" />
                    <span>Editar</span>
                  </button>
                </div>
              </div>

              <select
                id="toy-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setSubcategory('');
                }}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {showNewCategoryInput && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-[#2563eb]/30 bg-[#2563eb]/5 p-2">
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Nome da nova categoria..."
                    className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isCreatingCategory}
                    onClick={() => void handleCreateNewCategory()}
                    className="h-8 shrink-0 rounded-md bg-[#2563eb] px-2.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
                  >
                    {isCreatingCategory ? '...' : 'Salvar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewCategoryInput(false);
                      setNewCategoryName('');
                    }}
                    aria-label="Cancelar nova categoria"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {errors.category && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.category}</p>
              )}
            </div>

            {/* Campo Subcategoria Dinâmico + Nova Subcategoria */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="toy-subcategory"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Subcategoria
                </label>
                {selectedCategoryRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewSubcategoryInput((v) => !v);
                      setCategoryError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:underline"
                  >
                    <Plus className="h-3 w-3" />
                    <span>+ Nova Subcategoria</span>
                  </button>
                )}
              </div>

              <select
                id="toy-subcategory"
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              >
                <option value="">Sem subcategoria</option>
                {subcategoryOptions.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>

              {showNewSubcategoryInput && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50/70 p-2">
                  <input
                    type="text"
                    value={newSubcategoryName}
                    onChange={(e) => setNewSubcategoryName(e.target.value)}
                    placeholder={`Subcategoria em ${selectedCategoryRecord?.name}...`}
                    className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isCreatingSubcategory}
                    onClick={() => void handleCreateNewSubcategory()}
                    className="h-8 shrink-0 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {isCreatingSubcategory ? '...' : 'Salvar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewSubcategoryInput(false);
                      setNewSubcategoryName('');
                    }}
                    aria-label="Cancelar nova subcategoria"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {categoryFeedback && (
              <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                {categoryFeedback}
              </div>
            )}
            {categoryError && (
              <div
                role="alert"
                className="sm:col-span-2 rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-3 py-2 text-xs font-medium text-[#ef4444]"
              >
                {categoryError}
              </div>
            )}

            {/* Mini-gerenciador inline de Categorias / Subcategorias */}
            {showCategoryManager && (
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    Gerenciar Categorias e Subcategorias ({categories.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCategoryManager(false)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-900"
                  >
                    Fechar
                  </button>
                </div>

                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {categories.map((cat, catIdx) => {
                    const isRenaming = renamingCategoryId === cat.id;
                    return (
                      <div
                        key={cat.id}
                        className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          {isRenaming ? (
                            <div className="flex flex-1 items-center gap-1.5">
                              <input
                                type="text"
                                value={renamingCategoryValue}
                                onChange={(e) =>
                                  setRenamingCategoryValue(e.target.value)
                                }
                                className="h-7 flex-1 rounded border border-slate-300 px-2 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => void handleRenameCategorySave(cat)}
                                aria-label="Confirmar nome"
                                className="flex h-7 w-7 items-center justify-center rounded bg-emerald-600 text-white"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingCategoryId(null)}
                                aria-label="Cancelar edição"
                                className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-slate-500"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-2">
                                <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-100 font-mono text-[10px] font-bold text-slate-600 tabular-nums">
                                  {catIdx + 1}º
                                </span>
                                <span className="font-semibold text-slate-900">
                                  {cat.name}
                                </span>
                              </div>
                              <div className="flex items-center gap-1">
                                {onMoveCategoryOrder && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={catIdx === 0}
                                      onClick={() =>
                                        void onMoveCategoryOrder(cat.id, 'up')
                                      }
                                      title="Subir categoria"
                                      aria-label={`Subir categoria ${cat.name}`}
                                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                                    >
                                      <ArrowUp className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={catIdx === categories.length - 1}
                                      onClick={() =>
                                        void onMoveCategoryOrder(cat.id, 'down')
                                      }
                                      title="Descer categoria"
                                      aria-label={`Descer categoria ${cat.name}`}
                                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                                    >
                                      <ArrowDown className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingCategoryId(cat.id);
                                    setRenamingCategoryValue(cat.name);
                                  }}
                                  aria-label={`Renomear ${cat.name}`}
                                  className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-[#2563eb]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCategoryItem(cat)}
                                  aria-label={`Excluir ${cat.name}`}
                                  className="rounded p-1 text-slate-500 hover:bg-[#ef4444]/10 hover:text-[#ef4444]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {cat.subcategories.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {cat.subcategories.map((sub) => (
                              <span
                                key={sub}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                              >
                                <span>{sub}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onRemoveSubcategory(cat.id, sub).then(
                                      () => {
                                        if (subcategory === sub) setSubcategory('');
                                      },
                                    )
                                  }
                                  aria-label={`Remover subcategoria ${sub}`}
                                  className="text-slate-400 hover:text-[#ef4444]"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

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

            <div>
              <label
                htmlFor="toy-stock-quantity"
                className="block text-xs font-semibold text-slate-700"
              >
                Quantidade Total em Estoque *
              </label>
              <input
                id="toy-stock-quantity"
                type="number"
                min="1"
                step="1"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                className={`mt-1.5 h-10 w-full rounded-lg border bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                  errors.stockQuantity
                    ? 'border-[#ef4444] focus:border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.stockQuantity ? (
                <p className="mt-1 text-xs text-[#ef4444]">
                  {errors.stockQuantity}
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-slate-500">
                  Ex.: 1 para inflável único, ou 10 para jogos de mesas/cadeiras.
                </p>
              )}
            </div>

            <div className="sm:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="toy-owner-partner"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Proprietário do Brinquedo
                </label>
                <select
                  id="toy-owner-partner"
                  value={ownerPartnerId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setOwnerPartnerId(nextId);
                    if (!nextId) setPartnerSharePercentage('');
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                >
                  <option value="">LocaBrink (Próprio)</option>
                  {partnerOwners.map((partner) => (
                    <option key={partner.id} value={partner.id}>
                      {partner.name} · Parceiro (padrão {partner.commission_percentage}%)
                      {!partner.active ? ' [Inativo]' : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  Brinquedos de parceiros ficam disponíveis no catálogo da LocaBrink e no Portal do Parceiro.
                </p>
              </div>

              {selectedOwnerPartner && (
                <div>
                  <label
                    htmlFor="toy-partner-share-pct"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Repasse específico deste brinquedo (%)
                  </label>
                  <input
                    id="toy-partner-share-pct"
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={partnerSharePercentage}
                    onChange={(e) => setPartnerSharePercentage(e.target.value)}
                    placeholder={`Padrão do parceiro: ${selectedOwnerPartner.commission_percentage}%`}
                    className={`mt-1.5 h-10 w-full rounded-lg border bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                      errors.partnerSharePercentage
                        ? 'border-[#ef4444] focus:border-[#ef4444]'
                        : 'border-slate-200 focus:border-[#2563eb]'
                    }`}
                  />
                  {errors.partnerSharePercentage ? (
                    <p className="mt-1 text-xs text-[#ef4444]">
                      {errors.partnerSharePercentage}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Opcional. Se vazio, aplica {selectedOwnerPartner.commission_percentage}% quando alugado pela LocaBrink (locação direta do parceiro = 0%).
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Seção: Itens Inclusos / Kit do Brinquedo */}
          <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-1.5 font-display text-xs font-semibold text-slate-800">
                  <PackagePlus className="h-4 w-4 text-[#2563eb]" />
                  <span>Itens Inclusos / Kit do Brinquedo</span>
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Componentes que acompanham o equipamento (exibidos no catálogo e conferidos no transporte).
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleAddKitRow()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#2563eb]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#2563eb] hover:bg-[#2563eb]/5"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>+ Adicionar Item</span>
              </button>
            </div>

            {includedItems.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-3 text-center text-xs text-slate-500">
                Nenhum item incluso cadastrado ainda. Clique em &ldquo;+ Adicionar Item&rdquo; ou use um atalho abaixo.
              </p>
            ) : (
              <div className="space-y-2">
                {includedItems.map((row, index) => (
                  <div
                    key={row.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2"
                  >
                    <div className="min-w-0 flex-1">
                      <input
                        type="text"
                        aria-label={`Nome do item ${index + 1}`}
                        value={row.name}
                        onChange={(e) =>
                          handleUpdateKitRow(row.id, 'name', e.target.value)
                        }
                        placeholder="Ex: Motor Soprador, Pacote de Bolinhas Coloridas..."
                        className="h-9 w-full rounded-md border border-slate-200 px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none sm:text-sm"
                      />
                    </div>
                    <div className="w-20 shrink-0">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        aria-label={`Quantidade do item ${index + 1}`}
                        value={row.quantity}
                        onChange={(e) =>
                          handleUpdateKitRow(row.id, 'quantity', e.target.value)
                        }
                        className="h-9 w-full rounded-md border border-slate-200 px-2 text-center font-mono text-xs text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none sm:text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveKitRow(row.id)}
                      aria-label={`Remover item ${index + 1}`}
                      title="Remover item"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:border-[#ef4444]/40 hover:bg-[#ef4444]/5 hover:text-[#ef4444]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-medium text-slate-500">
                Atalhos:
              </span>
              {QUICK_KIT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleAddKitRow(preset)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-[#2563eb]/40 hover:text-[#2563eb]"
                >
                  + {preset}
                </button>
              ))}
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

          {/* Investimento / ROI do Ativo (Uso Interno) */}
          <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-xs font-semibold text-slate-800">
                Investimento &amp; ROI do Brinquedo (Controle Interno)
              </h3>
              <span className="text-[11px] text-slate-500">
                Não exibido no catálogo público
              </span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="toy-purchase-price"
                  className="block text-xs font-medium text-slate-700"
                >
                  Valor de Compra / Investimento (R$)
                </label>
                <input
                  id="toy-purchase-price"
                  type="number"
                  min="0"
                  step="0.01"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  placeholder="0.00"
                  className={`mt-1.5 h-10 w-full rounded-lg border bg-white px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                    errors.purchasePrice
                      ? 'border-[#ef4444] focus:border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                {errors.purchasePrice ? (
                  <p className="mt-1 text-xs text-[#ef4444]">
                    {errors.purchasePrice}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Usado para calcular payback e retorno no painel financeiro.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="toy-purchase-date"
                  className="block text-xs font-medium text-slate-700"
                >
                  Data de Aquisição
                </label>
                <input
                  id="toy-purchase-date"
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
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

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {submitError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 pt-4">
            <div>
              {editingToy && onOpenAvailability && (
                <button
                  type="button"
                  onClick={() => onOpenAvailability(editingToy)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    futureBlockedCount > 0
                      ? 'border-[#ef4444]/35 bg-[#ef4444]/5 text-[#b91c1c] hover:bg-[#ef4444]/10'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Disponibilidade</span>
                  {futureBlockedCount > 0 && (
                    <span className="rounded bg-[#ef4444]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#b91c1c] tabular-nums">
                      {futureBlockedCount}{' '}
                      {futureBlockedCount === 1
                        ? 'dia bloqueado'
                        : 'dias bloqueados'}
                    </span>
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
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
          </div>
        </form>
      </div>
    </div>
  );
}
