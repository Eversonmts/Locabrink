export type ToyStatus = 'available' | 'rented' | 'maintenance' | 'inactive';

export const TOY_CATEGORIES = [
  'Infláveis',
  'Piscina de Bolinhas',
  'Cama Elástica',
  'Pula-Pula',
] as const;

export type ToyCategory = (typeof TOY_CATEGORIES)[number];

export interface ToyFormValues {
  name: string;
  description: string;
  category: string;
  price_weekday: number;
  price_weekend: number;
  default_duration_hours: number;
  status: ToyStatus;
  photos: string[];
}

export type RentalStatus =
  | 'pending'
  | 'pendente_analise'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'refunded';

export interface Toy {
  id: string;
  name: string;
  description: string | null;
  category: string;
  price_weekday: number;
  price_weekend: number;
  default_duration_hours: number;
  status: ToyStatus;
  photos: string[];
  created_at: string;
}

export interface Customer {
  id: string;
  full_name: string;
  cpf_cnpj: string;
  phone: string;
  email: string | null;
  address: string | null;
  event_address: string | null;
  notes: string | null;
  created_at: string;
}

export interface Rental {
  id: string;
  customer_id: string;
  toy_ids: string[];
  start_date: string;
  end_date: string;
  total_price: number;
  extra_hours?: number;
  extra_hour_rate?: number;
  discount_amount?: number;
  status: RentalStatus;
  payment_status: PaymentStatus;
  signature_url: string | null;
  created_at: string;
}

export interface CustomerFormValues {
  full_name: string;
  cpf_cnpj: string;
  phone: string;
  email: string;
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

export interface Settings {
  id: string;
  company_name: string;
  domain: string | null;
  whatsapp_number: string | null;
  logo_url: string | null;
  responsible_signature_url: string | null;
  primary_color: string;
  instagram_url: string | null;
  default_contract_clause: string;
  payment_gateways_config: PaymentGatewaysConfig;
}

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
  created_at: string;
}

export type AdminSection =
  | 'dashboard'
  | 'inventario'
  | 'clientes'
  | 'reservas'
  | 'contratos'
  | 'financeiro'
  | 'configuracoes';

export interface Database {
  public: {
    Tables: {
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
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
