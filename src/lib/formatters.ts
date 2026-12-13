import type {
  FinancialPaymentMethod,
  FinancialTransactionNature,
  FinancialTransactionStatus,
  PaymentStatus,
  RentalStatus,
  ToyStatus,
} from '../types/database';

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export function formatBRL(value: number): string {
  return brlFormatter.format(value);
}

export function formatShortDate(iso: string): string {
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (ymdMatch) {
    return `${ymdMatch[3]}/${ymdMatch[2]}/${ymdMatch[1]}`;
  }
  const date = new Date(iso);
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatRentalDatesList(rental: {
  start_date: string;
  end_date: string;
  event_dates?: string[] | null;
}): string[] {
  if (Array.isArray(rental.event_dates) && rental.event_dates.length > 0) {
    const cleaned = Array.from(
      new Set(
        rental.event_dates
          .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()))
          .map((d) => d.trim()),
      ),
    ).sort();
    if (cleaned.length > 0) {
      return cleaned.map((d) => formatShortDate(d));
    }
  }
  return [formatShortDate(rental.start_date)];
}

export function formatRentalDatesLabel(rental: {
  start_date: string;
  end_date: string;
  event_dates?: string[] | null;
}): string {
  const list = formatRentalDatesList(rental);
  if (list.length > 1) {
    return list.join(', ');
  }
  const startLabel = formatShortDate(rental.start_date);
  const endLabel = formatShortDate(rental.end_date);
  return startLabel !== endLabel ? `${startLabel} – ${endLabel}` : startLabel;
}

