import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileSignature,
  FileText,
  Lock,
  MapPin,
  MessageCircle,
  PackageCheck,
  Percent,
  Phone,
  Plus,
  Printer,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Truck,
  Unlock,
  Upload,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { SaveDeliveryChecklistInput } from '../../hooks/useDeliveries';
import {
  buildRentalWhatsAppShareUrl,
  getPublicSignUrl,
  interpolateContractTemplate,
} from '../../lib/documentTemplates';
import {
  buildWhatsAppHref,
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  isRentalDepositConfirmed,
  normalizeDepositPercentage,
  PAYMENT_STATUS_META,
  RENTAL_STATUS_META,
  resolveRentalDepositBreakdown,
} from '../../lib/formatters';
import {
  createRentalDocumentPdfBlobUrl,
  downloadRentalDocumentPdf,
  preloadBrandPdfImages,
} from '../../lib/pdfGenerator';
import {
  uploadOperationalProofPhotoToStorage,
  uploadOperationalSignatureToStorage,
  type AdminSessionUser,
} from '../../lib/supabase';
import type {
  Customer,
  DeliveryRecord,
  FinancialTransaction,
  Rental,
  RentalDamageStatus,
  RentalOperationalChecklistItem,
  RentalStatus,
  Settings,
  TeamPartner,
  TeamProfile,
  Toy,
} from '../../types/database';
import { PartnerPayoutModal } from '../finance/PartnerPayoutModal';
import { SignatureCanvas } from '../sign/SignatureCanvas';

export type ContractDossierStep = 1 | 2 | 3 | 4;

interface ContractDossierModalProps {
  rental: Rental;
  customer: Customer | null;
  toys: Toy[];
  settings: Settings;
  deliveries: DeliveryRecord[];
  profiles?: TeamProfile[];
  partners?: TeamPartner[];
  transactions?: FinancialTransaction[];
  currentOperator?: AdminSessionUser | null;
  initialStep?: ContractDossierStep;
  isDriverView?: boolean;
  onClose: () => void;
  onOpenPublicSign: (rentalId: string) => void;
  onEditRentalContract?: (rentalId: string) => void;
  onUpdateRentalStatus: (
    rentalId: string,
    status: RentalStatus,
  ) => Promise<void> | void;
  onAcceptRequest?: (rentalId: string) => Promise<void>;
  onSaveDeliveryChecklist?: (
    input: SaveDeliveryChecklistInput,
  ) => Promise<DeliveryRecord>;
  onUpdateRental?: (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => Promise<void>;
  onUpdateOperationalFields?: (
    rentalId: string,
    fields: Partial<Rental>,
  ) => Promise<Rental | null>;
  onConfirmDeliverySettlement?: (params: {
    rentalId: string;
    paymentMethod: 'pix' | 'cash';
    receiptFile?: File | null;
    driverName: string;
    driverId?: string | null;
  }) => Promise<Rental | null | void>;
  onApproveDepositReceipt?: (
    rentalId: string,
    targetStatus?: 'deposit_paid' | 'paid',
  ) => Promise<void>;
  onMarkPartnerPayoutPaid?: (params: {
    rentalId: string;
    file?: File | null;
    existingReceiptUrl?: string | null;
  }) => Promise<void>;
  onDeleteRental?: (rentalId: string) => Promise<void>;
}

const STATUS_SELECT_OPTIONS: { value: RentalStatus; label: string }[] = [
  { value: 'pendente_analise', label: 'Solicitação Pendente (Em Análise)' },
  {
    value: 'approved_awaiting_payment',
    label: 'Aprovado · Aguardando Assinatura/Sinal',
  },
  { value: 'pending', label: 'Pendente (Contrato Liberado)' },
  { value: 'confirmed', label: 'Confirmado' },
  { value: 'in_progress', label: 'Em Uso' },
  { value: 'completed', label: 'Finalizado' },
  { value: 'cancelled', label: 'Cancelado' },
];

const QUICK_WAREHOUSE_ITEMS = [
  'Lona de proteção',
  'Estacas / Travas',
  'Cordas de amarração',
  'Extensão elétrica',
  'Motor soprador',
  'Tapete de entrada',
] as const;

const DAMAGE_STATUS_OPTIONS: {
  value: RentalDamageStatus;
  title: string;
  description: string;
  cardClass: string;
  activeClass: string;
}[] = [
  {
    value: 'none',
    title: 'Tudo certo (Sem avarias)',
    description: 'Equipamentos e acessórios devolvidos íntegros.',
    cardClass: 'border-slate-200 bg-white hover:border-emerald-300',
    activeClass: 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500',
  },
  {
    value: 'normal_wear',
    title: 'Desgaste normal de uso',
    description: 'Pequeno desgaste para registro e manutenção preventiva futura.',
    cardClass: 'border-slate-200 bg-white hover:border-amber-300',
    activeClass: 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500',
  },
  {
    value: 'client_misuse',
    title: 'Avaria por mau uso do cliente',
    description: 'Dano fora do uso normal — registrar foto e responsabilidade do cliente.',
    cardClass: 'border-slate-200 bg-white hover:border-red-300',
    activeClass: 'border-red-500 bg-red-50/80 ring-1 ring-red-500',
  },
];

function formatDateTimePtBR(iso?: string | null): string {
  if (!iso) return '';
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

function isRenderableSignature(url?: string | null): boolean {
  if (!url) return false;
  return url.startsWith('data:image/') || url.startsWith('http');
}

function isSafeHttpOrHttpsUrl(rawUrl?: string | null): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPdfUrl(url: string): boolean {
  return /\.pdf($|\?)/i.test(url);
}

function extractTimeHHMM(raw?: string | null, fallbackIso?: string): string {
  if (raw && /^\d{2}:\d{2}/.test(raw.trim())) {
    return raw.trim().slice(0, 5);
  }
  if (fallbackIso) {
    try {
      const d = new Date(fallbackIso);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    } catch {
      // ignore
    }
  }
  return '19:00';
}

function buildSeedWarehouseItems(
  rental: Rental,
  toys: Toy[],
): RentalOperationalChecklistItem[] {
  if (Array.isArray(rental.warehouse_checklist) && rental.warehouse_checklist.length > 0) {
    return rental.warehouse_checklist.map((item, idx) => ({
      id: item.id || `wh-${idx}`,
      label: item.label,
      checked: item.checked !== false,
      source: item.source ?? 'custom',
    }));
  }

  const seeded: RentalOperationalChecklistItem[] = [];
  toys.forEach((toy) => {
    const qty = Math.max(
      1,
      Math.round(Number(rental.items_quantities?.[toy.id] ?? 1)),
    );
    seeded.push({
      id: `toy-${toy.id}`,
      label: qty > 1 ? `${qty}x ${toy.name}` : toy.name,
      checked: true,
      source: 'kit',
    });
    if (Array.isArray(toy.included_items)) {
      toy.included_items.forEach((kit, idx) => {
        if (!kit.name?.trim()) return;
        const kitQty = Math.max(1, Math.round(Number(kit.quantity || 1))) * qty;
        seeded.push({
          id: `kit-${toy.id}-${idx}`,
          label: `${kitQty}x ${kit.name.trim()} (${toy.name})`,
          checked: true,
          source: 'kit',
        });
      });
    }
  });
  return seeded;
}

function getDamageLabel(status?: RentalDamageStatus | null): string {
  if (status === 'normal_wear') return 'Desgaste normal de uso';
  if (status === 'client_misuse') return 'Avaria por mau uso do cliente';
  return 'Tudo certo (Sem avarias)';
}

function extractSupabaseErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    const msg =
      (typeof record.message === 'string' && record.message.trim()) ||
      (typeof record.details === 'string' && record.details.trim()) ||
      (typeof record.hint === 'string' && record.hint.trim()) ||
      (typeof record.error_description === 'string' &&
        record.error_description.trim());
    if (msg) return msg;
  }
  if (typeof err === 'string' && err.trim()) return err.trim();
  return 'Falha desconhecida';
}

function openExternalLinkInNewTab(url: string) {
  if (typeof document === 'undefined' || !url) return;
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } catch {
    // Usuário pode usar o botão verde de WhatsApp exibido na tela
  }
}

