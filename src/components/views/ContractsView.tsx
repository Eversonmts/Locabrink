import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSignature,
  MessageCircle,
  PackageCheck,
  Truck,
  X,
} from 'lucide-react';
import {
  buildDeliveryInspectionItems,
  buildPickupInspectionItems,
  buildPreparationChecklist,
  buildRentalWhatsAppShareUrl,
  DOCUMENT_TYPES,
  getPublicSignUrl,
  interpolateContractTemplate,
  type DocumentType,
} from '../../lib/documentTemplates';
import {
  formatBRL,
  formatRentalDatesLabel,
  formatShortDate,
  formatTimeRange,
} from '../../lib/formatters';
import {
  createRentalDocumentPdfBlobUrl,
  downloadRentalDocumentPdf,
} from '../../lib/pdfGenerator';
import type { Customer, Rental, Settings, Toy } from '../../types/database';

interface ContractsViewProps {
  rentals: Rental[];
  customers: Customer[];
  toys: Toy[];
  settings: Settings;
  onOpenPublicSign: (rentalId: string) => void;
  onEditRentalContract?: (rentalId: string) => void;
  onReleaseContract?: (rentalId: string) => void;
}

const DOC_ICON_MAP: Record<
  DocumentType,
  React.ComponentType<{ className?: string }>
> = {
  contract: FileSignature,
  checklist: ClipboardList,
  delivery_receipt: Truck,
  pickup_receipt: PackageCheck,
};

