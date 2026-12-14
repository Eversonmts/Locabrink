-- ============================================================================
-- LocaBrink - Schema SQL Completo para Supabase (PostgreSQL)
-- Etapa 1: Estrutura inicial de Inventário, Clientes, Reservas e Configurações
-- Execute este script diretamente no SQL Editor do painel Supabase.
-- ============================================================================

-- Extensões necessárias
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABELA: toys (Inventário de Brinquedos Infláveis e Equipamentos)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.toys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  category text NOT NULL,
  price_weekday numeric(10, 2) NOT NULL CHECK (price_weekday >= 0),
  price_weekend numeric(10, 2) NOT NULL CHECK (price_weekend >= 0),
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'rented', 'maintenance', 'inactive')),
  default_duration_hours integer NOT NULL DEFAULT 4 CHECK (default_duration_hours > 0),
  subcategory text,
  included_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  display_order integer NOT NULL DEFAULT 0,
  stock_quantity integer NOT NULL DEFAULT 1 CHECK (stock_quantity >= 0),
  purchase_price numeric(10, 2) DEFAULT 0,
  purchase_date date,
  photos text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS default_duration_hours integer NOT NULL DEFAULT 4;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS subcategory text;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS included_items jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS stock_quantity integer NOT NULL DEFAULT 1;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS purchase_price numeric(10, 2) DEFAULT 0;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS purchase_date date;

COMMENT ON TABLE public.toys IS 'Catálogo e disponibilidade de brinquedos infláveis e itens de festa.';
CREATE INDEX IF NOT EXISTS idx_toys_status ON public.toys (status);
CREATE INDEX IF NOT EXISTS idx_toys_category ON public.toys (category);
CREATE INDEX IF NOT EXISTS idx_toys_subcategory ON public.toys (subcategory);
CREATE INDEX IF NOT EXISTS idx_toys_display_order ON public.toys (display_order);

CREATE TABLE IF NOT EXISTS public.toy_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  subcategories jsonb NOT NULL DEFAULT '[]'::jsonb,
  display_order integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.toy_categories ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_toy_categories_display_order ON public.toy_categories (display_order);

ALTER TABLE public.toy_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public catalog read active categories" ON public.toy_categories;
CREATE POLICY "Public catalog read active categories"
  ON public.toy_categories
  FOR SELECT
  TO anon, authenticated
  USING (active = true);

