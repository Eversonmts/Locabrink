import { useEffect, useMemo, useState } from 'react';
import { extractLocalDateInput } from '../../lib/rentalScheduling';
import {
  Camera,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  FileSignature,
  Square,
  UserCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_DELIVERY_CHECKLIST_TEMPLATE,
  DEFAULT_PICKUP_CHECKLIST_TEMPLATE,
  DEFAULT_PREP_CHECKLIST_TEMPLATE,
} from '../../data/stage1Data';
import type { SaveDeliveryChecklistInput } from '../../hooks/useDeliveries';
import { buildRentalKitChecklistItems } from '../../lib/documentTemplates';
import { formatRentalDatesLabel, formatTimeRange } from '../../lib/formatters';
import type { AdminSessionUser } from '../../lib/supabase';
import type {
  Customer,
  DeliveryCheckedItem,
  DeliveryRecord,
  DeliveryType,
  Rental,
  Settings,
  TeamProfile,
  Toy,
} from '../../types/database';
import { SignatureCanvas } from '../sign/SignatureCanvas';

interface DeliveryChecklistModalProps {
  isOpen: boolean;
  mode: DeliveryType;
  rental: Rental;
  customer: Customer;
  toys: Toy[];
  settings: Settings;
  existingRecord: DeliveryRecord | null;
  profiles?: TeamProfile[];
  currentOperator?: AdminSessionUser | null;
  onClose: () => void;
  onSaveDeliveryChecklist: (
    input: SaveDeliveryChecklistInput,
  ) => Promise<DeliveryRecord>;
  onUpdateRental: (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => Promise<void>;
}

const MODE_LABELS: Record<
  DeliveryType,
  { title: string; shortLabel: string; templateHeading: string }
> = {
  preparation: {
    title: 'Checklist de Preparação (Galpão)',
    shortLabel: 'Preparação',
    templateHeading: 'Checklist de Preparação da Unidade',
  },
  delivery: {
    title: 'Checklist de Entrega e Montagem',
    shortLabel: 'Entrega',
    templateHeading: 'Checklist Técnico de Montagem',
  },
  pickup: {
    title: 'Checklist de Retirada / Devolução',
    shortLabel: 'Retirada',
    templateHeading: 'Checklist Técnico de Devolução',
  },
};

function formatSignedTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function DeliveryChecklistModal({
  isOpen,
  mode,
  rental,
  customer,
  toys,
  settings,
  existingRecord,
  profiles = [],
  currentOperator = null,
  onClose,
  onSaveDeliveryChecklist,
  onUpdateRental,
}: DeliveryChecklistModalProps) {
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [operatorNameInput, setOperatorNameInput] = useState('');
  const [operatorSigDataUrl, setOperatorSigDataUrl] = useState<string | null>(
    null,
  );
  const [resignOperator, setResignOperator] = useState(false);

  const [collectClientSig, setCollectClientSig] = useState(false);
  const [clientSigDataUrl, setClientSigDataUrl] = useState<string | null>(null);
  const [resignClient, setResignClient] = useState(false);

  const [proofPhotoFile, setProofPhotoFile] = useState<File | null>(null);
  const [proofPhotoPreview, setProofPhotoPreview] = useState<string | null>(
    null,
  );

  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const modalKitItems = useMemo(
    () => buildRentalKitChecklistItems(toys),
    [toys],
  );

  const modalTemplateItems = useMemo(() => {
    const sourceList =
      mode === 'preparation'
        ? settings.prep_checklist_template?.length
          ? settings.prep_checklist_template
          : DEFAULT_PREP_CHECKLIST_TEMPLATE
        : mode === 'delivery'
          ? settings.delivery_checklist_template?.length
            ? settings.delivery_checklist_template
            : DEFAULT_DELIVERY_CHECKLIST_TEMPLATE
          : settings.pickup_checklist_template?.length
            ? settings.pickup_checklist_template
            : DEFAULT_PICKUP_CHECKLIST_TEMPLATE;

    return sourceList
      .map((label) => label.trim())
      .filter(Boolean)
      .map((label, idx) => ({
        id: `tpl-${mode}-${idx}`,
        label,
      }));
  }, [
    mode,
    settings.prep_checklist_template,
    settings.delivery_checklist_template,
    settings.pickup_checklist_template,
  ]);

  const allCheckboxIds = useMemo(
    () => [
      ...modalKitItems.map((i) => i.id),
      ...modalTemplateItems.map((t) => t.id),
    ],
    [modalKitItems, modalTemplateItems],
  );

  useEffect(() => {
    return () => {
      if (proofPhotoPreview?.startsWith('blob:')) {
        URL.revokeObjectURL(proofPhotoPreview);
      }
    };
  }, [proofPhotoPreview]);

  useEffect(() => {
    if (!isOpen) return;

    if (existingRecord) {
      const checkedSet = new Set(
        existingRecord.checked_items.filter((i) => i.checked).map((i) => i.id),
      );
      const checkedLabels = new Set(
        existingRecord.checked_items
          .filter((i) => i.checked)
          .map((i) => i.label),
      );
      const matchedIds = [
        ...modalKitItems
          .filter((i) => checkedSet.has(i.id) || checkedLabels.has(i.label))
          .map((i) => i.id),
        ...modalTemplateItems
          .filter((s) => checkedSet.has(s.id) || checkedLabels.has(s.label))
          .map((s) => s.id),
      ];
      setCheckedIds(matchedIds);
      setNotes(existingRecord.notes ?? '');
      setSelectedProfileId(
        existingRecord.operator_id ?? currentOperator?.id ?? '',
      );
      setOperatorNameInput(
        existingRecord.operator_name ||
          currentOperator?.full_name ||
          settings.ceo_name?.trim() ||
          '',
      );
      setOperatorSigDataUrl(null);
      setResignOperator(false);
      setCollectClientSig(Boolean(existingRecord.client_signature_url));
      setClientSigDataUrl(null);
      setResignClient(false);
      setProofPhotoFile(null);
      setProofPhotoPreview(existingRecord.proof_photo_url ?? null);
    } else {
      setCheckedIds([]);
      setNotes(rental.delivery_notes || '');
      const fallbackProfile =
        currentOperator ?? (profiles.length === 1 ? profiles[0] : null);
      setSelectedProfileId(fallbackProfile?.id ?? '');
      setOperatorNameInput(
        currentOperator?.full_name ||
          fallbackProfile?.full_name ||
          settings.ceo_name?.trim() ||
          '',
      );
      setOperatorSigDataUrl(null);
      setResignOperator(true);
      setCollectClientSig(false);
      setClientSigDataUrl(null);
      setResignClient(true);
      setProofPhotoFile(null);
      setProofPhotoPreview(null);
    }

    setSaveFeedback(null);
    setSaveError(null);
  }, [
    isOpen,
    rental.id,
    mode,
    existingRecord?.id,
    currentOperator?.id,
    currentOperator?.full_name,
  ]);

  if (!isOpen) return null;

  const meta = MODE_LABELS[mode];
  const checkedCount = allCheckboxIds.filter((id) =>
    checkedIds.includes(id),
  ).length;
  const totalCount = Math.max(1, allCheckboxIds.length);
  const progressPercent = Math.round((checkedCount / totalCount) * 100);

  const handleToggleItem = (itemId: string) => {
    setCheckedIds((prev) =>
      prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId],
    );
  };

