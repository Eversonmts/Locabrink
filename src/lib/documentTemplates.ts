import {
  DEFAULT_DELIVERY_CHECKLIST_TEMPLATE,
  DEFAULT_PICKUP_CHECKLIST_TEMPLATE,
  DEFAULT_PREP_CHECKLIST_TEMPLATE,
  DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE,
} from '../data/stage1Data';
import {
  buildWhatsAppHref,
  formatBRL,
  formatRentalDatesLabel,
  formatTimeRange,
  resolveRentalDepositBreakdown,
} from './formatters';
import type { Customer, Rental, Settings, Toy } from '../types/database';

export type DocumentType =
  | 'contract'
  | 'checklist'
  | 'delivery_receipt'
  | 'pickup_receipt';

export interface DocumentTabInfo {
  id: DocumentType;
  label: string;
  shortLabel: string;
  description: string;
}

export const DOCUMENT_TYPES: DocumentTabInfo[] = [
  {
    id: 'contract',
    label: 'Contrato Oficial de Locação',
    shortLabel: 'Contrato',
    description:
      'Instrumento jurídico com dados do locatário, equipamentos, valores e cláusulas configuráveis.',
  },
  {
    id: 'checklist',
    label: 'Check-list / Ordem de Preparação',
    shortLabel: 'Preparação',
    description:
      'Lista operacional de separação de infláveis, motores, extensões e kit de ancoragem.',
  },
  {
    id: 'delivery_receipt',
    label: 'Comprovante de Entrega',
    shortLabel: 'Entrega',
    description:
      'Termo de conferência da montagem, testes elétricos e recebimento no local do evento.',
  },
  {
    id: 'pickup_receipt',
    label: 'Comprovante de Retirada',
    shortLabel: 'Retirada',
    description:
      'Termo de devolução e vistoria de integridade após o término do evento.',
  },
];

export interface ChecklistItem {
  id: string;
  label: string;
  detail: string;
}

export interface RentalKitChecklistItem {
  id: string;
  toyId: string;
  toyName: string;
  isKitComponent: boolean;
  quantity: number;
  label: string;
  detail: string;
}

export function buildRentalKitChecklistItems(
  toys: Toy[],
): RentalKitChecklistItem[] {
  const result: RentalKitChecklistItem[] = [];
  for (const toy of toys) {
    result.push({
      id: `toy-${toy.id}`,
      toyId: toy.id,
      toyName: toy.name,
      isKitComponent: false,
      quantity: 1,
      label: toy.name,
      detail: `${toy.category}${toy.subcategory ? ` · ${toy.subcategory}` : ''} — Equipamento principal`,
    });
    const kit = Array.isArray(toy.included_items) ? toy.included_items : [];
    kit.forEach((item, idx) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      result.push({
        id: `toy-${toy.id}-kit-${idx}`,
        toyId: toy.id,
        toyName: toy.name,
        isKitComponent: true,
        quantity: qty,
        label: `${qty}x ${item.name}`,
        detail: `Kit de ${toy.name}`,
      });
    });
  }
  return result;
}

export function interpolateContractTemplate(
  template: string | null | undefined,
  params: {
    rental: Rental;
    customer: Customer;
    toys: Toy[];
    settings: Settings;
  },
): string {
  const { rental, customer, toys, settings } = params;
  const source =
    template?.trim() ||
    settings.pre_rental_contract_template?.trim() ||
    settings.default_contract_clause?.trim() ||
    DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE;

  const toysText =
    toys.length > 0
      ? toys
          .map((t) => {
            const qty = Math.max(
              1,
              Math.round(Number(rental.items_quantities?.[t.id] ?? 1)),
            );
            return qty > 1 ? `${qty}x ${t.name}` : t.name;
          })
          .join(', ')
      : 'Brinquedos da locação';
  const timeRangeText = formatTimeRange(rental.start_date, rental.end_date);
  const datesText = `${formatRentalDatesLabel(rental)} (${timeRangeText})`;
  const eventAddress =
    rental.event_address?.trim() ||
    customer.event_address?.trim() ||
    customer.address?.trim() ||
    'A confirmar';
  const { depositAmount } = resolveRentalDepositBreakdown(
    rental,
    settings.default_deposit_percentage,
  );
  const unitText =
    settings.unit_name?.trim() || settings.company_name?.trim() || 'LocaBrink';

  return source
    .replace(/\{\{\s*cliente_nome\s*\}\}/gi, customer.full_name)
    .replace(/\{\{\s*cliente_cpf\s*\}\}/gi, customer.cpf_cnpj)
    .replace(/\{\{\s*cliente_telefone\s*\}\}/gi, customer.phone)
    .replace(/\{\{\s*cliente_whatsapp\s*\}\}/gi, customer.phone)
    .replace(/\{\{\s*cliente_email\s*\}\}/gi, customer.email || 'Não informado')
    .replace(/\{\{\s*cliente_endereco\s*\}\}/gi, customer.address || eventAddress)
    .replace(/\{\{\s*endereco_evento\s*\}\}/gi, eventAddress)
    .replace(/\{\{\s*brinquedos\s*\}\}/gi, toysText)
    .replace(/\{\{\s*datas_evento\s*\}\}/gi, datesText)
    .replace(/\{\{\s*horario_evento\s*\}\}/gi, timeRangeText)
    .replace(/\{\{\s*valor_total\s*\}\}/gi, formatBRL(rental.total_price))
    .replace(/\{\{\s*valor_sinal\s*\}\}/gi, formatBRL(depositAmount))
    .replace(
      /\{\{\s*contrato_numero\s*\}\}/gi,
      rental.contract_number?.trim() || `#${rental.id.slice(0, 8)}`,
    )
    .replace(/\{\{\s*unidade_nome\s*\}\}/gi, unitText);
}

