import {
  calculateMultiDateRentalPricing,
  calculateRentalPricing,
} from './rentalScheduling';
import type {
  Rental,
  RentalSaleOrigin,
  TeamPartner,
  Toy,
} from '../types/database';

export interface AsymmetricPartnerPayoutResult {
  partnerId: string | null;
  partnerName: string | null;
  primaryPartnerToyId: string | null;
  saleOrigin: RentalSaleOrigin;
  payoutPercentage: number;
  payoutAmount: number;
}

function clampPercentage(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Number(Math.min(100, num).toFixed(2));
}

export function resolveEffectivePartnerSharePercentage(
  toy?: Pick<Toy, 'owner_partner_id' | 'partner_share_percentage'> | null,
  partner?: Pick<TeamPartner, 'commission_percentage'> | null,
): number {
  const toyOverride = clampPercentage(toy?.partner_share_percentage);
  if (toyOverride !== null) {
    return toyOverride;
  }
  const partnerDefault = clampPercentage(partner?.commission_percentage);
  return partnerDefault ?? 50;
}

export function resolveRentalSaleOrigin(
  rental?: Pick<Rental, 'sale_origin'> | null,
): RentalSaleOrigin {
  return rental?.sale_origin === 'partner_direct' ? 'partner_direct' : 'matrix';
}

export function isPartnerDirectRental(
  rental?: Pick<Rental, 'sale_origin'> | null,
): boolean {
  return resolveRentalSaleOrigin(rental) === 'partner_direct';
}

