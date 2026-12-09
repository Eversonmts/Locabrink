-- Arquivamento reversível de clientes e contratos.
BEGIN;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE public.rentals
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by_customer boolean NOT NULL DEFAULT false;

-- Remove as RPCs destrutivas que foram aplicadas manualmente anteriormente.
DROP FUNCTION IF EXISTS public.admin_delete_customer(uuid);
DROP FUNCTION IF EXISTS public.admin_delete_contract(uuid);
REVOKE DELETE ON TABLE public.customers FROM PUBLIC, anon, authenticated;
REVOKE DELETE ON TABLE public.rentals FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_customer_active(p_customer_id uuid, p_is_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_tenant_id uuid;
  v_count integer;
BEGIN
  SELECT p.tenant_id INTO v_tenant_id
  FROM public.profiles p
  WHERE p.id = auth.uid() AND p.role = 'admin' AND p.active = true;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Apenas administradores ativos podem inativar ou reativar clientes.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.customers c
  SET is_active = p_is_active,
      archived_at = CASE WHEN p_is_active THEN NULL ELSE COALESCE(c.archived_at, now()) END,
      updated_at = now()
  WHERE c.id = p_customer_id AND c.tenant_id = v_tenant_id;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'Cliente não encontrado nesta unidade ou sem permissão.'
      USING ERRCODE = '42501';
  END IF;

  IF p_is_active THEN
    UPDATE public.rentals r
    SET archived_at = NULL, archived_by_customer = false
    WHERE r.customer_id = p_customer_id
      AND r.tenant_id = v_tenant_id
      AND r.archived_by_customer = true;
  ELSE
    UPDATE public.rentals r
    SET archived_at = now(), archived_by_customer = true
    WHERE r.customer_id = p_customer_id
      AND r.tenant_id = v_tenant_id
      AND r.archived_at IS NULL;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_set_customer_active(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_customer_active(uuid, boolean) TO authenticated;

-- Bloqueia novos contratos para clientes inativos, inclusive no fluxo público.
CREATE OR REPLACE FUNCTION public.prevent_rental_for_inactive_customer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_is_active boolean;
  v_customer_tenant_id uuid;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT c.is_active, c.tenant_id
      INTO v_is_active, v_customer_tenant_id
    FROM public.customers c
    WHERE c.id = NEW.customer_id;

    IF COALESCE(v_is_active, false) = false THEN
      RAISE EXCEPTION 'Não é possível criar ou transferir contrato para um cliente inativo ou inexistente.'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.tenant_id IS NULL THEN
      NEW.tenant_id := v_customer_tenant_id;
    ELSIF v_customer_tenant_id IS NOT NULL AND NEW.tenant_id IS DISTINCT FROM v_customer_tenant_id THEN
      RAISE EXCEPTION 'O cliente e o contrato devem pertencer à mesma unidade.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_prevent_rental_for_inactive_customer ON public.rentals;
CREATE TRIGGER trg_prevent_rental_for_inactive_customer
BEFORE INSERT OR UPDATE OF customer_id ON public.rentals
FOR EACH ROW EXECUTE FUNCTION public.prevent_rental_for_inactive_customer();

-- Protege campos de arquivamento contra alterações diretas por perfis não-admin.
CREATE OR REPLACE FUNCTION public.guard_customer_archive_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_tenant_id uuid;
BEGIN
  IF NEW.is_active IS DISTINCT FROM OLD.is_active OR NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
    SELECT p.tenant_id INTO v_tenant_id
    FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin' AND p.active = true;

    IF v_tenant_id IS NULL OR NEW.tenant_id IS DISTINCT FROM v_tenant_id THEN
      RAISE EXCEPTION 'Apenas o administrador ativo da unidade pode alterar o arquivamento do cliente.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_customer_archive_fields ON public.customers;
CREATE TRIGGER trg_guard_customer_archive_fields
BEFORE UPDATE OF is_active, archived_at ON public.customers
FOR EACH ROW EXECUTE FUNCTION public.guard_customer_archive_fields();

CREATE OR REPLACE FUNCTION public.guard_rental_archive_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_tenant_id uuid;
BEGIN
  IF NEW.archived_at IS DISTINCT FROM OLD.archived_at OR NEW.archived_by_customer IS DISTINCT FROM OLD.archived_by_customer THEN
    SELECT p.tenant_id INTO v_tenant_id
    FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin' AND p.active = true;

    IF v_tenant_id IS NULL OR NEW.tenant_id IS DISTINCT FROM v_tenant_id THEN
      RAISE EXCEPTION 'Apenas o administrador ativo da unidade pode alterar o arquivamento do contrato.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_rental_archive_fields ON public.rentals;
CREATE TRIGGER trg_guard_rental_archive_fields
BEFORE UPDATE OF archived_at, archived_by_customer ON public.rentals
FOR EACH ROW EXECUTE FUNCTION public.guard_rental_archive_fields();

COMMIT;