export function buildPreparationChecklist(
  toys: Toy[],
  templateItems?: string[] | null,
): ChecklistItem[] {
  const rawTemplates =
    Array.isArray(templateItems) && templateItems.length > 0
      ? templateItems
      : DEFAULT_PREP_CHECKLIST_TEMPLATE;

  const baseItems: ChecklistItem[] = rawTemplates
    .map((label) => label.trim())
    .filter(Boolean)
    .map((label, idx) => ({
      id: `prep-tpl-${idx}`,
      label,
      detail: 'Item padrão configurado pela unidade',
    }));

  const toyItems: ChecklistItem[] = [];
  for (const toy of toys) {
    toyItems.push({
      id: `prep-toy-${toy.id}`,
      label: `Brinquedo: ${toy.name}`,
      detail: `${toy.category}${toy.subcategory ? ` · ${toy.subcategory}` : ''} · conferir integridade e limpeza`,
    });
    const kit = Array.isArray(toy.included_items) ? toy.included_items : [];
    kit.forEach((item, idx) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      toyItems.push({
        id: `prep-toy-${toy.id}-kit-${idx}`,
        label: `${qty}x ${item.name}`,
        detail: `Componente do kit de ${toy.name}`,
      });
    });
  }

  return [...toyItems, ...baseItems];
}

export function buildDeliveryInspectionItems(
  toys: Toy[] = [],
  templateItems?: string[] | null,
): string[] {
  const kitLines = buildRentalKitChecklistItems(toys).map((item) =>
    item.isKitComponent
      ? `Componente conferido na entrega: ${item.label} (${item.detail})`
      : `Brinquedo entregue e montado: ${item.label}`,
  );
  const rawTemplates =
    Array.isArray(templateItems) && templateItems.length > 0
      ? templateItems
      : DEFAULT_DELIVERY_CHECKLIST_TEMPLATE;

  return [
    ...kitLines,
    ...rawTemplates.map((item) => item.trim()).filter(Boolean),
  ];
}

export function buildPickupInspectionItems(
  toys: Toy[] = [],
  templateItems?: string[] | null,
): string[] {
  const kitLines = buildRentalKitChecklistItems(toys).map((item) =>
    item.isKitComponent
      ? `Componente recolhido na devolução: ${item.label} (${item.detail})`
      : `Brinquedo recolhido íntegro: ${item.label}`,
  );
  const rawTemplates =
    Array.isArray(templateItems) && templateItems.length > 0
      ? templateItems
      : DEFAULT_PICKUP_CHECKLIST_TEMPLATE;

  return [
    ...kitLines,
    ...rawTemplates.map((item) => item.trim()).filter(Boolean),
  ];
}

export function getPublicSignUrl(rentalId: string): string {
  if (typeof window !== 'undefined' && window.location.origin) {
    return `${window.location.origin}/sign/${rentalId}`;
  }
  return `/sign/${rentalId}`;
}

export function buildRentalWhatsAppShareUrl(params: {
  rental: Rental;
  customer: Customer;
  toys: Toy[];
  settings: Settings;
}): string | null {
  const { rental, customer, toys, settings } = params;
  const baseHref = buildWhatsAppHref(customer.phone);
  if (!baseHref) return null;

  const toyListText = toys
    .map((t) => {
      const qty = Math.max(
        1,
        Math.round(Number(rental.items_quantities?.[t.id] ?? 1)),
      );
      return qty > 1 ? `• ${qty}x ${t.name}` : `• ${t.name}`;
    })
    .join('\n');
  const eventAddress =
    rental.event_address ||
    customer.event_address ||
    customer.address ||
    'Endereço a confirmar';
  const signUrl = getPublicSignUrl(rental.id);

  const { depositPercentage, depositAmount } = resolveRentalDepositBreakdown(
    rental,
    settings.default_deposit_percentage,
  );
  const safePaymentLink =
    rental.payment_link_url && /^https:\/\//i.test(rental.payment_link_url)
      ? rental.payment_link_url
      : null;
  const message = [
    `Olá, ${customer.full_name}! Tudo bem?`,
    `Aqui é da *${settings.company_name}*. Sua pré-reserva foi analisada! Seguem os detalhes:`,
    '',
    `📅 *Data(s):* ${formatRentalDatesLabel(rental)} (${formatTimeRange(
      rental.start_date,
      rental.end_date,
    )})`,
    `📍 *Endereço do Evento:* ${eventAddress}`,
    `🎪 *Brinquedos:*`,
    toyListText,
    `💰 *Valor Total:* ${formatBRL(rental.total_price)} (Sinal ${depositPercentage}% Pix: ${formatBRL(depositAmount)})`,
    '',
    `✍️ *Acesse o portal para assinar o contrato e enviar o comprovante do sinal:*`,
    signUrl,
    ...(safePaymentLink
      ? ['', `💳 *Link de Pagamento Online (Pix / Cartão):*`, safePaymentLink]
      : []),
  ].join('\n');

  return `${baseHref}?text=${encodeURIComponent(message)}`;
}