export function ContractsView({
  rentals,
  customers,
  toys,
  settings,
  onOpenPublicSign,
  onEditRentalContract,
  onReleaseContract,
}: ContractsViewProps) {
  const [selectedRentalId, setSelectedRentalId] = useState<string>(
    rentals[0]?.id ?? '',
  );
  const [activeDocType, setActiveDocType] = useState<DocumentType>('contract');
  const [customClause, setCustomClause] = useState<string>(
    settings.pre_rental_contract_template || settings.default_contract_clause,
  );
  const [editingClause, setEditingClause] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    setCustomClause(
      settings.pre_rental_contract_template || settings.default_contract_clause,
    );
  }, [
    settings.pre_rental_contract_template,
    settings.default_contract_clause,
  ]);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  const customerMap = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers],
  );
  const toyMap = useMemo(() => new Map(toys.map((t) => [t.id, t])), [toys]);

  const activeRental =
    rentals.find((r) => r.id === selectedRentalId) ?? rentals[0] ?? null;
  const activeCustomer = activeRental
    ? customerMap.get(activeRental.customer_id) ?? null
    : null;
  const activeToys = useMemo(() => {
    if (!activeRental) return [];
    return activeRental.toy_ids
      .map((tid) => toyMap.get(tid))
      .filter((t): t is Toy => Boolean(t));
  }, [activeRental, toyMap]);

  const whatsappUrl = useMemo(() => {
    if (!activeRental || !activeCustomer) return null;
    return buildRentalWhatsAppShareUrl({
      rental: activeRental,
      customer: activeCustomer,
      toys: activeToys,
      settings,
    });
  }, [activeRental, activeCustomer, activeToys, settings]);

  const signLink = activeRental ? getPublicSignUrl(activeRental.id) : '';

  const handleCopySignLink = async () => {
    if (!signLink) return;
    try {
      await navigator.clipboard.writeText(signLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!activeRental || !activeCustomer) return;
    downloadRentalDocumentPdf({
      docType: activeDocType,
      rental: activeRental,
      customer: activeCustomer,
      toys: activeToys,
      settings,
      customClause,
    });
  };

  const handlePreviewPdf = () => {
    if (!activeRental || !activeCustomer) return;
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    const url = createRentalDocumentPdfBlobUrl({
      docType: activeDocType,
      rental: activeRental,
      customer: activeCustomer,
      toys: activeToys,
      settings,
      customClause,
    });
    setPdfPreviewUrl(url);
  };

  const activeDocMeta =
    DOCUMENT_TYPES.find((d) => d.id === activeDocType) ?? DOCUMENT_TYPES[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Central de Documentos e Assinatura Digital
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Contratos configuráveis, check-lists operacionais, comprovantes em PDF e envio direto por WhatsApp.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Lista de Reservas */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Selecionar Locação ({rentals.length})
            </h2>
          </div>

          <div className="divide-y divide-slate-100">
            {rentals.map((rental) => {
              const customer = customerMap.get(rental.customer_id);
              const isSelected = activeRental?.id === rental.id;
              const isSigned = Boolean(rental.signature_url);

              return (
                <button
                  key={rental.id}
                  type="button"
                  onClick={() => setSelectedRentalId(rental.id)}
                  className={`flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors ${
                    isSelected ? 'bg-[#2563eb]/5' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {customer?.full_name ?? 'Cliente'}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                      {formatRentalDatesLabel(rental)} ·{' '}
                      {formatBRL(rental.total_price)}
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap ${
                      isSigned ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {isSigned ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Assinado</span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5" />
                        <span>Pendente</span>
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Central de 4 Documentos */}
        {activeRental && activeCustomer && (
          <section className="xl:col-span-2 space-y-5">
            {/* Linha do Tempo / Pipeline da Reserva */}
            {(() => {
              const isSigned = Boolean(activeRental.signature_url);
              const isPaid =
                activeRental.payment_status === 'partial' ||
                activeRental.payment_status === 'paid';
              const isConfirmed =
                activeRental.status === 'confirmed' ||
                activeRental.status === 'in_progress' ||
                activeRental.status === 'completed';

              const isReleased =
                activeRental.status !== 'pendente_analise' &&
                activeRental.status !== 'cancelled';

              const steps = [
                { label: '1. Pré-Reserva', done: activeRental.status !== 'cancelled' },
                { label: '2. Contrato Liberado', done: isReleased },
                { label: '3. Assinatura Portal', done: isSigned },
                { label: '4. Sinal / Pix', done: isPaid },
                { label: '5. Confirmada', done: isConfirmed && isSigned && isPaid },
              ];

              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-5">
                    {steps.map((step) => (
                      <div
                        key={step.label}
                        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px] font-semibold ${
                          step.done
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-50 text-slate-500'
                        }`}
                      >
                        <CheckCircle2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            step.done ? 'text-emerald-600' : 'text-slate-300'
                          }`}
                        />
                        <span className="truncate">{step.label}</span>
                      </div>
                    ))}
                  </div>

                  {activeRental.status === 'pendente_analise' && onReleaseContract && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs">
                      <span className="font-medium text-amber-900">
                        Solicitação pública aguardando análise da equipe para liberar a assinatura do cliente.
                      </span>
                      <button
                        type="button"
                        onClick={() => onReleaseContract(activeRental.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 font-semibold text-white hover:bg-[#1d4ed8]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Liberar Contrato para o Cliente</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Abas dos 4 Tipos de Documentos */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {DOCUMENT_TYPES.map((docItem) => {
                const Icon = DOC_ICON_MAP[docItem.id];
                const isActive = activeDocType === docItem.id;
                return (
                  <button
                    key={docItem.id}
                    type="button"
                    onClick={() => setActiveDocType(docItem.id)}
                    className={`flex items-center gap-2 rounded-xl border px-3.5 py-3 text-left text-xs font-semibold transition-colors ${
                      isActive
                        ? 'border-[#2563eb] bg-[#2563eb] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{docItem.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Barra de Ações: WhatsApp, Link Público de Assinatura, Visualizar PDF, Baixar PDF */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Enviar via WhatsApp</span>
                    <ExternalLink className="h-3 w-3 opacity-80" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={handleCopySignLink}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Link Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar Link /sign</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenPublicSign(activeRental.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2563eb]/30 bg-[#2563eb]/5 px-3 py-2 text-xs font-semibold text-[#2563eb] hover:bg-[#2563eb]/10 whitespace-nowrap"
                >
                  <FileSignature className="h-3.5 w-3.5" />
                  <span>Abrir Assinatura Digital</span>
                </button>

                {onEditRentalContract && (
                  <button
                    type="button"
                    onClick={() => onEditRentalContract(activeRental.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[#2563eb]" />
                    <span>Ajustar Contrato</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePreviewPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Visualizar PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar PDF</span>
                </button>
              </div>
            </div>

            {/* Pré-visualização do Documento Selecionado */}
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  {settings.logo_url && (
                    <img
                      src={settings.logo_url}
                      alt={settings.company_name}
                      referrerPolicy="no-referrer"
                      className="h-11 w-auto max-w-[120px] rounded border border-slate-100 bg-white object-contain p-1"
                    />
                  )}
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      {activeDocMeta.label}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {settings.company_name} · {activeDocMeta.description}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs text-slate-500">
                  #{activeRental.id.slice(0, 8)}
                </span>
              </div>

              <div className="mt-5 space-y-5 text-sm leading-relaxed text-slate-700">
                <div className="grid grid-cols-1 gap-4 rounded-lg bg-[#f8fafc] p-4 sm:grid-cols-2">
                  <div>
                    <span className="block text-xs font-medium text-slate-500">
                      Locatário
                    </span>
                    <span className="font-semibold text-slate-900">
                      {activeCustomer.full_name}
                    </span>
                    <span className="block font-mono text-xs text-slate-600">
                      CPF/CNPJ: {activeCustomer.cpf_cnpj} ·{' '}
                      {activeCustomer.phone}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs font-medium text-slate-500">
                      Evento e Endereço de Montagem
                    </span>
                    <span className="block font-mono text-xs font-medium text-slate-800 tabular-nums">
                      {formatRentalDatesLabel(activeRental)} ·{' '}
                      {formatTimeRange(
                        activeRental.start_date,
                        activeRental.end_date,
                      )}
                    </span>
                    <span className="block text-xs text-slate-600">
                      {activeCustomer.event_address ??
                        activeCustomer.address ??
                        'A confirmar'}
                    </span>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-500">
                    Equipamentos Alocados e Itens de Separação
                  </h3>
                  <ul className="mt-2 space-y-2 text-slate-800">
                    {activeToys.map((toy) => (
                      <li
                        key={toy.id}
                        className="rounded-lg border border-slate-100 bg-[#f8fafc] px-3.5 py-2.5"
                      >
                        <div className="font-medium text-slate-900">
                          {toy.name}{' '}
                          <span className="text-xs font-normal text-slate-500">
                            ({toy.category}
                            {toy.subcategory ? ` · ${toy.subcategory}` : ''})
                          </span>
                        </div>
                        {(toy.included_items?.length ?? 0) > 0 && (
                          <ul className="mt-1.5 flex flex-wrap gap-1.5">
                            {toy.included_items!.map((item, idx) => (
                              <li
                                key={`${toy.id}-kit-${idx}`}
                                className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700"
                              >
                                <span className="font-mono font-semibold text-[#2563eb] tabular-nums">
                                  {item.quantity}x
                                </span>{' '}
                                {item.name}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Conteúdo Específico de cada um dos 4 Documentos */}
                {activeDocType === 'contract' && (
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-slate-500">
                          Texto Oficial do Contrato (Configurável)
                        </h3>
                        <button
                          type="button"
                          onClick={() => setEditingClause((v) => !v)}
                          className="text-xs font-medium text-[#2563eb] hover:underline"
                        >
                          {editingClause ? 'Concluir edição' : 'Personalizar texto'}
                        </button>
                      </div>

                      {editingClause ? (
                        <textarea
                          rows={7}
                          value={customClause}
                          onChange={(e) => setCustomClause(e.target.value)}
                          className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-xs leading-relaxed text-slate-900 focus:border-[#2563eb] focus:outline-none"
                        />
                      ) : (
                        <p className="mt-2 whitespace-pre-line rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5 text-xs leading-relaxed text-slate-700">
                          {interpolateContractTemplate(customClause, {
                            rental: activeRental,
                            customer: activeCustomer,
                            toys: activeToys,
                            settings,
                          })}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {activeDocType === 'checklist' && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500">
                      Ordem de Separação no Depósito
                    </h3>
                    <div className="mt-2.5 divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {buildPreparationChecklist(
                        activeToys,
                        settings.prep_checklist_template,
                      ).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-start gap-3 px-4 py-2.5"
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                          />
                          <div>
                            <p className="text-xs font-semibold text-slate-900">
                              {item.label}
                            </p>
                            <p className="text-xs text-slate-500">
                              {item.detail}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeDocType === 'delivery_receipt' && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500">
                      Conferência de Montagem e Entrega
                    </h3>
                    <ul className="mt-2.5 space-y-2 rounded-lg border border-slate-200 p-4 text-xs text-slate-700">
                      {buildDeliveryInspectionItems(
                        activeToys,
                        settings.delivery_checklist_template,
                      ).map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="font-mono text-slate-400">
                            [ ]
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeDocType === 'pickup_receipt' && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500">
                      Vistoria de Retirada e Devolução
                    </h3>
                    <ul className="mt-2.5 space-y-2 rounded-lg border border-slate-200 p-4 text-xs text-slate-700">
                      {buildPickupInspectionItems(
                        activeToys,
                        settings.pickup_checklist_template,
                      ).map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="font-mono text-slate-400">
                            [ ]
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Rodapé com Valor, Assinatura da Locadora e Status de Assinatura */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-4">
                    <div>
                      <span>
                        Valor total:{' '}
                        <strong className="font-mono text-slate-900 tabular-nums">
                          {formatBRL(activeRental.total_price)}
                        </strong>
                      </span>
                      {((Number(activeRental.extra_hours ?? 0) > 0 &&
                        Number(activeRental.extra_hour_rate ?? 0) > 0) ||
                        Number(activeRental.discount_amount ?? 0) > 0) && (
                        <span className="mt-0.5 block font-mono text-[11px] text-slate-500 tabular-nums">
                          {Number(activeRental.extra_hours ?? 0) > 0 &&
                          Number(activeRental.extra_hour_rate ?? 0) > 0
                            ? `Extras: +${formatBRL(
                                Number(activeRental.extra_hours ?? 0) *
                                  Number(activeRental.extra_hour_rate ?? 0),
                              )}`
                            : ''}
                          {Number(activeRental.extra_hours ?? 0) > 0 &&
                          Number(activeRental.extra_hour_rate ?? 0) > 0 &&
                          Number(activeRental.discount_amount ?? 0) > 0
                            ? ' · '
                            : ''}
                          {Number(activeRental.discount_amount ?? 0) > 0
                            ? `Desconto: -${formatBRL(
                                Number(activeRental.discount_amount ?? 0),
                              )}`
                            : ''}
                        </span>
                      )}
                    </div>

                    {settings.responsible_signature_url && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500">
                          Locadora:
                        </span>
                        <img
                          src={settings.responsible_signature_url}
                          alt="Assinatura do responsável"
                          referrerPolicy="no-referrer"
                          className="h-8 rounded border border-slate-200 bg-white px-1.5 object-contain"
                        />
                      </div>
                    )}
                  </div>

                  {activeRental.signature_url ? (
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Assinado digitalmente</span>
                      </span>
                      {(activeRental.signature_url.startsWith(
                        'data:image/png;base64,',
                      ) ||
                        activeRental.signature_url.startsWith('http')) && (
                        <img
                          src={activeRental.signature_url}
                          alt="Assinatura digital"
                          referrerPolicy="no-referrer"
                          className="h-8 rounded border border-slate-200 bg-white px-1"
                        />
                      )}
                    </div>
                  ) : (
                    <span className="font-medium text-amber-700">
                      Aguardando assinatura em /sign/{activeRental.id.slice(0, 8)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Modal de Visualização do PDF Gerado */}
      {pdfPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualização do PDF"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]"
        >
          <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <span className="font-display text-sm font-semibold text-slate-900">
                Pré-visualização em PDF — {activeDocMeta.label}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPdfPreviewUrl(null)}
                  aria-label="Fechar pré-visualização PDF"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <iframe
              title="Documento PDF LocaBrink"
              src={pdfPreviewUrl}
              className="flex-1 w-full bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
}
