import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdminShell } from './components/layout/AdminShell';
import { RentalBookingModal } from './components/rentals/RentalBookingModal';
import { AdminRentalEditView } from './components/views/AdminRentalEditView';
import { ClientContractsPortalView } from './components/views/ClientContractsPortalView';
import { ContractsView } from './components/views/ContractsView';
import { CustomersView } from './components/views/CustomersView';
import { DashboardView } from './components/views/DashboardView';
import { FinanceView } from './components/views/FinanceView';
import { InventoryView } from './components/views/InventoryView';
import { LoginView } from './components/views/LoginView';
import {
  PartnerPortalView,
  type CreatePartnerCounterRentalInput,
} from './components/views/PartnerPortalView';
import { PublicCatalogView } from './components/views/PublicCatalogView';
import { PublicLandingView } from './components/views/PublicLandingView';
import { PublicSignView } from './components/views/PublicSignView';
import { PublicToyDetailView } from './components/views/PublicToyDetailView';
import { RentalsCalendarView } from './components/views/RentalsCalendarView';
import { SettingsView } from './components/views/SettingsView';
import { TeamView } from './components/views/TeamView';
import { TransportView } from './components/views/TransportView';
import { CartProvider } from './context/CartContext';
import { lookupCustomerByCpfSupabase, useCustomers } from './hooks/useCustomers';
import { useDeliveries } from './hooks/useDeliveries';
import { useFinancialData } from './hooks/useFinancial';
import { useFinancialTransactions } from './hooks/useFinancialTransactions';
import { useNotifications } from './hooks/useNotifications';
import {
  clearPartnerSession,
  getSavedPartnerSession,
  useTeamPartners,
  verifyPartnerSessionOnline,
} from './hooks/useTeamPartners';
import { useToyCategories } from './hooks/useToyCategories';
import { useToys } from './hooks/useToys';
import { useToyUnavailableDates } from './hooks/useToyUnavailableDates';
import {
  formatShortDate,
  isRentalDepositConfirmed,
  normalizeDepositPercentage,
  resolveRentalDepositBreakdown,
} from './lib/formatters';
import {
  calculateAsymmetricPartnerPayout,
  isPartnerDirectRental,
  resolveRentalAccountingSplit,
} from './lib/partnerPayouts';
import {
  areDatesSequential,
  checkToyAvailabilitySupabase,
  combineDateAndTimeToIso,
  sortUniqueDates,
} from './lib/rentalScheduling';
import { applyDynamicSeoMetadata } from './lib/seo';
import {
  ensureSupabaseClient,
  getSupabaseClient,
  uploadOperationalProofPhotoToStorage,
  uploadPartnerPayoutReceiptToStorage,
  verifyTeamSession,
  type AdminSessionUser,
} from './lib/supabase';
import type {
  AdminSection,
  Customer,
  CustomerFormValues,
  PartnerSession,
  PaymentStatus,
  Rental,
  RentalStatus,
  TeamProfile,
} from './types/database';

const SECTION_PATH_MAP: Record<AdminSection, string> = {
  dashboard: '/admin',
  inventario: '/admin/toys',
  clientes: '/admin/customers',
  reservas: '/admin/rentals',
  contratos: '/admin/contracts',
  transporte: '/admin/transport',
  financeiro: '/admin/financial',
  equipe: '/admin/team',
  configuracoes: '/admin/settings',
};

type PublicRoute =
  | { kind: 'none' }
  | { kind: 'landing' }
  | { kind: 'catalog' }
  | { kind: 'toy'; slug: string }
  | { kind: 'client_portal' }
  | { kind: 'partner_portal' }
  | { kind: 'transport' }
  | { kind: 'sign'; rentalId: string };

function resolveSectionFromPath(pathname: string): AdminSection {
  if (pathname.startsWith('/admin/toys')) return 'inventario';
  if (pathname.startsWith('/admin/customers')) return 'clientes';
  if (pathname.startsWith('/admin/rentals')) return 'reservas';
  if (pathname.startsWith('/admin/contracts')) return 'contratos';
  if (
    pathname.startsWith('/admin/transport') ||
    pathname.startsWith('/admin/transporte')
  ) {
    return 'transporte';
  }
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

function hasAuthCallbackInLocation(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.hash.includes('access_token=')) return true;
  const params = new URLSearchParams(window.location.search);
  return params.has('code') || params.has('token_hash');
}