export function calculateAsymmetricPartnerPayout(params: {
  saleOrigin?: RentalSaleOrigin | null;
  toyIds: string[];
  itemsQuantities?: Record<string, number> | null;
  totalPrice: number;
  startDate?: string;
  endDate?: string;
  eventDates?: string[] | null;
  toys: Toy[];
  partners: TeamPartner[];
  explicitPartnerId?: string | null;
}): AsymmetricPartnerPayoutResult {
  const origin: RentalSaleOrigin =
    params.saleOrigin === 'partner_direct' ? 'partner_direct' : 'matrix';

  const toyMap = new Map(params.toys.map((t) => [t.id, t]));
  const partnerMap = new Map(params.partners.map((p) => [p.id, p]));
  const rentalToys = params.toyIds
    .map((id) => toyMap.get(id))
    .filter((t): t is Toy => Boolean(t));

  const partnerOwnedToys = rentalToys.filter((t) => Boolean(t.owner_partner_id));
  const primaryPartnerToy = partnerOwnedToys[0] ?? null;

  const resolvedPartnerId =
    origin === 'partner_direct'
      ? params.explicitPartnerId || primaryPartnerToy?.owner_partner_id || null
      : primaryPartnerToy?.owner_partner_id || params.explicitPartnerId || null;

  const resolvedPartner = resolvedPartnerId
    ? partnerMap.get(resolvedPartnerId) ?? null
    : null;

  // Regra 2: Locação direta do parceiro => Taxa 0%, repasse 0 na matriz
  if (origin === 'partner_direct') {
    return {
      partnerId: resolvedPartnerId,
      partnerName: resolvedPartner?.name ?? null,
      primaryPartnerToyId: primaryPartnerToy?.id ?? null,
      saleOrigin: 'partner_direct',
      payoutPercentage: 0,
      payoutAmount: 0,
    };
  }

  // Regra 1: Locação pela Matriz (site, admin ou vendedor) com brinquedo de parceiro
  if (partnerOwnedToys.length === 0) {
    return {
      partnerId: null,
      partnerName: null,
      primaryPartnerToyId: null,
      saleOrigin: 'matrix',
      payoutPercentage: 0,
      payoutAmount: 0,
    };
  }

  const totalAmount = Math.max(0, Number(params.totalPrice ?? 0) || 0);
  if (totalAmount <= 0) {
    const fallbackPct = resolveEffectivePartnerSharePercentage(
      primaryPartnerToy,
      resolvedPartner,
    );
    return {
      partnerId: resolvedPartnerId,
      partnerName: resolvedPartner?.name ?? null,
      primaryPartnerToyId: primaryPartnerToy?.id ?? null,
      saleOrigin: 'matrix',
      payoutPercentage: fallbackPct,
      payoutAmount: 0,
    };
  }

  // Caso simples e mais comum: todos os brinquedos da reserva pertencem ao mesmo parceiro (ou único item)
  const allSamePartner = rentalToys.every(
    (t) => t.owner_partner_id && t.owner_partner_id === resolvedPartnerId,
  );
  const distinctPartnerSharePcts = Array.from(
    new Set(
      partnerOwnedToys.map((t) =>
        resolveEffectivePartnerSharePercentage(
          t,
          t.owner_partner_id ? partnerMap.get(t.owner_partner_id) ?? null : null,
        ),
      ),
    ),
  );

  if (allSamePartner && distinctPartnerSharePcts.length === 1) {
    const pct = distinctPartnerSharePcts[0];
    return {
      partnerId: resolvedPartnerId,
      partnerName: resolvedPartner?.name ?? null,
      primaryPartnerToyId: primaryPartnerToy?.id ?? null,
      saleOrigin: 'matrix',
      payoutPercentage: pct,
      payoutAmount: Number(((totalAmount * pct) / 100).toFixed(2)),
    };
  }

  // Caso misto (brinquedos da matriz + parceiro no mesmo carrinho, ou percentuais diferentes por brinquedo):
  // Rateia proporcionalmente usando o subtotal calculado de cada brinquedo no pedido
  const validDates = Array.isArray(params.eventDates)
    ? params.eventDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    : [];
  const startYmd = params.startDate ? params.startDate.slice(0, 10) : '';
  const endYmd = params.endDate ? params.endDate.slice(0, 10) : startYmd;

  const pricing =
    validDates.length > 0
      ? calculateMultiDateRentalPricing(
          rentalToys,
          validDates,
          params.itemsQuantities,
        )
      : /^\d{4}-\d{2}-\d{2}$/.test(startYmd) && /^\d{4}-\d{2}-\d{2}$/.test(endYmd)
        ? calculateRentalPricing(
            rentalToys,
            startYmd,
            endYmd,
            params.itemsQuantities,
          )
        : null;

  const subtotalSum =
    pricing?.perToy.reduce((acc, row) => acc + Math.max(0, row.subtotal), 0) ??
    0;

  let payoutSum = 0;
  let partnerBaseSum = 0;

  rentalToys.forEach((toy) => {
    if (!toy.owner_partner_id) return;
    const owner = partnerMap.get(toy.owner_partner_id) ?? null;
    const toyPct = resolveEffectivePartnerSharePercentage(toy, owner);
    const matchedRow = pricing?.perToy.find((p) => p.toyId === toy.id);
    const toyWeight =
      subtotalSum > 0 && matchedRow
        ? matchedRow.subtotal / subtotalSum
        : 1 / Math.max(1, rentalToys.length);
    const allocatedRevenue = totalAmount * toyWeight;
    partnerBaseSum += allocatedRevenue;
    payoutSum += (allocatedRevenue * toyPct) / 100;
  });

  const roundedPayout = Number(payoutSum.toFixed(2));
  const effectivePct =
    partnerBaseSum > 0
      ? Number(((roundedPayout / totalAmount) * 100).toFixed(2))
      : resolveEffectivePartnerSharePercentage(
          primaryPartnerToy,
          resolvedPartner,
        );

  return {
    partnerId: resolvedPartnerId,
    partnerName: resolvedPartner?.name ?? null,
    primaryPartnerToyId: primaryPartnerToy?.id ?? null,
    saleOrigin: 'matrix',
    payoutPercentage: effectivePct,
    payoutAmount: roundedPayout,
  };
}