DROP POLICY IF EXISTS "Admin full access on toy_categories" ON public.toy_categories;
CREATE POLICY "Admin full access on toy_categories"
  ON public.toy_categories
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.toy_categories TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. TABELA: customers (CONTA DO CLIENTE / RECOMPRA RÁPIDA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cpf varchar(20) UNIQUE NOT NULL,
  full_name varchar(180) NOT NULL,
  phone varchar(30) NOT NULL,
  email varchar(150),
  cep varchar(15),
  street varchar(200),
  number varchar(30),
  complement varchar(100),
  neighborhood varchar(120),
  city varchar(120),
  state varchar(10),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

COMMENT ON TABLE public.customers IS 'Clientes contratantes (PF/PJ) para conta do cliente e recompra rápida.';
CREATE INDEX IF NOT EXISTS idx_customers_cpf ON public.customers (cpf);
CREATE INDEX IF NOT EXISTS idx_customers_full_name ON public.customers (full_name);

-- ----------------------------------------------------------------------------
-- 3. TABELA: rentals (Reservas, Locações, Status Financeiro e Assinatura)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rentals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  toy_ids uuid[] NOT NULL CHECK (cardinality(toy_ids) > 0),
  start_date timestamptz NOT NULL,
  end_date timestamptz NOT NULL,
  event_dates jsonb DEFAULT '[]'::jsonb,
  items_quantities jsonb NOT NULL DEFAULT '{}'::jsonb,
  total_price numeric(10, 2) NOT NULL CHECK (total_price >= 0),
  extra_hours numeric(5, 2) NOT NULL DEFAULT 0 CHECK (extra_hours >= 0),
  extra_hour_rate numeric(10, 2) NOT NULL DEFAULT 0 CHECK (extra_hour_rate >= 0),
  discount_amount numeric(10, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  status text NOT NULL DEFAULT 'pendente_analise'
    CHECK (status IN ('pending', 'pendente_analise', 'confirmed', 'in_progress', 'completed', 'cancelled')),
  payment_status text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'receipt_submitted', 'deposit_paid', 'partial', 'paid', 'refunded')),
  deposit_percentage numeric(5, 2) NOT NULL DEFAULT 30 CHECK (deposit_percentage > 0 AND deposit_percentage <= 100),
  deposit_amount numeric(10, 2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  payment_receipt_url text,
  payment_informed_at timestamptz,
  signature_url text,
  contract_signed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_rentals_date_range CHECK (end_date > start_date)
);

ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS event_dates jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS items_quantities jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS extra_hours numeric(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS extra_hour_rate numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS discount_amount numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS deposit_percentage numeric(5, 2) NOT NULL DEFAULT 30;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS deposit_amount numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS payment_receipt_url text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS payment_informed_at timestamptz;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS contract_signed_at timestamptz;

ALTER TABLE public.rentals DROP CONSTRAINT IF EXISTS rentals_payment_status_check;
ALTER TABLE public.rentals
  ADD CONSTRAINT rentals_payment_status_check
  CHECK (payment_status IN ('unpaid', 'receipt_submitted', 'deposit_paid', 'partial', 'paid', 'refunded'));

COMMENT ON TABLE public.rentals IS 'Reservas vinculadas a clientes e lista de brinquedos locados.';
CREATE INDEX IF NOT EXISTS idx_rentals_customer_id ON public.rentals (customer_id);
CREATE INDEX IF NOT EXISTS idx_rentals_dates ON public.rentals (start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_rentals_status ON public.rentals (status);
CREATE INDEX IF NOT EXISTS idx_rentals_payment_status ON public.rentals (payment_status);
CREATE INDEX IF NOT EXISTS idx_rentals_toy_ids_gin ON public.rentals USING GIN (toy_ids);

-- ----------------------------------------------------------------------------
-- 4. TABELA: settings (Configurações Gerais da Locadora e Gateways)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL DEFAULT 'LocaBrink Festas & Eventos',
  domain text,
  whatsapp_number text,
  logo_url text,
  responsible_signature_url text,
  primary_color text NOT NULL DEFAULT '#2563eb',
  instagram_url text,
  default_contract_clause text NOT NULL DEFAULT
    'O LOCATÁRIO compromete-se a zelar pela integridade dos brinquedos infláveis durante todo o período da locação, respeitando a capacidade máxima de peso, idade recomendada e supervisão contínua de um adulto responsável.',
  payment_gateways_config jsonb NOT NULL DEFAULT '{
    "pix": { "enabled": false, "discount_percent": 5, "key_label": "" },
    "credit_card": { "enabled": true, "max_installments": 6 },
    "boleto": { "enabled": false },
    "mercadopago": { "enabled": false, "sandbox": true, "public_key": "", "access_token": "" },
    "infinitepay": { "enabled": false, "infinite_tap_handle": "", "api_key": "" }
  }'::jsonb
);

ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS responsible_signature_url text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS primary_color text NOT NULL DEFAULT '#2563eb';
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS instagram_url text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS unit_name text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ceo_name text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ceo_role text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS ceo_photo_url text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS pre_rental_contract_template text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS prep_checklist_template jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS delivery_checklist_template jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS pickup_checklist_template jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS pix_key text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS pix_beneficiary text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS pix_copy_paste text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS default_deposit_percentage integer NOT NULL DEFAULT 30;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS active_payment_methods jsonb NOT NULL DEFAULT '{"pix_manual": true, "infinitepay_checkout": false}'::jsonb;

COMMENT ON TABLE public.settings IS 'Parâmetros globais da empresa, identidade da unidade, modelos de contratos/checklists e gateways.';

-- ----------------------------------------------------------------------------
-- 5. FUNÇÕES E TRIGGERS DE INTEGRIDADE RELACIONAL
-- ----------------------------------------------------------------------------

-- Garante que todos os UUIDs informados em rentals.toy_ids existam em public.toys
CREATE OR REPLACE FUNCTION public.validate_rental_toy_ids()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_missing_count integer;
BEGIN
  SELECT count(*)
    INTO v_missing_count
  FROM unnest(NEW.toy_ids) AS req(toy_id)
  LEFT JOIN public.toys t ON t.id = req.toy_id
  WHERE t.id IS NULL;

  IF v_missing_count > 0 THEN
    RAISE EXCEPTION 'Um ou mais brinquedos em toy_ids não existem na tabela toys.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_rental_toy_ids ON public.rentals;