export function formatTimeRange(startIso: string, endIso: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const startTime = start.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const endTime = end.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${startTime} – ${endTime}`;
}

export const TOY_STATUS_META: Record<
  ToyStatus,
  { label: string; colorClass: string }
> = {
  available: { label: 'Disponível', colorClass: 'text-emerald-700' },
  rented: { label: 'Em locação', colorClass: 'text-[#2563eb]' },
  maintenance: { label: 'Manutenção', colorClass: 'text-amber-700' },
  inactive: { label: 'Inativo', colorClass: 'text-slate-500' },
};

export const RENTAL_STATUS_META: Record<
  RentalStatus,
  { label: string; colorClass: string }
> = {
  pending: { label: 'Contrato liberado', colorClass: 'text-amber-700' },
  pendente_analise: { label: 'Em análise', colorClass: 'text-amber-700' },
  approved_awaiting_payment: {
    label: 'Aprovado · Aguardando Sinal',
    colorClass: 'text-amber-700',
  },
  confirmed: { label: 'Confirmada', colorClass: 'text-[#2563eb]' },
  in_progress: { label: 'Em andamento', colorClass: 'text-emerald-700' },
  completed: { label: 'Concluída', colorClass: 'text-slate-600' },
  cancelled: { label: 'Cancelada', colorClass: 'text-[#ef4444]' },
};

export function isRentalStageA(rental: { status: RentalStatus | string }): boolean {
  return rental.status === 'pendente_analise';
}

export function isRentalStageB(rental: {
  status: RentalStatus | string;
  payment_status?: PaymentStatus | string;
}): boolean {
  if (rental.status === 'approved_awaiting_payment') return true;
  if (
    rental.status === 'pending' &&
    (!rental.payment_status ||
      rental.payment_status === 'unpaid' ||
      rental.payment_status === 'receipt_submitted')
  ) {
    return true;
  }
  return false;
}

export function isRentalDepositConfirmed(rental: {
  status: RentalStatus | string;
  payment_status?: PaymentStatus | string;
  sale_origin?: string | null;
}): boolean {
  if (rental.status === 'cancelled' || rental.payment_status === 'refunded') {
    return false;
  }
  if (rental.status === 'pendente_analise' || rental.status === 'approved_awaiting_payment') {
    return (
      rental.payment_status === 'deposit_paid' ||
      rental.payment_status === 'partial' ||
      rental.payment_status === 'paid'
    );
  }
  if (rental.status === 'pending') {
    return (
      rental.payment_status === 'deposit_paid' ||
      rental.payment_status === 'partial' ||
      rental.payment_status === 'paid'
    );
  }
  if (
    rental.status === 'confirmed' ||
    rental.status === 'in_progress' ||
    rental.status === 'completed'
  ) {
    return true;
  }
  return false;
}

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; colorClass: string }
> = {
  paid: { label: 'Pago', colorClass: 'text-emerald-700' },
  deposit_paid: { label: 'Sinal Pago', colorClass: 'text-[#2563eb]' },
  partial: { label: 'Sinal Pago', colorClass: 'text-[#2563eb]' },
  receipt_submitted: {
    label: 'Comprovante Enviado — Aguardando Conferência',
    colorClass: 'text-amber-700',
  },
  unpaid: { label: 'Em aberto', colorClass: 'text-[#ef4444]' },
  refunded: { label: 'Estornado', colorClass: 'text-slate-500' },
};

export const FINANCIAL_NATURE_META: Record<
  FinancialTransactionNature,
  { label: string; defaultType: 'income' | 'expense' }
> = {
  rental_deposit: { label: 'Sinal de Locação', defaultType: 'income' },
  rental_balance: { label: 'Saldo / Quitação Locação', defaultType: 'income' },
  extra_fee: { label: 'Taxa Extra / Hora Adicional', defaultType: 'income' },
  operational: { label: 'Operacional Geral', defaultType: 'income' },
  variable_cost: { label: 'Custo Variável (Frete / Monitor)', defaultType: 'expense' },
  fixed_expense: { label: 'Despesa Fixa (Aluguel / Luz / Sistema)', defaultType: 'expense' },
  asset_maintenance: { label: 'Manutenção / Reparo de Brinquedo', defaultType: 'expense' },
  owner_draw: { label: 'Retirada / Pró-labore', defaultType: 'expense' },
};

export const FINANCIAL_PAYMENT_METHOD_LABELS: Record<
  FinancialPaymentMethod,
  string
> = {
  pix: 'Pix',
  credit_card: 'Cartão de Crédito',
  debit_card: 'Cartão de Débito',
  cash: 'Dinheiro',
  boleto: 'Boleto',
  transfer: 'Transferência / TED',
};

export const FINANCIAL_STATUS_META: Record<
  FinancialTransactionStatus,
  { label: string; colorClass: string }
> = {
  paid: { label: 'Pago', colorClass: 'text-emerald-700' },
  pending: { label: 'Pendente', colorClass: 'text-amber-700' },
  overdue: { label: 'Atrasado', colorClass: 'text-[#ef4444]' },
  cancelled: { label: 'Cancelado', colorClass: 'text-slate-400' },
};

export function normalizeDepositPercentage(
  raw?: number | null,
  fallback = 30,
): number {
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return fallback;
  }
  return Math.min(100, Math.max(1, Number(numeric.toFixed(2))));
}

export function resolveRentalDepositBreakdown(
  rental: {
    total_price: number;
    deposit_percentage?: number | null;
    deposit_amount?: number | null;
    down_payment?: number | null;
  },
  defaultDepositPercentage?: number | null,
): {
  depositPercentage: number;
  depositAmount: number;
  remainingBalance: number;
} {
  const total = Math.max(0, Number(rental.total_price) || 0);
  const fallbackPct = normalizeDepositPercentage(defaultDepositPercentage, 30);
  const hasExplicitPct =
    rental.deposit_percentage !== null &&
    rental.deposit_percentage !== undefined &&
    Number(rental.deposit_percentage) > 0;
  const depositPercentage = hasExplicitPct
    ? normalizeDepositPercentage(rental.deposit_percentage, fallbackPct)
    : fallbackPct;

  const computedFromPct = Number(((total * depositPercentage) / 100).toFixed(2));
  const storedAmount = Number(
    rental.deposit_amount ?? rental.down_payment ?? 0,
  );
  const depositAmount =
    !hasExplicitPct &&
    Number.isFinite(storedAmount) &&
    storedAmount > 0 &&
    storedAmount <= total
      ? Number(storedAmount.toFixed(2))
      : computedFromPct;

  const remainingBalance = Number(Math.max(0, total - depositAmount).toFixed(2));

  return {
    depositPercentage,
    depositAmount,
    remainingBalance,
  };
}

export function maskWhatsAppPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function maskCpfCnpj(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2');
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function isValidCpfCnpjLength(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length === 11 || digits.length === 14;
}

export function maskCep(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function formatStructuredCustomerAddress(parts: {
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  cep?: string | null;
}): string {
  const streetLine = [
    parts.street?.trim(),
    parts.number?.trim() ? `nº ${parts.number.trim()}` : '',
    parts.complement?.trim(),
  ]
    .filter(Boolean)
    .join(', ');

  const cityState = [parts.city?.trim(), parts.state?.trim()]
    .filter(Boolean)
    .join('/');

  const tail = [parts.neighborhood?.trim(), cityState].filter(Boolean).join(' - ');
  const cepPart = parts.cep?.trim() ? `CEP ${maskCep(parts.cep)}` : '';

  return [streetLine, tail, cepPart].filter(Boolean).join(' · ');
}

export function isValidWhatsAppPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length === 10 || digits.length === 11;
}

export function buildWhatsAppHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${withCountry}`;
}