export function ContractDossierModal({
  rental: rentalProp,
  customer,
  toys,
  settings,
  deliveries,
  profiles = [],
  partners = [],
  transactions = [],
  currentOperator = null,
  initialStep = 1,
  isDriverView = false,
  onClose,
  onOpenPublicSign,
  onEditRentalContract,
  onUpdateRentalStatus,
  onAcceptRequest,
  onSaveDeliveryChecklist,
  onUpdateRental,
  onUpdateOperationalFields,
  onConfirmDeliverySettlement,
  onApproveDepositReceipt,
  onMarkPartnerPayoutPaid,
  onDeleteRental,
}: ContractDossierModalProps) {
  const [rental, setRental] = useState<Rental>(rentalProp);
  useEffect(() => {
    setRental(rentalProp);
  }, [rentalProp]);

  const [activeStep, setActiveStep] = useState<ContractDossierStep>(initialStep);
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);

  // Etapa 1 states
  const [customClause, setCustomClause] = useState<string>(
    settings.pre_rental_contract_template || settings.default_contract_clause,
  );
  const [editingClause, setEditingClause] = useState(false);
  const [copiedSignLink, setCopiedSignLink] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const initialBreakdown = resolveRentalDepositBreakdown(
    rental,
    settings.default_deposit_percentage,
  );
  const [depositPctInput, setDepositPctInput] = useState<string>(
    String(initialBreakdown.depositPercentage),
  );
  const [isSavingDepositPct, setIsSavingDepositPct] = useState(false);
  const [depositFeedback, setDepositFeedback] = useState<string | null>(null);
  const [depositError, setDepositError] = useState<string | null>(null);
  const [isValidatingReceipt, setIsValidatingReceipt] = useState(false);
  const [receiptActionError, setReceiptActionError] = useState<string | null>(null);
  const [receiptActionSuccess, setReceiptActionSuccess] = useState<string | null>(null);

  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const pdfIframeRef = useRef<HTMLIFrameElement | null>(null);

  const [confirmDeleteRental, setConfirmDeleteRental] = useState(false);
  const [isDeletingRental, setIsDeletingRental] = useState(false);
  const [deleteRentalError, setDeleteRentalError] = useState<string | null>(null);

  // Etapa 2 — Separação no Galpão
  const [warehouseItems, setWarehouseItems] = useState<RentalOperationalChecklistItem[]>(() =>
    buildSeedWarehouseItems(rental, toys),
  );
  const [newWarehouseItemLabel, setNewWarehouseItemLabel] = useState('');
  const [warehouseResponsible, setWarehouseResponsible] = useState<string>(
    rental.warehouse_responsible || currentOperator?.full_name || '',
  );
  const [warehouseSigDataUrl, setWarehouseSigDataUrl] = useState<string | null>(null);
  const [resignWarehouse, setResignWarehouse] = useState<boolean>(
    !rental.warehouse_signature,
  );
  const [isSavingWarehouse, setIsSavingWarehouse] = useState(false);
  const [warehouseError, setWarehouseError] = useState<string | null>(null);
  const [warehouseSuccess, setWarehouseSuccess] = useState<string | null>(null);

  // Etapa 3 — Entrega & Montagem
  const driverPartners = useMemo(
    () => partners.filter((p) => p.role === 'driver' && p.active !== false),
    [partners],
  );
  const [selectedDriverId, setSelectedDriverId] = useState<string>(
    rental.assigned_driver_id || rental.driver_id || '',
  );
  const [assignedDriverName, setAssignedDriverName] = useState<string>(
    rental.assigned_driver_name ||
      (rental.assigned_driver_id || rental.driver_id
        ? partners.find(
            (p) => p.id === (rental.assigned_driver_id || rental.driver_id),
          )?.name ?? ''
        : '') ||
      (currentOperator?.role === 'entregador' ? currentOperator.full_name : ''),
  );
  const [settlementConfirmedCheck, setSettlementConfirmedCheck] = useState(false);
  const [settlementMethod, setSettlementMethod] = useState<'pix' | 'cash'>(
    rental.delivery_payment_method === 'cash' ? 'cash' : 'pix',
  );
  const [settlementReceiptFile, setSettlementReceiptFile] = useState<File | null>(null);
  const [isConfirmingSettlement, setIsConfirmingSettlement] = useState(false);
  const [settlementError, setSettlementError] = useState<string | null>(null);
  const [settlementSuccess, setSettlementSuccess] = useState<string | null>(null);

  const [deliveryCheckedIds, setDeliveryCheckedIds] = useState<string[]>([]);
  const [deliveryExtraNotes, setDeliveryExtraNotes] = useState<string>(
    rental.delivery_extra_notes || '',
  );
  const [scheduledPickupTime, setScheduledPickupTime] = useState<string>(
    extractTimeHHMM(rental.scheduled_pickup_time, rental.end_date),
  );
  const [setupPhotoFile, setSetupPhotoFile] = useState<File | null>(null);
  const [setupPhotoPreview, setSetupPhotoPreview] = useState<string | null>(
    rental.setup_photo_url ?? null,
  );
  const [deliveryClientSigDataUrl, setDeliveryClientSigDataUrl] = useState<string | null>(
    null,
  );
  const [resignDeliveryClient, setResignDeliveryClient] = useState<boolean>(
    !rental.delivery_client_signature,
  );
  const [isSavingDelivery, setIsSavingDelivery] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const [deliverySuccess, setDeliverySuccess] = useState<string | null>(null);

  // Etapa 4 — Retirada, Vistoria e WhatsApp
  const [pickupItems, setPickupItems] = useState<RentalOperationalChecklistItem[]>([]);
  const [damageStatus, setDamageStatus] = useState<RentalDamageStatus>(
    rental.damage_status ?? 'none',
  );
  const [damageNotes, setDamageNotes] = useState<string>(rental.damage_notes || '');
  const [damagePhotoFile, setDamagePhotoFile] = useState<File | null>(null);
  const [damagePhotoPreview, setDamagePhotoPreview] = useState<string | null>(
    rental.damage_photo_url ?? null,
  );
  const [pickupStaffName, setPickupStaffName] = useState<string>(
    rental.pickup_staff_name ||
      rental.assigned_driver_name ||
      currentOperator?.full_name ||
      '',
  );
  const [pickupStaffSigDataUrl, setPickupStaffSigDataUrl] = useState<string | null>(null);
  const [resignPickupStaff, setResignPickupStaff] = useState<boolean>(
    !rental.pickup_staff_signature,
  );
  const [pickupClientSigDataUrl, setPickupClientSigDataUrl] = useState<string | null>(null);
  const [resignPickupClient, setResignPickupClient] = useState<boolean>(
    !rental.pickup_client_signature,
  );
  const [isSavingPickup, setIsSavingPickup] = useState(false);
  const [pickupError, setPickupError] = useState<string | null>(null);
  const [pickupSuccess, setPickupSuccess] = useState<string | null>(null);

  useEffect(() => {
    setActiveStep(initialStep);
  }, [initialStep, rental.id]);

  useEffect(() => {
    setCustomClause(
      settings.pre_rental_contract_template || settings.default_contract_clause,
    );
  }, [
    settings.pre_rental_contract_template,
    settings.default_contract_clause,
    rental.id,
  ]);

  useEffect(() => {
    const resolved = resolveRentalDepositBreakdown(
      rental,
      settings.default_deposit_percentage,
    );
    setDepositPctInput(String(resolved.depositPercentage));
    setDepositFeedback(null);
    setDepositError(null);
    setReceiptActionError(null);
    setReceiptActionSuccess(null);
    setConfirmDeleteRental(false);
    setDeleteRentalError(null);
  }, [
    rental.id,
    rental.deposit_percentage,
    settings.default_deposit_percentage,
  ]);

  // Sincroniza estados operacionais ao trocar de reserva
  useEffect(() => {
    const seededWarehouse = buildSeedWarehouseItems(rental, toys);
    setWarehouseItems(seededWarehouse);
    setNewWarehouseItemLabel('');
    setWarehouseResponsible(
      rental.warehouse_responsible || currentOperator?.full_name || '',
    );
    setWarehouseSigDataUrl(null);
    setResignWarehouse(!rental.warehouse_signature);
    setWarehouseError(null);
    setWarehouseSuccess(null);

    const effectiveDriverId = rental.assigned_driver_id || rental.driver_id || '';
    const matchedDriver = effectiveDriverId
      ? partners.find((p) => p.id === effectiveDriverId)
      : undefined;
    setSelectedDriverId(effectiveDriverId);
    setAssignedDriverName(
      rental.assigned_driver_name ||
        matchedDriver?.name ||
        (currentOperator?.role === 'entregador' ? currentOperator.full_name : ''),
    );
    setSettlementConfirmedCheck(false);
    setSettlementMethod(rental.delivery_payment_method === 'cash' ? 'cash' : 'pix');
    setSettlementReceiptFile(null);
    setSettlementError(null);
    setSettlementSuccess(null);

    const activeWarehouseItems = seededWarehouse.filter((i) => i.checked);
    setDeliveryCheckedIds(
      rental.delivery_signed_at
        ? activeWarehouseItems.map((i) => i.id)
        : [],
    );
    setDeliveryExtraNotes(rental.delivery_extra_notes || '');
    setScheduledPickupTime(
      extractTimeHHMM(rental.scheduled_pickup_time, rental.end_date),
    );
    setSetupPhotoFile(null);
    setSetupPhotoPreview(rental.setup_photo_url ?? null);
    setDeliveryClientSigDataUrl(null);
    setResignDeliveryClient(!rental.delivery_client_signature);
    setDeliveryError(null);
    setDeliverySuccess(null);

    const basePickup =
      Array.isArray(rental.pickup_checklist) && rental.pickup_checklist.length > 0
        ? rental.pickup_checklist
        : activeWarehouseItems.map((i) => ({
            ...i,
            checked: Boolean(rental.pickup_signed_at),
          }));
    setPickupItems(basePickup);
    setDamageStatus(rental.damage_status ?? 'none');
    setDamageNotes(rental.damage_notes || '');
    setDamagePhotoFile(null);
    setDamagePhotoPreview(rental.damage_photo_url ?? null);
    setPickupStaffName(
      rental.pickup_staff_name ||
        rental.assigned_driver_name ||
        matchedDriver?.name ||
        currentOperator?.full_name ||
        '',
    );
    setPickupStaffSigDataUrl(null);
    setResignPickupStaff(!rental.pickup_staff_signature);
    setPickupClientSigDataUrl(null);
    setResignPickupClient(!rental.pickup_client_signature);
    setPickupError(null);
    setPickupSuccess(null);
  }, [rental.id]);

  // Atualiza fotos caso venham do Supabase em sync silencioso
  useEffect(() => {
    if (!setupPhotoFile && rental.setup_photo_url) {
      setSetupPhotoPreview(rental.setup_photo_url);
    }
    if (!damagePhotoFile && rental.damage_photo_url) {
      setDamagePhotoPreview(rental.damage_photo_url);
    }
  }, [rental.setup_photo_url, rental.damage_photo_url, setupPhotoFile, damagePhotoFile]);

  useEffect(() => {
    void preloadBrandPdfImages(settings);
  }, [settings]);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      if (setupPhotoPreview?.startsWith('blob:')) {
        URL.revokeObjectURL(setupPhotoPreview);
      }
      if (damagePhotoPreview?.startsWith('blob:')) {
        URL.revokeObjectURL(damagePhotoPreview);
      }
    };
  }, [pdfPreviewUrl, setupPhotoPreview, damagePhotoPreview]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pdfPreviewUrl && !payoutModalOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pdfPreviewUrl, payoutModalOpen]);

  const fallbackCustomer: Customer = useMemo(
    () =>
      customer ?? {
        id: rental.customer_id,
        full_name: 'Cliente não encontrado',
        cpf_cnpj: '—',
        phone: '',
        email: null,
        address: rental.event_address ?? null,
        event_address: rental.event_address ?? null,
        notes: null,
        created_at: rental.created_at,
      },
    [customer, rental],
  );

  const whatsappUrl = useMemo(() => {
    if (!fallbackCustomer.phone) return null;
    return buildRentalWhatsAppShareUrl({
      rental,
      customer: fallbackCustomer,
      toys,
      settings,
    });
  }, [rental, fallbackCustomer, toys, settings]);

  const isClientSigned = Boolean(rental.signature_url);

  const prepDelivery = useMemo(
    () =>
      deliveries.find(
        (d) => d.rental_id === rental.id && d.type === 'preparation',
      ) ?? null,
    [deliveries, rental.id],
  );

  const deliveryRecord = useMemo(
    () =>
      deliveries.find(
        (d) => d.rental_id === rental.id && d.type === 'delivery',
      ) ?? null,
    [deliveries, rental.id],
  );

  const pickupRecord = useMemo(
    () =>
      deliveries.find(
        (d) => d.rental_id === rental.id && d.type === 'pickup',
      ) ?? null,
    [deliveries, rental.id],
  );

  const stage1Done =
    isClientSigned &&
    (isRentalDepositConfirmed(rental) || rental.payment_status === 'paid');
  const stage2Done = Boolean(
    (rental.warehouse_signed_at && rental.warehouse_signature) || prepDelivery,
  );
  const stage3Done = Boolean(
    (rental.delivery_signed_at && rental.delivery_client_signature) ||
      deliveryRecord?.client_signature_url,
  );
  const stage4Done = Boolean(
    (rental.pickup_signed_at &&
      rental.pickup_staff_signature &&
      rental.pickup_client_signature) ||
      (rental.status === 'completed' && pickupRecord?.client_signature_url),
  );

  const inheritedWarehouseItems = useMemo(() => {
    const saved = Array.isArray(rental.warehouse_checklist)
      ? rental.warehouse_checklist.filter((i) => i.checked)
      : [];
    if (saved.length > 0) return saved;
    if (stage2Done) {
      return warehouseItems.filter((i) => i.checked);
    }
    return [];
  }, [rental.warehouse_checklist, stage2Done, warehouseItems]);

  const parsedDepositPct = normalizeDepositPercentage(
    Number(depositPctInput),
    normalizeDepositPercentage(settings.default_deposit_percentage, 30),
  );
  const computedDepositAmount = Number(
    ((rental.total_price * parsedDepositPct) / 100).toFixed(2),
  );
  const computedRemainingAmount = Number(
    Math.max(0, rental.total_price - computedDepositAmount).toFixed(2),
  );

  const isContractFullyPaid = rental.payment_status === 'paid';
  const pendingBalanceAmount = useMemo(() => {
    if (isContractFullyPaid) return 0;
    const total = Math.max(0, Number(rental.total_price ?? 0));
    const paidFromTx = transactions
      .filter(
        (tx) =>
          tx.rental_id === rental.id &&
          tx.type === 'income' &&
          tx.status === 'paid',
      )
      .reduce((acc, tx) => acc + Math.max(0, Number(tx.gross_amount ?? 0)), 0);

    if (paidFromTx > 0) {
      return Number(Math.max(0, total - paidFromTx).toFixed(2));
    }

    if (
      rental.payment_status === 'deposit_paid' ||
      rental.payment_status === 'partial'
    ) {
      const breakdown = resolveRentalDepositBreakdown(
        rental,
        settings.default_deposit_percentage,
      );
      return Number(Math.max(0, total - breakdown.depositAmount).toFixed(2));
    }

    return Number(total.toFixed(2));
  }, [isContractFullyPaid, rental, settings.default_deposit_percentage, transactions]);

  const interpolatedContractText = useMemo(
    () =>
      interpolateContractTemplate(customClause, {
        rental,
        customer: fallbackCustomer,
        toys,
        settings,
      }),
    [customClause, rental, fallbackCustomer, toys, settings],
  );

  const completionWhatsAppHref = useMemo(() => {
    const baseHref = fallbackCustomer.phone
      ? buildWhatsAppHref(fallbackCustomer.phone)
      : null;
    if (!baseHref) return null;

    const validationIso = rental.pickup_signed_at || new Date().toISOString();
    const validationLabel = formatDateTimePtBR(validationIso);
    const inspectionLabel = getDamageLabel(
      rental.damage_status ?? damageStatus,
    );

    const text = [
      `Olá, ${fallbackCustomer.full_name}! 🎉`,
      '',
      'Confirmamos que a retirada dos equipamentos da *LocaBrink* foi concluída e conferida com sucesso!',
      `✅ Status da vistoria: ${inspectionLabel}`,
      `✍️ Assinatura registrada e validada em: ${validationLabel}`,
      '',
      'Muito obrigado por escolher a LocaBrink para fazer parte desse momento especial!',
      '',
      '⭐ *Sua opinião é muito importante para nós!* Avalie nosso atendimento no Google clicando no link abaixo:',
      'https://g.page/r/CaOmsFJRyVBxEBM/review',
      '',
      '📸 *Acompanhe nossas novidades e promoções no Instagram:*',
      'https://www.instagram.com/loca_brink',
      '',
      'Conte sempre conosco! 🎈',
    ].join('\n');

    return `${baseHref}?text=${encodeURIComponent(text)}`;
  }, [fallbackCustomer.full_name, fallbackCustomer.phone, rental.pickup_signed_at, rental.damage_status, damageStatus]);

  const buildSetupWhatsAppHref = (pickupTimeOverride?: string | null): string | null => {
    const baseHref = fallbackCustomer.phone
      ? buildWhatsAppHref(fallbackCustomer.phone)
      : null;
    if (!baseHref) return null;

    const pickupTimeLabel =
      (pickupTimeOverride ?? scheduledPickupTime).trim() ||
      rental.scheduled_pickup_time ||
      extractTimeHHMM(null, rental.end_date);
    const toyNamesList = toys.map((t) => t.name.trim()).filter(Boolean);
    const toysText =
      toyNamesList.length > 0 ? toyNamesList.join(', ') : 'brinquedos';

    const text = [
      `Olá, ${fallbackCustomer.full_name}! 🎉`,
      '',
      `Confirmamos que a entrega e montagem (${toysText}) da *${settings.company_name}* foram concluídas e conferidas com sucesso!`,
      `⏰ *Horário combinado para a retirada:* ${pickupTimeLabel}`,
      '',
      'Desejamos um excelente evento e muita diversão a todos! 🎈✨',
      '',
      `Equipe *${settings.company_name}*`,
    ].join('\n');

    return `${baseHref}?text=${encodeURIComponent(text)}`;
  };

  const setupWhatsAppHref = useMemo(
    () => buildSetupWhatsAppHref(scheduledPickupTime),
    [
      fallbackCustomer.full_name,
      fallbackCustomer.phone,
      scheduledPickupTime,
      rental.scheduled_pickup_time,
      rental.end_date,
      toys,
      settings.company_name,
    ],
  );

  const handleCopySignLink = async () => {
    try {
      await navigator.clipboard.writeText(getPublicSignUrl(rental.id));
      setCopiedSignLink(true);
      setTimeout(() => setCopiedSignLink(false), 2500);
    } catch {
      setCopiedSignLink(false);
    }
  };

  const handleStatusChange = async (nextStatus: RentalStatus) => {
    setIsUpdatingStatus(true);
    setStatusFeedback(null);
    try {
      await onUpdateRentalStatus(rental.id, nextStatus);
      setStatusFeedback('Status atualizado');
      setTimeout(() => setStatusFeedback(null), 2200);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleSaveDepositPercentage = async () => {
    if (!onUpdateRental) return;
    setIsSavingDepositPct(true);
    setDepositError(null);
    setDepositFeedback(null);
    try {
      await onUpdateRental(rental.id, {
        customer_id: rental.customer_id,
        toy_ids: rental.toy_ids,
        items_quantities: rental.items_quantities ?? null,
        start_date: rental.start_date,
        end_date: rental.end_date,
        event_dates: rental.event_dates ?? null,
        event_address: rental.event_address ?? null,
        delivery_notes: rental.delivery_notes ?? null,
        contract_number: rental.contract_number ?? null,
        total_price: rental.total_price,
        extra_hours: rental.extra_hours ?? 0,
        extra_hour_rate: rental.extra_hour_rate ?? 0,
        discount_amount: rental.discount_amount ?? 0,
        down_payment: computedDepositAmount,
        deposit_percentage: parsedDepositPct,
        deposit_amount: computedDepositAmount,
        status: rental.status,
        payment_status: rental.payment_status,
        signature_url: rental.signature_url ?? null,
        signed_at: rental.signed_at ?? null,
        contract_signed_at: rental.contract_signed_at ?? null,
        payment_receipt_url: rental.payment_receipt_url ?? null,
        payment_informed_at: rental.payment_informed_at ?? null,
        partner_id: rental.partner_id ?? null,
        seller_id: rental.seller_id ?? null,
        driver_id: rental.driver_id ?? null,
        sale_origin: rental.sale_origin ?? 'matrix',
        partner_payout_percentage: rental.partner_payout_percentage ?? 0,
        partner_payout_amount: rental.partner_payout_amount ?? 0,
      });
      setDepositFeedback(
        `Sinal atualizado para ${parsedDepositPct}% (${formatBRL(computedDepositAmount)}).`,
      );
      setTimeout(() => setDepositFeedback(null), 3500);
    } catch (err) {
      setDepositError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar o percentual de sinal.',
      );
    } finally {
      setIsSavingDepositPct(false);
    }
  };

  const handleValidateDepositReceipt = async (
    targetStatus: 'deposit_paid' | 'paid' = 'deposit_paid',
  ) => {
    if (!onApproveDepositReceipt) return;
    setIsValidatingReceipt(true);
    setReceiptActionError(null);
    setReceiptActionSuccess(null);
    try {
      await onApproveDepositReceipt(rental.id, targetStatus);
      setReceiptActionSuccess(
        targetStatus === 'paid'
          ? 'Pagamento integral (100%) confirmado!'
          : 'Comprovante validado e sinal pago confirmado!',
      );
      setTimeout(() => setReceiptActionSuccess(null), 4000);
    } catch (err) {
      setReceiptActionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar o comprovante.',
      );
    } finally {
      setIsValidatingReceipt(false);
    }
  };

  const handleConfirmDeleteRental = async () => {
    if (!onDeleteRental) return;
    setIsDeletingRental(true);
    setDeleteRentalError(null);
    try {
      await onDeleteRental(rental.id);
      onClose();
    } catch (err) {
      setDeleteRentalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir o contrato/reserva.',
      );
    } finally {
      setIsDeletingRental(false);
    }
  };

  const handleOpenPdfModal = async () => {
    await preloadBrandPdfImages(settings);
    if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    const url = createRentalDocumentPdfBlobUrl({
      docType: 'contract',
      rental,
      customer: fallbackCustomer,
      toys,
      settings,
      customClause,
    });
    setPdfPreviewUrl(url);
  };

  const handleDownloadPdf = async () => {
    await preloadBrandPdfImages(settings);
    downloadRentalDocumentPdf({
      docType: 'contract',
      rental,
      customer: fallbackCustomer,
      toys,
      settings,
      customClause,
    });
  };

  const handlePrintPdf = () => {
    const win = pdfIframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    }
  };

  // Etapa 2 handlers
  const handleAddWarehouseItem = (
    label: string,
    source: 'quick' | 'kit' | 'custom' = 'custom',
  ) => {
    const clean = label.trim();
    if (!clean) return;
    const already = warehouseItems.some(
      (item) => item.label.toLowerCase() === clean.toLowerCase(),
    );
    if (already) {
      setWarehouseItems((prev) =>
        prev.map((item) =>
          item.label.toLowerCase() === clean.toLowerCase()
            ? { ...item, checked: true }
            : item,
        ),
      );
    } else {
      setWarehouseItems((prev) => [
        ...prev,
        {
          id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label: clean,
          checked: true,
          source,
        },
      ]);
    }
    if (source === 'custom') {
      setNewWarehouseItemLabel('');
    }
  };

  const profileOperatorId =
    currentOperator?.id && profiles.some((p) => p.id === currentOperator.id)
      ? currentOperator.id
      : null;

  const handleValidateWarehouseStage = async () => {
    setWarehouseError(null);
    setWarehouseSuccess(null);
    const checkedItems = warehouseItems.filter((item) => item.checked);
    if (checkedItems.length === 0) {
      setWarehouseError(
        'Selecione ou adicione ao menos 1 item separado no checklist do galpão.',
      );
      return;
    }
    const cleanResponsible = warehouseResponsible.trim();
    if (!cleanResponsible) {
      setWarehouseError('Informe o nome do responsável pela separação no galpão.');
      return;
    }
    const rawSignature = resignWarehouse
      ? warehouseSigDataUrl
      : rental.warehouse_signature || warehouseSigDataUrl;
    if (!rawSignature) {
      setWarehouseError(
        'Colete a assinatura digital do responsável antes de validar a separação.',
      );
      return;
    }

    setIsSavingWarehouse(true);
    try {
      const signatureUrl = rawSignature.startsWith('data:')
        ? await uploadOperationalSignatureToStorage(
            rawSignature,
            rental.id,
            'warehouse',
          )
        : rawSignature;
      const signedAt = new Date().toISOString();
      const safeChecklist = Array.isArray(checkedItems) ? checkedItems : [];

      const operationalPatch: Partial<Rental> = {
        warehouse_checklist: safeChecklist,
        warehouse_responsible: cleanResponsible,
        warehouse_signature: signatureUrl,
        warehouse_signed_at: signedAt,
      };

      if (onUpdateOperationalFields) {
        const updatedRental = await onUpdateOperationalFields(
          rental.id,
          operationalPatch,
        );
        setRental((prev) => updatedRental ?? { ...prev, ...operationalPatch });
      } else {
        setRental((prev) => ({ ...prev, ...operationalPatch }));
      }

      if (onSaveDeliveryChecklist) {
        try {
          await onSaveDeliveryChecklist({
            existingId: prepDelivery?.id ?? null,
            rentalId: rental.id,
            type: 'preparation',
            checkedItems: safeChecklist.map((i) => ({
              id: i.id,
              label: i.label,
              checked: i.checked,
              source: i.source === 'kit' ? 'kit' : 'template',
            })),
            notes: `Separação validada no galpão (${safeChecklist.length} itens).`,
            operatorId: profileOperatorId,
            operatorName: cleanResponsible,
            operatorSignatureDataUrl: signatureUrl,
          });
        } catch (mirrorErr) {
          if (!onUpdateOperationalFields) throw mirrorErr;
          console.warn(
            '[LocaBrink] Sync secundário em deliveries (galpão) falhou:',
            mirrorErr,
          );
        }
      }

      setResignWarehouse(false);
      setWarehouseSigDataUrl(null);
      setDeliveryCheckedIds([]);
      setWarehouseSuccess(
        'Separação do galpão validada e assinatura salva! Etapa 3 (Entrega & Montagem) liberada.',
      );
    } catch (err) {
      setWarehouseError(
        `Erro ao validar: ${extractSupabaseErrorMessage(err)}`,
      );
    } finally {
      setIsSavingWarehouse(false);
    }
  };

  // Etapa 3 handlers
  const handleConfirmDeliveryPaymentSettlement = async () => {
    setSettlementError(null);
    setSettlementSuccess(null);
    if (!settlementConfirmedCheck) {
      setSettlementError(
        'Marque a caixa de confirmação de recebimento do saldo antes de liberar a montagem.',
      );
      return;
    }
    if (!onConfirmDeliverySettlement) {
      setSettlementError('Ação de quitação não configurada nesta tela.');
      return;
    }

    const cleanDriverId = selectedDriverId.trim() || null;
    const cleanDriverName =
      assignedDriverName.trim() ||
      currentOperator?.full_name?.trim() ||
      'Entregador';

    setIsConfirmingSettlement(true);
    try {
      const maybeUpdated = await onConfirmDeliverySettlement({
        rentalId: rental.id,
        paymentMethod: settlementMethod,
        receiptFile: settlementReceiptFile,
        driverName: cleanDriverName,
        driverId: cleanDriverId,
      });
      setRental((prev) =>
        maybeUpdated && typeof maybeUpdated === 'object'
          ? maybeUpdated
          : {
              ...prev,
              payment_status: 'paid',
              delivery_payment_method: settlementMethod,
              assigned_driver_name: cleanDriverName,
              driver_id: cleanDriverId,
              assigned_driver_id: cleanDriverId,
            },
      );
      setSettlementReceiptFile(null);
      setSettlementConfirmedCheck(false);
      setSettlementSuccess(
        'Quitação integral confirmada e lançada no financeiro! Montagem liberada.',
      );
    } catch (err) {
      setSettlementError(
        `Erro ao validar: ${extractSupabaseErrorMessage(err)}`,
      );
    } finally {
      setIsConfirmingSettlement(false);
    }
  };

  const handleSetupPhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (setupPhotoPreview?.startsWith('blob:')) {
      URL.revokeObjectURL(setupPhotoPreview);
    }
    setSetupPhotoFile(file);
    setSetupPhotoPreview(URL.createObjectURL(file));
  };

  const handleValidateDeliveryAndSetup = async () => {
    setDeliveryError(null);
    setDeliverySuccess(null);

    if (!isContractFullyPaid) {
      setDeliveryError(
        'ATENÇÃO: Saldo pendente. Confirme a quitação integral antes de validar a entrega e montagem.',
      );
      return;
    }

    const driverName = assignedDriverName.trim();
    if (!driverName) {
      setDeliveryError('Selecione ou informe o nome do entregador responsável.');
      return;
    }
    const cleanDriverId = selectedDriverId.trim() || null;

    if (inheritedWarehouseItems.length === 0) {
      setDeliveryError(
        'Conclua primeiro a Etapa 2 (Separação no Galpão) para herdar os itens da montagem.',
      );
      return;
    }

    const rawClientSig = resignDeliveryClient
      ? deliveryClientSigDataUrl
      : rental.delivery_client_signature || deliveryClientSigDataUrl;
    if (!rawClientSig) {
      setDeliveryError(
        'A assinatura do cliente no local é obrigatória para validar a entrega e montagem.',
      );
      return;
    }

    setIsSavingDelivery(true);
    try {
      let uploadedSetupPhoto = rental.setup_photo_url ?? null;
      if (setupPhotoFile) {
        uploadedSetupPhoto = await uploadOperationalProofPhotoToStorage(
          setupPhotoFile,
          rental.id,
          'setup',
        );
      }

      const clientSigUrl = rawClientSig.startsWith('data:')
        ? await uploadOperationalSignatureToStorage(
            rawClientSig,
            rental.id,
            'delivery_client',
          )
        : rawClientSig;

      const signedAt = new Date().toISOString();
      const nextStatus: RentalStatus =
        rental.status === 'completed' ? 'completed' : 'in_progress';
      const initialPickupList =
        Array.isArray(rental.pickup_checklist) && rental.pickup_checklist.length > 0
          ? rental.pickup_checklist
          : inheritedWarehouseItems.map((item) => ({
              ...item,
              checked: false,
            }));
      const cleanPickupTime = scheduledPickupTime.trim() || null;

      const operationalPatch: Partial<Rental> = {
        driver_id: cleanDriverId,
        assigned_driver_id: cleanDriverId,
        assigned_driver_name: driverName,
        delivery_extra_notes: deliveryExtraNotes.trim() || null,
        setup_photo_url: uploadedSetupPhoto,
        scheduled_pickup_time: cleanPickupTime,
        delivery_client_signature: clientSigUrl,
        delivery_signed_at: signedAt,
        pickup_checklist: Array.isArray(initialPickupList)
          ? initialPickupList
          : [],
        status: nextStatus,
      };

      if (onUpdateOperationalFields) {
        const updatedRental = await onUpdateOperationalFields(
          rental.id,
          operationalPatch,
        );
        setRental((prev) => updatedRental ?? { ...prev, ...operationalPatch });
      } else {
        setRental((prev) => ({ ...prev, ...operationalPatch }));
      }

      if (onSaveDeliveryChecklist) {
        try {
          await onSaveDeliveryChecklist({
            existingId: deliveryRecord?.id ?? null,
            rentalId: rental.id,
            type: 'delivery',
            checkedItems: inheritedWarehouseItems.map((item) => ({
              id: item.id,
              label: item.label,
              checked:
                deliveryCheckedIds.length > 0
                  ? deliveryCheckedIds.includes(item.id)
                  : true,
              source: item.source === 'kit' ? 'kit' : 'template',
            })),
            notes:
              deliveryExtraNotes.trim() ||
              `Entrega validada (${driverName}). Retirada combinada: ${cleanPickupTime || 'a combinar'}.`,
            operatorId: profileOperatorId,
            operatorName: driverName,
            operatorSignatureDataUrl:
              rental.warehouse_signature || clientSigUrl,
            clientSignatureDataUrl: clientSigUrl,
            proofPhotoFile: null,
            existingProofPhotoUrl: uploadedSetupPhoto,
          });
        } catch (mirrorErr) {
          if (!onUpdateOperationalFields) throw mirrorErr;
          console.warn(
            '[LocaBrink] Sync secundário em deliveries (entrega) falhou:',
            mirrorErr,
          );
        }
      }

      setSetupPhotoFile(null);
      if (uploadedSetupPhoto) setSetupPhotoPreview(uploadedSetupPhoto);
      setResignDeliveryClient(false);
      setDeliveryClientSigDataUrl(null);
      setPickupItems(initialPickupList);
      setDeliverySuccess(
        `Entrega e montagem validadas! Horário de retirada (${cleanPickupTime || 'a combinar'}) registrado.`,
      );

      const waUrl = buildSetupWhatsAppHref(cleanPickupTime);
      if (waUrl) {
        openExternalLinkInNewTab(waUrl);
      }
    } catch (err) {
      setDeliveryError(
        `Erro ao validar: ${extractSupabaseErrorMessage(err)}`,
      );
    } finally {
      setIsSavingDelivery(false);
    }
  };

  // Etapa 4 handlers
  const handleDamagePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (damagePhotoPreview?.startsWith('blob:')) {
      URL.revokeObjectURL(damagePhotoPreview);
    }
    setDamagePhotoFile(file);
    setDamagePhotoPreview(URL.createObjectURL(file));
  };

  const handleCompletePickupStage = async () => {
    setPickupError(null);
    setPickupSuccess(null);

    const staffName =
      pickupStaffName.trim() ||
      assignedDriverName.trim() ||
      currentOperator?.full_name?.trim() ||
      'Equipe LocaBrink';
    const rawStaffSig = resignPickupStaff
      ? pickupStaffSigDataUrl
      : rental.pickup_staff_signature || pickupStaffSigDataUrl;
    const rawClientSig = resignPickupClient
      ? pickupClientSigDataUrl
      : rental.pickup_client_signature || pickupClientSigDataUrl;

    if (!rawStaffSig) {
      setPickupError(
        'A assinatura digital do responsável pela retirada é obrigatória.',
      );
      return;
    }
    if (!rawClientSig) {
      setPickupError(
        'A assinatura digital do cliente na retirada é obrigatória.',
      );
      return;
    }
    if (
      (damageStatus === 'normal_wear' || damageStatus === 'client_misuse') &&
      !damageNotes.trim()
    ) {
      setPickupError(
        'Descreva os detalhes da vistoria / avaria no campo de observações.',
      );
      return;
    }

    setIsSavingPickup(true);
    try {
      let uploadedDamagePhoto = rental.damage_photo_url ?? null;
      if (damagePhotoFile) {
        uploadedDamagePhoto = await uploadOperationalProofPhotoToStorage(
          damagePhotoFile,
          rental.id,
          'damage',
        );
      }

      const staffSigUrl = rawStaffSig.startsWith('data:')
        ? await uploadOperationalSignatureToStorage(
            rawStaffSig,
            rental.id,
            'pickup_staff',
          )
        : rawStaffSig;
      const clientSigUrl = rawClientSig.startsWith('data:')
        ? await uploadOperationalSignatureToStorage(
            rawClientSig,
            rental.id,
            'pickup_client',
          )
        : rawClientSig;

      const signedAt = new Date().toISOString();
      const safePickupChecklist = Array.isArray(pickupItems) ? pickupItems : [];

      const operationalPatch: Partial<Rental> = {
        pickup_checklist: safePickupChecklist,
        damage_status: damageStatus,
        damage_notes: damageNotes.trim() || null,
        damage_photo_url: uploadedDamagePhoto,
        pickup_staff_name: staffName,
        pickup_staff_signature: staffSigUrl,
        pickup_client_signature: clientSigUrl,
        pickup_signed_at: signedAt,
        status: 'completed',
      };

      if (onUpdateOperationalFields) {
        const updatedRental = await onUpdateOperationalFields(
          rental.id,
          operationalPatch,
        );
        setRental((prev) => updatedRental ?? { ...prev, ...operationalPatch });
      } else {
        setRental((prev) => ({ ...prev, ...operationalPatch }));
      }

      if (onSaveDeliveryChecklist) {
        try {
          await onSaveDeliveryChecklist({
            existingId: pickupRecord?.id ?? null,
            rentalId: rental.id,
            type: 'pickup',
            checkedItems: safePickupChecklist.map((item) => ({
              id: item.id,
              label: item.label,
              checked: item.checked,
              source: item.source === 'kit' ? 'kit' : 'template',
            })),
            notes: `${getDamageLabel(damageStatus)}${damageNotes.trim() ? ` — ${damageNotes.trim()}` : ''}`,
            operatorId: profileOperatorId,
            operatorName: staffName,
            operatorSignatureDataUrl: staffSigUrl,
            clientSignatureDataUrl: clientSigUrl,
            proofPhotoFile: null,
            existingProofPhotoUrl: uploadedDamagePhoto,
          });
        } catch (mirrorErr) {
          if (!onUpdateOperationalFields) throw mirrorErr;
          console.warn(
            '[LocaBrink] Sync secundário em deliveries (retirada) falhou:',
            mirrorErr,
          );
        }
      }

      setDamagePhotoFile(null);
      if (uploadedDamagePhoto) setDamagePhotoPreview(uploadedDamagePhoto);
      setResignPickupStaff(false);
      setResignPickupClient(false);
      setPickupStaffSigDataUrl(null);
      setPickupClientSigDataUrl(null);
      setPickupSuccess(
        'Retirada concluída, dupla assinatura validada e locação marcada como Finalizada!',
      );
    } catch (err) {
      setPickupError(
        `Erro ao validar: ${extractSupabaseErrorMessage(err)}`,
      );
    } finally {
      setIsSavingPickup(false);
    }
  };

  const contractRefLabel =
    rental.contract_number?.trim() || `#${rental.id.slice(0, 8)}`;

  const stepsMeta: {
    step: ContractDossierStep;
    title: string;
    subtitle: string;
    done: boolean;
  }[] = [
    {
      step: 1,
      title: 'Etapa 1: Contrato & Pagamento',
      subtitle: stage1Done ? 'Assinado & Sinal OK' : 'Aguardando validação',
      done: stage1Done,
    },
    {
      step: 2,
      title: 'Etapa 2: Separação no Galpão',
      subtitle: stage2Done ? 'Validado no galpão' : 'Pendente',
      done: stage2Done,
    },
    {
      step: 3,
      title: 'Etapa 3: Entrega & Montagem',
      subtitle: stage3Done
        ? 'Montado & Assinado'
        : isContractFullyPaid
          ? 'Pronto p/ entrega'
          : 'Trava financeira',
      done: stage3Done,
    },
    {
      step: 4,
      title: 'Etapa 4: Retirada & Finalização',
      subtitle: stage4Done ? 'Concluído' : 'Pendente',
      done: stage4Done,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Dossiê do contrato de ${fallbackCustomer.full_name}`}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#f8fafc] text-slate-900"
    >
      {/* Cabeçalho Fixo + Barra Superior de 4 Etapas */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar / Fechar</span>
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-base font-bold text-slate-900 sm:text-lg">
                  {fallbackCustomer.full_name}
                </h1>
                <span className="font-mono text-xs text-slate-400">
                  {contractRefLabel}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Phone className="h-3 w-3 text-slate-400" />
                  {fallbackCustomer.phone || 'Sem WhatsApp'}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Calendar className="h-3 w-3 text-slate-400" />
                  {formatRentalDatesLabel(rental)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <span className="block text-[11px] font-medium text-slate-500">
                Valor Total
              </span>
              <span className="font-mono text-base font-bold text-[#2563eb] tabular-nums sm:text-lg">
                {formatBRL(rental.total_price)}
              </span>
            </div>

            <div className="hidden sm:flex flex-col items-end text-right">
              <span
                className={`text-xs font-semibold ${RENTAL_STATUS_META[rental.status].colorClass}`}
              >
                {RENTAL_STATUS_META[rental.status].label}
              </span>
              <span className="text-[11px] text-slate-500">
                {PAYMENT_STATUS_META[rental.payment_status].label}
              </span>
            </div>
          </div>
        </div>

        {/* Barra Horizontal da Esteira Operacional em 4 Etapas */}
        <div className="border-t border-slate-100 bg-slate-50/80">
          <nav
            aria-label="Esteira Operacional em 4 Etapas"
            className="mx-auto grid max-w-6xl grid-cols-2 gap-2 px-4 py-2.5 sm:px-6 lg:grid-cols-4"
          >
            {stepsMeta.map((item) => {
              const isActive = activeStep === item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => setActiveStep(item.step)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all ${
                    isActive
                      ? 'border-[#2563eb] bg-white shadow-sm ring-1 ring-[#2563eb]/20'
                      : item.done
                        ? 'border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50'
                        : 'border-slate-200 bg-white/80 hover:bg-white'
                  }`}
                >
                  <div className="min-w-0">
                    <span
                      className={`block truncate text-xs font-bold ${
                        isActive ? 'text-[#2563eb]' : 'text-slate-900'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-[11px] font-medium ${
                        item.done
                          ? 'text-emerald-700'
                          : isActive
                            ? 'text-slate-600'
                            : 'text-slate-500'
                      }`}
                    >
                      {item.subtitle}
                    </span>
                  </div>

                  {item.done ? (
                    <span
                      title="Concluído"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </span>
                  ) : (
                    <span
                      title="Pendente"
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        isActive
                          ? 'bg-[#2563eb] text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {item.step}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Conteúdo Principal da Etapa Selecionada */}
      <div className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* ================================================================
            ETAPA 1 — CONTRATO & PAGAMENTO
            ================================================================ */}
        {activeStep === 1 && (
          <div className="space-y-6">
            {/* Seção A — Ações Rápidas do Contrato */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Etapa 1 — Contrato & Pagamento
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Contrato assinado pelo cliente, conferência de comprovante, ajuste do % de sinal e controle de status.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {!isDriverView &&
                    rental.status === 'pendente_analise' &&
                    onAcceptRequest && (
                      <button
                        type="button"
                        disabled={isUpdatingStatus}
                        onClick={async () => {
                          setIsUpdatingStatus(true);
                          try {
                            await onAcceptRequest(rental.id);
                          } finally {
                            setIsUpdatingStatus(false);
                          }
                        }}
                        className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>
                          {isUpdatingStatus
                            ? 'Liberando contrato...'
                            : 'Aceitar Solicitação e Enviar Contrato'}
                        </span>
                      </button>
                    )}

                  {whatsappUrl ? (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>Enviar Contrato / Cobrança via WhatsApp</span>
                      <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled
                      title="Cliente sem telefone WhatsApp cadastrado"
                      className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-400 whitespace-nowrap shrink-0"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>Enviar Contrato / Cobrança via WhatsApp</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleOpenPdfModal()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Gerar / Imprimir PDF do Contrato</span>
                  </button>

                  {!isDriverView && (
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-[#f8fafc] px-3 py-1.5">
                      <label
                        htmlFor="dossier-status-select"
                        className="text-xs font-semibold text-slate-700 whitespace-nowrap"
                      >
                        Status:
                      </label>
                      <select
                        id="dossier-status-select"
                        value={rental.status}
                        disabled={isUpdatingStatus}
                        onChange={(e) =>
                          void handleStatusChange(e.target.value as RentalStatus)
                        }
                        className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:opacity-60"
                      >
                        {STATUS_SELECT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      {statusFeedback && (
                        <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                          {statusFeedback}
                        </span>
                      )}
                    </div>
                  )}

                  {!isDriverView && onEditRentalContract && (
                    <button
                      type="button"
                      onClick={() => onEditRentalContract(rental.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#2563eb]" />
                      <span>Ajustar Valores / Horários</span>
                    </button>
                  )}

                  {!isDriverView && onDeleteRental && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteRentalError(null);
                        setConfirmDeleteRental((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#ef4444] transition-colors hover:bg-red-100 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Excluir Contrato</span>
                    </button>
                  )}
                </div>
              </div>

              {confirmDeleteRental && onDeleteRental && (
                <div
                  role="alertdialog"
                  aria-labelledby="dossier-delete-title"
                  className="mt-4 rounded-xl border border-[#ef4444]/40 bg-red-50/90 p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <p
                        id="dossier-delete-title"
                        className="text-xs font-bold text-red-900"
                      >
                        Excluir Contrato / Reserva {contractRefLabel}
                      </p>
                      <p className="text-xs leading-relaxed text-red-800">
                        Tem certeza? Isso excluirá permanentemente o contrato de{' '}
                        <strong>{fallbackCustomer.full_name}</strong> e removerá as movimentações financeiras vinculadas.
                      </p>

                      {deleteRentalError && (
                        <p className="text-xs font-semibold text-[#ef4444]">
                          {deleteRentalError}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isDeletingRental}
                          onClick={() => void handleConfirmDeleteRental()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#ef4444] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-red-600 disabled:opacity-60"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>
                            {isDeletingRental
                              ? 'Excluindo contrato...'
                              : 'Confirmar Exclusão do Contrato'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingRental}
                          onClick={() => {
                            setConfirmDeleteRental(false);
                            setDeleteRentalError(null);
                          }}
                          className="inline-flex h-8 items-center rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Seção A2 — Sinal de Entrada (%) & Conferência de Comprovante */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Esquerda: Edição do Percentual de Sinal */}
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                      <Percent className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="font-display text-sm font-bold text-slate-900">
                        Sinal de Entrada da Reserva
                      </h2>
                      <p className="text-xs text-slate-500">
                        Percentual de sinal deste contrato (padrão:{' '}
                        {normalizeDepositPercentage(settings.default_deposit_percentage, 30)}%).
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="dossier-deposit-pct"
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        Percentual (%)
                      </label>
                      <input
                        id="dossier-deposit-pct"
                        type="number"
                        min={1}
                        max={100}
                        step={0.5}
                        disabled={isDriverView || !onUpdateRental}
                        value={depositPctInput}
                        onChange={(e) => {
                          setDepositPctInput(e.target.value);
                          setDepositFeedback(null);
                          setDepositError(null);
                        }}
                        className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-sm font-bold text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    <div>
                      <span className="block text-[11px] font-semibold text-slate-500">
                        Valor do Sinal
                      </span>
                      <p className="mt-2 font-mono text-sm font-bold text-[#2563eb] tabular-nums">
                        {formatBRL(computedDepositAmount)}
                      </p>
                    </div>

                    <div>
                      <span className="block text-[11px] font-semibold text-slate-500">
                        Saldo na Entrega
                      </span>
                      <p className="mt-2 font-mono text-sm font-bold text-slate-800 tabular-nums">
                        {formatBRL(computedRemainingAmount)}
                      </p>
                    </div>
                  </div>

                  {!isDriverView && onUpdateRental && (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={isSavingDepositPct}
                        onClick={() => void handleSaveDepositPercentage()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>
                          {isSavingDepositPct ? 'Salvando sinal...' : 'Salvar % do Sinal'}
                        </span>
                      </button>
                      {depositFeedback && (
                        <span className="text-xs font-semibold text-emerald-700">
                          {depositFeedback}
                        </span>
                      )}
                      {depositError && (
                        <span className="text-xs font-medium text-[#ef4444]">
                          {depositError}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Direita: Comprovante Anexado e Botão Exclusivo do Gestor */}
                <div className="space-y-4 border-t border-slate-100 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div
                        className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                          rental.payment_status === 'receipt_submitted'
                            ? 'bg-amber-50 text-amber-600'
                            : rental.payment_status === 'deposit_paid' ||
                                rental.payment_status === 'paid' ||
                                rental.payment_status === 'partial'
                              ? 'bg-emerald-50 text-emerald-600'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <Receipt className="h-4 w-4" />
                      </div>
                      <div>
                        <h2 className="font-display text-sm font-bold text-slate-900">
                          Comprovante e Confirmação Financeira
                        </h2>
                        <p className="text-xs text-slate-500">
                          {isDriverView
                            ? 'Validação exclusiva do gestor (para quitação na entrega, acesse a Etapa 3).'
                            : 'Somente o gestor confirma o recebimento do sinal ou saldo total nesta etapa.'}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        rental.payment_status === 'receipt_submitted'
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : rental.payment_status === 'deposit_paid' ||
                              rental.payment_status === 'partial'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : rental.payment_status === 'paid'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                      }`}
                    >
                      {PAYMENT_STATUS_META[rental.payment_status].label}
                    </span>
                  </div>

                  {isSafeHttpOrHttpsUrl(rental.payment_receipt_url) ? (
                    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-3.5 sm:flex-row sm:items-center">
                      {isPdfUrl(rental.payment_receipt_url) ? (
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-[#2563eb]">
                          <FileText className="h-7 w-7" />
                        </div>
                      ) : (
                        <a
                          href={rental.payment_receipt_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white"
                        >
                          <img
                            src={rental.payment_receipt_url}
                            alt="Comprovante enviado pelo cliente"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        </a>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-semibold text-slate-900">
                          Comprovante anexado pelo cliente
                        </p>
                        {rental.payment_informed_at && (
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            Enviado em {formatDateTimePtBR(rental.payment_informed_at)}
                          </p>
                        )}
                        <a
                          href={rental.payment_receipt_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563eb] hover:underline"
                        >
                          <span>Abrir / Baixar Comprovante</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-[#f8fafc] px-4 py-3 text-xs text-slate-500">
                      Nenhum comprovante anexado pelo cliente até o momento.
                    </div>
                  )}

                  {receiptActionError && (
                    <p className="text-xs font-medium text-[#ef4444]">
                      {receiptActionError}
                    </p>
                  )}
                  {receiptActionSuccess && (
                    <p className="text-xs font-semibold text-emerald-700">
                      {receiptActionSuccess}
                    </p>
                  )}

                  {!isDriverView && onApproveDepositReceipt && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      {rental.payment_status !== 'deposit_paid' &&
                        rental.payment_status !== 'paid' && (
                          <button
                            type="button"
                            disabled={isValidatingReceipt}
                            onClick={() =>
                              void handleValidateDepositReceipt('deposit_paid')
                            }
                            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                          >
                            <ShieldCheck className="h-4 w-4" />
                            <span>
                              {isValidatingReceipt
                                ? 'Confirmando...'
                                : 'Confirmar Recebimento do Caução / Sinal'}
                            </span>
                          </button>
                        )}

                      {rental.payment_status !== 'paid' && (
                        <button
                          type="button"
                          disabled={isValidatingReceipt}
                          onClick={() => void handleValidateDepositReceipt('paid')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Confirmar Pagamento Integral (100%)</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {!isDriverView &&
                rental.sale_origin !== 'partner_direct' &&
                Number(rental.partner_payout_amount ?? 0) > 0 && (
                  <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Repasse ao Parceiro ({rental.partner_payout_percentage ?? 0}%)
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            rental.partner_payout_status === 'paid'
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {rental.partner_payout_status === 'paid'
                            ? 'Pago'
                            : 'Pendente'}
                        </span>
                      </div>
                      <p className="font-mono text-xs font-semibold text-[#2563eb] tabular-nums">
                        Valor do repasse: {formatBRL(Number(rental.partner_payout_amount ?? 0))}
                        {rental.partner_id
                          ? ` · ${partners.find((p) => p.id === rental.partner_id)?.name ?? 'Parceiro'}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isSafeHttpOrHttpsUrl(rental.partner_payout_receipt_url) && (
                        <a
                          href={rental.partner_payout_receipt_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Ver Comprovante do Repasse</span>
                        </a>
                      )}
                      {onMarkPartnerPayoutPaid && (
                        <button
                          type="button"
                          onClick={() => setPayoutModalOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          <span>
                            {rental.partner_payout_status === 'paid'
                              ? 'Editar Comprovante'
                              : 'Marcar Repasse como Pago'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
            </section>

            {/* Assinatura do Contrato pelo Cliente */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      isClientSigned
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-amber-50 text-amber-600'
                    }`}
                  >
                    <FileSignature className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Assinatura Digital do Contrato (Cliente)
                    </h3>
                    {isClientSigned ? (
                      <p className="mt-0.5 text-xs font-semibold text-emerald-700">
                        Assinado pelo cliente
                        {rental.signed_at
                          ? ` em ${formatDateTimePtBR(rental.signed_at)}`
                          : ''}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-xs text-amber-700">
                        Aguardando assinatura digital do locatário pelo link público.
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopySignLink()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copiedSignLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Link Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copiar Link de Assinatura</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPublicSign(rental.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <span>Abrir Tela de Assinatura</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </section>

            {/* Documento do Contrato Preenchido */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Documento do Contrato Preenchido
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Visualização do contrato com os dados reais do cliente, brinquedos e assinatura aplicada.
                  </p>
                </div>

                {!isDriverView && (
                  <button
                    type="button"
                    onClick={() => setEditingClause((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#2563eb]" />
                    <span>
                      {editingClause ? 'Visualizar Documento' : 'Personalizar Cláusulas'}
                    </span>
                  </button>
                )}
              </div>

              {editingClause && (
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <label
                    htmlFor="dossier-custom-clause"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Modelo de texto para este contrato
                  </label>
                  <textarea
                    id="dossier-custom-clause"
                    rows={7}
                    value={customClause}
                    onChange={(e) => setCustomClause(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-xs leading-relaxed text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              )}

              <div className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
                <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3.5">
                    {settings.logo_url && (
                      <img
                        src={settings.logo_url}
                        alt={settings.company_name}
                        referrerPolicy="no-referrer"
                        className="h-12 w-auto max-w-[130px] rounded border border-slate-100 bg-white object-contain p-1"
                      />
                    )}
                    <div>
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        {settings.unit_name || settings.company_name}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Contrato de Locação de Brinquedos ·{' '}
                        {settings.whatsapp_number || settings.domain || 'Atendimento'}
                      </p>
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <span className="block font-mono text-xs font-semibold text-slate-700">
                      Contrato {contractRefLabel}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      Emitido em {formatDateTimePtBR(rental.created_at)}
                    </span>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-500">
                      Locatário
                    </span>
                    <p className="text-sm font-bold text-slate-900">
                      {fallbackCustomer.full_name}
                    </p>
                    <p className="font-mono text-xs text-slate-600">
                      CPF/CNPJ: {fallbackCustomer.cpf_cnpj}
                    </p>
                    <p className="font-mono text-xs text-slate-600">
                      WhatsApp: {fallbackCustomer.phone || 'Não informado'}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[11px] font-semibold text-slate-500">
                      Evento e Local de Montagem
                    </span>
                    <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatRentalDatesLabel(rental)} ·{' '}
                      {formatTimeRange(rental.start_date, rental.end_date)}
                    </p>
                    <p className="flex items-start gap-1 text-xs text-slate-600">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>
                        {rental.event_address ||
                          fallbackCustomer.event_address ||
                          fallbackCustomer.address ||
                          'Endereço a confirmar'}
                      </span>
                    </p>
                    <p className="pt-0.5 font-mono text-xs font-bold text-[#2563eb] tabular-nums">
                      Valor Total: {formatBRL(rental.total_price)}
                    </p>
                  </div>
                </div>

                <div className="mt-6">
                  <h4 className="text-xs font-bold text-slate-700">
                    Brinquedos e Itens Inclusos na Locação
                  </h4>
                  {toys.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Nenhum brinquedo vinculado a esta reserva.
                    </p>
                  ) : (
                    <ul className="mt-2.5 divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {toys.map((toy) => {
                        const qty = Math.max(
                          1,
                          Math.round(Number(rental.items_quantities?.[toy.id] ?? 1)),
                        );
                        return (
                          <li key={toy.id} className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                {qty > 1 ? `${qty}x ` : ''}
                                {toy.name}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {toy.category}
                                {toy.subcategory ? ` · ${toy.subcategory}` : ''}
                              </span>
                            </div>
                            {(toy.included_items?.length ?? 0) > 0 && (
                              <p className="mt-1 text-[11px] text-slate-600">
                                Kit incluso:{' '}
                                {toy.included_items!
                                  .map((kit) => `${kit.quantity}x ${kit.name}`)
                                  .join(', ')}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="mt-6 border-t border-slate-200 pt-6">
                  <h4 className="text-xs font-bold text-slate-700">
                    Termos e Condições da Locação
                  </h4>
                  <div className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-800">
                    {interpolatedContractText}
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-1 gap-6 border-t border-slate-200 pt-6 sm:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-[#f8fafc] p-2">
                      {isRenderableSignature(settings.responsible_signature_url) ? (
                        <img
                          src={settings.responsible_signature_url!}
                          alt="Assinatura da locadora"
                          referrerPolicy="no-referrer"
                          className="max-h-16 w-auto object-contain"
                        />
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          Assinatura da unidade
                        </span>
                      )}
                    </div>
                    <div className="border-t border-slate-300 pt-1.5 text-center">
                      <p className="text-xs font-bold text-slate-900">
                        {settings.unit_name || settings.company_name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {settings.ceo_name
                          ? `${settings.ceo_name}${settings.ceo_role ? ` · ${settings.ceo_role}` : ''}`
                          : 'LOCADORA'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-[#f8fafc] p-2">
                      {isRenderableSignature(rental.signature_url) ? (
                        <img
                          src={rental.signature_url!}
                          alt={`Assinatura de ${fallbackCustomer.full_name}`}
                          referrerPolicy="no-referrer"
                          className="max-h-16 w-auto object-contain"
                        />
                      ) : (
                        <span className="text-[11px] font-medium text-amber-700">
                          Aguardando assinatura digital do locatário
                        </span>
                      )}
                    </div>
                    <div className="border-t border-slate-300 pt-1.5 text-center">
                      <p className="text-xs font-bold text-slate-900">
                        {fallbackCustomer.full_name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        LOCATÁRIO · CPF/CNPJ {fallbackCustomer.cpf_cnpj}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setActiveStep(2)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#1d4ed8]"
              >
                <span>Avançar para Etapa 2: Separação no Galpão</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ================================================================
            ETAPA 2 — CHECKLIST DE SEPARAÇÃO E PREPARAÇÃO NO GALPÃO
            ================================================================ */}
        {activeStep === 2 && (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                    <ClipboardCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Etapa 2 — Separação e Preparação no Galpão
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Monte a lista exata de equipamentos e acessórios separados para este evento. Apenas os itens marcados aqui irão para o checklist do entregador na Etapa 3.
                    </p>
                  </div>
                </div>

                {rental.warehouse_signed_at && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Assinatura Validada pelo Sistema</span>
                  </span>
                )}
              </div>

              {/* Botões Rápidos de 1 Clique */}
              <div className="space-y-2.5">
                <span className="block text-xs font-bold text-slate-700">
                  Adicionar Itens Comuns (1 clique)
                </span>
                <div className="flex flex-wrap gap-2">
                  {QUICK_WAREHOUSE_ITEMS.map((label) => {
                    const existsAndChecked = warehouseItems.some(
                      (i) =>
                        i.label.toLowerCase() === label.toLowerCase() &&
                        i.checked,
                    );
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => handleAddWarehouseItem(label, 'quick')}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                          existsAndChecked
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-[#f8fafc] text-slate-700 hover:border-[#2563eb] hover:bg-blue-50/40'
                        }`}
                      >
                        {existsAndChecked ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Plus className="h-3.5 w-3.5 text-[#2563eb]" />
                        )}
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Campo para Digitar Item Extra */}
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={newWarehouseItemLabel}
                  onChange={(e) => setNewWarehouseItemLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddWarehouseItem(newWarehouseItemLabel, 'custom');
                    }
                  }}
                  placeholder="Digite qualquer item extra (ex: Adaptador 220V, Saco de areia 20kg, Caixa de som...)"
                  className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    handleAddWarehouseItem(newWarehouseItemLabel, 'custom')
                  }
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800 shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  <span>Adicionar Item Extra</span>
                </button>
              </div>

              {/* Lista Dinâmica de Itens Separados */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Itens Separados para Este Evento (
                    {warehouseItems.filter((i) => i.checked).length} marcados)
                  </span>
                  {warehouseItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setWarehouseItems((prev) =>
                          prev.map((i) => ({ ...i, checked: true })),
                        )
                      }
                      className="text-xs font-semibold text-[#2563eb] hover:underline"
                    >
                      Marcar todos
                    </button>
                  )}
                </div>

                {warehouseItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-[#f8fafc] px-4 py-6 text-center text-xs text-slate-500">
                    Nenhum item adicionado ainda. Use os botões rápidos acima ou digite um item extra.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {warehouseItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setWarehouseItems((prev) =>
                              prev.map((entry) =>
                                entry.id === item.id
                                  ? { ...entry, checked: !entry.checked }
                                  : entry,
                              ),
                            )
                          }
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          {item.checked ? (
                            <CheckSquare className="h-5 w-5 shrink-0 text-emerald-600" />
                          ) : (
                            <Square className="h-5 w-5 shrink-0 text-slate-300" />
                          )}
                          <span
                            className={`text-xs font-semibold ${
                              item.checked ? 'text-slate-900' : 'text-slate-400 line-through'
                            }`}
                          >
                            {item.label}
                          </span>
                        </button>

                        <button
                          type="button"
                          aria-label={`Remover ${item.label}`}
                          onClick={() =>
                            setWarehouseItems((prev) =>
                              prev.filter((entry) => entry.id !== item.id),
                            )
                          }
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-[#ef4444]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Responsável pela Separação + Pad de Assinatura */}
              <div className="rounded-xl border border-[#2563eb]/25 bg-[#2563eb]/5 p-4 space-y-4">
                <div>
                  <label
                    htmlFor="warehouse-responsible-input"
                    className="block text-xs font-bold text-slate-800"
                  >
                    Responsável pela Separação *
                  </label>
                  <input
                    id="warehouse-responsible-input"
                    type="text"
                    list="warehouse-team-suggestions"
                    value={warehouseResponsible}
                    onChange={(e) => setWarehouseResponsible(e.target.value)}
                    placeholder="Nome completo do responsável no galpão"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                  <datalist id="warehouse-team-suggestions">
                    {profiles.map((p) => (
                      <option key={p.id} value={p.full_name} />
                    ))}
                    {partners.map((p) => (
                      <option key={p.id} value={p.name} />
                    ))}
                  </datalist>
                </div>

                {rental.warehouse_signature && !resignWarehouse ? (
                  <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                        <ShieldCheck className="h-4 w-4" />
                        <span>
                          Assinatura Validada pelo Sistema
                          {rental.warehouse_signed_at
                            ? ` · ${formatDateTimePtBR(rental.warehouse_signed_at)}`
                            : ''}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setResignWarehouse(true);
                          setWarehouseSigDataUrl(null);
                        }}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Refazer Assinatura
                      </button>
                    </div>
                    {isRenderableSignature(rental.warehouse_signature) && (
                      <img
                        src={rental.warehouse_signature}
                        alt="Assinatura do responsável pela separação"
                        referrerPolicy="no-referrer"
                        className="h-24 rounded-lg border border-slate-100 bg-slate-50 object-contain px-3"
                      />
                    )}
                  </div>
                ) : (
                  <SignatureCanvas
                    label="Assinatura Digital do Responsável pela Separação *"
                    heightClass="h-36"
                    onChange={setWarehouseSigDataUrl}
                    disabled={isSavingWarehouse}
                  />
                )}
              </div>

              {warehouseError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-[#ef4444]"
                >
                  {warehouseError}
                </div>
              )}

              {warehouseSuccess && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{warehouseSuccess}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStep(3)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <span>Ir para Etapa 3</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setActiveStep(1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Etapa 1</span>
                </button>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isSavingWarehouse}
                    onClick={() => void handleValidateWarehouseStage()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {isSavingWarehouse
                        ? 'Validando Separação...'
                        : 'Validar Separação do Galpão'}
                    </span>
                  </button>

                  {stage2Done && (
                    <button
                      type="button"
                      onClick={() => setActiveStep(3)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <span>Etapa 3: Entrega</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ================================================================
            ETAPA 3 — ENTREGA & MONTAGEM (COM TRAVA OBRIGATÓRIA DE PAGAMENTO)
            ================================================================ */}
        {activeStep === 3 && (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                    <Truck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Etapa 3 — Entrega & Montagem
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Conferência da equipe de entrega, trava financeira obrigatória, foto da montagem e assinatura validada do cliente no local.
                    </p>
                  </div>
                </div>

                {rental.delivery_signed_at && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Assinatura Validada pelo Sistema</span>
                  </span>
                )}
              </div>

              {/* Seleção de Entregador (team_partners role === 'driver' ou nome livre) */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="delivery-driver-select"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Entregador Cadastrado (Equipe / Parceiros)
                  </label>
                  <select
                    id="delivery-driver-select"
                    value={selectedDriverId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedDriverId(nextId);
                      const matched = driverPartners.find((d) => d.id === nextId);
                      if (matched) {
                        setAssignedDriverName(matched.name);
                      }
                    }}
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  >
                    <option value="">Selecionar entregador cadastrado (ou digitar ao lado)</option>
                    {driverPartners.map((driver) => (
                      <option key={driver.id} value={driver.id}>
                        {driver.name} ({driver.phone})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="delivery-driver-name-input"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Nome do Entregador / Montador (Livre) *
                  </label>
                  <input
                    id="delivery-driver-name-input"
                    type="text"
                    value={assignedDriverName}
                    onChange={(e) => {
                      setAssignedDriverName(e.target.value);
                      const matched = driverPartners.find(
                        (d) =>
                          d.name.toLowerCase() === e.target.value.trim().toLowerCase(),
                      );
                      setSelectedDriverId(matched ? matched.id : '');
                    }}
                    placeholder="Nome do entregador responsável no evento"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>

              {/* TRAVA FINANCEIRA OBRIGATÓRIA ANTES DA MONTAGEM */}
              {!isContractFullyPaid ? (
                <div
                  role="alert"
                  className="rounded-2xl border-2 border-red-500 bg-red-50 p-5 space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                      <Lock className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-display text-sm font-extrabold text-red-900">
                        ATENÇÃO: Saldo pendente de {formatBRL(pendingBalanceAmount)}. Regra da empresa: NÃO montar o brinquedo antes da quitação integral.
                      </p>
                      <p className="text-xs text-red-800">
                        A validação da entrega e montagem permanece bloqueada até a quitação de 100% do contrato.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-red-200 bg-white p-4 space-y-4">
                    <label className="flex cursor-pointer items-start gap-2.5 text-xs font-bold text-slate-900">
                      <input
                        type="checkbox"
                        checked={settlementConfirmedCheck}
                        onChange={(e) =>
                          setSettlementConfirmedCheck(e.target.checked)
                        }
                        className="mt-0.5 h-4 w-4 rounded border-red-300 text-red-600 focus:ring-red-500"
                      />
                      <span>
                        Confirmo que recebi o saldo restante agora (sob minha responsabilidade)
                      </span>
                    </label>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <span className="block text-[11px] font-bold text-slate-700">
                          Forma de Recebimento do Saldo
                        </span>
                        <div className="mt-1.5 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setSettlementMethod('pix')}
                            className={`h-9 rounded-lg border text-xs font-bold transition-colors ${
                              settlementMethod === 'pix'
                                ? 'border-[#2563eb] bg-[#2563eb] text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            Pix
                          </button>
                          <button
                            type="button"
                            onClick={() => setSettlementMethod('cash')}
                            className={`h-9 rounded-lg border text-xs font-bold transition-colors ${
                              settlementMethod === 'cash'
                                ? 'border-[#2563eb] bg-[#2563eb] text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            Dinheiro
                          </button>
                        </div>
                      </div>

                      <div>
                        <span className="block text-[11px] font-bold text-slate-700">
                          Comprovante do Saldo (Opcional)
                        </span>
                        <label className="mt-1.5 flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-[#f8fafc] px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                          <Upload className="h-3.5 w-3.5 text-[#2563eb]" />
                          <span className="truncate">
                            {settlementReceiptFile
                              ? settlementReceiptFile.name
                              : 'Anexar Imagem ou PDF'}
                          </span>
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            onChange={(e) =>
                              setSettlementReceiptFile(e.target.files?.[0] ?? null)
                            }
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>

                    {settlementError && (
                      <p className="text-xs font-semibold text-[#ef4444]">
                        {settlementError}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={
                        isConfirmingSettlement || !settlementConfirmedCheck
                      }
                      onClick={() =>
                        void handleConfirmDeliveryPaymentSettlement()
                      }
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-xs font-bold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      <Unlock className="h-4 w-4" />
                      <span>
                        {isConfirmingSettlement
                          ? 'Registrando Quitação...'
                          : 'Confirmar Quitação na Entrega'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <div className="flex items-center gap-2.5 text-xs font-bold text-emerald-800">
                    <Unlock className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      Contrato 100% Quitado — Montagem Liberada!
                    </span>
                  </div>
                  {isSafeHttpOrHttpsUrl(rental.delivery_payment_receipt_url) && (
                    <a
                      href={rental.delivery_payment_receipt_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      <span>Ver Comprovante da Quitação</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              )}

              {settlementSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{settlementSuccess}</span>
                </div>
              )}

              {/* Área de Montagem (bloqueada visualmente enquanto !isContractFullyPaid) */}
              <div
                className={`space-y-5 transition-opacity ${
                  !isContractFullyPaid ? 'pointer-events-none opacity-45 select-none' : ''
                }`}
              >
                {/* Checklist Herdado Automaticamente do Galpão */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-800">
                      Checklist Herdado do Galpão (Etapa 2)
                    </h3>
                    {inheritedWarehouseItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeliveryCheckedIds(
                            inheritedWarehouseItems.map((i) => i.id),
                          )
                        }
                        className="text-xs font-semibold text-[#2563eb] hover:underline"
                      >
                        Conferir todos
                      </button>
                    )}
                  </div>

                  {inheritedWarehouseItems.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                      <span>
                        Nenhum item separado na Etapa 2 ainda. Valide a Separação no Galpão para carregar o checklist aqui.
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveStep(2)}
                        className="pointer-events-auto rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                      >
                        Ir para Etapa 2
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                      {inheritedWarehouseItems.map((item) => {
                        const checked = deliveryCheckedIds.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              setDeliveryCheckedIds((prev) =>
                                prev.includes(item.id)
                                  ? prev.filter((id) => id !== item.id)
                                  : [...prev, item.id],
                              )
                            }
                            className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                          >
                            {checked ? (
                              <CheckSquare className="h-5 w-5 shrink-0 text-emerald-600" />
                            ) : (
                              <Square className="h-5 w-5 shrink-0 text-slate-300" />
                            )}
                            <span
                              className={`text-xs font-semibold ${
                                checked ? 'text-slate-900' : 'text-slate-700'
                              }`}
                            >
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Observação / Item Extra na Montagem + Horário de Retirada */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="delivery-extra-notes-input"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Observação / Item extra na montagem (opcional)
                    </label>
                    <input
                      id="delivery-extra-notes-input"
                      type="text"
                      value={deliveryExtraNotes}
                      onChange={(e) => setDeliveryExtraNotes(e.target.value)}
                      placeholder="Ex: Montado em área coberta, tomada 220V testada..."
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="scheduled-pickup-time-input"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Horário Combinado de Retirada
                    </label>
                    <div className="relative mt-1.5">
                      <Clock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="scheduled-pickup-time-input"
                        type="time"
                        value={scheduledPickupTime}
                        onChange={(e) => setScheduledPickupTime(e.target.value)}
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 font-mono text-xs font-bold text-slate-900 focus:border-[#2563eb] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Foto do Brinquedo Montado (operational-proofs) */}
                <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Camera className="h-4 w-4 text-[#2563eb]" />
                      <span className="text-xs font-bold text-slate-900">
                        Foto do Brinquedo Montado e Funcionando
                      </span>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Camera className="h-3.5 w-3.5 text-[#2563eb]" />
                      <span>
                        {setupPhotoPreview ? 'Trocar Foto' : 'Tirar / Anexar Foto'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleSetupPhotoChange}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {setupPhotoPreview ? (
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white p-2">
                      <img
                        src={setupPhotoPreview}
                        alt="Foto do brinquedo montado"
                        referrerPolicy="no-referrer"
                        className="max-h-56 w-full rounded object-cover"
                      />
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Registre a foto da montagem concluída no local do evento.
                    </p>
                  )}
                </div>

                {/* Assinatura do Cliente no Local */}
                <div className="rounded-xl border border-[#2563eb]/25 bg-[#2563eb]/5 p-4 space-y-3">
                  {rental.delivery_client_signature && !resignDeliveryClient ? (
                    <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                          <ShieldCheck className="h-4 w-4" />
                          <span>
                            Assinatura Validada pelo Sistema
                            {rental.delivery_signed_at
                              ? ` · ${formatDateTimePtBR(rental.delivery_signed_at)}`
                              : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setResignDeliveryClient(true);
                            setDeliveryClientSigDataUrl(null);
                          }}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Refazer Assinatura
                        </button>
                      </div>
                      {isRenderableSignature(rental.delivery_client_signature) && (
                        <img
                          src={rental.delivery_client_signature}
                          alt="Assinatura do cliente na entrega"
                          referrerPolicy="no-referrer"
                          className="h-24 rounded-lg border border-slate-100 bg-slate-50 object-contain px-3"
                        />
                      )}
                    </div>
                  ) : (
                    <SignatureCanvas
                      label="Assinatura do Cliente no Local (Entrega e Montagem) *"
                      heightClass="h-36"
                      onChange={setDeliveryClientSigDataUrl}
                      disabled={isSavingDelivery || !isContractFullyPaid}
                    />
                  )}
                </div>
              </div>

              {deliveryError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-[#ef4444]"
                >
                  {deliveryError}
                </div>
              )}

              {deliverySuccess && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{deliverySuccess}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {setupWhatsAppHref && (
                      <a
                        href={setupWhatsAppHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        <span>Enviar Horário & Bom Evento no WhatsApp</span>
                        <ExternalLink className="h-3 w-3 opacity-85" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveStep(4)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      <span>Ir para Etapa 4</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {stage3Done && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-bold text-emerald-950">
                        Aviso de Montagem Concluída & Horário de Retirada
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-800">
                        Envia ao cliente no WhatsApp a confirmação da montagem, o horário combinado de retirada ({scheduledPickupTime || rental.scheduled_pickup_time || 'a combinar'}) e votos de um bom evento.
                      </p>
                    </div>
                    {setupWhatsAppHref ? (
                      <a
                        href={setupWhatsAppHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>Enviar Mensagem de Montagem no WhatsApp</span>
                        <ExternalLink className="h-3.5 w-3.5 opacity-85" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title="Cliente sem número de WhatsApp cadastrado"
                        className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-slate-200 px-4 py-2.5 text-xs font-bold text-slate-500"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>Cliente sem WhatsApp</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setActiveStep(2)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar para Etapa 2</span>
                </button>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isSavingDelivery || !isContractFullyPaid}
                    onClick={() => void handleValidateDeliveryAndSetup()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#1d4ed8] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {isSavingDelivery
                        ? 'Validando Entrega...'
                        : 'Validar Entrega e Montagem'}
                    </span>
                  </button>

                  {stage3Done && (
                    <button
                      type="button"
                      onClick={() => setActiveStep(4)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <span>Etapa 4: Retirada</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ================================================================
            ETAPA 4 — RETIRADA, VISTORIA DE AVARIAS E WHATSAPP DE FINALIZAÇÃO
            ================================================================ */}
        {activeStep === 4 && (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                    <PackageCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Etapa 4 — Retirada, Vistoria de Avarias & Finalização
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Conferência de recolhimento dos equipamentos, registro de vistoria/avarias, dupla assinatura e envio do comprovante no WhatsApp.
                    </p>
                  </div>
                </div>

                {rental.pickup_signed_at && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Assinaturas Validadas pelo Sistema</span>
                  </span>
                )}
              </div>

              {/* Checklist de Recolhimento (pickup_checklist) */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-800">
                    Conferência de Recolhimento dos Itens Enviados
                  </h3>
                  {pickupItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPickupItems((prev) =>
                          prev.map((i) => ({ ...i, checked: true })),
                        )
                      }
                      className="text-xs font-semibold text-[#2563eb] hover:underline"
                    >
                      Confirmar todos recolhidos
                    </button>
                  )}
                </div>

                {pickupItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-[#f8fafc] px-4 py-4 text-xs text-slate-500">
                    Os itens separados na Etapa 2 aparecerão aqui automaticamente para conferência na retirada.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {pickupItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          setPickupItems((prev) =>
                            prev.map((entry) =>
                              entry.id === item.id
                                ? { ...entry, checked: !entry.checked }
                                : entry,
                            ),
                          )
                        }
                        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                      >
                        {item.checked ? (
                          <CheckSquare className="h-5 w-5 shrink-0 text-emerald-600" />
                        ) : (
                          <Square className="h-5 w-5 shrink-0 text-slate-300" />
                        )}
                        <span
                          className={`text-xs font-semibold ${
                            item.checked ? 'text-slate-900' : 'text-slate-700'
                          }`}
                        >
                          {item.label}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Registro de Vistoria / Avarias (damage_status) */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                <div className="flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-[#2563eb]" />
                  <h3 className="text-xs font-bold text-slate-900">
                    Registro de Vistoria / Avarias *
                  </h3>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {DAMAGE_STATUS_OPTIONS.map((opt) => {
                    const selected = damageStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDamageStatus(opt.value)}
                        className={`rounded-xl border p-3.5 text-left transition-all ${
                          selected ? opt.activeClass : opt.cardClass
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">
                            {opt.title}
                          </span>
                          {opt.value === 'client_misuse' && (
                            <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" />
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                          {opt.description}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {damageStatus === 'client_misuse' && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <span>
                      Avaria por mau uso destacada sob responsabilidade do cliente. Fotografe e descreva o dano antes de coletar a assinatura do cliente.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="damage-notes-textarea"
                      className="block text-xs font-bold text-slate-700"
                    >
                      {damageStatus === 'normal_wear'
                        ? 'Descrição para Manutenção Futura *'
                        : damageStatus === 'client_misuse'
                          ? 'Descrição da Avaria (Responsabilidade do Cliente) *'
                          : 'Observações da Vistoria (opcional)'}
                    </label>
                    <textarea
                      id="damage-notes-textarea"
                      rows={3}
                      value={damageNotes}
                      onChange={(e) => setDamageNotes(e.target.value)}
                      placeholder={
                        damageStatus === 'normal_wear'
                          ? 'Ex: Costura lateral começando a abrir, enviar para reparo...'
                          : damageStatus === 'client_misuse'
                            ? 'Ex: Rasgo causado por objeto cortante / uso com calçado...'
                            : 'Observações gerais sobre o recolhimento...'
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="block text-xs font-bold text-slate-700">
                      Foto da Vistoria / Avaria
                    </span>
                    <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Camera className="h-4 w-4 text-[#2563eb]" />
                      <span>
                        {damagePhotoPreview ? 'Trocar Foto da Avaria' : 'Fotografar Avaria'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleDamagePhotoChange}
                        className="sr-only"
                      />
                    </label>

                    {damagePhotoPreview && (
                      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white p-1.5">
                        <img
                          src={damagePhotoPreview}
                          alt="Foto da vistoria na retirada"
                          referrerPolicy="no-referrer"
                          className="max-h-36 w-full rounded object-cover"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Dupla Assinatura Validada na Retirada */}
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="pickup-staff-name-input"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Nome do Responsável pela Retirada
                  </label>
                  <input
                    id="pickup-staff-name-input"
                    type="text"
                    value={pickupStaffName}
                    onChange={(e) => setPickupStaffName(e.target.value)}
                    placeholder="Nome de quem está recolhendo os brinquedos"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Assinatura do Responsável pela Retirada */}
                  <div className="rounded-xl border border-[#2563eb]/25 bg-[#2563eb]/5 p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-[#2563eb]" />
                      <span className="text-xs font-bold text-slate-900">
                        Assinatura do Responsável pela Retirada *
                      </span>
                    </div>

                    {rental.pickup_staff_signature && !resignPickupStaff ? (
                      <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Assinatura Validada
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setResignPickupStaff(true);
                              setPickupStaffSigDataUrl(null);
                            }}
                            className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Refazer
                          </button>
                        </div>
                        {isRenderableSignature(rental.pickup_staff_signature) && (
                          <img
                            src={rental.pickup_staff_signature}
                            alt="Assinatura do responsável pela retirada"
                            referrerPolicy="no-referrer"
                            className="h-24 w-full rounded border border-slate-100 bg-slate-50 object-contain"
                          />
                        )}
                      </div>
                    ) : (
                      <SignatureCanvas
                        label="Assinatura da Equipe / Entregador"
                        heightClass="h-32"
                        onChange={setPickupStaffSigDataUrl}
                        disabled={isSavingPickup}
                      />
                    )}
                  </div>

                  {/* Assinatura do Cliente na Retirada */}
                  <div className="rounded-xl border border-[#2563eb]/25 bg-[#2563eb]/5 p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <FileSignature className="h-4 w-4 text-[#2563eb]" />
                      <span className="text-xs font-bold text-slate-900">
                        Assinatura do Cliente na Retirada *
                      </span>
                    </div>

                    {rental.pickup_client_signature && !resignPickupClient ? (
                      <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Assinatura Validada
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setResignPickupClient(true);
                              setPickupClientSigDataUrl(null);
                            }}
                            className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Refazer
                          </button>
                        </div>
                        {isRenderableSignature(rental.pickup_client_signature) && (
                          <img
                            src={rental.pickup_client_signature}
                            alt="Assinatura do cliente na retirada"
                            referrerPolicy="no-referrer"
                            className="h-24 w-full rounded border border-slate-100 bg-slate-50 object-contain"
                          />
                        )}
                      </div>
                    ) : (
                      <SignatureCanvas
                        label="Assinatura do Cliente"
                        heightClass="h-32"
                        onChange={setPickupClientSigDataUrl}
                        disabled={isSavingPickup}
                      />
                    )}
                  </div>
                </div>
              </div>

              {pickupError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-[#ef4444]"
                >
                  {pickupError}
                </div>
              )}

              {pickupSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{pickupSuccess}</span>
                </div>
              )}

              {/* Ações Finais + Botão Grande Verde de WhatsApp */}
              <div className="space-y-4 border-t border-slate-100 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveStep(3)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Voltar para Etapa 3</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSavingPickup}
                    onClick={() => void handleCompletePickupStage()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-3 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#1d4ed8] disabled:opacity-60"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {isSavingPickup
                        ? 'Validando e Concluindo...'
                        : 'Concluir Retirada e Validar Assinaturas'}
                    </span>
                  </button>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-bold text-emerald-950">
                        Comprovante de Conclusão & Avaliação Google
                      </p>
                      <p className="mt-0.5 text-[11px] text-emerald-800">
                        Envia os dados da vistoria concluída e o link de avaliação da LocaBrink no Google direto para o WhatsApp do cliente.
                      </p>
                    </div>

                    {completionWhatsAppHref ? (
                      <a
                        href={completionWhatsAppHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>
                          Enviar Comprovante de Conclusão & Pedir Avaliação no WhatsApp
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 opacity-85" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title="Cliente sem número de WhatsApp cadastrado"
                        className="inline-flex cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-slate-200 px-5 py-3.5 text-xs font-bold text-slate-500"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>
                          Enviar Comprovante de Conclusão & Pedir Avaliação no WhatsApp
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Modal de Pré-visualização e Impressão de PDF */}
      {pdfPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="PDF do Contrato"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-[1px]"
        >
          <div className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
              <span className="font-display text-sm font-bold text-slate-900">
                Contrato em PDF — {fallbackCustomer.full_name}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPdf()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar PDF</span>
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
              ref={pdfIframeRef}
              title={`PDF do contrato de ${fallbackCustomer.full_name}`}
              src={pdfPreviewUrl}
              className="w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      )}

      {onMarkPartnerPayoutPaid && (
        <PartnerPayoutModal
          isOpen={payoutModalOpen}
          rental={rental}
          toys={toys}
          partners={partners}
          partner={
            rental.partner_id
              ? partners.find((p) => p.id === rental.partner_id) ?? null
              : null
          }
          onClose={() => setPayoutModalOpen(false)}
          onConfirm={onMarkPartnerPayoutPaid}
        />
      )}
    </div>
  );
}