  const handleSelectProfile = (profileId: string) => {
    setSelectedProfileId(profileId);
    const matched = profiles.find((p) => p.id === profileId);
    if (matched) {
      setOperatorNameInput(matched.full_name);
    }
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (proofPhotoPreview?.startsWith('blob:')) {
      URL.revokeObjectURL(proofPhotoPreview);
    }
    setProofPhotoFile(file);
    setProofPhotoPreview(URL.createObjectURL(file));
  };

  const handleSaveChecklist = async (advanceStatus: boolean) => {
    setSaveFeedback(null);
    setSaveError(null);

    const resolvedOperatorName = operatorNameInput.trim();
    if (!resolvedOperatorName) {
      setSaveError('Informe o nome do responsável pela conferência.');
      return;
    }

    const effectiveOperatorSig = resignOperator
      ? operatorSigDataUrl
      : existingRecord?.operator_signature_url || operatorSigDataUrl;

    if (!effectiveOperatorSig) {
      setSaveError(
        'A assinatura digital do responsável é obrigatória para concluir o checklist.',
      );
      return;
    }

    const effectiveClientSig = collectClientSig
      ? resignClient
        ? clientSigDataUrl
        : existingRecord?.client_signature_url || clientSigDataUrl
      : null;

    setIsSaving(true);
    const serializedItems: DeliveryCheckedItem[] = [
      ...modalKitItems.map((item) => ({
        id: item.id,
        label: item.label,
        checked: checkedIds.includes(item.id),
        source: 'kit' as const,
        quantity: item.quantity,
        toyName: item.toyName,
      })),
      ...modalTemplateItems.map((item) => ({
        id: item.id,
        label: item.label,
        checked: checkedIds.includes(item.id),
        source: 'template' as const,
      })),
    ];

    const doneCount = serializedItems.filter((i) => i.checked).length;
    const stamp = new Date().toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const summaryLine = `[${meta.shortLabel} ${stamp} · ${resolvedOperatorName}] ${doneCount}/${serializedItems.length} itens conferidos${notes.trim() ? ` — Obs: ${notes.trim()}` : ''}`;

    try {
      await onSaveDeliveryChecklist({
        existingId: existingRecord?.id ?? null,
        rentalId: rental.id,
        scheduledDate: extractLocalDateInput(rental.start_date),
        type: mode,
        checkedItems: serializedItems,
        notes: notes.trim(),
        operatorId: selectedProfileId || currentOperator?.id || null,
        operatorName: resolvedOperatorName,
        operatorSignatureDataUrl: effectiveOperatorSig,
        clientSignatureDataUrl: effectiveClientSig,
        proofPhotoFile,
        existingProofPhotoUrl: existingRecord?.proof_photo_url ?? null,
      });

      const nextStatus =
        advanceStatus && mode !== 'preparation'
          ? mode === 'delivery'
            ? 'in_progress'
            : 'completed'
          : rental.status;

      await onUpdateRental(rental.id, {
        customer_id: rental.customer_id,
        toy_ids: rental.toy_ids,
        items_quantities: rental.items_quantities ?? null,
        start_date: rental.start_date,
        end_date: rental.end_date,
        event_dates: rental.event_dates ?? null,
        total_price: rental.total_price,
        extra_hours: rental.extra_hours ?? 0,
        extra_hour_rate: rental.extra_hour_rate ?? 0,
        discount_amount: rental.discount_amount ?? 0,
        status: nextStatus,
        payment_status: rental.payment_status,
        signature_url: rental.signature_url,
        delivery_notes: summaryLine,
      });

      setResignOperator(false);
      setResignClient(false);
      setProofPhotoFile(null);
      setSaveFeedback(
        advanceStatus && mode === 'delivery'
          ? 'Checklist de entrega salvo e reserva marcada como Em Uso.'
          : advanceStatus && mode === 'pickup'
            ? 'Checklist de retirada salvo e reserva marcada como Finalizada.'
            : `Checklist de ${meta.shortLabel} salvo com sucesso.`,
      );
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar o checklist.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={meta.title}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900">
              {meta.title}
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-600">
              {customer.full_name} ·{' '}
              <span className="font-mono tabular-nums">
                {formatRentalDatesLabel(rental)} ({formatTimeRange(rental.start_date, rental.end_date)})
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar checklist"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800 tabular-nums">
                Conferência: {checkedCount} de {allCheckboxIds.length} itens ({progressPercent}%)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCheckedIds(allCheckboxIds)}
                  className="font-semibold text-[#2563eb] hover:underline"
                >
                  Marcar todos
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setCheckedIds([])}
                  className="font-medium text-slate-500 hover:text-slate-800"
                >
                  Limpar
                </button>
              </div>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <ClipboardCheck className="h-4 w-4 text-[#2563eb]" />
              <span>Brinquedos e Componentes do Kit</span>
            </h3>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {modalKitItems.map((item) => {
                const isChecked = checkedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleToggleItem(item.id)}
                    className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 ${
                      item.isKitComponent ? 'bg-slate-50/40 pl-9' : ''
                    }`}
                  >
                    {isChecked ? (
                      <CheckSquare className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Square className="h-4 w-4 shrink-0 text-slate-300" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs ${
                          isChecked
                            ? 'text-slate-400 line-through'
                            : item.isKitComponent
                              ? 'font-medium text-slate-800'
                              : 'font-semibold text-slate-900'
                        }`}
                      >
                        {item.label}
                      </p>
                      <p className="text-[11px] text-slate-500">{item.detail}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-700">
              {meta.templateHeading}
            </h3>
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {modalTemplateItems.map((item) => {
                const isChecked = checkedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleToggleItem(item.id)}
                    className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50"
                  >
                    {isChecked ? (
                      <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
                    )}
                    <span
                      className={`text-xs leading-relaxed ${
                        isChecked ? 'text-slate-400 line-through' : 'text-slate-700'
                      }`}
                    >
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="dossier-checklist-notes"
              className="block text-xs font-semibold text-slate-700"
            >
              Observações da Equipe (opcional)
            </label>
            <textarea
              id="dossier-checklist-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Voltagem confirmada, entregue ao responsável no local..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          {(mode === 'delivery' || mode === 'pickup') && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Camera className="h-4 w-4 text-[#2563eb]" />
                  <span className="text-xs font-semibold text-slate-900">
                    Foto de Vistoria / Montagem (opcional)
                  </span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <Camera className="h-3.5 w-3.5" />
                  <span>{proofPhotoPreview ? 'Trocar Foto' : 'Anexar Foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoFileChange}
                    className="sr-only"
                  />
                </label>
              </div>
              {proofPhotoPreview && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white p-2">
                  <img
                    src={proofPhotoPreview}
                    alt="Foto de vistoria"
                    referrerPolicy="no-referrer"
                    className="max-h-44 w-full rounded object-cover"
                  />
                </div>
              )}
            </div>
          )}

          {/* Assinatura Obrigatória do Responsável */}
          <div className="space-y-3 rounded-xl border border-[#2563eb]/25 bg-[#2563eb]/5 p-4">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#2563eb]" />
              <h3 className="text-xs font-bold text-slate-900">
                Assinatura Obrigatória do Responsável *
              </h3>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {profiles.length > 0 && (
                <div>
                  <label
                    htmlFor="dossier-operator-select"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Operador / Entregador da Equipe
                  </label>
                  <select
                    id="dossier-operator-select"
                    value={selectedProfileId}
                    onChange={(e) => handleSelectProfile(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  >
                    <option value="">Selecionar ou digitar ao lado</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} ({p.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={profiles.length === 0 ? 'sm:col-span-2' : ''}>
                <label
                  htmlFor="dossier-operator-name"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  Nome do Responsável *
                </label>
                <input
                  id="dossier-operator-name"
                  type="text"
                  value={operatorNameInput}
                  onChange={(e) => setOperatorNameInput(e.target.value)}
                  placeholder="Nome completo do responsável"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </div>

            {existingRecord?.operator_signature_url && !resignOperator ? (
              <div className="rounded-lg border border-emerald-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-emerald-800">
                    Assinado por {existingRecord.operator_name} em{' '}
                    {formatSignedTimestamp(existingRecord.signed_at)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setResignOperator(true);
                      setOperatorSigDataUrl(null);
                    }}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Assinar Novamente
                  </button>
                </div>
                <img
                  src={existingRecord.operator_signature_url}
                  alt={`Assinatura de ${existingRecord.operator_name}`}
                  referrerPolicy="no-referrer"
                  className="mt-2 h-20 rounded border border-slate-100 bg-slate-50 object-contain px-2"
                />
              </div>
            ) : (
              <SignatureCanvas
                label="Assinatura digital do responsável (obrigatória)"
                heightClass="h-32"
                onChange={setOperatorSigDataUrl}
                disabled={isSaving}
              />
            )}
          </div>

          {(mode === 'delivery' || mode === 'pickup') && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={collectClientSig}
                  onChange={(e) => {
                    setCollectClientSig(e.target.checked);
                    if (e.target.checked && !existingRecord?.client_signature_url) {
                      setResignClient(true);
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <FileSignature className="h-4 w-4 text-slate-500" />
                <span>Coletar assinatura do cliente no local (opcional)</span>
              </label>

              {collectClientSig &&
                (existingRecord?.client_signature_url && !resignClient ? (
                  <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700">
                        Assinatura do cliente registrada
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setResignClient(true);
                          setClientSigDataUrl(null);
                        }}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Refazer Assinatura
                      </button>
                    </div>
                    <img
                      src={existingRecord.client_signature_url}
                      alt="Assinatura do cliente no local"
                      referrerPolicy="no-referrer"
                      className="mt-2 h-20 rounded border border-slate-200 bg-white object-contain px-2"
                    />
                  </div>
                ) : (
                  <SignatureCanvas
                    label="Assinatura do cliente no recebimento/devolução"
                    heightClass="h-28"
                    onChange={setClientSigDataUrl}
                    disabled={isSaving}
                  />
                ))}
            </div>
          )}

          {saveError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {saveError}
            </div>
          )}

          {saveFeedback && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{saveFeedback}</span>
            </div>
          )}
        </div>

        {/* Rodapé de Ações */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-[#f8fafc] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Fechar
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSaveChecklist(false)}
            className="rounded-lg border border-[#2563eb]/30 bg-white px-4 py-2 text-xs font-semibold text-[#2563eb] hover:bg-[#2563eb]/5 disabled:opacity-50"
          >
            {isSaving ? 'Salvando...' : 'Salvar Checklist'}
          </button>

          {mode !== 'preparation' && (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSaveChecklist(true)}
              className="rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              {isSaving
                ? 'Salvando...'
                : mode === 'delivery'
                  ? 'Concluir Entrega (Em Uso)'
                  : 'Concluir Retirada (Finalizar)'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
