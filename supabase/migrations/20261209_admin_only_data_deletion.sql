-- LocaBrink: exclusão de clientes e contratos restrita a administradores.
-- A exclusão é executada por RPCs SECURITY DEFINER que validam auth.uid(),
-- perfil ativo, role admin e tenant_id. Não conceder DELETE direto ao cliente.

REVOKE DELETE ON TABLE public.customers FROM PUBLIC, anon, authenticated;
REVOKE DELETE ON TABLE public.rentals FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_customer(p_customer_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id uuid;
  v_deleted integer;
BEGIN
  SELECT p.tenant_id
    INTO v_tenant_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.role = 'admin'
    AND p.active = true;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Apenas administradores ativos podem excluir clientes.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.rentals r
    WHERE r.customer_id = p_customer_id
      AND r.tenant_id = v_tenant_id
  ) THEN
    RAISE EXCEPTION 'Este cliente possui contratos vinculados e não pode ser excluído.'
      USING ERRCODE = '23503';
  END IF;

  DELETE FROM public.customers c
  WHERE c.id = p_customer_id
    AND c.tenant_id = v_tenant_id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'Cliente não encontrado nesta unidade ou sem permissão.'
      USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_contract(p_rental_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id uuid;
  v_deleted integer;
BEGIN
  SELECT p.tenant_id
    INTO v_tenant_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.role = 'admin'
    AND p.active = true;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Apenas administradores ativos podem excluir contratos.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.rentals r
    WHERE r.id = p_rental_id
      AND r.tenant_id = v_tenant_id
  ) THEN
    RAISE EXCEPTION 'Contrato não encontrado nesta unidade ou sem permissão.'
      USING ERRCODE = '42501';
  END IF;

  -- Remove checklists e comprovantes operacionais vinculados ao contrato
  -- antes de remover a locação, sem afetar registros de outra unidade.
  DELETE FROM public.deliveries d
  WHERE d.rental_id = p_rental_id
    AND d.tenant_id = v_tenant_id;

  DELETE FROM public.rentals r
  WHERE r.id = p_rental_id
    AND r.tenant_id = v_tenant_id;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'Contrato não encontrado nesta unidade ou sem permissão.'
      USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_customer(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_delete_contract(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_customer(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_contract(uuid) TO authenticated;
