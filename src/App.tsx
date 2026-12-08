import { useEffect, useState } from 'react';
import { AdminShell } from './components/layout/AdminShell';
import { RentalBookingModal } from './components/rentals/RentalBookingModal';
import { AdminRentalEditView } from './components/views/AdminRentalEditView';
import { ClientContractsPortalView } from './components/views/ClientContractsPortalView';
import { ContractsView } from './components/views/ContractsView';
import { CustomersView } from './components/views/CustomersView';
import { DashboardView } from './components/views/DashboardView';
import { FinanceView } from './components/views/FinanceView';
import { InventoryView } from './components/views/InventoryView';
import { PublicCatalogView } from './components/views/PublicCatalogView';
import { PublicSignView } from './components/views/PublicSignView';
import { PublicToyDetailView } from './components/views/PublicToyDetailView';
import { RentalsCalendarView } from './components/views/RentalsCalendarView';
import { SettingsView } from './components/views/SettingsView';
import { TeamView } from './components/views/TeamView';
import { CartProvider } from './context/CartContext';
import { useCustomers } from './hooks/useCustomers';
import { useFinancialData } from './hooks/useFinancial';
import { useNotifications } from './hooks/useNotifications';
import { useToys } from './hooks/useToys';
import { formatShortDate } from './lib/formatters';
import type { AdminSection, CustomerFormValues, Rental } from './types/database';

const SECTION_PATH_MAP: Record<AdminSection, string> = {
  dashboard: '/admin',
  inventario: '/admin/toys',
  clientes: '/admin/customers',
  reservas: '/admin/rentals',
  contratos: '/admin/contracts',
  financeiro: '/admin/financial',
  equipe: '/admin/team',
  configuracoes: '/admin/settings',
};

type PublicRoute =
  | { kind: 'none' }
  | { kind: 'catalog' }
  | { kind: 'toy'; slug: string }
  | { kind: 'client_portal' }
  | { kind: 'sign'; rentalId: string };

function resolveSectionFromPath(pathname: string): AdminSection {
  if (pathname.startsWith('/admin/toys')) return 'inventario';
  if (pathname.startsWith('/admin/customers')) return 'clientes';
  if (pathname.startsWith('/admin/rentals')) return 'reservas';
  if (pathname.startsWith('/admin/contracts')) return 'contratos';
  if (
    pathname.startsWith('/admin/financial') ||
    pathname.startsWith('/admin/finance')
  ) {
    return 'financeiro';
  }
  if (pathname.startsWith('/admin/team') || pathname.startsWith('/admin/equipe')) {
    return 'equipe';
  }
  if (pathname.startsWith('/admin/settings')) return 'configuracoes';
  return 'dashboard';
}

