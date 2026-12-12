import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  MessageCircle,
  Search,
  Sparkles,
  Tag,
  UserCheck,
  X,
} from 'lucide-react';
import { lookupCustomerByCpfSupabase } from '../../hooks/useCustomers';
import {
  buildWhatsAppHref,
  formatBRL,
  formatShortDate,
  formatStructuredCustomerAddress,
  isValidCpfCnpjLength,
  isValidWhatsAppPhone,
  maskCep,
  maskCpfCnpj,
  maskWhatsAppPhone,
} from '../../lib/formatters';
import {
  areDatesSequential,
  calculateMultiDateRentalPricing,
  checkToyAvailabilityLocal,
  checkToyAvailabilitySupabase,
  combineDateAndTimeToIso,
  sortUniqueDates,
} from '../../lib/rentalScheduling';
import { getBrandThemeStyle } from './BrandIdentity';
import type {
  Customer,
  CustomerFormValues,
  Rental,
  Settings,
  Toy,
  ToyUnavailableDate,
} from '../../types/database';

interface PublicBookingModalProps {
  isOpen: boolean;
  selectedToys: Toy[];
  toyQuantities?: Record<string, number>;
  eventDates: string[];
  initialEventLocation: string;
  allToys: Toy[];
  rentals: Rental[];
  unavailableDates?: ToyUnavailableDate[];
  customers: Customer[];
  settings: Settings;
  onClose: () => void;
  onSubmitPublicPreBooking: (params: {
    customerValues: CustomerFormValues;
    toyIds: string[];
    itemsQuantities?: Record<string, number>;
    eventDates: string[];
    startIso: string;
    endIso: string;
    discountAmount: number;
    totalPrice: number;
  }) => Promise<Rental>;
  onSuccessResetSelection: () => void;
  onOpenClientPortal?: (cpf: string, phone: string) => void;
}

