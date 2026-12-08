import {
  buildWhatsAppHref,
  formatBRL,
  formatShortDate,
  formatTimeRange,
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

export function buildPreparationChecklist(toys: Toy[]): ChecklistItem[] {
  const baseItems: ChecklistItem[] = [
    {
      id: 'prep-motor',
      label: 'Motores sopradores testados (110V/220V)',
      detail: 'Verificar etiqueta de voltagem e cabo sem avarias',
    },
    {
      id: 'prep-ext',
      label: 'Extensões elétricas e adaptadores de tomada',
      detail: 'Mínimo 20 metros de cabo PP reforçado por motor',
    },
    {
      id: 'prep-anchors',
      label: 'Kit de ancoragem (estacas e sacos de areia)',
      detail: 'Fixação obrigatória em pisos rígidos ou gramados',
    },
    {
      id: 'prep-tarp',
      label: 'Lona de proteção de solo e tapete de entrada',
      detail: 'Higienizados e dobrados para transporte',
    },
  ];

  const toyItems: ChecklistItem[] = toys.map((toy) => ({
    id: `prep-toy-${toy.id}`,
    label: `Brinquedo: ${toy.name}`,
    detail: `${toy.category} · conferir lona, zíperes de esvaziamento e rede de proteção`,
  }));

  return [...toyItems, ...baseItems];
}

export function buildDeliveryInspectionItems(): string[] {
  return [
    'Equipamento instalado em superfície plana, limpa e livre de objetos cortantes.',
    'Motor soprador ligado em tomada compatível e protegido contra umidade.',
    'Sistema de ancoragem devidamente fixado antes da liberação para uso.',
    'Orientações de capacidade máxima, faixa etária e supervisão repassadas ao responsável.',
  ];
}

export function buildPickupInspectionItems(): string[] {
  return [
    'Equipamentos recolhidos íntegros, sem rasgos, furos ou queimaduras.',
    'Motores sopradores, extensões e acessórios conferidos e recolhidos.',
    'Eventuais ocorrências ou danos identificados foram registrados abaixo.',
    'Saldo financeiro da locação conferido e encerrado.',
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

  const toyListText = toys.map((t) => `• ${t.name}`).join('\n');
  const eventAddress =
    customer.event_address || customer.address || 'Endereço a confirmar';
  const signUrl = getPublicSignUrl(rental.id);

  const depositAmount = rental.total_price * 0.5;
  const safePaymentLink =
    rental.payment_link_url && /^https:\/\//i.test(rental.payment_link_url)
      ? rental.payment_link_url
      : null;
  const message = [
    `Olá, ${customer.full_name}! Tudo bem?`,
    `Aqui é da *${settings.company_name}*. Sua pré-reserva foi analisada! Seguem os detalhes:`,
    '',
    `📅 *Data:* ${formatShortDate(rental.start_date)} (${formatTimeRange(
      rental.start_date,
      rental.end_date,
    )})`,
    `📍 *Endereço do Evento:* ${eventAddress}`,
    `🎪 *Brinquedos:*`,
    toyListText,
    `💰 *Valor Total:* ${formatBRL(rental.total_price)} (Sinal 50% Pix: ${formatBRL(depositAmount)})`,
    '',
    `✍️ *Acesse o portal para assinar o contrato e realizar o pagamento do sinal:*`,
    signUrl,
    ...(safePaymentLink
      ? ['', `💳 *Link de Pagamento Online (Pix / Cartão):*`, safePaymentLink]
      : []),
  ].join('\n');

  return `${baseHref}?text=${encodeURIComponent(message)}`;
}
