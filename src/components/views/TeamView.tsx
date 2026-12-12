import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Handshake,
  KeyRound,
  Percent,
  Phone,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { maskWhatsAppPhone } from '../../lib/formatters';
import type {
  TeamPartner,
  TeamPartnerFormValues,
  TeamPartnerRole,
} from '../../types/database';

interface TeamViewProps {
  partners: TeamPartner[];
  isLoading?: boolean;
  isSaving?: boolean;
  error?: string | null;
  onClearError?: () => void;
  onCreatePartner: (values: TeamPartnerFormValues) => Promise<TeamPartner>;
  onUpdatePartner: (
    id: string,
    values: Partial<TeamPartnerFormValues>,
  ) => Promise<TeamPartner>;
  onDeletePartner: (id: string) => Promise<void>;
  onOpenPartnerPortal?: () => void;
}

const ROLE_META: Record<
  TeamPartnerRole,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    commissionLabel: string;
  }
> = {
  partner: {
    label: 'Parceiro (Dono de Brinquedos)',
    shortLabel: 'Parceiro',
    badgeClass: 'border-blue-200 bg-blue-50 text-[#2563eb]',
    commissionLabel: 'Repasse quando alugado pela LocaBrink (%)',
  },
  seller: {
    label: 'Vendedor / Afiliado',
    shortLabel: 'Vendedor',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    commissionLabel: 'Comissão de venda (%)',
  },
  driver: {
    label: 'Entregador / Montador',
    shortLabel: 'Entregador',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    commissionLabel: 'Comissão por entrega (%)',
  },
};