function resolvePublicRoute(pathname: string): PublicRoute {
  if (pathname.startsWith('/admin')) {
    return { kind: 'none' };
  }
  if (pathname === '/') {
    if (hasAuthCallbackInLocation()) {
      window.history.replaceState(
        {},
        '',
        `/admin${window.location.search}${window.location.hash}`,
      );
      return { kind: 'none' };
    }
    return { kind: 'landing' };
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
  if (
    pathname === '/parceiro' ||
    pathname === '/parceiro/' ||
    pathname === '/equipe' ||
    pathname === '/equipe/'
  ) {
    return { kind: 'partner_portal' };
  }
  if (pathname === '/transporte' || pathname === '/transporte/') {
    return { kind: 'transport' };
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
  return { kind: 'landing' };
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
    moveToyOrder,
    deleteToy,
    clearError: clearToysError,
  } = useToys();

  const {
    categories: toyCategories,
    refreshCategories: refreshToyCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    moveCategoryOrder,
    setCategoryDisplayOrder,
    addSubcategory,
    removeSubcategory,
  } = useToyCategories();

  const {
    customers,
    isLoading: isCustomersLoading,
    isSaving: isCustomersSaving,
    error: customersError,
    refreshCustomers,
    createCustomer,
    updateCustomer,
    deleteCustomer,
    deleteCustomerCascade,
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
    acceptRequestAndReleaseContract,
    updatePaymentStatus,
    deleteRental,
    removeRentalsLocally,
    markContractSigned,
    submitPaymentReceipt,
    approveDepositReceipt,
    markPartnerPayoutPaid,
    backfillRentalPartnerPayout,
    updateRentalOperationalFields,
    saveSettings,
    savePaymentGateways,
    generateInfinitePayLink,
    verifyInfinitePayReturn,
  } = useFinancialData();

  const {
    transactions,
    isLoading: isTransactionsLoading,
    isSaving: isTransactionsSaving,
    error: transactionsError,
    refreshTransactions,
    createTransaction,
    updateTransaction,
    updateTransactionStatus,
    deleteTransaction,
    deleteTransactionsByRentalIds,
  } = useFinancialTransactions();

  const {
    deliveries,
    refreshDeliveries,
    saveDeliveryChecklist,
  } = useDeliveries();

  const {
    unavailableDates,
    isSaving: isSavingAvailability,
    refreshUnavailableDates,
    syncToyUnavailableDates,
    addPartnerDirectDateBlocks,
    removeToyUnavailableDateBlock,
  } = useToyUnavailableDates();

  const {
    partners,
    isLoading: isPartnersLoading,
    isSaving: isPartnersSaving,
    error: partnersError,
    refreshPartners,
    createTeamPartner,
    updateTeamPartner,
    deleteTeamPartner,
    clearError: clearPartnersError,
  } = useTeamPartners();

  const [adminAuthLoading, setAdminAuthLoading] = useState(true);
  const [adminUser, setAdminUser] = useState<AdminSessionUser | null>(null);
  const [teamUser, setTeamUser] = useState<AdminSessionUser | null>(null);
  const [teamAuthError, setTeamAuthError] = useState<string | null>(null);
  const [teamProfiles, setTeamProfiles] = useState<TeamProfile[]>([]);
  const [partnerSession, setPartnerSession] = useState<PartnerSession | null>(
    () => getSavedPartnerSession(),
  );

  const isAdminViewport = publicRoute.kind === 'none';
  const {
    notifications,
    unreadCount,
    hasNewAlert,
    refreshNotifications,
    emitNotification,
    markAsRead,
    markAllAsRead,
  } = useNotifications({
    enableRealtime: isAdminViewport,
  });

  const [inventoryCreateOpen, setInventoryCreateOpen] = useState(false);
  const [customerCreateOpen, setCustomerCreateOpen] = useState(false);
  const [rentalCreateOpen, setRentalCreateOpen] = useState(false);
  const [globalBookingOpen, setGlobalBookingOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    async function validateSession(token?: string) {
      const client = await ensureSupabaseClient();
      if (!client) {
        if (!cancelled) {
          setAdminUser(null);
          setTeamUser(null);
          setAdminAuthLoading(false);
        }
        return;
      }

      let activeToken = token;
      if (!activeToken) {
        const { data } = await client.auth.getSession();
        activeToken = data.session?.access_token;
      }

      if (!activeToken) {
        if (!cancelled) {
          setAdminUser(null);
          setTeamUser(null);
          setAdminAuthLoading(false);
        }
        return;
      }

      const verification = await verifyTeamSession(activeToken);
      if (cancelled) return;

      if (verification.ok && verification.user) {
        setTeamUser(verification.user);
        setTeamAuthError(null);
        if (verification.user.role === 'admin') {
          setAdminUser(verification.user);
        } else {
          setAdminUser(null);
        }
      } else {
        await client.auth.signOut();
        if (!cancelled) {
          setAdminUser(null);
          setTeamUser(null);
          const msg = verification.error || 'Acesso restrito à equipe cadastrada.';
          setTeamAuthError(msg);
        }
      }
      if (!cancelled) {
        setAdminAuthLoading(false);
      }
    }

    async function initAuth() {
      const client = await ensureSupabaseClient();
      if (!client || cancelled) {
        if (!cancelled) {
          setAdminUser(null);
          setTeamUser(null);
          setAdminAuthLoading(false);
        }
        return;
      }

      const {
        data: { subscription },
      } = client.auth.onAuthStateChange((event, session) => {
        if (cancelled) return;
        if (event === 'SIGNED_OUT' || !session?.access_token) {
          setAdminUser(null);
          setTeamUser(null);
          setAdminAuthLoading(false);
          return;
        }
        if (
          event === 'SIGNED_IN' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED'
        ) {
          void validateSession(session.access_token);
        }
      });

      unsubscribe = () => subscription.unsubscribe();
      await validateSession();

      if (!cancelled) {
        const { data: profileRows } = await client
          .from('profiles')
          .select('*')
          .eq('active', true)
          .order('full_name', { ascending: true })
          .returns<TeamProfile[]>();
        if (!cancelled && Array.isArray(profileRows)) {
          setTeamProfiles(profileRows);
        }
      }
    }

    void initAuth();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!partnerSession) return;
    void verifyPartnerSessionOnline(partnerSession).then((verified) => {
      if (!active) return;
      if (!verified) {
        setPartnerSession(null);
      } else if (
        verified.name !== partnerSession.name ||
        verified.role !== partnerSession.role ||
        verified.commission_percentage !== partnerSession.commission_percentage
      ) {
        setPartnerSession(verified);
      }
    });
    return () => {
      active = false;
    };
  }, [partnerSession?.id]);

  const handleAdminSignOut = async () => {
    const client = await ensureSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setAdminUser(null);
    setTeamUser(null);
    setTeamAuthError(null);
    clearPartnerSession();
    setPartnerSession(null);
  };

  const handlePartnerSignOut = () => {
    clearPartnerSession();
    setPartnerSession(null);
  };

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

  useEffect(() => {
    const activeToy =
      publicRoute.kind === 'toy'
        ? toys.find(
            (t) =>
              t.slug === publicRoute.slug ||
              t.id === publicRoute.slug,
          ) ?? null
        : null;

    applyDynamicSeoMetadata({
      settings,
      toys,
      activeToy,
    });
  }, [settings, toys, publicRoute, activeSection, editingRentalRouteId]);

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

  const handleOpenLanding = () => {
    setPublicRoute({ kind: 'landing' });
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    window.scrollTo({ top: 0 });
  };

  const handleOpenAdmin = () => {
    setPublicRoute({ kind: 'none' });
    setEditingRentalRouteId(null);
    setActiveSection('dashboard');
    if (!window.location.pathname.startsWith('/admin')) {
      window.history.pushState({}, '', '/admin');
    }
    window.scrollTo({ top: 0 });
  };

  const handleOpenPublicSign = (rentalId: string) => {
    setPublicRoute({ kind: 'sign', rentalId });
    const targetPath = `/sign/${encodeURIComponent(rentalId)}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
  };

  const handleOpenCatalog = (preselectedToyId?: string) => {
    const targetPath = preselectedToyId
      ? `/catalogo?reservar=${encodeURIComponent(preselectedToyId)}`
      : '/catalogo';
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setPublicRoute({ kind: 'catalog' });
    window.scrollTo({ top: 0 });
  };

  const handleOpenToySlug = (slug: string) => {
    setPublicRoute({ kind: 'toy', slug });
    const targetPath = `/catalogo/${encodeURIComponent(slug)}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0 });
  };

  const handleOpenClientPortal = (cpf?: string, phone?: string) => {
    setPortalPrefill({ cpf, phone });
    setPublicRoute({ kind: 'client_portal' });
    if (window.location.pathname !== '/cliente/contratos') {
      window.history.pushState({}, '', '/cliente/contratos');
    }
  };

  const handleOpenPartnerPortal = () => {
    setPublicRoute({ kind: 'partner_portal' });
    if (window.location.pathname !== '/parceiro') {
      window.history.pushState({}, '', '/parceiro');
    }
    window.scrollTo({ top: 0 });
  };

  const handlePublicPreBooking = async (params: {
    customerValues: CustomerFormValues;
    toyIds: string[];
    itemsQuantities?: Record<string, number>;
    eventDates: string[];
    startIso: string;
    endIso: string;
    discountAmount: number;
    totalPrice: number;
  }): Promise<Rental> => {
    const normalizedDoc = params.customerValues.cpf_cnpj.replace(/\D/g, '');
    const localExisting = customers.find(
      (c) => (c.cpf || c.cpf_cnpj).replace(/\D/g, '') === normalizedDoc,
    );
    const existingCustomer =
      localExisting ??
      (await lookupCustomerByCpfSupabase(params.customerValues.cpf_cnpj));

    const customer = existingCustomer
      ? await updateCustomer(existingCustomer.id, params.customerValues)
      : await createCustomer(params.customerValues);

    const sortedDates = sortUniqueDates(params.eventDates);
    if (sortedDates.length === 0 || !areDatesSequential(sortedDates)) {
      throw new Error(
        'As datas selecionadas precisam ser sequenciais (dias consecutivos).',
      );
    }

    const depositPercentage = normalizeDepositPercentage(
      settings.default_deposit_percentage,
      30,
    );
    const depositAmount = Number(
      ((params.totalPrice * depositPercentage) / 100).toFixed(2),
    );

    const payout = calculateAsymmetricPartnerPayout({
      saleOrigin: 'matrix',
      toyIds: params.toyIds,
      itemsQuantities: params.itemsQuantities ?? null,
      totalPrice: params.totalPrice,
      startDate: params.startIso,
      endDate: params.endIso,
      eventDates: sortedDates,
      toys,
      partners,
    });

    const createdRental = await createRental({
      customer_id: customer.id,
      toy_ids: params.toyIds,
      items_quantities: params.itemsQuantities ?? null,
      start_date: params.startIso,
      end_date: params.endIso,
      event_dates: sortedDates.length > 0 ? sortedDates : null,
      event_address: params.customerValues.event_address.trim() || null,
      delivery_notes: params.customerValues.notes.trim() || null,
      discount_amount: Math.max(0, Number(params.discountAmount) || 0),
      deposit_percentage: depositPercentage,
      deposit_amount: depositAmount,
      down_payment: depositAmount,
      total_price: params.totalPrice,
      status: 'pendente_analise',
      payment_status: 'unpaid',
      signature_url: null,
      partner_id: payout.partnerId,
      sale_origin: 'matrix',
      partner_payout_percentage: payout.payoutPercentage,
      partner_payout_amount: payout.payoutAmount,
      partner_payout_status: 'pending',
    });

    const firstToyName =
      toys.find((t) => t.id === params.toyIds[0])?.name ?? 'Brinquedo';
    const toySummary =
      params.toyIds.length > 1
        ? `${firstToyName} (+${params.toyIds.length - 1} item)`
        : firstToyName;
    const datesNotice =
      sortedDates.length > 1
        ? sortedDates.map((d) => formatShortDate(d)).join(', ')
        : formatShortDate(params.startIso);

    void emitNotification({
      type: 'pre_booking',
      title: 'Nova Pré-Reserva Recebida',
      message: `${customer.full_name} solicitou ${toySummary} para ${datesNotice}.`,
      link: `/admin/rentals/${createdRental.id}/edit`,
      rental_id: createdRental.id,
    });

    return createdRental;
  };

  const syncPartnerPayoutExpenseForRental = async (rental: Rental) => {
    // Regra 2: Locação direta do parceiro => ZERO impacto financeiro na matriz
    if (rental.sale_origin === 'partner_direct') {
      return;
    }
    if (rental.status === 'cancelled' || rental.payment_status === 'refunded') {
      return;
    }
    if (
      rental.payment_status !== 'deposit_paid' &&
      rental.payment_status !== 'paid'
    ) {
      return;
    }

    const payout = calculateAsymmetricPartnerPayout({
      saleOrigin: 'matrix',
      toyIds: rental.toy_ids,
      itemsQuantities: rental.items_quantities ?? null,
      totalPrice: rental.total_price,
      startDate: rental.start_date,
      endDate: rental.end_date,
      eventDates: rental.event_dates ?? null,
      toys,
      partners,
      explicitPartnerId: rental.partner_id ?? null,
    });

    const payoutAmount =
      payout.payoutAmount > 0
        ? payout.payoutAmount
        : Number(rental.partner_payout_amount ?? 0) || 0;
    const payoutPct =
      payout.payoutPercentage > 0
        ? payout.payoutPercentage
        : Number(rental.partner_payout_percentage ?? 0) || 0;

    if (payoutAmount <= 0 || (!payout.partnerId && !rental.partner_id)) {
      return;
    }

    const customerName =
      customers.find((c) => c.id === rental.customer_id)?.full_name ?? 'Cliente';
    const description = `Repasse Parceiro #${rental.id.slice(0, 8)} · ${customerName} (${payoutPct}%)`;
    const dueMatch = /^\d{4}-\d{2}-\d{2}/.exec(rental.start_date);
    const dueDate = dueMatch
      ? dueMatch[0]
      : new Date().toISOString().slice(0, 10);

    const existingLocal = transactions.find(
      (tx) =>
        tx.rental_id === rental.id &&
        tx.type === 'expense' &&
        tx.category === 'Repasse Parceiro' &&
        tx.status !== 'cancelled',
    );

    if (existingLocal) {
      if (
        existingLocal.status === 'pending' &&
        Math.abs(existingLocal.net_amount - payoutAmount) > 0.009
      ) {
        await updateTransaction(existingLocal.id, {
          type: 'expense',
          nature: 'variable_cost',
          category: 'Repasse Parceiro',
          description,
          gross_amount: payoutAmount,
          fee_amount: 0,
          net_amount: payoutAmount,
          payment_method: existingLocal.payment_method,
          status: existingLocal.status,
          due_date: dueDate,
          paid_date: existingLocal.paid_date,
          rental_id: rental.id,
          toy_id: payout.primaryPartnerToyId ?? existingLocal.toy_id,
          responsible_person:
            payout.partnerName ?? existingLocal.responsible_person,
          notes: existingLocal.notes,
        });
      }
      return;
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data: existingRemote } = await supabase
        .from('financial_transactions')
        .select('id')
        .eq('rental_id', rental.id)
        .eq('type', 'expense')
        .eq('category', 'Repasse Parceiro')
        .neq('status', 'cancelled')
        .limit(1);
      if (existingRemote && existingRemote.length > 0) {
        return;
      }
    }

    await createTransaction({
      type: 'expense',
      nature: 'variable_cost',
      category: 'Repasse Parceiro',
      description,
      gross_amount: payoutAmount,
      fee_amount: 0,
      net_amount: payoutAmount,
      payment_method: 'pix',
      status: 'pending',
      due_date: dueDate,
      paid_date: null,
      rental_id: rental.id,
      toy_id: payout.primaryPartnerToyId,
      responsible_person: payout.partnerName,
      notes:
        'Repasse automático gerado pela confirmação de sinal/pagamento em locação fechada pela matriz.',
    });
  };

  const syncRentalFinancialTransactions = async (rental: Rental) => {
    if (rental.sale_origin === 'partner_direct') {
      return;
    }
    if (rental.status === 'cancelled' || rental.payment_status === 'refunded') {
      return;
    }
    if (
      rental.payment_status !== 'deposit_paid' &&
      rental.payment_status !== 'partial' &&
      rental.payment_status !== 'paid'
    ) {
      return;
    }

    const todayMatch = /^\d{4}-\d{2}-\d{2}/.exec(new Date().toISOString());
    const todayYmd = todayMatch
      ? todayMatch[0]
      : new Date().toISOString().slice(0, 10);
    const eventDueMatch = /^\d{4}-\d{2}-\d{2}/.exec(
      rental.event_dates?.[0] || rental.start_date,
    );
    const eventDueYmd = eventDueMatch ? eventDueMatch[0] : todayYmd;

    const totalPrice = Math.max(0, Number(rental.total_price ?? 0));
    const breakdown = resolveRentalDepositBreakdown(
      rental,
      settings.default_deposit_percentage ?? 30,
    );
    const depositAmount = Number(breakdown.depositAmount.toFixed(2));
    const remainingAmount = Number(
      Math.max(0, totalPrice - depositAmount).toFixed(2),
    );
    const customerName =
      customers.find((c) => c.id === rental.customer_id)?.full_name ?? 'Cliente';
    const singleToyId = rental.toy_ids.length === 1 ? rental.toy_ids[0] : null;
    const contractTag = rental.contract_number || `#${rental.id.slice(0, 8)}`;

    type IncomeLookupRow = {
      id: string;
      nature: string;
      status: string;
      gross_amount: number;
    };

    let existingIncomes: IncomeLookupRow[] = transactions
      .filter(
        (tx) =>
          tx.rental_id === rental.id &&
          tx.type === 'income' &&
          tx.status !== 'cancelled',
      )
      .map((tx) => ({
        id: tx.id,
        nature: tx.nature,
        status: tx.status,
        gross_amount: Number(tx.gross_amount ?? 0),
      }));

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data: remoteIncomes } = await supabase
        .from('financial_transactions')
        .select('id, nature, status, gross_amount')
        .eq('rental_id', rental.id)
        .eq('type', 'income')
        .neq('status', 'cancelled');
      if (Array.isArray(remoteIncomes) && remoteIncomes.length > 0) {
        const seen = new Set(existingIncomes.map((i) => i.id));
        for (const row of remoteIncomes) {
          const rid = String(row.id);
          if (!seen.has(rid)) {
            existingIncomes.push({
              id: rid,
              nature: String(row.nature ?? 'operational'),
              status: String(row.status ?? 'paid'),
              gross_amount: Number(row.gross_amount ?? 0),
            });
          }
        }
      }
    }

    const existingDeposit = existingIncomes.find(
      (i) => i.nature === 'rental_deposit',
    );
    const existingBalance = existingIncomes.find(
      (i) => i.nature === 'rental_balance',
    );
    const hasLegacyFullOperational = existingIncomes.some(
      (i) =>
        i.nature === 'operational' &&
        i.status === 'paid' &&
        i.gross_amount >= totalPrice - 0.01,
    );

    if (existingDeposit) {
      if (existingDeposit.status !== 'paid') {
        await updateTransactionStatus(existingDeposit.id, 'paid', todayYmd);
      }
    } else if (depositAmount > 0 && !hasLegacyFullOperational) {
      await createTransaction({
        type: 'income',
        nature: 'rental_deposit',
        category: 'Sinal / Reserva',
        description: `Sinal de Reserva ${contractTag} · ${customerName}`,
        gross_amount: depositAmount,
        fee_amount: 0,
        net_amount: depositAmount,
        payment_method: 'pix',
        status: 'paid',
        due_date: todayYmd,
        paid_date: todayYmd,
        rental_id: rental.id,
        toy_id: singleToyId,
        responsible_person: customerName,
        notes:
          'Entrada automática gerada na confirmação do recebimento do sinal/caução.',
      });
    }

    if (remainingAmount > 0 && !hasLegacyFullOperational) {
      if (rental.payment_status === 'paid') {
        if (existingBalance) {
          if (existingBalance.status !== 'paid') {
            await updateTransactionStatus(existingBalance.id, 'paid', todayYmd);
          }
        } else {
          await createTransaction({
            type: 'income',
            nature: 'rental_balance',
            category: 'Saldo de Locação',
            description: `Saldo Quitado ${contractTag} · ${customerName}`,
            gross_amount: remainingAmount,
            fee_amount: 0,
            net_amount: remainingAmount,
            payment_method: 'pix',
            status: 'paid',
            due_date: eventDueYmd,
            paid_date: todayYmd,
            rental_id: rental.id,
            toy_id: singleToyId,
            responsible_person: customerName,
            notes: 'Saldo quitado na confirmação integral do contrato.',
          });
        }
      } else if (!existingBalance) {
        await createTransaction({
          type: 'income',
          nature: 'rental_balance',
          category: 'Saldo de Locação',
          description: `Saldo a Receber ${contractTag} · ${customerName}`,
          gross_amount: remainingAmount,
          fee_amount: 0,
          net_amount: remainingAmount,
          payment_method: 'pix',
          status: 'pending',
          due_date: eventDueYmd,
          paid_date: null,
          rental_id: rental.id,
          toy_id: singleToyId,
          responsible_person: customerName,
          notes:
            'Previsão automática de saldo restante vinculada à data do evento após confirmação do sinal.',
        });
      }
    }
  };

  const handleCreateAdminRental = async (
    payload: Omit<Rental, 'id' | 'created_at'>,
  ): Promise<Rental> => {
    const resolvedOrigin =
      payload.sale_origin === 'partner_direct' ? 'partner_direct' : 'matrix';
    const payout = calculateAsymmetricPartnerPayout({
      saleOrigin: resolvedOrigin,
      toyIds: payload.toy_ids,
      itemsQuantities: payload.items_quantities ?? null,
      totalPrice: payload.total_price,
      startDate: payload.start_date,
      endDate: payload.end_date,
      eventDates: payload.event_dates ?? null,
      toys,
      partners,
      explicitPartnerId: payload.partner_id ?? null,
    });

    const created = await createRental({
      ...payload,
      partner_id: payout.partnerId,
      sale_origin: payout.saleOrigin,
      partner_payout_percentage: payout.payoutPercentage,
      partner_payout_amount: payout.payoutAmount,
      partner_payout_status:
        payload.partner_payout_status === 'paid' ? 'paid' : 'pending',
    });

    if (
      created.sale_origin === 'matrix' &&
      created.status !== 'cancelled' &&
      (created.payment_status === 'deposit_paid' ||
        created.payment_status === 'partial' ||
        created.payment_status === 'paid')
    ) {
      await syncRentalFinancialTransactions(created);
      await syncPartnerPayoutExpenseForRental(created);
    }

    return created;
  };

  const handleUpdateRentalWithPayoutSync = async (
    rentalId: string,
    payload: Omit<Rental, 'id' | 'created_at'>,
  ) => {
    const existing = rentals.find((r) => r.id === rentalId);
    const resolvedOrigin =
      payload.sale_origin ?? existing?.sale_origin ?? 'matrix';

    const payout = calculateAsymmetricPartnerPayout({
      saleOrigin: resolvedOrigin,
      toyIds: payload.toy_ids,
      itemsQuantities: payload.items_quantities ?? null,
      totalPrice: payload.total_price,
      startDate: payload.start_date,
      endDate: payload.end_date,
      eventDates: payload.event_dates ?? null,
      toys,
      partners,
      explicitPartnerId: payload.partner_id ?? existing?.partner_id ?? null,
    });

    const updated = await updateRental(rentalId, {
      ...payload,
      partner_id: payout.partnerId,
      seller_id:
        payload.seller_id !== undefined
          ? payload.seller_id
          : existing?.seller_id ?? null,
      driver_id:
        payload.driver_id !== undefined
          ? payload.driver_id
          : existing?.driver_id ?? null,
      sale_origin: payout.saleOrigin,
      partner_payout_percentage: payout.payoutPercentage,
      partner_payout_amount: payout.payoutAmount,
    });

    if (
      updated.sale_origin === 'matrix' &&
      updated.status !== 'cancelled' &&
      (updated.payment_status === 'deposit_paid' ||
        updated.payment_status === 'partial' ||
        updated.payment_status === 'paid')
    ) {
      await syncRentalFinancialTransactions(updated);
      await syncPartnerPayoutExpenseForRental(updated);
    }
  };

  const handleAcceptRequestAndReleaseContract = async (rentalId: string) => {
    await acceptRequestAndReleaseContract(rentalId);
  };

  const handleApproveDepositReceiptWithSync = async (
    rentalId: string,
    targetStatus: 'deposit_paid' | 'paid' = 'deposit_paid',
  ) => {
    const updated = await approveDepositReceipt(rentalId, targetStatus);
    if (updated) {
      await syncRentalFinancialTransactions(updated);
      await syncPartnerPayoutExpenseForRental(updated);
    }
  };

  const handleUpdatePaymentStatusWithSync = async (
    rentalId: string,
    nextPaymentStatus: PaymentStatus,
  ) => {
    const updated = await updatePaymentStatus(rentalId, nextPaymentStatus);
    if (
      updated &&
      (nextPaymentStatus === 'deposit_paid' ||
        nextPaymentStatus === 'partial' ||
        nextPaymentStatus === 'paid')
    ) {
      await syncRentalFinancialTransactions(updated);
      await syncPartnerPayoutExpenseForRental(updated);
    }
  };

  const handleConfirmDeliverySettlement = async (params: {
    rentalId: string;
    paymentMethod: 'pix' | 'cash';
    receiptFile?: File | null;
    driverName: string;
    driverId?: string | null;
  }) => {
    const targetRental = rentals.find((r) => r.id === params.rentalId);
    if (!targetRental) {
      throw new Error(
        'Reserva não encontrada para confirmar quitação na entrega.',
      );
    }

    let receiptUrl = targetRental.delivery_payment_receipt_url ?? null;
    if (params.receiptFile) {
      receiptUrl = await uploadOperationalProofPhotoToStorage(
        params.receiptFile,
        params.rentalId,
        'receipt',
      );
    }

    const nextStatus: RentalStatus =
      targetRental.status === 'pending' ||
      targetRental.status === 'pendente_analise' ||
      targetRental.status === 'approved_awaiting_payment'
        ? 'confirmed'
        : targetRental.status;

    const updated = await updateRentalOperationalFields(params.rentalId, {
      payment_status: 'paid',
      status: nextStatus,
      delivery_payment_method: params.paymentMethod,
      delivery_payment_receipt_url: receiptUrl,
      assigned_driver_name: params.driverName.trim() || null,
      driver_id: params.driverId || null,
      assigned_driver_id: params.driverId || null,
    });

    if (updated && updated.sale_origin !== 'partner_direct') {
      const todayYmd = new Date().toISOString().slice(0, 10);
      const pendingIncomes = transactions.filter(
        (tx) =>
          tx.rental_id === updated.id &&
          tx.type === 'income' &&
          tx.status !== 'paid' &&
          tx.status !== 'cancelled',
      );

      for (const tx of pendingIncomes) {
        await updateTransaction(tx.id, {
          type: 'income',
          nature: tx.nature,
          category: tx.category,
          description: `${tx.description} (Quitado na entrega)`,
          gross_amount: tx.gross_amount,
          fee_amount: tx.fee_amount,
          net_amount: tx.net_amount,
          payment_method: params.paymentMethod,
          status: 'paid',
          due_date: tx.due_date,
          paid_date: todayYmd,
          rental_id: updated.id,
          toy_id: tx.toy_id,
          responsible_person:
            params.driverName.trim() || tx.responsible_person || null,
          notes: `Saldo quitado na entrega via ${
            params.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'
          }${receiptUrl ? ` · Comprovante: ${receiptUrl}` : ''}`,
        });
      }

      if (pendingIncomes.length === 0) {
        const paidSum = transactions
          .filter(
            (tx) =>
              tx.rental_id === updated.id &&
              tx.type === 'income' &&
              tx.status === 'paid',
          )
          .reduce(
            (acc, tx) => acc + Math.max(0, Number(tx.gross_amount ?? 0)),
            0,
          );
        const remaining = Number(
          Math.max(0, updated.total_price - paidSum).toFixed(2),
        );
        if (remaining > 0.01) {
          const customerName =
            customers.find((c) => c.id === updated.customer_id)?.full_name ??
            'Cliente';
          const contractTag =
            updated.contract_number || `#${updated.id.slice(0, 8)}`;
          await createTransaction({
            type: 'income',
            nature: 'rental_balance',
            category: 'Saldo de Locação',
            description: `Quitação na Entrega ${contractTag} · ${customerName}`,
            gross_amount: remaining,
            fee_amount: 0,
            net_amount: remaining,
            payment_method: params.paymentMethod,
            status: 'paid',
            due_date: todayYmd,
            paid_date: todayYmd,
            rental_id: updated.id,
            toy_id: updated.toy_ids.length === 1 ? updated.toy_ids[0] : null,
            responsible_person: params.driverName.trim() || customerName,
            notes: `Recebido pelo entregador na montagem via ${
              params.paymentMethod === 'pix' ? 'Pix' : 'Dinheiro'
            }${receiptUrl ? ` · Comprovante: ${receiptUrl}` : ''}`,
          });
        }
      }

      await syncPartnerPayoutExpenseForRental({
        ...updated,
        payment_status: 'paid',
      });
    }

    return updated;
  };

  const backfilledPartnerRentalKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (
      activeSection !== 'financeiro' &&
      publicRoute.kind !== 'partner_portal'
    ) {
      return;
    }
    if (rentals.length === 0 || toys.length === 0) return;

    let cancelled = false;
    const runBackfill = async () => {
      for (const rental of rentals) {
        if (cancelled) break;
        if (
          isPartnerDirectRental(rental) ||
          rental.status === 'cancelled' ||
          rental.payment_status === 'refunded'
        ) {
          continue;
        }
        if (
          !isRentalDepositConfirmed(rental) &&
          rental.partner_payout_status !== 'paid'
        ) {
          continue;
        }

        const split = resolveRentalAccountingSplit({
          rental,
          toys,
          partners,
        });
        if (
          !split.isPartnerRental ||
          !split.needsBackfill ||
          !split.partnerId ||
          split.payoutAmount <= 0
        ) {
          continue;
        }

        const key = `${rental.id}:${split.partnerId}:${split.payoutPercentage}:${split.payoutAmount}`;
        if (backfilledPartnerRentalKeysRef.current.has(key)) {
          continue;
        }
        backfilledPartnerRentalKeysRef.current.add(key);

        const patched = await backfillRentalPartnerPayout({
          rentalId: rental.id,
          partnerId: split.partnerId,
          payoutPercentage: split.payoutPercentage,
          payoutAmount: split.payoutAmount,
        });
        if (patched && isRentalDepositConfirmed(patched)) {
          await syncPartnerPayoutExpenseForRental(patched);
        }
      }
    };

    void runBackfill();
    return () => {
      cancelled = true;
    };
  }, [activeSection, publicRoute.kind, rentals, toys, partners]);

  const handleMarkPartnerPayoutPaid = async (params: {
    rentalId: string;
    file?: File | null;
    existingReceiptUrl?: string | null;
  }) => {
    const targetRental = rentals.find((r) => r.id === params.rentalId);
    if (!targetRental) {
      throw new Error('Reserva não encontrada para marcar repasse como pago.');
    }

    const split = resolveRentalAccountingSplit({
      rental: targetRental,
      toys,
      partners,
    });

    let receiptUrl =
      params.existingReceiptUrl ??
      targetRental.partner_payout_receipt_url ??
      null;
    if (params.file) {
      receiptUrl = await uploadPartnerPayoutReceiptToStorage(
        params.file,
        params.rentalId,
      );
    }

    const paidAt = new Date().toISOString();
    const paidYmd = paidAt.slice(0, 10);

    await markPartnerPayoutPaid({
      rentalId: params.rentalId,
      receiptUrl,
      paidAt,
      partnerId: split.partnerId,
      payoutPercentage: split.payoutPercentage,
      payoutAmount: split.payoutAmount,
    });

    const resolvedAmount = split.payoutAmount;
    const resolvedPct = split.payoutPercentage;

    const matchingTx = transactions.find(
      (tx) =>
        tx.rental_id === params.rentalId &&
        tx.type === 'expense' &&
        tx.category === 'Repasse Parceiro' &&
        tx.status !== 'cancelled',
    );

    if (matchingTx) {
      if (
        resolvedAmount > 0 &&
        Math.abs(matchingTx.net_amount - resolvedAmount) > 0.009
      ) {
        await updateTransaction(matchingTx.id, {
          type: 'expense',
          nature: 'variable_cost',
          category: 'Repasse Parceiro',
          description: matchingTx.description,
          gross_amount: resolvedAmount,
          fee_amount: 0,
          net_amount: resolvedAmount,
          payment_method: matchingTx.payment_method,
          status: 'paid',
          due_date: matchingTx.due_date,
          paid_date: paidYmd,
          rental_id: targetRental.id,
          toy_id: split.primaryPartnerToyId ?? matchingTx.toy_id,
          responsible_person:
            split.partnerName ?? matchingTx.responsible_person,
          notes: matchingTx.notes,
        });
      } else if (matchingTx.status !== 'paid') {
        await updateTransactionStatus(matchingTx.id, 'paid', paidYmd);
      }
      return;
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data: remoteRows } = await supabase
        .from('financial_transactions')
        .select('id, status')
        .eq('rental_id', params.rentalId)
        .eq('type', 'expense')
        .eq('category', 'Repasse Parceiro')
        .neq('status', 'cancelled')
        .limit(1);
      if (remoteRows && remoteRows[0]) {
        if (remoteRows[0].status !== 'paid') {
          await updateTransactionStatus(
            String(remoteRows[0].id),
            'paid',
            paidYmd,
          );
        }
        return;
      }
    }

    if (resolvedAmount > 0) {
      const customerName =
        customers.find((c) => c.id === targetRental.customer_id)?.full_name ??
        'Cliente';
      const dueMatch = /^\d{4}-\d{2}-\d{2}/.exec(targetRental.start_date);
      const dueDate = dueMatch ? dueMatch[0] : paidYmd;

      await createTransaction({
        type: 'expense',
        nature: 'variable_cost',
        category: 'Repasse Parceiro',
        description: `Repasse Parceiro #${targetRental.id.slice(0, 8)} · ${customerName} (${resolvedPct}%)`,
        gross_amount: resolvedAmount,
        fee_amount: 0,
        net_amount: resolvedAmount,
        payment_method: 'pix',
        status: 'paid',
        due_date: dueDate,
        paid_date: paidYmd,
        rental_id: targetRental.id,
        toy_id: split.primaryPartnerToyId,
        responsible_person: split.partnerName,
        notes:
          'Baixa automática ao enviar comprovante e confirmar pagamento ao parceiro.',
      });
    }
  };

  const handleCreatePartnerDirectBlocks = async (input: {
    toyId: string;
    dates: string[];
    partnerPrivateNote?: string | null;
  }) => {
    if (!partnerSession) {
      throw new Error('Sessão de parceiro não encontrada.');
    }

    const sortedDates = sortUniqueDates(input.dates);
    if (sortedDates.length === 0) {
      throw new Error('Selecione pelo menos uma data no calendário.');
    }

    const startIso = combineDateAndTimeToIso(sortedDates[0], '09:00');
    const endIso = combineDateAndTimeToIso(
      sortedDates[sortedDates.length - 1],
      '19:00',
    );
    const conflicts = await checkToyAvailabilitySupabase({
      toyIds: [input.toyId],
      requestedQuantities: { [input.toyId]: 1 },
      startIso,
      endIso,
      eventDates: sortedDates,
      toys,
      rentals,
      unavailableDates,
      customers,
    });

    if (conflicts.length > 0) {
      throw new Error(conflicts.map((c) => c.message).join(' '));
    }

    await addPartnerDirectDateBlocks({
      toyId: input.toyId,
      dates: sortedDates,
      partnerPrivateNote: input.partnerPrivateNote ?? null,
    });
  };

  const handleCreatePartnerCounterRental = async (
    input: CreatePartnerCounterRentalInput,
  ): Promise<Rental> => {
    if (!partnerSession) {
      throw new Error('Sessão de parceiro não encontrada.');
    }

    const startIso = combineDateAndTimeToIso(input.eventDate, input.startTime);
    const endIso = combineDateAndTimeToIso(input.eventDate, input.endTime);
    const conflicts = await checkToyAvailabilitySupabase({
      toyIds: [input.toyId],
      requestedQuantities: { [input.toyId]: 1 },
      startIso,
      endIso,
      eventDates: [input.eventDate],
      toys,
      rentals,
      unavailableDates,
      customers,
    });

    if (conflicts.length > 0) {
      throw new Error(conflicts.map((c) => c.message).join(' '));
    }

    const cleanPhoneDigits = input.customerPhone.replace(/\D/g, '');
    const existingCustomer = customers.find((c) => {
      const cDigits = c.phone.replace(/\D/g, '');
      if (!cDigits || !cleanPhoneDigits) return false;
      return (
        cDigits === cleanPhoneDigits ||
        (cDigits.length >= 8 &&
          cleanPhoneDigits.length >= 8 &&
          cDigits.slice(-9) === cleanPhoneDigits.slice(-9))
      );
    });

    const customer =
      existingCustomer ??
      (await createCustomer({
        full_name: input.customerName,
        cpf_cnpj: `BAL-${cleanPhoneDigits.slice(-11) || String(Date.now()).slice(-11)}`,
        phone: input.customerPhone,
        email: '',
        address: input.eventAddress,
        event_address: input.eventAddress,
        notes: `Cadastro via Balcão (${partnerSession.name})`,
      }));

    const targetToy = toys.find((t) => t.id === input.toyId);
    const isDirectPartnerBooking = partnerSession.role === 'partner';
    const saleOrigin = isDirectPartnerBooking ? 'partner_direct' : 'matrix';

    const payout = calculateAsymmetricPartnerPayout({
      saleOrigin,
      toyIds: [input.toyId],
      itemsQuantities: { [input.toyId]: 1 },
      totalPrice: input.totalPrice,
      startDate: startIso,
      endDate: endIso,
      eventDates: [input.eventDate],
      toys,
      partners,
      explicitPartnerId: isDirectPartnerBooking
        ? partnerSession.id
        : targetToy?.owner_partner_id ?? null,
    });

    const depositPercentage = normalizeDepositPercentage(
      settings.default_deposit_percentage,
      30,
    );
    const depositAmount = Number(
      ((input.totalPrice * depositPercentage) / 100).toFixed(2),
    );

    const createdRental = await createRental({
      customer_id: customer.id,
      toy_ids: [input.toyId],
      items_quantities: { [input.toyId]: 1 },
      start_date: startIso,
      end_date: endIso,
      event_dates: [input.eventDate],
      event_address: input.eventAddress || null,
      delivery_notes:
        input.notes || `Lançamento no balcão por ${partnerSession.name}`,
      discount_amount: 0,
      deposit_percentage: depositPercentage,
      deposit_amount: depositAmount,
      down_payment: depositAmount,
      total_price: input.totalPrice,
      status: 'confirmed',
      payment_status: 'unpaid',
      signature_url: null,
      partner_id: payout.partnerId,
      seller_id: partnerSession.role === 'seller' ? partnerSession.id : null,
      sale_origin: payout.saleOrigin,
      partner_payout_percentage: payout.payoutPercentage,
      partner_payout_amount: payout.payoutAmount,
      partner_payout_status: 'pending',
    });

    void emitNotification({
      type: 'pre_booking',
      title: isDirectPartnerBooking
        ? 'Locação Direta do Parceiro (Agenda Bloqueada)'
        : 'Locação Lançada pelo Vendedor',
      message: `${partnerSession.name} lançou ${targetToy?.name ?? 'brinquedo'} para ${customer.full_name} em ${formatShortDate(input.eventDate)}.`,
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

  const handleSubmitPaymentReceiptWithNotification = async (
    rentalId: string,
    file: File,
  ): Promise<{ receiptUrl: string; informedAt: string }> => {
    const result = await submitPaymentReceipt(rentalId, file);
    const customerName = resolveCustomerNameForRental(rentalId);
    void emitNotification({
      type: 'pix_paid',
      title: 'Comprovante de Sinal Enviado',
      message: `${customerName} anexou o comprovante do sinal da reserva #${rentalId.slice(0, 8)} para conferência.`,
      link: '/admin/contracts',
      rental_id: rentalId,
    });
    return result;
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
      const target = rentals.find((r) => r.id === params.rentalId);
      if (target && result.paymentStatus) {
        const syncedRental: Rental = {
          ...target,
          payment_status: result.paymentStatus,
          status:
            target.status === 'pending' ||
            target.status === 'pendente_analise' ||
            target.status === 'approved_awaiting_payment'
              ? 'confirmed'
              : target.status,
        };
        await syncRentalFinancialTransactions(syncedRental);
        await syncPartnerPayoutExpenseForRental(syncedRental);
      }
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

  const handleDeleteCustomerCascade = async (customer: Customer) => {
    const linkedRentalIds = rentals
      .filter((r) => r.customer_id === customer.id)
      .map((r) => r.id);

    const { deletedRentalIds } = await deleteCustomerCascade(
      customer.id,
      linkedRentalIds,
    );

    if (deletedRentalIds.length > 0) {
      await deleteTransactionsByRentalIds(deletedRentalIds);
      removeRentalsLocally(deletedRentalIds);
    }

    await Promise.all([
      refreshCustomers(),
      refreshFinancial(),
      refreshTransactions(),
      refreshDeliveries(),
      refreshNotifications(),
    ]);
  };

  const handleDeleteRental = async (rentalId: string) => {
    // 1. Remove linhas vinculadas em financial_transactions primeiro
    await deleteTransactionsByRentalIds([rentalId]);
    // 2. Exclui o contrato/reserva em rentals
    await deleteRental(rentalId);
    // 3. Recarrega módulos vinculados para recálculo imediato dos KPIs
    await Promise.all([
      refreshFinancial(),
      refreshTransactions(),
      refreshDeliveries(),
      refreshNotifications(),
    ]);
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
        onSubmitPaymentReceipt={handleSubmitPaymentReceiptWithNotification}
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
        onSubmitPaymentReceipt={handleSubmitPaymentReceiptWithNotification}
        onCreateInfinitePayLink={handleGenerateInfinitePayLink}
        onOpenCatalog={handleOpenCatalog}
        onOpenSignRoute={handleOpenPublicSign}
      />
    );
  }

  if (publicRoute.kind === 'landing') {
    return (
      <PublicLandingView
        toys={toys}
        rentals={rentals}
        unavailableDates={unavailableDates}
        isToysLoading={isToysLoading}
        settings={settings}
        onOpenCatalog={handleOpenCatalog}
        onOpenToySlug={handleOpenToySlug}
        onOpenClientPortal={() => handleOpenClientPortal()}
        onOpenPartnerPortal={handleOpenPartnerPortal}
        onOpenAdmin={handleOpenAdmin}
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
            unavailableDates={unavailableDates}
            customers={customers}
            settings={settings}
            onBackToCatalog={() => handleOpenCatalog()}
            onOpenClientPortal={handleOpenClientPortal}
            onSubmitPublicPreBooking={handlePublicPreBooking}
          />
        ) : (
          <PublicCatalogView
            toys={toys}
            categories={toyCategories}
            rentals={rentals}
            unavailableDates={unavailableDates}
            customers={customers}
            settings={settings}
            onOpenHome={handleOpenLanding}
            onOpenToySlug={handleOpenToySlug}
            onOpenClientPortal={handleOpenClientPortal}
            onOpenPartnerPortal={handleOpenPartnerPortal}
            onSubmitPublicPreBooking={handlePublicPreBooking}
          />
        )}
      </CartProvider>
    );
  }

  /* --------------------------------------------------------------------------
   * PORTAL DO PARCEIRO / EQUIPE (/parceiro e /equipe)
   * -------------------------------------------------------------------------- */
  if (publicRoute.kind === 'partner_portal') {
    if (!partnerSession) {
      return (
        <LoginView
          companyName={settings.company_name}
          initialError={teamAuthError}
          redirectPath="/parceiro"
          defaultLoginTab="partner_pin"
          panelTitle="Portal do Parceiro e Equipe"
          panelSubtitle="Entre com o WhatsApp e PIN cadastrados para gerenciar brinquedos, reservas ou rotas de entrega."
          sidebarFooterLabel={`Portal Parceiro & Equipe · ${settings.company_name}`}
          sessionVerifier={verifyTeamSession}
          onPartnerAuthenticated={(session) => {
            setTeamAuthError(null);
            setPartnerSession(session);
          }}
          onAuthenticated={(user) => {
            setTeamAuthError(null);
            setTeamUser(user);
            if (user.role === 'admin') {
              setAdminUser(user);
              handleOpenAdmin();
            }
          }}
          onOpenCatalog={() => handleOpenCatalog()}
        />
      );
    }

    if (partnerSession.role === 'driver') {
      const driverOperator: AdminSessionUser = {
        id: partnerSession.id,
        email: '',
        full_name: partnerSession.name,
        role: 'entregador',
        active: true,
      };
      return (
        <TransportView
          rentals={rentals}
          customers={customers}
          toys={toys}
          settings={settings}
          deliveries={deliveries}
          profiles={teamProfiles}
          partners={partners}
          transactions={transactions}
          currentOperator={driverOperator}
          onSaveDeliveryChecklist={saveDeliveryChecklist}
          onUpdateRental={handleUpdateRentalWithPayoutSync}
          onUpdateRentalStatus={updateRentalStatus}
          onUpdateOperationalFields={updateRentalOperationalFields}
          onConfirmDeliverySettlement={handleConfirmDeliverySettlement}
          onOpenPublicSign={handleOpenPublicSign}
          isStandalone
          teamUser={driverOperator}
          onSignOut={handlePartnerSignOut}
        />
      );
    }

    return (
      <PartnerPortalView
        partner={partnerSession}
        toys={toys}
        rentals={rentals}
        customers={customers}
        unavailableDates={unavailableDates}
        settings={settings}
        isSavingAvailability={isSavingAvailability}
        onSaveToyAvailability={syncToyUnavailableDates}
        onCreatePartnerDirectBlocks={handleCreatePartnerDirectBlocks}
        onRemovePartnerBlock={removeToyUnavailableDateBlock}
        onCreatePartnerRental={handleCreatePartnerCounterRental}
        onSignOut={handlePartnerSignOut}
        onOpenCatalog={() => handleOpenCatalog()}
      />
    );
  }

  /* --------------------------------------------------------------------------
   * ROTA DA EQUIPE DE TRANSPORTE (/transporte)
   * -------------------------------------------------------------------------- */
  if (publicRoute.kind === 'transport') {
    const activeDriverUser: AdminSessionUser | null =
      teamUser ??
      (partnerSession?.role === 'driver'
        ? {
            id: partnerSession.id,
            email: '',
            full_name: partnerSession.name,
            role: 'entregador',
            active: true,
          }
        : null);

    if (adminAuthLoading && !activeDriverUser) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] px-4 text-slate-900">
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-8 py-7 shadow-sm">
            <Loader2 className="h-7 w-7 animate-spin text-[#2563eb]" />
            <p className="text-sm font-medium text-slate-600">
              Verificando sessão da equipe de transporte...
            </p>
          </div>
        </div>
      );
    }

    if (!activeDriverUser) {
      return (
        <LoginView
          companyName={settings.company_name}
          initialError={teamAuthError}
          redirectPath="/transporte"
          defaultLoginTab="partner_pin"
          panelTitle="Acesso da Equipe de Transporte"
          panelSubtitle="Entre com seu WhatsApp + PIN cadastrados ou e-mail da equipe para abrir as rotas e checklists."
          sidebarFooterLabel={`Equipe de Transporte · ${settings.company_name}`}
          sessionVerifier={verifyTeamSession}
          onPartnerAuthenticated={(session) => {
            setTeamAuthError(null);
            setPartnerSession(session);
            if (session.role !== 'driver') {
              handleOpenPartnerPortal();
            }
          }}
          onAuthenticated={(user) => {
            setTeamAuthError(null);
            setTeamUser(user);
            if (user.role === 'admin') {
              setAdminUser(user);
            }
            setAdminAuthLoading(false);
          }}
          onOpenCatalog={() => handleOpenCatalog()}
        />
      );
    }

    return (
      <TransportView
        rentals={rentals}
        customers={customers}
        toys={toys}
        settings={settings}
        deliveries={deliveries}
        profiles={teamProfiles}
        partners={partners}
        transactions={transactions}
        currentOperator={activeDriverUser}
        onSaveDeliveryChecklist={saveDeliveryChecklist}
        onUpdateRental={handleUpdateRentalWithPayoutSync}
        onUpdateRentalStatus={updateRentalStatus}
        onUpdateOperationalFields={updateRentalOperationalFields}
        onConfirmDeliverySettlement={handleConfirmDeliverySettlement}
        onOpenPublicSign={handleOpenPublicSign}
        isStandalone
        teamUser={activeDriverUser}
        onSignOut={() => {
          void handleAdminSignOut();
        }}
        onOpenAdmin={teamUser?.role === 'admin' ? handleOpenAdmin : undefined}
      />
    );
  }

  /* --------------------------------------------------------------------------
   * PAINEL ADMINISTRATIVO (/admin/*) — Acesso direto sem solicitação de login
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
        unitName={settings.unit_name}
        ceoName={settings.ceo_name}
        ceoRole={settings.ceo_role}
        ceoPhotoUrl={settings.ceo_photo_url}
        logoUrl={settings.logo_url}
        adminName={adminUser?.full_name}
        adminEmail={adminUser?.email}
        onSignOut={
          adminUser
            ? () => {
                void handleAdminSignOut();
              }
            : undefined
        }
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
            categories={toyCategories}
            customers={customers}
            rentals={rentals}
            settings={settings}
            onNavigate={handleSelectSection}
            onEditRentalContract={handleOpenRentalContractEdit}
            onOpenCatalog={() => handleOpenCatalog()}
          />
        )}

        {activeSection === 'inventario' && (
          <InventoryView
            toys={toys}
            categories={toyCategories}
            rentals={rentals}
            partners={partners}
            unavailableDates={unavailableDates}
            isLoading={isToysLoading}
            isSaving={isToysSaving}
            isSavingAvailability={isSavingAvailability}
            error={toysError}
            onClearError={clearToysError}
            onCreateToy={createToy}
            onUpdateToy={updateToy}
            onToggleToyStatus={updateToyStatus}
            onMoveToyOrder={moveToyOrder}
            onDeleteToy={deleteToy}
            onCreateCategory={createCategory}
            onUpdateCategory={updateCategory}
            onDeleteCategory={deleteCategory}
            onMoveCategoryOrder={moveCategoryOrder}
            onSetCategoryDisplayOrder={setCategoryDisplayOrder}
            onAddSubcategory={addSubcategory}
            onRemoveSubcategory={removeSubcategory}
            onSaveToyAvailability={syncToyUnavailableDates}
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
            onDeleteCustomerCascade={handleDeleteCustomerCascade}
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
            partners={partners}
            unavailableDates={unavailableDates}
            settings={settings}
            onUpdateRental={handleUpdateRentalWithPayoutSync}
            onAcceptRequest={handleAcceptRequestAndReleaseContract}
            onApproveDepositReceipt={handleApproveDepositReceiptWithSync}
            onMarkPartnerPayoutPaid={handleMarkPartnerPayoutPaid}
            onDeleteRental={handleDeleteRental}
            onBackToRentals={() => handleSelectSection('reservas')}
            onOpenContracts={() => handleSelectSection('contratos')}
          />
        )}

        {activeSection === 'reservas' && !editingRentalRouteId && (
          <RentalsCalendarView
            rentals={rentals}
            customers={customers}
            toys={toys}
            partners={partners}
            unavailableDates={unavailableDates}
            defaultDepositPercentage={settings.default_deposit_percentage}
            onCreateRental={async (payload) => {
              await handleCreateAdminRental(payload);
            }}
            onUpdateRental={handleUpdateRentalWithPayoutSync}
            onUpdateRentalStatus={(id, status) => {
              void updateRentalStatus(id, status);
            }}
            onAcceptRequest={handleAcceptRequestAndReleaseContract}
            onApproveDepositReceipt={handleApproveDepositReceiptWithSync}
            onEditRentalContract={handleOpenRentalContractEdit}
            onMarkPartnerPayoutPaid={handleMarkPartnerPayoutPaid}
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
            deliveries={deliveries}
            profiles={teamProfiles}
            partners={partners}
            transactions={transactions}
            currentOperator={teamUser ?? adminUser}
            onOpenPublicSign={handleOpenPublicSign}
            onEditRentalContract={handleOpenRentalContractEdit}
            onUpdateRentalStatus={updateRentalStatus}
            onAcceptRequest={handleAcceptRequestAndReleaseContract}
            onSaveDeliveryChecklist={saveDeliveryChecklist}
            onUpdateRental={handleUpdateRentalWithPayoutSync}
            onUpdateOperationalFields={updateRentalOperationalFields}
            onConfirmDeliverySettlement={handleConfirmDeliverySettlement}
            onApproveDepositReceipt={handleApproveDepositReceiptWithSync}
            onMarkPartnerPayoutPaid={handleMarkPartnerPayoutPaid}
            onDeleteRental={handleDeleteRental}
          />
        )}

        {activeSection === 'transporte' && (
          <TransportView
            rentals={rentals}
            customers={customers}
            toys={toys}
            settings={settings}
            deliveries={deliveries}
            profiles={teamProfiles}
            partners={partners}
            transactions={transactions}
            currentOperator={teamUser ?? adminUser}
            onSaveDeliveryChecklist={saveDeliveryChecklist}
            onUpdateRental={handleUpdateRentalWithPayoutSync}
            onUpdateRentalStatus={updateRentalStatus}
            onUpdateOperationalFields={updateRentalOperationalFields}
            onConfirmDeliverySettlement={handleConfirmDeliverySettlement}
            onOpenPublicSign={handleOpenPublicSign}
          />
        )}

        {activeSection === 'financeiro' && (
          <FinanceView
            rentals={rentals}
            customers={customers}
            toys={toys}
            partners={partners}
            transactions={transactions}
            isTransactionsLoading={isTransactionsLoading}
            isSavingTransaction={isTransactionsSaving}
            transactionsError={transactionsError}
            gatewaysConfig={settings.payment_gateways_config}
            defaultDepositPercentage={settings.default_deposit_percentage}
            isSavingGateways={isSavingGateways}
            onUpdatePaymentStatus={(id, status) => {
              void handleUpdatePaymentStatusWithSync(id, status);
            }}
            onApproveDepositReceipt={handleApproveDepositReceiptWithSync}
            onMarkPartnerPayoutPaid={handleMarkPartnerPayoutPaid}
            onCreateTransaction={createTransaction}
            onUpdateTransaction={updateTransaction}
            onUpdateTransactionStatus={updateTransactionStatus}
            onDeleteTransaction={deleteTransaction}
            onSaveGatewaysConfig={savePaymentGateways}
            onGenerateInfinitePayLink={handleGenerateInfinitePayLink}
          />
        )}

        {activeSection === 'equipe' && (
          <TeamView
            partners={partners}
            isLoading={isPartnersLoading}
            isSaving={isPartnersSaving}
            error={partnersError}
            onClearError={clearPartnersError}
            onCreatePartner={createTeamPartner}
            onUpdatePartner={updateTeamPartner}
            onDeletePartner={deleteTeamPartner}
            onOpenPartnerPortal={handleOpenPartnerPortal}
          />
        )}

        {activeSection === 'configuracoes' && (
          <SettingsView
            settings={settings}
            onSaveSettings={saveSettings}
            onSyncAllData={async () => {
              await Promise.all([
                refreshToys(),
                refreshToyCategories(),
                refreshUnavailableDates(),
                refreshPartners(),
                refreshCustomers(),
                refreshFinancial(),
                refreshTransactions(),
                refreshDeliveries(),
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
        unavailableDates={unavailableDates}
        defaultDepositPercentage={settings.default_deposit_percentage}
        onClose={() => setGlobalBookingOpen(false)}
        onSaveRental={async (payload) => {
          await handleCreateAdminRental(payload);
        }}
      />
    </>
  );
}
