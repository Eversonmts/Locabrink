import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  LayoutGrid,
  Plus,
  Search,
  TableProperties,
  Wrench,
} from 'lucide-react';
import type { DesiredToyUnavailableBlock } from '../../hooks/useToyUnavailableDates';
import { formatBRL, TOY_STATUS_META } from '../../lib/formatters';
import { getTodayLocalDateStr } from '../../lib/rentalScheduling';
import {
  type Rental,
  type TeamPartner,
  type Toy,
  type ToyCategoryRecord,
  type ToyFormValues,
  type ToyStatus,
  type ToyUnavailableDate,
} from '../../types/database';
import { ToyAvailabilityModal } from '../toys/ToyAvailabilityModal';
import { ToyDetailModal } from '../toys/ToyDetailModal';
import { ToyFormModal } from '../toys/ToyFormModal';
import { ToyMedia } from '../ui/ToyMedia';

interface InventoryViewProps {
  toys: Toy[];
  categories: ToyCategoryRecord[];
  isLoading?: boolean;
  isSaving?: boolean;
  error?: string | null;
  onClearError?: () => void;
  onCreateToy: (values: ToyFormValues, newFiles: File[]) => Promise<Toy>;
  onUpdateToy: (
    id: string,
    values: ToyFormValues,
    newFiles: File[],
  ) => Promise<Toy>;
  onToggleToyStatus: (toyId: string, nextStatus: ToyStatus) => Promise<void> | void;
  onMoveToyOrder: (toyId: string, direction: 'up' | 'down') => Promise<void> | void;
  onDeleteToy: (toyId: string) => Promise<void> | void;
  onCreateCategory: (
    name: string,
    subcategories?: string[],
  ) => Promise<ToyCategoryRecord>;
  onUpdateCategory: (
    id: string,
    updates: { name?: string; subcategories?: string[]; display_order?: number },
  ) => Promise<ToyCategoryRecord>;
  onMoveCategoryOrder: (
    id: string,
    direction: 'up' | 'down',
  ) => Promise<void> | void;
  onSetCategoryDisplayOrder?: (
    id: string,
    displayOrder: number,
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
  externalCreateOpen?: boolean;
  onCloseExternalCreate?: () => void;
  rentals?: Rental[];
  partners?: TeamPartner[];
  unavailableDates?: ToyUnavailableDate[];
  isSavingAvailability?: boolean;
  onSaveToyAvailability?: (
    toyId: string,
    desiredBlocks: DesiredToyUnavailableBlock[],
  ) => Promise<unknown>;
}

type StatusFilter = 'all' | ToyStatus;

const PAGE_SIZE = 12;

export function InventoryView({
  toys,
  categories,
  isLoading = false,
  isSaving = false,
  error = null,
  onClearError,
  onCreateToy,
  onUpdateToy,
  onToggleToyStatus,
  onMoveToyOrder,
  onDeleteToy,
  onCreateCategory,
  onUpdateCategory,
  onMoveCategoryOrder,
  onSetCategoryDisplayOrder,
  onDeleteCategory,
  onAddSubcategory,
  onRemoveSubcategory,
  externalCreateOpen = false,
  onCloseExternalCreate,
  rentals = [],
  partners = [],
  unavailableDates = [],
  isSavingAvailability = false,
  onSaveToyAvailability,
}: InventoryViewProps) {
  const partnerMap = useMemo(
    () => new Map(partners.map((p) => [p.id, p])),
    [partners],
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [subcategoryFilter, setSubcategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [currentPage, setCurrentPage] = useState(1);

  const [detailToy, setDetailToy] = useState<Toy | null>(null);
  const [editingToy, setEditingToy] = useState<Toy | null>(null);
  const [availabilityToy, setAvailabilityToy] = useState<Toy | null>(null);
  const [localFormOpen, setLocalFormOpen] = useState(false);
  const [showCategoryOrderPanel, setShowCategoryOrderPanel] = useState(false);
  const [orderDrafts, setOrderDrafts] = useState<Record<string, string>>({});

  const isFormOpen = localFormOpen || externalCreateOpen;

  const futureBlockedCountByToyId = useMemo(() => {
    const today = getTodayLocalDateStr();
    const map = new Map<string, number>();
    for (const block of unavailableDates) {
      if (block.blocked_date >= today) {
        map.set(block.toy_id, (map.get(block.toy_id) ?? 0) + 1);
      }
    }
    return map;
  }, [unavailableDates]);

  const categoryOrderIndex = useMemo(() => {
    const map = new Map<string, number>();
    categories.forEach((cat, idx) => {
      map.set(cat.name.trim().toLowerCase(), idx);
    });
    return map;
  }, [categories]);

  const toyPositionInCategory = useMemo(() => {
    const grouped = new Map<string, Toy[]>();
    toys.forEach((t) => {
      const key = t.category.trim().toLowerCase();
      const bucket = grouped.get(key) ?? [];
      bucket.push(t);
      grouped.set(key, bucket);
    });
    const positionMap = new Map<
      string,
      { index: number; total: number; canMoveUp: boolean; canMoveDown: boolean }
    >();
    grouped.forEach((bucket) => {
      const sorted = [...bucket].sort((a, b) => {
        const diff = Number(a.display_order ?? 0) - Number(b.display_order ?? 0);
        if (diff !== 0) return diff;
        return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
      });
      sorted.forEach((t, idx) => {
        positionMap.set(t.id, {
          index: idx,
          total: sorted.length,
          canMoveUp: idx > 0,
          canMoveDown: idx < sorted.length - 1,
        });
      });
    });
    return positionMap;
  }, [toys]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: toys.length,
      available: 0,
      rented: 0,
      maintenance: 0,
      inactive: 0,
    };
    toys.forEach((t) => {
      counts[t.status] += 1;
    });
    return counts;
  }, [toys]);

  const filteredToys = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = toys.filter((toy) => {
      const matchesStatus =
        statusFilter === 'all' || toy.status === statusFilter;
      const matchesCategory =
        categoryFilter === 'all' || toy.category === categoryFilter;
      const matchesSubcategory =
        subcategoryFilter === 'all' ||
        (toy.subcategory ?? '') === subcategoryFilter;
      const matchesQuery =
        !query ||
        toy.name.toLowerCase().includes(query) ||
        toy.category.toLowerCase().includes(query) ||
        (toy.subcategory ?? '').toLowerCase().includes(query) ||
        (toy.description ?? '').toLowerCase().includes(query) ||
        (toy.included_items ?? []).some((item) =>
          item.name.toLowerCase().includes(query),
        );
      return (
        matchesStatus && matchesCategory && matchesSubcategory && matchesQuery
      );
    });

    return [...filtered].sort((a, b) => {
      const catIdxA = categoryOrderIndex.get(a.category.trim().toLowerCase()) ?? 9999;
      const catIdxB = categoryOrderIndex.get(b.category.trim().toLowerCase()) ?? 9999;
      if (catIdxA !== catIdxB) return catIdxA - catIdxB;
      const orderDiff = Number(a.display_order ?? 0) - Number(b.display_order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
    });
  }, [
    toys,
    statusFilter,
    categoryFilter,
    subcategoryFilter,
    search,
    categoryOrderIndex,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredToys.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedToys = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredToys.slice(start, start + PAGE_SIZE);
  }, [filteredToys, safePage]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(categories.map((c) => c.name));
    toys.forEach((t) => {
      if (t.category) set.add(t.category);
    });
    return Array.from(set);
  }, [categories, toys]);

  const availableSubcategories = useMemo(() => {
    if (categoryFilter === 'all') return [];
    const matchedCategory = categories.find(
      (c) => c.name.toLowerCase() === categoryFilter.toLowerCase(),
    );
    const set = new Set<string>(matchedCategory?.subcategories ?? []);
    toys.forEach((t) => {
      if (t.category === categoryFilter && t.subcategory) {
        set.add(t.subcategory);
      }
    });
    return Array.from(set);
  }, [categories, categoryFilter, toys]);

  const openCreateModal = () => {
    setEditingToy(null);
    setLocalFormOpen(true);
  };

  const openEditModal = (toy: Toy) => {
    setEditingToy(toy);
    setLocalFormOpen(true);
  };

  const closeFormModal = () => {
    setLocalFormOpen(false);
    setEditingToy(null);
    onCloseExternalCreate?.();
  };

  const handleFormSubmit = async (values: ToyFormValues, newFiles: File[]) => {
    if (editingToy) {
      await onUpdateToy(editingToy.id, values, newFiles);
    } else {
      await onCreateToy(values, newFiles);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Gestão de Inventário de Brinquedos
          </h1>
          <p className="mt-1 text-sm text-slate-600 tabular-nums">
            {toys.length} brinquedos cadastrados · tarifas por dia útil e fim de semana.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowCategoryOrderPanel((v) => !v)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              showCategoryOrderPanel
                ? 'border-[#2563eb] bg-[#2563eb]/10 text-[#2563eb]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span>Ordenar Categorias</span>
          </button>

          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Visualização em grade"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'grid'
                  ? 'bg-[#2563eb] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Visualização em tabela"
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-[#2563eb] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <TableProperties className="h-3.5 w-3.5" />
              <span>Tabela</span>
            </button>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Adicionar</span>
          </button>
        </div>
      </div>

      {showCategoryOrderPanel && (
        <section
          aria-label="Ordenar categorias no catálogo"
          className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Ordem das Categorias no Catálogo Público
              </h2>
              <p className="text-xs text-slate-500">
                Defina a sequência exata das seções em /catalogo usando as setas ou o número da posição.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCategoryOrderPanel(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Fechar
            </button>
          </div>

          {categories.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
              Nenhuma categoria cadastrada ainda.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {categories.map((cat, idx) => {
                const toyCount = toys.filter(
                  (t) =>
                    t.category.trim().toLowerCase() ===
                    cat.name.trim().toLowerCase(),
                ).length;
                const draftVal =
                  orderDrafts[cat.id] ?? String(cat.display_order ?? idx);
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-5 w-6 shrink-0 items-center justify-center rounded bg-[#2563eb]/10 font-mono text-[11px] font-bold text-[#2563eb] tabular-nums">
                          {idx + 1}º
                        </span>
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {cat.name}
                        </span>
                      </div>
                      <span className="mt-0.5 block text-[11px] text-slate-500 tabular-nums">
                        {toyCount} produto(s)
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        aria-label={`Ordem da categoria ${cat.name}`}
                        value={draftVal}
                        onChange={(e) =>
                          setOrderDrafts((prev) => ({
                            ...prev,
                            [cat.id]: e.target.value,
                          }))
                        }
                        onBlur={() => {
                          const parsed = Math.max(
                            0,
                            Math.round(Number(draftVal) || 0),
                          );
                          setOrderDrafts((prev) => {
                            const copy = { ...prev };
                            delete copy[cat.id];
                            return copy;
                          });
                          if (
                            onSetCategoryDisplayOrder &&
                            parsed !== Number(cat.display_order ?? idx)
                          ) {
                            void onSetCategoryDisplayOrder(cat.id, parsed);
                          }
                        }}
                        className="h-7 w-12 rounded border border-slate-200 bg-white px-1.5 text-center font-mono text-xs text-slate-800 tabular-nums focus:border-[#2563eb] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={idx === 0 || isSaving}
                        onClick={() => void onMoveCategoryOrder(cat.id, 'up')}
                        title="Subir categoria"
                        aria-label={`Subir ${cat.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === categories.length - 1 || isSaving}
                        onClick={() => void onMoveCategoryOrder(cat.id, 'down')}
                        title="Descer categoria"
                        aria-label={`Descer ${cat.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
        >
          <span>{error}</span>
          {onClearError && (
            <button
              type="button"
              onClick={onClearError}
              className="underline hover:no-underline"
            >
              Dispensar
            </button>
          )}
        </div>
      )}

      {/* Barra de Filtros e Busca */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div
          role="tablist"
          aria-label="Filtrar brinquedos por status"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
        >
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'available', label: 'Disponível' },
              { id: 'rented', label: 'Em locação' },
              { id: 'maintenance', label: 'Manutenção' },
              { id: 'inactive', label: 'Inativo' },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setStatusFilter(tab.id);
                  setCurrentPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                  active
                    ? 'bg-[#2563eb] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {tab.label} ({statusCounts[tab.id]})
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <select
            aria-label="Filtrar por categoria"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setSubcategoryFilter('all');
              setCurrentPage(1);
            }}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-[#2563eb] focus:outline-none"
          >
            <option value="all">Todas as categorias</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {availableSubcategories.length > 0 && (
            <select
              aria-label="Filtrar por subcategoria"
              value={subcategoryFilter}
              onChange={(e) => {
                setSubcategoryFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-[#2563eb] focus:outline-none"
            >
              <option value="all">Todas as subcategorias</option>
              {availableSubcategories.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          )}

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Buscar brinquedo, subcategoria ou kit..."
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Loading State */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : filteredToys.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-display text-base font-semibold text-slate-900">
            Nenhum brinquedo encontrado
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Ajuste os filtros de status/categoria ou cadastre um novo item no catálogo.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
          >
            Cadastrar Brinquedo
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {paginatedToys.map((toy) => {
            const statusMeta = TOY_STATUS_META[toy.status];
            const posInfo = toyPositionInCategory.get(toy.id);
            const stockQty = Math.max(0, Number(toy.stock_quantity ?? 1));
            const futureBlocksCount = futureBlockedCountByToyId.get(toy.id) ?? 0;
            return (
              <article
                key={toy.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300"
              >
                <button
                  type="button"
                  onClick={() => setDetailToy(toy)}
                  className="group relative aspect-[4/3] w-full overflow-hidden border-b border-slate-200 bg-slate-100 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]"
                >
                  <ToyMedia
                    src={toy.photos[0]}
                    alt={toy.name}
                    category={toy.category}
                    className="h-full w-full transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                </button>

                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>
                        {toy.category}
                        {toy.subcategory ? ` · ${toy.subcategory}` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-medium ${statusMeta.colorClass}`}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      <span className="font-semibold text-slate-700">
                        {stockQty} un.
                      </span>
                      <span>· {toy.default_duration_hours ?? 4}h</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDetailToy(toy)}
                    className="mt-1.5 text-left font-display text-base font-semibold text-slate-900 hover:text-[#2563eb]"
                  >
                    {toy.name}
                  </button>

                  {toy.owner_partner_id && (
                    <p className="mt-1 text-[11px] font-semibold text-[#2563eb]">
                      Parceiro: {partnerMap.get(toy.owner_partner_id)?.name ?? 'Vinculado'}
                    </p>
                  )}

                  {toy.description && (
                    <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-slate-600">
                      {toy.description}
                    </p>
                  )}

                  {(toy.included_items?.length ?? 0) > 0 && (
                    <p className="mt-2 truncate text-[11px] font-medium text-slate-500">
                      Kit ({toy.included_items!.length}):{' '}
                      {toy.included_items!
                        .map((i) => `${i.quantity}x ${i.name}`)
                        .join(', ')}
                    </p>
                  )}

                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
                    <div>
                      <span className="block text-xs text-slate-500">Seg a Qui</span>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatBRL(toy.price_weekday)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-slate-500">Sex a Dom</span>
                      <span className="font-mono text-sm font-semibold text-[#2563eb] tabular-nums">
                        {formatBRL(toy.price_weekend)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2 pt-1">
                    {onSaveToyAvailability && (
                      <button
                        type="button"
                        onClick={() => setAvailabilityToy(toy)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                          futureBlocksCount > 0
                            ? 'border-[#ef4444]/35 bg-[#ef4444]/5 text-[#b91c1c] hover:bg-[#ef4444]/10'
                            : 'border-slate-200 bg-[#f8fafc] text-slate-700 hover:border-[#2563eb]/40 hover:bg-[#2563eb]/5 hover:text-[#2563eb]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 shrink-0" />
                          <span>Disponibilidade</span>
                        </span>
                        {futureBlocksCount > 0 && (
                          <span className="rounded bg-[#ef4444]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#b91c1c] tabular-nums">
                            {futureBlocksCount}{' '}
                            {futureBlocksCount === 1
                              ? 'dia bloqueado'
                              : 'dias bloqueados'}
                          </span>
                        )}
                      </button>
                    )}

                    <div className="flex items-center gap-1.5">
                      {posInfo && posInfo.total > 1 && (
                        <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-[#f8fafc] p-0.5">
                          <button
                            type="button"
                            disabled={!posInfo.canMoveUp || isSaving}
                            onClick={() => void onMoveToyOrder(toy.id, 'up')}
                            title="Subir na categoria"
                            aria-label={`Subir ${toy.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-white disabled:opacity-35"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <span className="px-1 font-mono text-[10px] font-semibold text-slate-500 tabular-nums">
                            {posInfo.index + 1}º
                          </span>
                          <button
                            type="button"
                            disabled={!posInfo.canMoveDown || isSaving}
                            onClick={() => void onMoveToyOrder(toy.id, 'down')}
                            title="Descer na categoria"
                            aria-label={`Descer ${toy.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-white disabled:opacity-35"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setDetailToy(toy)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Detalhes</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(toy)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Editar</span>
                      </button>

                      {toy.status !== 'maintenance' ? (
                        <button
                          type="button"
                          onClick={() => onToggleToyStatus(toy.id, 'maintenance')}
                          title="Enviar para manutenção"
                          aria-label={`Enviar ${toy.name} para manutenção`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-amber-600 hover:bg-amber-50"
                        >
                          <Wrench className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onToggleToyStatus(toy.id, 'available')}
                          title="Liberar para locação"
                          aria-label={`Liberar ${toy.name} para locação`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Modo Tabela de Alta Densidade para 15+ itens */
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Ordem / Brinquedo</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Estoque</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Seg a Qui</th>
                  <th className="px-4 py-3 text-right">Sex a Dom</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedToys.map((toy) => {
                  const statusMeta = TOY_STATUS_META[toy.status];
                  const posInfo = toyPositionInCategory.get(toy.id);
                  const stockQty = Math.max(0, Number(toy.stock_quantity ?? 1));
                  const futureBlocksCount =
                    futureBlockedCountByToyId.get(toy.id) ?? 0;
                  return (
                    <tr key={toy.id} className="h-12 hover:bg-slate-50">
                      <td className="px-5 py-2.5">
                        <div className="flex items-center gap-2.5">
                          {posInfo && posInfo.total > 1 && (
                            <div className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-200 bg-white p-0.5">
                              <button
                                type="button"
                                disabled={!posInfo.canMoveUp || isSaving}
                                onClick={() => void onMoveToyOrder(toy.id, 'up')}
                                title="Subir na categoria"
                                aria-label={`Subir ${toy.name}`}
                                className="flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={!posInfo.canMoveDown || isSaving}
                                onClick={() => void onMoveToyOrder(toy.id, 'down')}
                                title="Descer na categoria"
                                aria-label={`Descer ${toy.name}`}
                                className="flex h-6 w-6 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                          <ToyMedia
                            src={toy.photos[0]}
                            alt={toy.name}
                            category={toy.category}
                            className="h-9 w-12 shrink-0 rounded-md border border-slate-200"
                          />
                          <button
                            type="button"
                            onClick={() => setDetailToy(toy)}
                            className="font-medium text-slate-900 hover:text-[#2563eb] text-left"
                          >
                            {toy.name}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        <div>
                          {toy.category}
                          {toy.subcategory ? ` · ${toy.subcategory}` : ''} ·{' '}
                          {toy.default_duration_hours ?? 4}h
                        </div>
                        {(toy.included_items?.length ?? 0) > 0 && (
                          <div className="text-[11px] text-slate-400">
                            Kit com {toy.included_items!.length} item(ns)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                        {stockQty} un.
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className={`text-xs font-medium ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatBRL(toy.price_weekday)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-[#2563eb] tabular-nums whitespace-nowrap">
                        {formatBRL(toy.price_weekend)}
                      </td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {onSaveToyAvailability && (
                            <button
                              type="button"
                              onClick={() => setAvailabilityToy(toy)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium ${
                                futureBlocksCount > 0
                                  ? 'border-[#ef4444]/35 bg-[#ef4444]/5 text-[#b91c1c] hover:bg-[#ef4444]/10'
                                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <Calendar className="h-3 w-3" />
                              <span>Disponibilidade</span>
                              {futureBlocksCount > 0 && (
                                <span className="rounded bg-[#ef4444]/15 px-1 text-[10px] font-bold tabular-nums">
                                  {futureBlocksCount}
                                </span>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailToy(toy)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Ver
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(toy)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Paginação para catálogos com 15+ itens */}
      {filteredToys.length > PAGE_SIZE && (
        <div className="flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-600">
          <span className="tabular-nums">
            Exibindo {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredToys.length)} de{' '}
            {filteredToys.length} brinquedos
          </span>

          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Anterior</span>
            </button>
            <span className="px-2 font-mono tabular-nums">
              {safePage}/{totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <span>Próxima</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Modal de Cadastro / Edição */}
      <ToyFormModal
        isOpen={isFormOpen}
        editingToy={editingToy}
        categories={categories}
        partners={partners}
        isSaving={isSaving}
        onClose={closeFormModal}
        onSubmit={handleFormSubmit}
        onCreateCategory={onCreateCategory}
        onUpdateCategory={onUpdateCategory}
        onMoveCategoryOrder={onMoveCategoryOrder}
        onDeleteCategory={onDeleteCategory}
        onAddSubcategory={onAddSubcategory}
        onRemoveSubcategory={onRemoveSubcategory}
        futureBlockedCount={
          editingToy ? futureBlockedCountByToyId.get(editingToy.id) ?? 0 : 0
        }
        onOpenAvailability={
          onSaveToyAvailability
            ? (targetToy) => {
                closeFormModal();
                setAvailabilityToy(targetToy);
              }
            : undefined
        }
      />

      {/* Modal de Detalhes com Galeria e Tarifas */}
      <ToyDetailModal
        toy={detailToy}
        onClose={() => setDetailToy(null)}
        onEdit={openEditModal}
        onUpdateStatus={(toyId, nextStatus) => {
          void onToggleToyStatus(toyId, nextStatus);
          setDetailToy((prev) =>
            prev && prev.id === toyId ? { ...prev, status: nextStatus } : prev,
          );
        }}
        onDelete={(toyId) => {
          void onDeleteToy(toyId);
        }}
      />

      {/* Modal Interativo de Calendário Multi-Datas (Bloqueio Manual de Disponibilidade) */}
      {onSaveToyAvailability && (
        <ToyAvailabilityModal
          isOpen={Boolean(availabilityToy)}
          toy={availabilityToy}
          rentals={rentals}
          unavailableDates={unavailableDates}
          isSaving={isSavingAvailability}
          onClose={() => setAvailabilityToy(null)}
          onSave={onSaveToyAvailability}
        />
      )}
    </div>
  );
}