export function TeamView({
  partners,
  isLoading = false,
  isSaving = false,
  error = null,
  onClearError,
  onCreatePartner,
  onUpdatePartner,
  onDeletePartner,
  onOpenPartnerPortal,
}: TeamViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | TeamPartnerRole>('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamPartner | null>(null);

  const [name, setName] = useState('');
  const [role, setRole] = useState<TeamPartnerRole>('partner');
  const [phone, setPhone] = useState('');
  const [accessPin, setAccessPin] = useState('');
  const [showPinInput, setShowPinInput] = useState(false);
  const [commissionPercentage, setCommissionPercentage] = useState('50');
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [revealedPinIds, setRevealedPinIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedPortalLink, setCopiedPortalLink] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const map = { all: partners.length, partner: 0, seller: 0, driver: 0 };
    for (const p of partners) {
      map[p.role] += 1;
    }
    return map;
  }, [partners]);

  const filteredPartners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return partners.filter((member) => {
      if (roleFilter !== 'all' && member.role !== roleFilter) return false;
      if (!q) return true;
      return (
        member.name.toLowerCase().includes(q) ||
        member.phone.toLowerCase().includes(q) ||
        (member.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [partners, roleFilter, searchQuery]);

  const portalUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/parceiro` : '/parceiro';

  const openCreateModal = () => {
    setEditingMember(null);
    setName('');
    setRole('partner');
    setPhone('');
    setAccessPin('');
    setShowPinInput(true);
    setCommissionPercentage('50');
    setActive(true);
    setNotes('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (member: TeamPartner) => {
    setEditingMember(member);
    setName(member.name);
    setRole(member.role);
    setPhone(maskWhatsAppPhone(member.phone));
    setAccessPin(member.access_pin || '');
    setShowPinInput(false);
    setCommissionPercentage(String(member.commission_percentage ?? 0));
    setActive(member.active);
    setNotes(member.notes ?? '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleRoleChange = (nextRole: TeamPartnerRole) => {
    setRole(nextRole);
    if (!editingMember) {
      if (nextRole === 'partner') setCommissionPercentage('50');
      else if (nextRole === 'seller') setCommissionPercentage('10');
      else setCommissionPercentage('0');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBannerError(null);
    setBannerMessage(null);

    const parsedPct = Number(commissionPercentage || 0);
    if (Number.isNaN(parsedPct) || parsedPct < 0 || parsedPct > 100) {
      setFormError('Informe uma porcentagem de comissão/repasse entre 0% e 100%.');
      return;
    }

    const payload: TeamPartnerFormValues = {
      name: name.trim(),
      role,
      phone: phone.trim(),
      access_pin: accessPin.trim(),
      commission_percentage: parsedPct,
      active,
      notes: notes.trim() || null,
    };

    try {
      if (editingMember) {
        const updated = await onUpdatePartner(editingMember.id, payload);
        setBannerMessage(
          `Cadastro de ${updated.name} atualizado com sucesso.`,
        );
      } else {
        const created = await onCreatePartner(payload);
        setBannerMessage(
          `${created.name} cadastrado(a)! Já pode entrar em /parceiro com WhatsApp + PIN.`,
        );
      }
      setIsModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar os dados na tabela team_partners.',
      );
    }
  };

  const handleToggleActive = async (member: TeamPartner) => {
    setBannerError(null);
    setBannerMessage(null);
    try {
      const updated = await onUpdatePartner(member.id, { active: !member.active });
      setBannerMessage(
        `${updated.name} agora está ${updated.active ? 'Ativo' : 'Inativo'}.`,
      );
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Erro ao alterar status.',
      );
    }
  };

  const handleDeleteClick = async (member: TeamPartner) => {
    if (confirmDeleteId !== member.id) {
      setConfirmDeleteId(member.id);
      return;
    }
    setBannerError(null);
    setBannerMessage(null);
    try {
      await onDeletePartner(member.id);
      setConfirmDeleteId(null);
      setBannerMessage(`${member.name} foi excluído da equipe/parceiros.`);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Erro ao excluir registro.',
      );
    }
  };

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopiedPortalLink(true);
      setTimeout(() => setCopiedPortalLink(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const activeError = bannerError || error;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Equipe &amp; Parceiros
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Cadastre parceiros donos de brinquedos, vendedores e entregadores com acesso rápido via WhatsApp + PIN.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {onOpenPartnerPortal && (
            <button
              type="button"
              onClick={onOpenPartnerPortal}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#2563eb]" />
              <span>Abrir Portal Parceiro / Equipe</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2563eb] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1d4ed8] whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            <span>Novo Parceiro / Membro</span>
          </button>
        </div>
      </div>

      {/* Barra de acesso rápido ao Portal */}
      <div className="flex flex-col gap-3 rounded-xl border border-blue-200/80 bg-blue-50/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-xs text-slate-700">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[#2563eb]" />
          <div>
            <p className="font-semibold text-slate-900">
              Acesso simplificado para Parceiros, Vendedores e Entregadores
            </p>
            <p className="mt-0.5 text-slate-600">
              Envie o link{' '}
              <span className="font-mono font-semibold text-[#2563eb]">
                /parceiro
              </span>{' '}
              para entrarem usando apenas o WhatsApp cadastrado e o PIN numérico.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyPortalLink()}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-lg border border-blue-200 bg-white px-3 text-xs font-semibold text-[#2563eb] hover:bg-blue-50 sm:self-auto"
        >
          {copiedPortalLink ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span className="text-emerald-700">Link Copiado</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copiar Link /parceiro</span>
            </>
          )}
        </button>
      </div>

      {bannerMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{bannerMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-emerald-700 hover:text-emerald-900"
            aria-label="Fechar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {activeError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{activeError}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setBannerError(null);
              onClearError?.();
            }}
            className="underline hover:no-underline"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Lista de Parceiros / Equipe */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nome ou WhatsApp..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: `Todos (${counts.all})` },
                { id: 'partner', label: `Parceiros (${counts.partner})` },
                { id: 'seller', label: `Vendedores (${counts.seller})` },
                { id: 'driver', label: `Entregadores (${counts.driver})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoleFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                  roleFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-12 animate-pulse rounded-lg bg-slate-100"
              />
            ))}
          </div>
        ) : filteredPartners.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <Users className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {partners.length === 0
                ? 'Nenhum parceiro ou colaborador cadastrado'
                : 'Nenhum registro encontrado com este filtro'}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {partners.length === 0
                ? 'Cadastre parceiros donos de brinquedos, vendedores ou entregadores — sem necessidade de senha master.'
                : 'Ajuste a busca ou altere o filtro de perfil acima.'}
            </p>
            {partners.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Cadastrar Primeiro Parceiro / Membro</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Nome Completo</th>
                  <th className="px-4 py-3">Perfil</th>
                  <th className="px-4 py-3">WhatsApp (Login)</th>
                  <th className="px-4 py-3">PIN de Acesso</th>
                  <th className="px-4 py-3 text-right">Comissão / Repasse</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPartners.map((member) => {
                  const meta = ROLE_META[member.role];
                  const isPinVisible = Boolean(revealedPinIds[member.id]);
                  const isConfirmingDelete = confirmDeleteId === member.id;

                  return (
                    <tr
                      key={member.id}
                      className="transition-colors hover:bg-slate-50"
                    >
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">
                          {member.name}
                        </div>
                        {member.notes && (
                          <div className="max-w-xs truncate text-xs text-slate-500">
                            {member.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                        >
                          {member.role === 'partner' && (
                            <Handshake className="h-3.5 w-3.5" />
                          )}
                          {member.role === 'seller' && (
                            <ShoppingBag className="h-3.5 w-3.5" />
                          )}
                          {member.role === 'driver' && (
                            <Truck className="h-3.5 w-3.5" />
                          )}
                          <span>{meta.shortLabel}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {maskWhatsAppPhone(member.phone)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-700">
                          <span>
                            {isPinVisible
                              ? member.access_pin || '—'
                              : '••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedPinIds((prev) => ({
                                ...prev,
                                [member.id]: !prev[member.id],
                              }))
                            }
                            aria-label={
                              isPinVisible ? 'Ocultar PIN' : 'Visualizar PIN'
                            }
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            {isPinVisible ? (
                              <EyeOff className="h-3.5 w-3.5" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                        {Number(member.commission_percentage ?? 0)}%
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {member.active ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Ativo</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#ef4444]">
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Inativo</span>
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(member)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleToggleActive(member)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            {member.active ? 'Desativar' : 'Ativar'}
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleDeleteClick(member)}
                            onBlur={() => {
                              if (isConfirmingDelete) setConfirmDeleteId(null);
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              isConfirmingDelete
                                ? 'border-[#ef4444] bg-[#ef4444] text-white'
                                : 'border-red-200 bg-white text-[#ef4444] hover:bg-red-50'
                            }`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>
                              {isConfirmingDelete ? 'Confirmar?' : 'Excluir'}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal de Cadastro / Edição (team_partners) */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-partner-modal-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2
                  id="team-partner-modal-title"
                  className="font-display text-lg font-bold text-slate-900"
                >
                  {editingMember
                    ? `Editar ${editingMember.name}`
                    : 'Novo Parceiro / Colaborador'}
                </h2>
                <p className="text-xs text-slate-500">
                  Acesso direto pelo WhatsApp + PIN sem precisar de conta Auth ou senha de administrador.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Fechar modal"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 p-3 text-xs font-medium text-[#ef4444]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="tp-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nome Completo *
                </label>
                <input
                  id="tp-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Carlos Eduardo Brinquedos"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="tp-role"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Tipo de Perfil *
                </label>
                <select
                  id="tp-role"
                  value={role}
                  onChange={(e) => handleRoleChange(e.target.value as TeamPartnerRole)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                >
                  <option value="partner">
                    Parceiro (Dono de Brinquedos)
                  </option>
                  <option value="seller">Vendedor / Afiliado</option>
                  <option value="driver">Entregador / Montador</option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tp-phone"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    WhatsApp / Login *
                  </label>
                  <div className="relative mt-1">
                    <Phone className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      id="tp-phone"
                      type="text"
                      required
                      value={phone}
                      onChange={(e) => setPhone(maskWhatsAppPhone(e.target.value))}
                      placeholder="(41) 99999-9999"
                      className="h-10 w-full rounded-lg border border-slate-200 pr-3 pl-8 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="tp-pin"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Senha / PIN de Acesso Simples *
                  </label>
                  <div className="relative mt-1">
                    <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      id="tp-pin"
                      type={showPinInput ? 'text' : 'password'}
                      required
                      minLength={4}
                      maxLength={20}
                      value={accessPin}
                      onChange={(e) => setAccessPin(e.target.value)}
                      placeholder="Ex: 1234"
                      className="h-10 w-full rounded-lg border border-slate-200 pr-9 pl-8 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPinInput((v) => !v)}
                      aria-label={showPinInput ? 'Ocultar PIN' : 'Mostrar PIN'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPinInput ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    4 a 6 dígitos fáceis de digitar no celular.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tp-commission"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {ROLE_META[role].commissionLabel}
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="tp-commission"
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={commissionPercentage}
                      onChange={(e) => setCommissionPercentage(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-200 pr-8 pl-3 font-mono text-sm text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                    <Percent className="pointer-events-none absolute top-1/2 right-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  </div>
                  {role === 'partner' && (
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                      Aplica-se apenas às locações fechadas pelo site/equipe LocaBrink. Locações diretas do parceiro têm taxa 0%.
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="tp-status"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Status de Acesso
                  </label>
                  <select
                    id="tp-status"
                    value={active ? 'active' : 'inactive'}
                    onChange={(e) => setActive(e.target.value === 'active')}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  >
                    <option value="active">Ativo (Liberado)</option>
                    <option value="inactive">Inativo (Bloqueado)</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="tp-notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Observações Internas (opcional)
                </label>
                <input
                  id="tp-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex: Chave Pix para repasse, região de atuação..."
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {isSaving
                    ? 'Salvando...'
                    : editingMember
                      ? 'Salvar Alterações'
                      : 'Cadastrar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