export function PublicBookingModal({
  isOpen,
  selectedToys,
  toyQuantities,
  eventDates,
  initialEventLocation,
  allToys,
  rentals,
  unavailableDates = [],
  customers,
  settings,
  onClose,
  onSubmitPublicPreBooking,
  onSuccessResetSelection,
  onOpenClientPortal,
}: PublicBookingModalProps) {
  const [fullName, setFullName] = useState('');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const [cep, setCep] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('');

  const [eventAddress, setEventAddress] = useState(initialEventLocation);
  const [sameAddress, setSameAddress] = useState(false);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isLookingUpCpf, setIsLookingUpCpf] = useState(false);
  const [matchedCustomer, setMatchedCustomer] = useState<Customer | null>(null);
  const [isFetchingCep, setIsFetchingCep] = useState(false);
  const lastLookedUpCpfRef = useRef<string>('');
  const lastLookedUpCepRef = useRef<string>('');

  const [createdRental, setCreatedRental] = useState<Rental | null>(null);
  const [whatsappRedirectUrl, setWhatsappRedirectUrl] = useState<string | null>(
    null,
  );
  const autoRedirectLinkRef = useRef<HTMLAnchorElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setEventAddress(initialEventLocation);
    setCreatedRental(null);
    setWhatsappRedirectUrl(null);
    setErrors({});
    setSubmitError(null);
  }, [isOpen, initialEventLocation]);

  const applyCustomerToForm = useCallback((customer: Customer) => {
    setMatchedCustomer(customer);
    setFullName(customer.full_name || '');
    setPhone(maskWhatsAppPhone(customer.phone || ''));
    setEmail(customer.email || '');
    setCep(customer.cep ? maskCep(customer.cep) : '');
    setStreet(customer.street || '');
    setNumber(customer.number || '');
    setComplement(customer.complement || '');
    setNeighborhood(customer.neighborhood || '');
    setCity(customer.city || '');
    setStateUf(customer.state || '');
    if (!customer.street && customer.address) {
      setStreet(customer.address);
    }
  }, []);

  const handleLookupCpf = useCallback(
    async (rawCpf: string) => {
      const digits = rawCpf.replace(/\D/g, '');
      if (digits.length !== 11 && digits.length !== 14) return;
      if (lastLookedUpCpfRef.current === digits) return;
      lastLookedUpCpfRef.current = digits;

      const localMatch = customers.find((c) => {
        const doc = (c.cpf || c.cpf_cnpj || '').replace(/\D/g, '');
        return doc === digits;
      });
      if (localMatch) {
        applyCustomerToForm(localMatch);
        return;
      }

      setIsLookingUpCpf(true);
      try {
        const remoteMatch = await lookupCustomerByCpfSupabase(digits);
        if (remoteMatch) {
          applyCustomerToForm(remoteMatch);
        } else {
          setMatchedCustomer(null);
        }
      } finally {
        setIsLookingUpCpf(false);
      }
    },
    [applyCustomerToForm, customers],
  );

  const handleLookupCep = useCallback(async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8 || lastLookedUpCepRef.current === digits) return;
    lastLookedUpCepRef.current = digits;
    setIsFetchingCep(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (data.erro) return;
      if (data.logradouro) setStreet((prev) => prev || data.logradouro || '');
      if (data.bairro) setNeighborhood((prev) => prev || data.bairro || '');
      if (data.localidade) setCity((prev) => prev || data.localidade || '');
      if (data.uf) setStateUf((prev) => prev || data.uf || '');
    } catch {
      // Busca de CEP é opcional; falha de rede não bloqueia o preenchimento manual.
    } finally {
      setIsFetchingCep(false);
    }
  }, []);

  const sortedDates = useMemo(() => sortUniqueDates(eventDates), [eventDates]);

  const normalizedQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    selectedToys.forEach((toy) => {
      const q = Math.round(Number(toyQuantities?.[toy.id] ?? 1));
      map[toy.id] = Number.isFinite(q) && q >= 1 ? q : 1;
    });
    return map;
  }, [selectedToys, toyQuantities]);

  const pricing = useMemo(
    () =>
      calculateMultiDateRentalPricing(
        selectedToys,
        sortedDates,
        normalizedQuantities,
      ),
    [selectedToys, sortedDates, normalizedQuantities],
  );

  const formattedBillingAddress = useMemo(
    () =>
      formatStructuredCustomerAddress({
        street,
        number,
        complement,
        neighborhood,
        city,
        state: stateUf,
        cep,
      }),
    [street, number, complement, neighborhood, city, stateUf, cep],
  );

  const firstDate = sortedDates[0] ?? '';
  const lastDate = sortedDates[sortedDates.length - 1] ?? firstDate;
  const startIso = combineDateAndTimeToIso(firstDate, '09:00');
  const endIso = combineDateAndTimeToIso(lastDate, '19:00');

  const localAvailabilityConflicts = useMemo(() => {
    if (!isOpen || selectedToys.length === 0 || sortedDates.length === 0) {
      return [];
    }
    return checkToyAvailabilityLocal({
      toyIds: selectedToys.map((t) => t.id),
      requestedQuantities: normalizedQuantities,
      startIso,
      endIso,
      eventDates: sortedDates,
      toys: allToys,
      rentals,
      unavailableDates,
      customers,
    });
  }, [
    isOpen,
    selectedToys,
    normalizedQuantities,
    startIso,
    endIso,
    sortedDates,
    allToys,
    rentals,
    unavailableDates,
    customers,
  ]);

  if (!isOpen) return null;

  const resolvedEventAddress = sameAddress
    ? formattedBillingAddress
    : eventAddress.trim();

  const datesFormattedSummary = sortedDates
    .map(
      (d, i) =>
        `${formatShortDate(d)} (${pricing.perDate[i]?.badgeLabel ?? 'Valor normal'})`,
    )
    .join(' | ');

  const buildAdminWhatsAppUrl = (rentalId: string): string | null => {
    const adminBase = buildWhatsAppHref(settings.whatsapp_number ?? '');
    if (!adminBase) return null;

    const toysList = pricing.perToy
      .map(
        (item, index) =>
          `${index + 1}. ${item.quantity > 1 ? `${item.quantity}x ` : ''}${item.toyName} — ${formatBRL(item.subtotal)}`,
      )
      .join('\n');

    const msg = [
      `Olá equipe *${settings.company_name}*! Acabei de enviar uma solicitação de reserva pelo catálogo online.`,
      '',
      `🔖 *Solicitação:* #${rentalId.slice(0, 8)} (Status: pendente_analise)`,
      `👤 *Cliente:* ${fullName.trim()}`,
      `🪪 *CPF/CNPJ:* ${cpfCnpj.trim()}`,
      `📱 *WhatsApp:* ${phone.trim()}`,
      email.trim() ? `📧 *E-mail:* ${email.trim()}` : '',
      `🏠 *Endereço:* ${formattedBillingAddress}`,
      `📍 *Local do Evento:* ${resolvedEventAddress}`,
      `📅 *Datas do Evento (${pricing.totalDays} ${pricing.totalDays === 1 ? 'data' : 'datas'}):* ${sortedDates.map((d) => formatShortDate(d)).join(', ')}`,
      `🎪 *Brinquedos (${selectedToys.length} ${selectedToys.length === 1 ? 'item' : 'itens no combo'}):*`,
      toysList,
      pricing.discountAmount > 0
        ? `💵 *Subtotal sem desconto:* ${formatBRL(pricing.subtotalWithoutDiscount)}`
        : '',
      pricing.discountAmount > 0
        ? `🏷️ *Desconto Multidias:* - ${formatBRL(pricing.discountAmount)}`
        : '',
      `💰 *Total Final a Pagar:* ${formatBRL(pricing.totalPrice)}`,
      notes.trim() ? `📝 *Obs:* ${notes.trim()}` : '',
      '',
      `Aguardo a análise e liberação do contrato no Portal do Cliente.`,
    ]
      .filter(Boolean)
      .join('\n');

    return `${adminBase}?text=${encodeURIComponent(msg)}`;
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!isValidCpfCnpjLength(cpfCnpj)) {
      next.cpfCnpj = 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.';
    }
    if (fullName.trim().length < 3) {
      next.fullName = 'Informe seu nome completo.';
    }
    if (!isValidWhatsAppPhone(phone)) {
      next.phone = 'Informe seu telefone/WhatsApp com DDD.';
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = 'Informe um e-mail válido.';
    }
    if (!street.trim()) {
      next.street = 'Informe a rua/logradouro do seu endereço.';
    }
    if (!city.trim()) {
      next.city = 'Informe a cidade.';
    }
    if (resolvedEventAddress.length < 5) {
      next.eventAddress = 'Informe o endereço do evento.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;
    if (selectedToys.length === 0) {
      setSubmitError('Selecione ao menos um brinquedo disponível.');
      return;
    }
    if (sortedDates.length === 0) {
      setSubmitError('Selecione ao menos uma data para o evento.');
      return;
    }
    if (!areDatesSequential(sortedDates)) {
      setSubmitError(
        'As datas selecionadas precisam ser sequenciais (dias consecutivos sem intervalos).',
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const conflicts = await checkToyAvailabilitySupabase({
        toyIds: selectedToys.map((t) => t.id),
        requestedQuantities: normalizedQuantities,
        startIso,
        endIso,
        eventDates: sortedDates,
        toys: allToys,
        rentals,
        unavailableDates,
        customers,
      });

      if (conflicts.length > 0) {
        setSubmitError(
          `Ops! Um dos brinquedos acabou de ficar indisponível: ${conflicts[0].message}`,
        );
        return;
      }

      const savedRental = await onSubmitPublicPreBooking({
        customerValues: {
          full_name: fullName.trim(),
          cpf: cpfCnpj.trim(),
          cpf_cnpj: cpfCnpj.trim(),
          phone: phone.trim(),
          email: email.trim(),
          cep: cep.trim(),
          street: street.trim(),
          number: number.trim(),
          complement: complement.trim(),
          neighborhood: neighborhood.trim(),
          city: city.trim(),
          state: stateUf.trim().toUpperCase(),
          address: formattedBillingAddress,
          event_address: resolvedEventAddress,
          notes: notes.trim(),
        },
        toyIds: selectedToys.map((t) => t.id),
        itemsQuantities: normalizedQuantities,
        eventDates: sortedDates,
        startIso,
        endIso,
        discountAmount: pricing.discountAmount,
        totalPrice: pricing.totalPrice,
      });

      const waUrl = buildAdminWhatsAppUrl(savedRental.id);
      setCreatedRental(savedRental);
      setWhatsappRedirectUrl(waUrl);
      onSuccessResetSelection();

      setTimeout(() => {
        autoRedirectLinkRef.current?.click();
      }, 200);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar sua solicitação de reserva.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="public-booking-title"
      style={getBrandThemeStyle(settings.primary_color)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="public-booking-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              {createdRental
                ? 'Solicitação Enviada para Análise!'
                : 'Cadastro e Solicitação de Reserva'}
            </h2>
            <p className="text-xs text-slate-500">
              {sortedDates.length} {sortedDates.length === 1 ? 'data' : 'datas'} ·{' '}
              {selectedToys.length} brinquedo(s)
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {createdRental ? (
          <div className="space-y-5 overflow-y-auto p-6">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div className="text-sm">
                <p className="font-semibold text-slate-900">
                  Pré-reserva #{createdRental.id.slice(0, 8)} registrada para análise
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Datas contratadas:{' '}
                  <strong className="font-mono text-slate-800">
                    {datesFormattedSummary}
                  </strong>
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Status inicial:{' '}
                  <strong>
                    Em Análise pela Equipe {settings.company_name || 'LocaBrink'}
                  </strong>
                  . Assim que o contrato for liberado, você poderá assinar digitalmente e acompanhar o pagamento em{' '}
                  <strong>Meus Contratos</strong>.
                </p>
              </div>
            </div>

            <ol className="space-y-2 rounded-xl border border-slate-200 bg-[#f8fafc] p-4 text-xs text-slate-600">
              <li className="font-semibold text-emerald-700">
                1. Solicitação registrada (Em análise pela equipe)
              </li>
              <li>2. Liberação do contrato pela equipe LocaBrink</li>
              <li>3. Assinatura digital + Pagamento do sinal</li>
              <li>4. Reserva confirmada na agenda</li>
            </ol>

            <div className="space-y-2.5">
              {whatsappRedirectUrl && (
                <a
                  ref={autoRedirectLinkRef}
                  href={whatsappRedirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Enviar Solicitação no WhatsApp da Equipe</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                </a>
              )}

              {onOpenClientPortal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenClientPortal(cpfCnpj, phone);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#2563eb]/30 bg-[#2563eb]/5 px-4 py-2.5 text-xs font-semibold text-[#2563eb] hover:bg-[#2563eb]/10"
                >
                  <FileText className="h-4 w-4" />
                  <span>Acompanhar em Meus Contratos</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Voltar ao Catálogo
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex-1 space-y-4 overflow-y-auto p-6"
          >
            {/* Datas Contratadas & Badges */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Calendar className="h-3.5 w-3.5 text-[#2563eb]" />
                <span>Datas do Evento ({sortedDates.length})</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {pricing.perDate.map((d) => (
                  <div
                    key={d.dateStr}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                  >
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatShortDate(d.dateStr)}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        d.discountPercent > 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {d.badgeLabel}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Banner Dinâmico de Incentivo / Economia */}
            {pricing.totalDays <= 1 ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <p className="leading-snug">
                  <strong>Dica:</strong> Adicione uma 2ª data e ganhe{' '}
                  <strong>25% de desconto</strong> na diária extra (e{' '}
                  <strong>50%</strong> a partir da 3ª data)!
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                <Tag className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <p className="leading-snug font-medium">
                  Parabéns! Você está economizando{' '}
                  <strong className="font-mono text-emerald-700 tabular-nums">
                    {formatBRL(pricing.discountAmount)}
                  </strong>{' '}
                  neste pacote!
                </p>
              </div>
            )}

            {/* Resumo Financeiro dos Brinquedos */}
            <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
              <div className="text-xs font-semibold text-slate-700">
                Itens selecionados ({selectedToys.length})
              </div>
              <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                {pricing.perToy.map((item) => (
                  <li
                    key={item.toyId}
                    className="flex items-center justify-between gap-2"
                  >
                    <span>
                      • {item.quantity > 1 ? `${item.quantity}x ` : ''}
                      {item.toyName}
                    </span>
                    <span className="font-mono font-medium text-slate-800 tabular-nums">
                      {formatBRL(item.subtotal)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-3 space-y-1.5 border-t border-slate-200 pt-3 text-xs">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Subtotal sem desconto</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatBRL(pricing.subtotalWithoutDiscount)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-emerald-700">
                  <span className="font-medium">Desconto Multidias</span>
                  <span className="font-mono font-semibold tabular-nums">
                    - {formatBRL(pricing.discountAmount)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                  <span className="font-bold text-slate-900">
                    Total Final a Pagar
                  </span>
                  <span
                    style={{ color: 'var(--brand-primary)' }}
                    className="font-mono text-lg font-bold tabular-nums"
                  >
                    {formatBRL(pricing.totalPrice)}
                  </span>
                </div>
              </div>
            </div>

            {localAvailabilityConflicts.length > 0 && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/5 px-4 py-3 text-xs text-[#ef4444]"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    Indisponível na data selecionada
                  </p>
                  <p className="mt-0.5 text-slate-700">
                    {localAvailabilityConflicts.map((c) => c.message).join(' ')}
                  </p>
                </div>
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
              >
                {submitError}
              </div>
            )}

            {/* Conta do Cliente / Recompra Rápida por CPF */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pub-cpf"
                  className="block text-xs font-semibold text-slate-800"
                >
                  CPF / CNPJ * <span className="font-normal text-slate-500">(já é cliente? digite para preenchimento rápido)</span>
                </label>
                {isLookingUpCpf && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563eb]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Buscando...
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="pub-cpf"
                  type="text"
                  inputMode="numeric"
                  value={cpfCnpj}
                  onChange={(e) => {
                    const masked = maskCpfCnpj(e.target.value);
                    setCpfCnpj(masked);
                    const digits = masked.replace(/\D/g, '');
                    if (digits.length < 11) {
                      lastLookedUpCpfRef.current = '';
                      setMatchedCustomer(null);
                    } else if (digits.length === 11 || digits.length === 14) {
                      void handleLookupCpf(masked);
                    }
                  }}
                  placeholder="000.000.000-00"
                  className={`h-10 flex-1 rounded-lg border bg-white px-3 font-mono text-sm tabular-nums focus:outline-none ${
                    errors.cpfCnpj
                      ? 'border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => {
                    lastLookedUpCpfRef.current = '';
                    void handleLookupCpf(cpfCnpj);
                  }}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>Buscar</span>
                </button>
              </div>
              {errors.cpfCnpj && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.cpfCnpj}</p>
              )}

              {matchedCustomer && (
                <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Bem-vindo(a) de volta, <strong>{matchedCustomer.full_name}</strong>! Seus dados foram preenchidos automaticamente para recompra rápida.
                  </span>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="pub-name"
                className="block text-xs font-semibold text-slate-700"
              >
                Nome Completo *
              </label>
              <input
                id="pub-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Seu nome completo"
                className={`mt-1 h-10 w-full rounded-lg border px-3 text-sm focus:outline-none ${
                  errors.fullName
                    ? 'border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.fullName && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.fullName}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="pub-phone"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Telefone / WhatsApp *
                </label>
                <input
                  id="pub-phone"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(maskWhatsAppPhone(e.target.value))}
                  placeholder="(41) 99999-9999"
                  className={`mt-1 h-10 w-full rounded-lg border px-3 font-mono text-sm tabular-nums focus:outline-none ${
                    errors.phone
                      ? 'border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                {errors.phone && (
                  <p className="mt-1 text-xs text-[#ef4444]">{errors.phone}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="pub-email"
                  className="block text-xs font-semibold text-slate-700"
                >
                  E-mail
                </label>
                <input
                  id="pub-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seuemail@exemplo.com"
                  className={`mt-1 h-10 w-full rounded-lg border px-3 text-sm focus:outline-none ${
                    errors.email
                      ? 'border-[#ef4444]'
                      : 'border-slate-200 focus:border-[#2563eb]'
                  }`}
                />
                {errors.email && (
                  <p className="mt-1 text-xs text-[#ef4444]">{errors.email}</p>
                )}
              </div>
            </div>

            {/* Endereço Estruturado (colunas da tabela customers) */}
            <div className="space-y-3 rounded-xl border border-slate-200 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  Seu Endereço
                </span>
                {isFetchingCep && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#2563eb]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Consultando CEP...
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="pub-cep"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    CEP
                  </label>
                  <input
                    id="pub-cep"
                    type="text"
                    inputMode="numeric"
                    value={cep}
                    onChange={(e) => {
                      const masked = maskCep(e.target.value);
                      setCep(masked);
                      const digits = masked.replace(/\D/g, '');
                      if (digits.length === 8) {
                        void handleLookupCep(masked);
                      } else {
                        lastLookedUpCepRef.current = '';
                      }
                    }}
                    placeholder="00000-000"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm tabular-nums focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="pub-street"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Rua / Logradouro *
                  </label>
                  <input
                    id="pub-street"
                    type="text"
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    placeholder="Av. ou Rua..."
                    className={`mt-1 h-9 w-full rounded-lg border px-3 text-sm focus:outline-none ${
                      errors.street
                        ? 'border-[#ef4444]'
                        : 'border-slate-200 focus:border-[#2563eb]'
                    }`}
                  />
                  {errors.street && (
                    <p className="mt-1 text-xs text-[#ef4444]">{errors.street}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="pub-number"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Número
                  </label>
                  <input
                    id="pub-number"
                    type="text"
                    value={number}
                    onChange={(e) => setNumber(e.target.value)}
                    placeholder="123"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pub-complement"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Complemento
                  </label>
                  <input
                    id="pub-complement"
                    type="text"
                    value={complement}
                    onChange={(e) => setComplement(e.target.value)}
                    placeholder="Casa, Apto..."
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1">
                  <label
                    htmlFor="pub-neighborhood"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Bairro
                  </label>
                  <input
                    id="pub-neighborhood"
                    type="text"
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    placeholder="Centro"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-3 text-sm focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label
                    htmlFor="pub-city"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Cidade *
                  </label>
                  <input
                    id="pub-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Curitiba"
                    className={`mt-1 h-9 w-full rounded-lg border px-3 text-sm focus:outline-none ${
                      errors.city
                        ? 'border-[#ef4444]'
                        : 'border-slate-200 focus:border-[#2563eb]'
                    }`}
                  />
                  {errors.city && (
                    <p className="mt-1 text-xs text-[#ef4444]">{errors.city}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="pub-state"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    UF
                  </label>
                  <input
                    id="pub-state"
                    type="text"
                    maxLength={2}
                    value={stateUf}
                    onChange={(e) =>
                      setStateUf(e.target.value.toUpperCase().slice(0, 2))
                    }
                    placeholder="PR"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-3 text-sm uppercase focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pub-address"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Endereço do Evento / Entrega *
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600">
                  <input
                    type="checkbox"
                    checked={sameAddress}
                    onChange={(e) => setSameAddress(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563eb]"
                  />
                  <span>Mesmo endereço acima</span>
                </label>
              </div>
              <input
                id="pub-address"
                type="text"
                disabled={sameAddress}
                value={sameAddress ? formattedBillingAddress : eventAddress}
                onChange={(e) => setEventAddress(e.target.value)}
                placeholder="Salão, chácara, rua, número e bairro do evento"
                className={`mt-1 h-10 w-full rounded-lg border px-3 text-sm focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 ${
                  errors.eventAddress
                    ? 'border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.eventAddress && (
                <p className="mt-1 text-xs text-[#ef4444]">
                  {errors.eventAddress}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="pub-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                Horário desejado ou observações
              </label>
              <textarea
                id="pub-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Festa das 13h às 18h, área coberta..."
                className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm focus:border-[#2563eb] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting || localAvailabilityConflicts.length > 0}
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-primary-contrast)',
                }}
                className="inline-flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-semibold hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <MessageCircle className="h-4 w-4" />
                <span>
                  {isSubmitting
                    ? 'Enviando...'
                    : localAvailabilityConflicts.length > 0
                      ? 'Indisponível na data selecionada'
                      : 'Enviar Solicitação de Reserva'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
