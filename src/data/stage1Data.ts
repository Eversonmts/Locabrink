import type { Settings } from '../types/database';

export const DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE = `CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE LOCAÇÃO DE BRINQUEDOS

LOCADORA: {{unidade_nome}}
LOCATÁRIO(A): {{cliente_nome}} · CPF/CNPJ: {{cliente_cpf}}

1. OBJETO DA LOCAÇÃO
Equipamentos contratados: {{brinquedos}}
Data(s) do evento: {{datas_evento}}
Valor total acordado: {{valor_total}}

2. OBRIGAÇÕES DE SEGURANÇA E USO
O LOCATÁRIO compromete-se a zelar pela integridade dos brinquedos durante todo o período da locação, respeitando a capacidade máxima de peso, faixa etária recomendada, supervisão contínua de um adulto responsável e desligamento imediato do motor soprador em caso de chuva forte ou ventos acima de 35 km/h.

3. RECEBIMENTO E DEVOLUÇÃO
Os equipamentos serão entregues higienizados e montados pela equipe técnica da LOCADORA, devendo ser devolvidos nas mesmas condições de conservação ao término do evento.`;

export const DEFAULT_PREP_CHECKLIST_TEMPLATE: string[] = [
  'Lona e costuras inspecionadas e higienizadas',
  'Motor soprador compatível (110V/220V) testado',
  'Extensão elétrica e adaptadores conferidos',
  'Lona de proteção / tapete de base separado',
  'Estacas, pesos ou sacos de areia para fixação separados',
  'Kit completo de acessórios do brinquedo conferido',
];

export const DEFAULT_DELIVERY_CHECKLIST_TEMPLATE: string[] = [
  'Local nivelado, limpo e livre de objetos cortantes',
  'Ponto de energia elétrica testado próximo à montagem',
  'Lona de proteção instalada sob o brinquedo',
  'Fixação segura com estacas ou sacos de peso concluída',
  'Orientações de uso e segurança repassadas ao responsável',
];

export const DEFAULT_PICKUP_CHECKLIST_TEMPLATE: string[] = [
  'Equipamento desinflado sem danos ou rasgos aparentes',
  'Motor soprador, extensões e acessórios recolhidos',
  'Lona de proteção e fixadores recolhidos',
  'Local conferido sem pertences da equipe deixados',
];

export const DEFAULT_EMPTY_SETTINGS: Settings = {
  id: 'd4000000-0000-4000-8000-000000000001',
  company_name: 'LocaBrink',
  unit_name: 'Unidade Principal',
  ceo_name: null,
  ceo_role: null,
  ceo_photo_url: null,
  domain: null,
  whatsapp_number: null,
  logo_url: null,
  responsible_signature_url: null,
  signature_url: null,
  primary_color: '#2563eb',
  instagram_url: null,
  instagram_handle: null,
  default_contract_clause:
    'O LOCATÁRIO compromete-se a zelar pela integridade dos brinquedos infláveis durante todo o período da locação, respeitando a capacidade máxima de peso, idade recomendada, desligamento imediato em caso de chuva forte ou ventos acima de 35 km/h e supervisão contínua de um adulto responsável.',
  pre_rental_contract_template: DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE,
  prep_checklist_template: DEFAULT_PREP_CHECKLIST_TEMPLATE,
  delivery_checklist_template: DEFAULT_DELIVERY_CHECKLIST_TEMPLATE,
  pickup_checklist_template: DEFAULT_PICKUP_CHECKLIST_TEMPLATE,
  pix_key: null,
  pix_beneficiary: null,
  pix_copy_paste: null,
  default_deposit_percentage: 30,
  site_title: 'LocaBrink | Locação de Brinquedos',
  favicon_url: null,
  seo_description:
    'Locação de brinquedos infláveis, cama elástica e piscina de bolinhas com reserva online, entrega e montagem.',
  seo_keywords:
    'locação de brinquedos infláveis, aluguel de cama elástica, piscina de bolinhas, festa infantil',
  city_region: null,
  og_image_url: null,
  active_payment_methods: {
    pix_manual: false,
    infinitepay_checkout: false,
  },
  infinitepay_handle: null,
  infinitepay_api_key: null,
  enable_infinitepay: false,
  payment_gateways_config: {
    pix: {
      enabled: false,
      discount_percent: 0,
      key_label: '',
    },
    credit_card: {
      enabled: false,
      max_installments: 6,
      provider: 'InfinitePay',
    },
    boleto: {
      enabled: false,
    },
    mercadopago: {
      enabled: false,
      sandbox: true,
      public_key: '',
      access_token: '',
    },
    infinitepay: {
      enabled: false,
      infinite_tap_handle: '',
      api_key: '',
    },
  },
};
