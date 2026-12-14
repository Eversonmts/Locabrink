export type ToyStatus = 'available' | 'rented' | 'maintenance' | 'inactive';

export const TOY_CATEGORIES = [
  'Infláveis',
  'Piscina de Bolinhas',
  'Cama Elástica',
  'Pula-Pula',
] as const;

export type ToyCategory = (typeof TOY_CATEGORIES)[number];

export interface ToyIncludedItem {
  name: string;
  quantity: number;
}

export interface ToyCategoryRecord {
  id: string;
  name: string;
  subcategories: string[];
  display_order?: number;
  active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface ToyFormValues {
  name: string;
  description: string;
  category: string;
  subcategory?: string | null;
  included_items?: ToyIncludedItem[];
  display_order?: number;
  stock_quantity: number;
  price_weekday: number;
  price_weekend: number;
  default_duration_hours: number;
  purchase_price?: number | null;
  purchase_date?: string | null;
  owner_partner_id?: string | null;
  partner_share_percentage?: number | null;
  status: ToyStatus;
  photos: string[];
}

export type RentalStatus =
  | 'pending'
  | 'pendente_analise'
  | 'approved_awaiting_payment'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type PaymentStatus =
  | 'unpaid'
  | 'receipt_submitted'
  | 'deposit_paid'
  | 'partial'
  | 'paid'
  | 'refunded';

export interface Toy {
  id: string;
  name: string;
  slug?: string | null;
  description: string | null;
  category: string;
  subcategory?: string | null;
  included_items?: ToyIncludedItem[];
  display_order?: number;
  stock_quantity?: number;
  price?: number;
  daily_price?: number;
  price_weekday: number;
  price_weekend: number;
  default_duration_hours: number;
  purchase_price?: number | null;
  purchase_date?: string | null;
  owner_partner_id?: string | null;
  partner_share_percentage?: number | null;
  dimensions?: string | null;
  status: ToyStatus;
  images?: string[];
  photos: string[];
  tenant_id?: string | null;
  created_at: string;
}

export interface ToyUnavailableDate {
  id: string;
  toy_id: string;
  blocked_date: string;
  blocked_quantity: number;
  reason?: string | null;
  partner_private_note?: string | null;
  created_at?: string;
}

export interface Customer {
  id: string;
  cpf?: string | null;
  full_name: string;
  name?: string | null;
  cpf_cnpj: string;
  phone: string;
  email: string | null;
  cep?: string | null;
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  address: string | null;
  billing_address?: string | null;
  event_address: string | null;
  notes: string | null;
  tenant_id?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface Rental {
  id: string;
  customer_id: string;
  toy_ids: string[];
  items_quantities?: Record<string, number> | null;
  start_date: string;
  end_date: string;
  event_dates?: string[] | null;
  event_start_time?: string | null;
  event_end_time?: string | null;
  total_price: number;
  down_payment?: number;
  deposit_percentage?: number | null;
  deposit_amount?: number | null;
  extra_hours?: number;
  extra_hour_rate?: number;
  extra_hour_price?: number;
  discount_amount?: number;
  status: RentalStatus;
  payment_status: PaymentStatus;
  payment_receipt_url?: string | null;
  payment_informed_at?: string | null;
  contract_number?: string | null;
  payment_link_url?: string | null;
  payment_gateway_id?: string | null;
  payment_provider?: string | null;
  signature_url: string | null;
  signed_at?: string | null;
  contract_approved_at?: string | null;
  contract_signed_at?: string | null;
  event_address?: string | null;
  delivery_notes?: string | null;
  seller_id?: string | null;
  driver_id?: string | null;
  assigned_driver_id?: string | null;
  partner_id?: string | null;
  sale_origin?: RentalSaleOrigin | null;
  partner_payout_percentage?: number | null;
  partner_payout_amount?: number | null;
  partner_payout_status?: PartnerPayoutStatus | null;
  partner_payout_paid_at?: string | null;
  partner_payout_receipt_url?: string | null;
  warehouse_checklist?: RentalOperationalChecklistItem[] | null;
  warehouse_responsible?: string | null;
  warehouse_signature?: string | null;
  warehouse_signed_at?: string | null;
  assigned_driver_name?: string | null;
  delivery_payment_receipt_url?: string | null;
  delivery_payment_method?: 'pix' | 'cash' | null;
  delivery_extra_notes?: string | null;
  setup_photo_url?: string | null;
  scheduled_pickup_time?: string | null;
  delivery_client_signature?: string | null;
  delivery_signed_at?: string | null;
  pickup_checklist?: RentalOperationalChecklistItem[] | null;
  damage_status?: RentalDamageStatus | null;
  damage_notes?: string | null;
  damage_photo_url?: string | null;
  pickup_staff_name?: string | null;
  pickup_staff_signature?: string | null;
  pickup_client_signature?: string | null;
  pickup_signed_at?: string | null;
  tenant_id?: string | null;
  created_at: string;
}

export type RentalSaleOrigin = 'matrix' | 'partner_direct';
export type PartnerPayoutStatus = 'pending' | 'paid';
export type RentalDamageStatus = 'none' | 'normal_wear' | 'client_misuse';

export interface RentalOperationalChecklistItem {
  id: string;
  label: string;
  checked: boolean;
  source?: 'quick' | 'kit' | 'custom';
}

export interface CustomerFormValues {
  full_name: string;
  cpf_cnpj: string;
  cpf?: string;
  phone: string;
  email: string;
  cep?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  address: string;
  event_address: string;
  notes: string;
}

export interface MercadoPagoGatewayConfig {
  enabled: boolean;
  sandbox: boolean;
  public_key: string;
  access_token: string;
}

export interface InfinitePayGatewayConfig {
  enabled: boolean;
  infinite_tap_handle: string;
  api_key: string;
}

export interface PaymentGatewaysConfig {
  pix: {
    enabled: boolean;
    discount_percent: number;
    key_label?: string;
  };
  credit_card: {
    enabled: boolean;
    max_installments: number;
    provider?: string;
  };
  boleto: {
    enabled: boolean;
  };
  mercadopago?: MercadoPagoGatewayConfig;
  infinitepay?: InfinitePayGatewayConfig;
}

export interface ActivePaymentMethods {
  pix_manual: boolean;
  infinitepay_checkout: boolean;
}

export interface Settings {
  id: string;
  company_name: string;
  unit_name?: string | null;
  ceo_name?: string | null;
  ceo_role?: string | null;
  ceo_photo_url?: string | null;
  domain: string | null;
  whatsapp_number: string | null;
  logo_url: string | null;
  signature_url?: string | null;
  responsible_signature_url: string | null;
  owner_name?: string | null;
  owner_title?: string | null;
  owner_photo_url?: string | null;
  primary_color: string;
  instagram_handle?: string | null;
  instagram_url: string | null;
  default_contract_clause: string;
  pre_rental_contract_template?: string | null;
  prep_checklist_template?: string[] | null;
  delivery_checklist_template?: string[] | null;
  pickup_checklist_template?: string[] | null;
  pix_key?: string | null;
  pix_beneficiary?: string | null;
  pix_copy_paste?: string | null;
  default_deposit_percentage?: number | null;
  enable_whatsapp_float?: boolean;
  use_mock_data?: boolean;
  site_title?: string | null;
  favicon_url?: string | null;
  seo_description?: string | null;
  seo_keywords?: string | null;
  city_region?: string | null;
  og_image_url?: string | null;
  infinitepay_handle?: string | null;
  infinitepay_api_key?: string | null;
  enable_infinitepay?: boolean;
  active_payment_methods?: ActivePaymentMethods | null;
  payment_gateways_config: PaymentGatewaysConfig;
  tenant_id?: string | null;
  created_at?: string;
}

export type CompanySettings = Settings;

export type NotificationType =
  | 'pre_booking'
  | 'contract_signed'
  | 'pix_paid'
  | 'rental_updated'
  | 'system';

export interface AdminNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  rental_id?: string | null;
  read: boolean;
  tenant_id?: string | null;
  created_at: string;
}

export type NotificationItem = AdminNotification;

export type TeamRole =
  | 'admin'
  | 'vendedor'
  | 'gerente'
  | 'operador'
  | 'entregador';

export interface TeamProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: TeamRole;
  active: boolean;
  avatar_url?: string | null;
  tenant_id?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export type Profile = TeamProfile;

export type TeamPartnerRole = 'partner' | 'seller' | 'driver';

export interface TeamPartner {
  id: string;
  name: string;
  role: TeamPartnerRole;
  phone: string;
  access_pin: string;
  commission_percentage: number;
  active: boolean;
  notes?: string | null;
  created_at: string;
}

export interface TeamPartnerFormValues {
  name: string;
  role: TeamPartnerRole;
  phone: string;
  access_pin: string;
  commission_percentage: number;
  active: boolean;
  notes?: string | null;
}

export interface PartnerSession {
  id: string;
  name: string;
  role: TeamPartnerRole;
  phone: string;
  commission_percentage: number;
  active: boolean;
}

export type DeliveryType = 'preparation' | 'delivery' | 'pickup';

export interface DeliveryCheckedItem {
  id: string;
  label: string;
  checked: boolean;
  source?: 'template' | 'kit' | 'toy_kit';
  quantity?: number;
  toyName?: string;
}

export interface DeliveryRecord {
  id: string;
  rental_id: string;
  type: DeliveryType;
  checked_items: DeliveryCheckedItem[];
  notes: string | null;
  operator_id: string | null;
  operator_name: string;
  operator_signature_url: string;
  signed_at: string;
  client_signature_url: string | null;
  proof_photo_url: string | null;
  created_at: string;
  updated_at?: string;
}

export type FinancialTransactionType = 'income' | 'expense';

export type FinancialTransactionNature =
  | 'operational'
  | 'rental_deposit'
  | 'rental_balance'
  | 'extra_fee'
  | 'variable_cost'
  | 'fixed_expense'
  | 'asset_maintenance'
  | 'owner_draw';

export type FinancialPaymentMethod =
  | 'pix'
  | 'credit_card'
  | 'debit_card'
  | 'cash'
  | 'boleto'
  | 'transfer';

export type FinancialTransactionStatus =
  | 'pending'
  | 'paid'
  | 'overdue'
  | 'cancelled';

export interface FinancialTransaction {
  id: string;
  type: FinancialTransactionType;
  nature: FinancialTransactionNature;
  category: string;
  description: string;
  gross_amount: number;
  fee_amount: number;
  net_amount: number;
  payment_method: FinancialPaymentMethod;
  status: FinancialTransactionStatus;
  due_date: string;
  paid_date: string | null;
  rental_id: string | null;
  toy_id: string | null;
  responsible_person: string | null;
  notes: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface FinancialTransactionFormValues {
  type: FinancialTransactionType;
  nature: FinancialTransactionNature;
  category: string;
  description: string;
  gross_amount: number;
  fee_amount: number;
  net_amount: number;
  payment_method: FinancialPaymentMethod;
  status: FinancialTransactionStatus;
  due_date: string;
  paid_date?: string | null;
  rental_id?: string | null;
  toy_id?: string | null;
  responsible_person?: string | null;
  notes?: string | null;
}

export type AdminSection =
  | 'dashboard'
  | 'inventario'
  | 'clientes'
  | 'reservas'
  | 'contratos'
  | 'transporte'
  | 'financeiro'
  | 'equipe'
  | 'configuracoes';

export interface Database {
  public: {
    Tables: {
      toy_categories: {
        Row: ToyCategoryRecord;
        Insert: Omit<ToyCategoryRecord, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<ToyCategoryRecord, 'id'>>;
        Relationships: [];
      };
      toys: {
        Row: Toy;
        Insert: Omit<Toy, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<Toy, 'id'>>;
        Relationships: [];
      };
      customers: {
        Row: Customer;
        Insert: Omit<Customer, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<Customer, 'id'>>;
        Relationships: [];
      };
      rentals: {
        Row: Rental;
        Insert: Omit<Rental, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<Rental, 'id'>>;
        Relationships: [
          {
            foreignKeyName: 'rentals_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'customers';
            referencedColumns: ['id'];
          },
        ];
      };
      settings: {
        Row: Settings;
        Insert: Omit<Settings, 'id'> & { id?: string };
        Update: Partial<Omit<Settings, 'id'>>;
        Relationships: [];
      };
      notifications: {
        Row: AdminNotification;
        Insert: Omit<AdminNotification, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<AdminNotification, 'id'>>;
        Relationships: [];
      };
      profiles: {
        Row: TeamProfile;
        Insert: Omit<TeamProfile, 'created_at'> & {
          created_at?: string;
        };
        Update: Partial<Omit<TeamProfile, 'id'>>;
        Relationships: [];
      };
      deliveries: {
        Row: DeliveryRecord;
        Insert: Omit<DeliveryRecord, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<DeliveryRecord, 'id'>>;
        Relationships: [
          {
            foreignKeyName: 'deliveries_rental_id_fkey';
            columns: ['rental_id'];
            isOneToOne: false;
            referencedRelation: 'rentals';
            referencedColumns: ['id'];
          },
        ];
      };
      financial_transactions: {
        Row: FinancialTransaction;
        Insert: Omit<FinancialTransaction, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<FinancialTransaction, 'id'>>;
        Relationships: [
          {
            foreignKeyName: 'financial_transactions_rental_id_fkey';
            columns: ['rental_id'];
            isOneToOne: false;
            referencedRelation: 'rentals';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'financial_transactions_toy_id_fkey';
            columns: ['toy_id'];
            isOneToOne: false;
            referencedRelation: 'toys';
            referencedColumns: ['id'];
          },
        ];
      };
      toy_unavailable_dates: {
        Row: ToyUnavailableDate;
        Insert: Omit<ToyUnavailableDate, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<ToyUnavailableDate, 'id'>>;
        Relationships: [
          {
            foreignKeyName: 'toy_unavailable_dates_toy_id_fkey';
            columns: ['toy_id'];
            isOneToOne: false;
            referencedRelation: 'toys';
            referencedColumns: ['id'];
          },
        ];
      };
      team_partners: {
        Row: TeamPartner;
        Insert: Omit<TeamPartner, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Omit<TeamPartner, 'id'>>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      delete_customer_cascade: {
        Args: { target_customer_id: string };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