CREATE TRIGGER trg_validate_rental_toy_ids
  BEFORE INSERT OR UPDATE OF toy_ids ON public.rentals
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_rental_toy_ids();

-- Função auxiliar RPC para verificar conflito de agenda entre brinquedos
CREATE OR REPLACE FUNCTION public.check_toys_availability(
  p_toy_ids uuid[],
  p_start_date timestamptz,
  p_end_date timestamptz,
  p_exclude_rental_id uuid DEFAULT NULL
)
RETURNS TABLE (
  conflicting_rental_id uuid,
  conflicting_toy_id uuid,
  start_date timestamptz,
  end_date timestamptz
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    r.id AS conflicting_rental_id,
    tid AS conflicting_toy_id,
    r.start_date,
    r.end_date
  FROM public.rentals r
  CROSS JOIN LATERAL unnest(r.toy_ids) AS tid
  WHERE r.status IN ('pending', 'pendente_analise', 'confirmed', 'in_progress')
    AND (p_exclude_rental_id IS NULL OR r.id <> p_exclude_rental_id)
    AND tid = ANY(p_toy_ids)
    AND tstzrange(r.start_date, r.end_date, '[)') && tstzrange(p_start_date, p_end_date, '[)');
$$;

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) E POLÍTICAS DE ACESSO
-- ----------------------------------------------------------------------------
ALTER TABLE public.toys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rentals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

-- Leitura e gestão completa para operadores autenticados no painel administrativo
DROP POLICY IF EXISTS "Admin full access on toys" ON public.toys;
CREATE POLICY "Admin full access on toys"
  ON public.toys
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.toys TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Acesso_Direto_customers" ON public.customers;
CREATE POLICY "Acesso_Direto_customers"
  ON public.customers
  FOR ALL
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.customers TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Admin full access on rentals" ON public.rentals;
CREATE POLICY "Admin full access on rentals"
  ON public.rentals
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admin full access on settings" ON public.settings;
CREATE POLICY "Admin full access on settings"
  ON public.settings
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 7. SEED INICIAL DE CONFIGURAÇÕES
-- ----------------------------------------------------------------------------
INSERT INTO public.settings (
  company_name,
  default_contract_clause
)
SELECT
  'LocaBrink Festas & Eventos',
  'O LOCATÁRIO compromete-se a zelar pela integridade dos brinquedos infláveis durante todo o período da locação, respeitando a capacidade máxima de peso, idade recomendada, desligamento imediato em caso de chuva forte ou ventos acima de 35 km/h e supervisão contínua de um adulto responsável.'
WHERE NOT EXISTS (SELECT 1 FROM public.settings);

-- ----------------------------------------------------------------------------
-- 8. SUPABASE STORAGE: BUCKET toy-photos (ETAPA 2 - INVENTÁRIO)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'toy-photos',
  'toy-photos',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for toy-photos" ON storage.objects;
CREATE POLICY "Public read access for toy-photos"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'toy-photos');

DROP POLICY IF EXISTS "Authenticated upload for toy-photos" ON storage.objects;
CREATE POLICY "Authenticated upload for toy-photos"
  ON storage.objects
  FOR INSERT
  TO public
  WITH CHECK (bucket_id = 'toy-photos');

DROP POLICY IF EXISTS "Authenticated update for toy-photos" ON storage.objects;
CREATE POLICY "Authenticated update for toy-photos"
  ON storage.objects
  FOR UPDATE
  TO public
  USING (bucket_id = 'toy-photos');

DROP POLICY IF EXISTS "Authenticated delete for toy-photos" ON storage.objects;
CREATE POLICY "Authenticated delete for toy-photos"
  ON storage.objects
  FOR DELETE
  TO public
  USING (bucket_id = 'toy-photos');

-- ----------------------------------------------------------------------------
-- 9. SUPABASE STORAGE: BUCKET signatures (ETAPA 5 - ASSINATURA DIGITAL)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'signatures',
  'signatures',
  true,
  2097152,
  ARRAY['image/png']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for signatures" ON storage.objects;
CREATE POLICY "Public read access for signatures"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'signatures');

DROP POLICY IF EXISTS "Public insert for signatures" ON storage.objects;
CREATE POLICY "Public insert for signatures"
  ON storage.objects
  FOR INSERT
  TO public
  WITH CHECK (bucket_id = 'signatures');