function resolveAdminRentalEditId(pathname: string): string | null {
  const match = /^\/admin\/rentals\/([^/]+)\/edit\/?$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function resolvePublicRoute(pathname: string): PublicRoute {
  if (pathname === '/' || pathname.startsWith('/admin')) {
    return { kind: 'none' };
  }
  const signMatch = /^\/sign\/([^/]+)\/?$/.exec(pathname);
  if (signMatch) {
    return { kind: 'sign', rentalId: decodeURIComponent(signMatch[1]) };
  }
  if (
    pathname === '/cliente/contratos' ||
    pathname === '/cliente/contratos/'
  ) {
    return { kind: 'client_portal' };
  }
  if (pathname === '/catalogo' || pathname === '/catalogo/') {
    return { kind: 'catalog' };
  }
  const catalogSlug = /^\/catalogo\/([^/]+)\/?$/.exec(pathname);
  if (catalogSlug) {
    return { kind: 'toy', slug: decodeURIComponent(catalogSlug[1]) };
  }
  const directSlug = /^\/([^/]+)\/?$/.exec(pathname);
  if (directSlug) {
    return { kind: 'toy', slug: decodeURIComponent(directSlug[1]) };
  }
  return { kind: 'none' };
}

export default function App() {
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() =>
    typeof window !== 'undefined'
      ? resolvePublicRoute(window.location.pathname)
      : { kind: 'none' },
  );

  const [portalPrefill, setPortalPrefill] = useState<{
    cpf?: string;
    phone?: string;
  }>(() => {
    if (typeof window === 'undefined') return {};
    const params = new URLSearchParams(window.location.search);
    return {
      cpf: params.get('cpf') ?? undefined,
      phone: params.get('phone') ?? undefined,
    };
  });

  const [activeSection, setActiveSection] = useState<AdminSection>(() =>
    typeof window !== 'undefined'
      ? resolveSectionFromPath(window.location.pathname)
      : 'dashboard',
  );
  const [editingRentalRouteId, setEditingRentalRouteId] = useState<string | null>(
    () =>
      typeof window !== 'undefined'
        ? resolveAdminRentalEditId(window.location.pathname)
        : null,
  );

  const {
    toys,
    isLoading: isToysLoading,
    isSaving: isToysSaving,
    error: toysError,
    refreshToys,
    createToy,
    updateToy,
    updateToyStatus,
    deleteToy,
    clearError: clearToysError,
  } = useToys();

  const {
    customers,
    isLoading: isCustomersLoading,
    isSaving: isCustomersSaving,
    error: customersError,
    refreshCustomers,
    createCustomer,
    updateCustomer,
    deleteCustomer,
    clearError: clearCustomersError,
  } = useCustomers();

  const {
    rentals,
    settings,
    isSavingGateways,
    refreshFinancial,
    createRental,
    updateRental,
    updateRentalStatus,
    updatePaymentStatus,
    markContractSigned,
    confirmRentalPixPayment,
    saveSettings,
    savePaymentGateways,
    generateInfinitePayLink,
    verifyInfinitePayReturn,
  } = useFinancialData();

  const isAdminViewport = publicRoute.kind === 'none';
  const {
    notifications,
    unreadCount,
    hasNewAlert,
    refreshNotifications,
    emitNotification,
    markAsRead,
    markAllAsRead,
  } = useNotifications({ enableRealtime: isAdminViewport });

  const [inventoryCreateOpen, setInventoryCreateOpen] = useState(false);
  const [customerCreateOpen, setCustomerCreateOpen] = useState(false);
  const [rentalCreateOpen, setRentalCreateOpen] = useState(false);
  const [globalBookingOpen, setGlobalBookingOpen] = useState(false);

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      const nextPublic = resolvePublicRoute(path);
      setPublicRoute(nextPublic);
      if (nextPublic.kind === 'none') {
        setActiveSection(resolveSectionFromPath(path));
        setEditingRentalRouteId(resolveAdminRentalEditId(path));
      } else {
        setEditingRentalRouteId(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleSelectSection = (section: AdminSection) => {
    setPublicRoute({ kind: 'none' });
    setEditingRentalRouteId(null);
    setActiveSection(section);
    const targetPath = SECTION_PATH_MAP[section];
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleOpenRentalContractEdit = (rentalId: string) => {
    setPublicRoute({ kind: 'none' });
    setActiveSection('reservas');
    setEditingRentalRouteId(rentalId);
    const targetPath = `/admin/rentals/${encodeURIComponent(rentalId)}/edit`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleNavigateAdminLink = (rawLink: string) => {
    const cleanPath = rawLink.startsWith('/') ? rawLink : `/${rawLink}`;
    const editRentalId = resolveAdminRentalEditId(cleanPath);
    if (editRentalId) {
      handleOpenRentalContractEdit(editRentalId);
      return;
    }

    const nextSection = resolveSectionFromPath(cleanPath);
    setPublicRoute({ kind: 'none' });
    setEditingRentalRouteId(null);
    setActiveSection(nextSection);
    if (window.location.pathname !== cleanPath) {
      window.history.pushState({}, '', cleanPath);
    }
  };

  const handleOpenPublicSign = (rentalId: string) => {
    setPublicRoute({ kind: 'sign', rentalId });
    const targetPath = `/sign/${encodeURIComponent(rentalId)}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleOpenCatalog = () => {
    setPublicRoute({ kind: 'catalog' });
    if (window.location.pathname !== '/catalogo') {
      window.history.pushState({}, '', '/catalogo');
    }
  };

  const handleOpenToySlug = (slug: string) => {
    setPublicRoute({ kind: 'toy', slug });
    const targetPath = `/catalogo/${encodeURIComponent(slug)}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleOpenClientPortal = (cpf?: string, phone?: string) => {
    setPortalPrefill({ cpf, phone });
    setPublicRoute({ kind: 'client_portal' });
    if (window.location.pathname !== '/cliente/contratos') {
      window.history.pushState({}, '', '/cliente/contratos');
    }
  };

  const handlePublicPreBooking = async (params: {
    customerValues: CustomerFormValues;
    toyIds: string[];
    startIso: string;
    endIso: string;
    totalPrice: number;
  }): Promise<Rental> => {
    const normalizedDoc = params.customerValues.cpf_cnpj.replace(/\D/g, '');
    const existingCustomer = customers.find(
      (c) => c.cpf_cnpj.replace(/\D/g, '') === normalizedDoc,
    );

    const customer =
      existingCustomer ?? (await createCustomer(params.customerValues));

    const createdRental = await createRental({
      customer_id: customer.id,
      toy_ids: params.toyIds,
      start_date: params.startIso,
      end_date: params.endIso,
      total_price: params.totalPrice,
      status: 'pendente_analise',
      payment_status: 'unpaid',
      signature_url: null,
    });

    const firstToyName =
      toys.find((t) => t.id === params.toyIds[0])?.name ?? 'Brinquedo';
    const toySummary =
      params.toyIds.length > 1
        ? `${firstToyName} (+${params.toyIds.length - 1} item)`
        : firstToyName;

    void emitNotification({
      type: 'pre_booking',
      title: 'Nova Pré-Reserva Recebida',
      message: `${customer.full_name} solicitou ${toySummary} para ${formatShortDate(params.startIso)}.`,
      link: `/admin/rentals/${createdRental.id}/edit`,
      rental_id: createdRental.id,
    });

    return createdRental;
  };

  const resolveCustomerNameForRental = (rentalId: string): string => {
    const rental = rentals.find((r) => r.id === rentalId);
    if (!rental) return 'Cliente';
    return (
      customers.find((c) => c.id === rental.customer_id)?.full_name ??
      'Cliente'
    );
  };

  const handleSaveSignatureWithNotification = async (
    rentalId: string,
    signatureDataUrl: string,
  ) => {
    await markContractSigned(rentalId, signatureDataUrl);
    const customerName = resolveCustomerNameForRental(rentalId);
    void emitNotification({
      type: 'contract_signed',
      title: 'Contrato Assinado Digitalmente',
      message: `${customerName} concluiu a assinatura da reserva #${rentalId.slice(0, 8)}.`,
      link: `/admin/rentals/${rentalId}/edit`,
      rental_id: rentalId,
    });
  };

  const handleConfirmPixWithNotification = async (
    rentalId: string,
    mode: 'deposit' | 'full',
  ) => {
    await confirmRentalPixPayment(rentalId, mode === 'full' ? 'paid' : 'partial');
    const customerName = resolveCustomerNameForRental(rentalId);
    void emitNotification({
      type: 'pix_paid',
      title:
        mode === 'full'
          ? 'Pagamento Integral via Pix'
          : 'Sinal via Pix Confirmado',
      message: `${customerName} registrou o pagamento (${mode === 'full' ? '100%' : 'sinal 30%'}) da reserva #${rentalId.slice(0, 8)}.`,
      link: `/admin/rentals/${rentalId}/edit`,
      rental_id: rentalId,
    });
  };

  const handleGenerateInfinitePayLink = async (
    rentalId: string,
    mode: 'deposit' | 'full',
  ): Promise<string> => {
    const rental = rentals.find((r) => r.id === rentalId);
    if (!rental) {
      throw new Error('Reserva não encontrada.');
    }
    const customer = customers.find((c) => c.id === rental.customer_id) ?? null;
    const rentalToys = toys.filter((t) => rental.toy_ids.includes(t.id));
    const result = await generateInfinitePayLink({
      rental,
      customer,
      toys: rentalToys,
      mode,
    });
    return result.url;
  };

  const handleVerifyInfinitePayReturn = async (params: {
    rentalId: string;
    orderNsu: string;
    transactionNsu: string;
    slug: string;
  }) => {
    const result = await verifyInfinitePayReturn(params);
    if (result.paid) {
      const customerName = resolveCustomerNameForRental(params.rentalId);
      void emitNotification({
        type: 'pix_paid',
        title:
          result.mode === 'full'
            ? 'Pagamento Integral InfinitePay'
            : 'Sinal InfinitePay Confirmado',
        message: `${customerName} concluiu o pagamento online via InfinitePay para a reserva #${params.rentalId.slice(0, 8)}.`,
        link: `/admin/rentals/${params.rentalId}/edit`,
        rental_id: params.rentalId,
      });
    }
    return result;
  };

  /* --------------------------------------------------------------------------
   * ROTAS PÚBLICAS ISOLADAS (Zero componentes/rotas /admin/* expostos aqui)
   * -------------------------------------------------------------------------- */
  if (publicRoute.kind === 'sign') {
    return (
      <PublicSignView
        rentalId={publicRoute.rentalId}
        rentals={rentals}
        customers={customers}
        toys={toys}
        settings={settings}
        onSaveSignature={handleSaveSignatureWithNotification}
        onConfirmPixPayment={handleConfirmPixWithNotification}
        onCreateInfinitePayLink={handleGenerateInfinitePayLink}
        onVerifyInfinitePayReturn={handleVerifyInfinitePayReturn}
        onOpenClientPortal={() => handleOpenClientPortal()}
        onOpenCatalog={handleOpenCatalog}
      />
    );
  }

  if (publicRoute.kind === 'client_portal') {
    return (
      <ClientContractsPortalView
        toys={toys}
        rentals={rentals}
        customers={customers}
        settings={settings}
        initialCpf={portalPrefill.cpf}
        initialPhone={portalPrefill.phone}
        onSaveSignature={handleSaveSignatureWithNotification}
        onConfirmPixPayment={handleConfirmPixWithNotification}
        onCreateInfinitePayLink={handleGenerateInfinitePayLink}
        onOpenCatalog={handleOpenCatalog}
        onOpenSignRoute={handleOpenPublicSign}
      />
    );
  }

  if (publicRoute.kind === 'toy' || publicRoute.kind === 'catalog') {
    return (
      <CartProvider>
        {publicRoute.kind === 'toy' ? (
          <PublicToyDetailView
            slug={publicRoute.slug}
            toys={toys}
            rentals={rentals}
            customers={customers}
            settings={settings}
            onBackToCatalog={handleOpenCatalog}
            onOpenClientPortal={handleOpenClientPortal}
            onSubmitPublicPreBooking={handlePublicPreBooking}
          />
        ) : (
          <PublicCatalogView
            toys={toys}
            rentals={rentals}
            customers={customers}
            settings={settings}
            onOpenToySlug={handleOpenToySlug}
            onOpenClientPortal={handleOpenClientPortal}
            onSubmitPublicPreBooking={handlePublicPreBooking}
          />
        )}
      </CartProvider>
    );
  }

  /* --------------------------------------------------------------------------
   * PAINEL ADMINISTRATIVO (/admin/*)
   * -------------------------------------------------------------------------- */
  const primaryActionLabel =
    activeSection === 'inventario'
      ? 'Novo Brinquedo'
      : activeSection === 'clientes'
        ? 'Novo Cliente'
        : 'Nova Reserva';

  const handlePrimaryAction = () => {
    if (activeSection === 'inventario') {
      setInventoryCreateOpen(true);
    } else if (activeSection === 'clientes') {
      setCustomerCreateOpen(true);
    } else if (activeSection === 'reservas') {
      setRentalCreateOpen(true);
    } else {
      setGlobalBookingOpen(true);
    }
  };

  return (
    <>
      <AdminShell
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        companyName={settings.company_name}
        primaryActionLabel={primaryActionLabel}
        onPrimaryAction={handlePrimaryAction}
        notifications={notifications}
        unreadCount={unreadCount}
        hasNewAlert={hasNewAlert}
        onMarkNotificationAsRead={markAsRead}
        onMarkAllNotificationsAsRead={markAllAsRead}
        onNavigateNotificationLink={handleNavigateAdminLink}
      >
        {activeSection === 'dashboard' && (
          <DashboardView
            toys={toys}
            customers={customers}
            rentals={rentals}
            settings={settings}
            onNavigate={handleSelectSection}
            onEditRentalContract={handleOpenRentalContractEdit}
            onOpenCatalog={handleOpenCatalog}
          />
        )}

        {activeSection === 'inventario' && (
          <InventoryView
            toys={toys}
            isLoading={isToysLoading}
            isSaving={isToysSaving}
            error={toysError}
            onClearError={clearToysError}
            onCreateToy={createToy}
            onUpdateToy={updateToy}
            onToggleToyStatus={updateToyStatus}
            onDeleteToy={deleteToy}
            externalCreateOpen={inventoryCreateOpen}
            onCloseExternalCreate={() => setInventoryCreateOpen(false)}
          />
        )}

        {activeSection === 'clientes' && (
          <CustomersView
            customers={customers}
            rentals={rentals}
            toys={toys}
            isLoading={isCustomersLoading}
            isSaving={isCustomersSaving}
            error={customersError}
            onClearError={clearCustomersError}
            onCreateCustomer={createCustomer}
            onUpdateCustomer={updateCustomer}
            onDeleteCustomer={deleteCustomer}
            externalCreateOpen={customerCreateOpen}
            onCloseExternalCreate={() => setCustomerCreateOpen(false)}
          />
        )}

        {activeSection === 'reservas' && editingRentalRouteId && (
          <AdminRentalEditView
            rentalId={editingRentalRouteId}
            rentals={rentals}
            customers={customers}
            toys={toys}
            onUpdateRental={updateRental}
            onBackToRentals={() => handleSelectSection('reservas')}
            onOpenContracts={() => handleSelectSection('contratos')}
          />
        )}

        {activeSection === 'reservas' && !editingRentalRouteId && (
          <RentalsCalendarView
            rentals={rentals}
            customers={customers}
            toys={toys}
            onCreateRental={async (payload) => {
              await createRental(payload);
            }}
            onUpdateRental={updateRental}
            onUpdateRentalStatus={(id, status) => {
              void updateRentalStatus(id, status);
            }}
            onEditRentalContract={handleOpenRentalContractEdit}
            externalCreateOpen={rentalCreateOpen}
            onCloseExternalCreate={() => setRentalCreateOpen(false)}
          />
        )}

        {activeSection === 'contratos' && (
          <ContractsView
            rentals={rentals}
            customers={customers}
            toys={toys}
            settings={settings}
            onOpenPublicSign={handleOpenPublicSign}
            onEditRentalContract={handleOpenRentalContractEdit}
            onReleaseContract={(id) => {
              void updateRentalStatus(id, 'pending');
            }}
          />
        )}

        {activeSection === 'financeiro' && (
          <FinanceView
            rentals={rentals}
            customers={customers}
            toys={toys}
            gatewaysConfig={settings.payment_gateways_config}
            isSavingGateways={isSavingGateways}
            onUpdatePaymentStatus={(id, status) => {
              void updatePaymentStatus(id, status);
            }}
            onSaveGatewaysConfig={savePaymentGateways}
            onGenerateInfinitePayLink={handleGenerateInfinitePayLink}
          />
        )}

        {activeSection === 'equipe' && (
          <TeamView
            onOpenSupabaseSettings={() => handleSelectSection('configuracoes')}
          />
        )}

        {activeSection === 'configuracoes' && (
          <SettingsView
            settings={settings}
            onSaveSettings={saveSettings}
            onSyncAllData={async () => {
              await Promise.all([
                refreshToys(),
                refreshCustomers(),
                refreshFinancial(),
                refreshNotifications(),
              ]);
            }}
          />
        )}
      </AdminShell>

      <RentalBookingModal
        isOpen={globalBookingOpen}
        editingRental={null}
        customers={customers}
        toys={toys}
        rentals={rentals}
        onClose={() => setGlobalBookingOpen(false)}
        onSaveRental={async (payload) => {
          await createRental(payload);
        }}
      />
    </>
  );
}