export function slugifyToyName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getPublicCatalogToyUrl(toyNameOrSlug?: string): string {
  const path = toyNameOrSlug
    ? `/catalogo/${encodeURIComponent(slugifyToyName(toyNameOrSlug))}`
    : '/catalogo';
  if (typeof window !== 'undefined' && window.location.origin) {
    return `${window.location.origin}${path}`;
  }
  return path;
}

function formatEmvField(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 0x8000) !== 0 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function isValidCpfDigits(digits: string): boolean {
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i);
  let d1 = (sum * 10) % 11;
  if (d1 === 10) d1 = 0;
  if (d1 !== Number(digits[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(digits[i]) * (11 - i);
  let d2 = (sum * 10) % 11;
  if (d2 === 10) d2 = 0;
  return d2 === Number(digits[10]);
}

function normalizePixKeyForEmv(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (
    !trimmed.includes('@') &&
    digits.length === 11 &&
    digits[2] === '9' &&
    !isValidCpfDigits(digits)
  ) {
    return `+55${digits}`;
  }
  return trimmed;
}

export function buildPixCopyPastePayload(params: {
  pixKey: string;
  merchantName: string;
  amount: number;
  referenceId: string;
}): string {
  const cleanKey = normalizePixKeyForEmv(params.pixKey);
  if (!cleanKey) return '';
  const cleanName = params.merchantName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .slice(0, 25) || 'LOCABRINK';
  const cleanTxId =
    params.referenceId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 25) || 'LOCABRINK';
  const amountStr = Math.max(0.01, params.amount).toFixed(2);

  const merchantAccountInfo =
    formatEmvField('00', 'br.gov.bcb.pix') + formatEmvField('01', cleanKey);
  const additionalData = formatEmvField('05', cleanTxId);

  const body =
    formatEmvField('00', '01') +
    formatEmvField('26', merchantAccountInfo) +
    formatEmvField('52', '0000') +
    formatEmvField('53', '986') +
    formatEmvField('54', amountStr) +
    formatEmvField('58', 'BR') +
    formatEmvField('59', cleanName) +
    formatEmvField('60', 'CURITIBA') +
    formatEmvField('62', additionalData) +
    '6304';

  return `${body}${crc16Ccitt(body)}`;
}

export function normalizePrimaryColor(color?: string | null): string {
  const trimmed = (color ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return '#2563eb';
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const normalized = normalizePrimaryColor(hex).slice(1);
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return [r, g, b];
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function darkenHexColor(hex: string, factor = 0.84): string {
  const [r, g, b] = hexToRgbTuple(hex);
  const next = [r, g, b].map((c) =>
    Math.max(0, Math.min(255, Math.round(c * factor)))
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${next.join('')}`;
}

export function getContrastTextColor(hex: string): '#ffffff' | '#0f172a' {
  const [r, g, b] = hexToRgbTuple(hex);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.68 ? '#0f172a' : '#ffffff';
}

export function parseInstagramLink(
  raw?: string | null,
): { handle: string; url: string } | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    const match = /instagram\.com\/([^/?#]+)/i.exec(trimmed);
    const username = match?.[1]?.replace(/^@+/, '') || '';
    return {
      handle: username ? `@${username}` : 'Instagram',
      url: trimmed,
    };
  }

  const clean = trimmed.replace(/^@+/, '').replace(/^instagram\.com\//i, '').replace(/\/+$/, '');
  if (!clean) return null;
  return {
    handle: `@${clean}`,
    url: `https://instagram.com/${encodeURIComponent(clean)}`,
  };
}

export function formatRelativeTimePtBR(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) return '';

  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) {
    return 'agora mesmo';
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return diffMinutes === 1 ? 'há 1 minuto' : `há ${diffMinutes} minutos`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return diffHours === 1 ? 'há 1 hora' : `há ${diffHours} horas`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return diffDays === 1 ? 'há 1 dia' : `há ${diffDays} dias`;
  }

  return formatShortDate(isoDate);
}