-- ----------------------------------------------------------------------------
-- 10. POLÍTICAS PÚBLICAS DA VITRINE (/catalogo) (ETAPA 6)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public catalog read active toys" ON public.toys;
CREATE POLICY "Public catalog read active toys"
  ON public.toys
  FOR SELECT
  TO anon
  USING (status IN ('available', 'rented', 'maintenance'));

DROP POLICY IF EXISTS "Public catalog read settings" ON public.settings;
CREATE POLICY "Public catalog read settings"
  ON public.settings
  FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS "Public catalog read rental dates" ON public.rentals;
CREATE POLICY "Public catalog read rental dates"
  ON public.rentals
  FOR SELECT
  TO anon
  USING (status IN ('pending', 'pendente_analise', 'confirmed', 'in_progress'));

-- Acesso público a clientes gerenciado pela política Acesso_Direto_customers acima.

DROP POLICY IF EXISTS "Public catalog insert pending rental" ON public.rentals;
CREATE POLICY "Public catalog insert pending rental"
  ON public.rentals
  FOR INSERT
  TO anon
  WITH CHECK (status IN ('pending', 'pendente_analise') AND payment_status = 'unpaid');

DROP POLICY IF EXISTS "Public portal update signature and pix" ON public.rentals;
CREATE POLICY "Public portal update signature and pix"
  ON public.rentals
  FOR UPDATE
  TO anon
  USING (status IN ('pending', 'pendente_analise', 'confirmed'))
  WITH CHECK (status IN ('pending', 'pendente_analise', 'confirmed'));

-- ----------------------------------------------------------------------------
-- 11. PORTAL DO CLIENTE (/cliente/contratos) - CONSULTA SEGURA POR CPF + TELEFONE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_customer_portal_contracts(
  p_cpf_cnpj text,
  p_phone text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc text := regexp_replace(coalesce(p_cpf_cnpj, ''), '\D', '', 'g');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_customer public.customers%ROWTYPE;
  v_rentals jsonb;
BEGIN
  IF length(v_doc) < 11 OR length(v_phone) < 8 THEN
    RETURN jsonb_build_object('customer', null, 'rentals', '[]'::jsonb);
  END IF;

  SELECT *
    INTO v_customer
  FROM public.customers c
  WHERE regexp_replace(c.cpf, '\D', '', 'g') = v_doc
    AND right(regexp_replace(c.phone, '\D', '', 'g'), 8) = right(v_phone, 8)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('customer', null, 'rentals', '[]'::jsonb);
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.start_date DESC), '[]'::jsonb)
    INTO v_rentals
  FROM public.rentals r
  WHERE r.customer_id = v_customer.id;

  RETURN jsonb_build_object(
    'customer', to_jsonb(v_customer),
    'rentals', v_rentals
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_customer_portal_contracts(text, text) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 12. SUPABASE STORAGE: BUCKET brand-assets (LOGOTIPO E ASSINATURA DA EMPRESA)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'brand-assets',
  'brand-assets',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for brand-assets" ON storage.objects;
CREATE POLICY "Public read access for brand-assets"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'brand-assets');

DROP POLICY IF EXISTS "Authenticated upload for brand-assets" ON storage.objects;
CREATE POLICY "Authenticated upload for brand-assets"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'brand-assets');

DROP POLICY IF EXISTS "Authenticated update for brand-assets" ON storage.objects;
CREATE POLICY "Authenticated update for brand-assets"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'brand-assets');

DROP POLICY IF EXISTS "Authenticated delete for brand-assets" ON storage.objects;
CREATE POLICY "Authenticated delete for brand-assets"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'brand-assets');

-- ----------------------------------------------------------------------------
-- 13. TABELA: notifications (Central de Notificações em Tempo Real - Admin)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL DEFAULT 'system'
    CHECK (type IN ('pre_booking', 'contract_signed', 'pix_paid', 'rental_updated', 'system')),
  title text NOT NULL,
  message text NOT NULL,
  link text NOT NULL DEFAULT '/admin/rentals',
  rental_id uuid REFERENCES public.rentals(id) ON DELETE CASCADE,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.notifications IS 'Notificações operacionais em tempo real para o painel administrativo LocaBrink.';
CREATE INDEX IF NOT EXISTS idx_notifications_read_created
  ON public.notifications (read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin full access on notifications" ON public.notifications;
CREATE POLICY "Admin full access on notifications"
  ON public.notifications
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Public catalog insert notifications" ON public.notifications;
CREATE POLICY "Public catalog insert notifications"
  ON public.notifications
  FOR INSERT
  TO anon
  WITH CHECK (type IN ('pre_booking', 'contract_signed', 'pix_paid') AND read = false);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 14. TABELA: profiles (Equipe Administrativa e Controle de Perfis)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL UNIQUE,
  phone text,
  role text NOT NULL DEFAULT 'vendedor'
    CHECK (role IN ('admin', 'vendedor', 'gerente', 'operador', 'entregador')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.profiles IS 'Perfis da equipe administrativa vinculados ao Supabase Auth.';
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles (email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read access on profiles" ON public.profiles;
CREATE POLICY "Authenticated read access on profiles"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Admin manage profiles" ON public.profiles;
CREATE POLICY "Admin manage profiles"
  ON public.profiles
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Colunas adicionais opcionais de compatibilidade (alinhadas ao banco Supabase)
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS slug text;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS dimensions text;
ALTER TABLE public.toys ADD COLUMN IF NOT EXISTS tenant_id uuid;

ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS billing_address text;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tenant_id uuid;

ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS event_start_time text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS event_end_time text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS down_payment numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS extra_hour_price numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS contract_number text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS signed_at timestamptz;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS payment_link_url text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS payment_gateway_id text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS payment_provider text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS event_address text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS delivery_notes text;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS seller_id uuid;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS driver_id uuid;
ALTER TABLE public.rentals ADD COLUMN IF NOT EXISTS tenant_id uuid;

ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS signature_url text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS owner_name text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS owner_title text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS owner_photo_url text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS instagram_handle text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS enable_whatsapp_float boolean NOT NULL DEFAULT true;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS use_mock_data boolean NOT NULL DEFAULT false;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS infinitepay_handle text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS infinitepay_api_key text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS enable_infinitepay boolean NOT NULL DEFAULT false;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS tenant_id uuid;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS tenant_id uuid;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS tenant_id uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- ----------------------------------------------------------------------------
-- 15. TABELA: deliveries (Checklists Online de Preparação, Entrega e Retirada)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rental_id uuid NOT NULL REFERENCES public.rentals(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('preparation', 'delivery', 'pickup')),
  checked_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  operator_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  operator_name text NOT NULL,
  operator_signature_url text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now(),
  client_signature_url text,
  proof_photo_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.deliveries IS 'Registros de checklists operacionais (preparação, entrega e retirada) com assinatura digital obrigatória do responsável.';
CREATE INDEX IF NOT EXISTS idx_deliveries_rental_id ON public.deliveries (rental_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_type ON public.deliveries (type);
CREATE INDEX IF NOT EXISTS idx_deliveries_signed_at ON public.deliveries (signed_at DESC);

ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin and team full access on deliveries" ON public.deliveries;
CREATE POLICY "Admin and team full access on deliveries"
  ON public.deliveries
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Operacao read and insert deliveries" ON public.deliveries;
CREATE POLICY "Operacao read and insert deliveries"
  ON public.deliveries
  FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS "Operacao insert deliveries" ON public.deliveries;
CREATE POLICY "Operacao insert deliveries"
  ON public.deliveries
  FOR INSERT
  TO anon
  WITH CHECK (true);

DROP POLICY IF EXISTS "Operacao update deliveries" ON public.deliveries;
CREATE POLICY "Operacao update deliveries"
  ON public.deliveries
  FOR UPDATE
  TO anon
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 16. SUPABASE STORAGE: BUCKET delivery-proofs (ASSINATURAS E FOTOS DE VISTORIA)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'delivery-proofs',
  'delivery-proofs',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for delivery-proofs" ON storage.objects;
CREATE POLICY "Public read access for delivery-proofs"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'delivery-proofs');

DROP POLICY IF EXISTS "Upload access for delivery-proofs" ON storage.objects;
CREATE POLICY "Upload access for delivery-proofs"
  ON storage.objects
  FOR INSERT
  TO public
  WITH CHECK (bucket_id = 'delivery-proofs');

DROP POLICY IF EXISTS "Update access for delivery-proofs" ON storage.objects;
CREATE POLICY "Update access for delivery-proofs"
  ON storage.objects
  FOR UPDATE
  TO public
  USING (bucket_id = 'delivery-proofs');

-- ----------------------------------------------------------------------------
-- 17. SUPABASE STORAGE: BUCKET payment-receipts (COMPROVANTES DE SINAL/PIX)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-receipts',
  'payment-receipts',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/gif', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for payment-receipts" ON storage.objects;
CREATE POLICY "Public read access for payment-receipts"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'payment-receipts');

DROP POLICY IF EXISTS "Public upload access for payment-receipts" ON storage.objects;
CREATE POLICY "Public upload access for payment-receipts"
  ON storage.objects
  FOR INSERT
  TO public
  WITH CHECK (bucket_id = 'payment-receipts');

DROP POLICY IF EXISTS "Public update access for payment-receipts" ON storage.objects;
CREATE POLICY "Public update access for payment-receipts"
  ON storage.objects
  FOR UPDATE
  TO public
  USING (bucket_id = 'payment-receipts');

-- ----------------------------------------------------------------------------
-- 18. TABELA FINANCEIRA CENTRAL (FINANCIAL_TRANSACTIONS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type VARCHAR(20) NOT NULL CHECK (type IN ('income', 'expense')),
  nature VARCHAR(40) NOT NULL DEFAULT 'operational', -- 'rental_deposit', 'rental_balance', 'extra_fee', 'variable_cost', 'fixed_expense', 'asset_maintenance', 'owner_draw'
  category VARCHAR(100) NOT NULL,
  description VARCHAR(255) NOT NULL,
  gross_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  fee_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(50) DEFAULT 'pix', -- 'pix', 'credit_card', 'debit_card', 'cash', 'boleto', 'transfer'
  status VARCHAR(30) NOT NULL DEFAULT 'paid', -- 'pending', 'paid', 'overdue', 'cancelled'
  due_date DATE NOT NULL DEFAULT CURRENT_DATE,
  paid_date DATE,
  rental_id UUID REFERENCES public.rentals(id) ON DELETE SET NULL,
  toy_id UUID REFERENCES public.toys(id) ON DELETE SET NULL,
  responsible_person VARCHAR(120), -- Ex: nome do motorista que recebeu em dinheiro ou monitor pago
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fin_due_date ON public.financial_transactions(due_date);
CREATE INDEX IF NOT EXISTS idx_fin_type_status ON public.financial_transactions(type, status);
CREATE INDEX IF NOT EXISTS idx_fin_rental_id ON public.financial_transactions(rental_id);
CREATE INDEX IF NOT EXISTS idx_fin_toy_id ON public.financial_transactions(toy_id);

ALTER TABLE public.financial_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acesso_Direto_financial_transactions" ON public.financial_transactions;

CREATE POLICY "Acesso_Direto_financial_transactions"
ON public.financial_transactions
FOR ALL
USING (true)
WITH CHECK (true);

GRANT ALL ON TABLE public.financial_transactions TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 19. FUNÇÃO RPC: EXCLUSÃO COMPLETA EM CASCATA DE CLIENTE
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_customer_cascade(target_customer_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.financial_transactions
  WHERE rental_id IN (
    SELECT id FROM public.rentals WHERE customer_id = target_customer_id
  );

  DELETE FROM public.deliveries
  WHERE rental_id IN (
    SELECT id FROM public.rentals WHERE customer_id = target_customer_id
  );

  DELETE FROM public.notifications
  WHERE rental_id IN (
    SELECT id FROM public.rentals WHERE customer_id = target_customer_id
  );

  DELETE FROM public.rentals
  WHERE customer_id = target_customer_id;

  DELETE FROM public.customers
  WHERE id = target_customer_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_customer_cascade(uuid) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 20. SEO, APARÊNCIA NO NAVEGADOR E BUCKET site-assets (FAVICON & OG IMAGE)
-- ----------------------------------------------------------------------------
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS site_title text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS favicon_url text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS seo_description text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS seo_keywords text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS city_region text;
ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS og_image_url text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'site-assets',
  'site-assets',
  true,
  5242880,
  ARRAY[
    'image/png',
    'image/x-icon',
    'image/vnd.microsoft.icon',
    'image/svg+xml',
    'image/jpeg',
    'image/webp'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for site-assets" ON storage.objects;
CREATE POLICY "Public read access for site-assets"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'site-assets');

DROP POLICY IF EXISTS "Public upload access for site-assets" ON storage.objects;
CREATE POLICY "Public upload access for site-assets"
  ON storage.objects
  FOR INSERT
  TO public
  WITH CHECK (bucket_id = 'site-assets');

DROP POLICY IF EXISTS "Public update access for site-assets" ON storage.objects;
CREATE POLICY "Public update access for site-assets"
  ON storage.objects
  FOR UPDATE
  TO public
  USING (bucket_id = 'site-assets');

DROP POLICY IF EXISTS "Public delete access for site-assets" ON storage.objects;
CREATE POLICY "Public delete access for site-assets"
  ON storage.objects
  FOR DELETE
  TO public
  USING (bucket_id = 'site-assets');

-- ----------------------------------------------------------------------------
-- 21. BLOQUEIO MANUAL DE DISPONIBILIDADE POR DATA (toy_unavailable_dates)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.toy_unavailable_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  toy_id uuid NOT NULL REFERENCES public.toys(id) ON DELETE CASCADE,
  blocked_date date NOT NULL,
  blocked_quantity integer NOT NULL DEFAULT 1 CHECK (blocked_quantity >= 1),
  reason varchar(150) DEFAULT 'Locação Externa / Indisponível',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (toy_id, blocked_date)
);

CREATE INDEX IF NOT EXISTS idx_toy_unavailable_dates_toy_date
  ON public.toy_unavailable_dates(toy_id, blocked_date);

ALTER TABLE public.toy_unavailable_dates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acesso_Direto_toy_unavailable_dates" ON public.toy_unavailable_dates;
CREATE POLICY "Acesso_Direto_toy_unavailable_dates"
  ON public.toy_unavailable_dates
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.toy_unavailable_dates TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 22. EQUIPE, PARCEIROS, VENDEDORES E ENTREGADORES (team_partners)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.team_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(150) NOT NULL,
  role varchar(30) NOT NULL CHECK (role IN ('partner', 'seller', 'driver')),
  phone varchar(40) NOT NULL,
  access_pin varchar(20) NOT NULL,
  commission_percentage numeric(5, 2) NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_partners_role ON public.team_partners(role);
CREATE INDEX IF NOT EXISTS idx_team_partners_phone ON public.team_partners(phone);

ALTER TABLE public.team_partners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Acesso_Direto_team_partners" ON public.team_partners;
CREATE POLICY "Acesso_Direto_team_partners"
  ON public.team_partners
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

GRANT ALL ON TABLE public.team_partners TO anon, authenticated, service_role;

ALTER TABLE public.toys
  ADD COLUMN IF NOT EXISTS owner_partner_id uuid REFERENCES public.team_partners(id) ON DELETE SET NULL;

ALTER TABLE public.rentals
  ADD COLUMN IF NOT EXISTS partner_id uuid REFERENCES public.team_partners(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 23. REGRA ASSIMÉTRICA DE REPASSE DE PARCEIROS (MATRIZ VS. VENDA DIRETA)
-- ----------------------------------------------------------------------------
ALTER TABLE public.toys
  ADD COLUMN IF NOT EXISTS partner_share_percentage numeric(5, 2);

ALTER TABLE public.rentals
  ADD COLUMN IF NOT EXISTS sale_origin varchar(30) DEFAULT 'matrix',
  ADD COLUMN IF NOT EXISTS partner_payout_percentage numeric(5, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS partner_payout_amount numeric(10, 2) DEFAULT 0;

UPDATE public.rentals
SET sale_origin = 'matrix'
WHERE sale_origin IS NULL;

-- ----------------------------------------------------------------------------
-- 24. GESTÃO DE REPASSES COM COMPROVANTE E RESERVA PRIVADA DO PARCEIRO
-- ----------------------------------------------------------------------------
ALTER TABLE public.rentals
  ADD COLUMN IF NOT EXISTS partner_payout_status varchar(20) DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS partner_payout_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS partner_payout_receipt_url text;

ALTER TABLE public.toy_unavailable_dates
  ADD COLUMN IF NOT EXISTS partner_private_note text;

-- ----------------------------------------------------------------------------
-- 25. FUNIL DE APROVAÇÃO (SOLICITAÇÃO -> APROVADO -> SINAL CONFIRMADO)
-- ----------------------------------------------------------------------------
ALTER TABLE public.rentals
  ADD COLUMN IF NOT EXISTS contract_approved_at timestamptz;

ALTER TABLE public.rentals
  DROP CONSTRAINT IF EXISTS rentals_status_check;

ALTER TABLE public.rentals
  ADD CONSTRAINT rentals_status_check
  CHECK (status IN (
    'pending',
    'pendente_analise',
    'approved_awaiting_payment',
    'confirmed',
    'in_progress',
    'completed',
    'cancelled'
  ));

DROP POLICY IF EXISTS "Public catalog read rental dates" ON public.rentals;
CREATE POLICY "Public catalog read rental dates"
  ON public.rentals
  FOR SELECT
  TO anon
  USING (status IN ('pending', 'pendente_analise', 'approved_awaiting_payment', 'confirmed', 'in_progress'));

CREATE OR REPLACE FUNCTION public.check_toys_availability(
  p_toy_ids uuid[],
  p_start_date timestamptz,
  p_end_date timestamptz,
  p_exclude_rental_id uuid DEFAULT NULL
)
RETURNS TABLE (
  conflicting_rental_id uuid,
  conflicting_toy_id uuid,
  start_date timestamptz,
  end_date timestamptz
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    r.id AS conflicting_rental_id,
    tid AS conflicting_toy_id,
    r.start_date,
    r.end_date
  FROM public.rentals r
  CROSS JOIN LATERAL unnest(r.toy_ids) AS tid
  WHERE (
      r.status IN ('confirmed', 'in_progress')
      OR (
        r.status IN ('pending', 'approved_awaiting_payment')
        AND r.payment_status IN ('deposit_paid', 'partial', 'paid')
      )
    )
    AND (p_exclude_rental_id IS NULL OR r.id <> p_exclude_rental_id)
    AND tid = ANY(p_toy_ids)
    AND tstzrange(r.start_date, r.end_date, '[)') && tstzrange(p_start_date, p_end_date, '[)');
$$;

-- ----------------------------------------------------------------------------
-- 26. ESTEIRA OPERACIONAL EM 4 ETAPAS E BUCKET operational-proofs
-- ----------------------------------------------------------------------------
ALTER TABLE public.rentals
  ADD COLUMN IF NOT EXISTS warehouse_checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS warehouse_responsible text,
  ADD COLUMN IF NOT EXISTS warehouse_signature text,
  ADD COLUMN IF NOT EXISTS warehouse_signed_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_driver_id uuid,
  ADD COLUMN IF NOT EXISTS assigned_driver_name text,
  ADD COLUMN IF NOT EXISTS delivery_payment_receipt_url text,
  ADD COLUMN IF NOT EXISTS delivery_payment_method varchar(20),
  ADD COLUMN IF NOT EXISTS delivery_extra_notes text,
  ADD COLUMN IF NOT EXISTS setup_photo_url text,
  ADD COLUMN IF NOT EXISTS scheduled_pickup_time text,
  ADD COLUMN IF NOT EXISTS delivery_client_signature text,
  ADD COLUMN IF NOT EXISTS delivery_signed_at timestamptz,
  ADD COLUMN IF NOT EXISTS pickup_checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS damage_status varchar(30) DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS damage_notes text,
  ADD COLUMN IF NOT EXISTS damage_photo_url text,
  ADD COLUMN IF NOT EXISTS pickup_staff_name text,
  ADD COLUMN IF NOT EXISTS pickup_staff_signature text,
  ADD COLUMN IF NOT EXISTS pickup_client_signature text,
  ADD COLUMN IF NOT EXISTS pickup_signed_at timestamptz;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'operational-proofs',
  'operational-proofs',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/gif', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read access for operational-proofs" ON storage.objects;
CREATE POLICY "Public read access for operational-proofs"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'operational-proofs');

DROP POLICY IF EXISTS "Public upload access for operational-proofs" ON storage.objects;
CREATE POLICY "Public upload access for operational-proofs"
  ON storage.objects
  FOR INSERT
  TO public
  WITH CHECK (bucket_id = 'operational-proofs');

DROP POLICY IF EXISTS "Public update access for operational-proofs" ON storage.objects;
CREATE POLICY "Public update access for operational-proofs"
  ON storage.objects
  FOR UPDATE
  TO public
  USING (bucket_id = 'operational-proofs');

NOTIFY pgrst, 'reload schema';


