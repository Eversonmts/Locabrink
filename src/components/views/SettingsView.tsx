import { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  CreditCard,
  Database,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Instagram,
  ListChecks,
  MapPin,
  MessageCircle,
  Palette,
  PlugZap,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import schemaSql from '../../../supabase/schema.sql?raw';
import {
  DEFAULT_DELIVERY_CHECKLIST_TEMPLATE,
  DEFAULT_PICKUP_CHECKLIST_TEMPLATE,
  DEFAULT_PREP_CHECKLIST_TEMPLATE,
  DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE,
} from '../../data/stage1Data';
import {
  getContrastTextColor,
  normalizePrimaryColor,
  parseInstagramLink,
} from '../../lib/formatters';
import { getSupabaseConfig } from '../../lib/supabase';
import type { Settings } from '../../types/database';
import { BrandAssetUploader } from '../settings/BrandAssetUploader';
import { SupabaseConnectionPanel } from '../settings/SupabaseConnectionPanel';

interface SettingsViewProps {
  settings: Settings;
  onSaveSettings: (updated: Settings) => void | Promise<void>;
  onSyncAllData?: () => Promise<void>;
}

const PRESET_COLORS = [
  { label: 'Azul LocaBrink', hex: '#2563eb' },
  { label: 'Índigo Festa', hex: '#4f46e5' },
  { label: 'Esmeralda', hex: '#059669' },
  { label: 'Coral Festivo', hex: '#ef4444' },
  { label: 'Âmbar Solar', hex: '#d97706' },
  { label: 'Grafite Premium', hex: '#0f172a' },
];

const CONTRACT_TEMPLATE_VARIABLES = [
  { token: '{{cliente_nome}}', label: 'Nome do Cliente' },
  { token: '{{cliente_cpf}}', label: 'CPF/CNPJ' },
  { token: '{{brinquedos}}', label: 'Brinquedos' },
  { token: '{{datas_evento}}', label: 'Datas do Evento' },
  { token: '{{valor_total}}', label: 'Valor Total' },
  { token: '{{unidade_nome}}', label: 'Nome da Unidade' },
];

interface ChecklistTemplateEditorProps {
  title: string;
  description: string;
  items: string[];
  placeholder: string;
  onChange: (nextItems: string[]) => void;
  onRestoreDefault: () => void;
}

function ChecklistTemplateEditor({
  title,
  description,
  items,
  placeholder,
  onChange,
  onRestoreDefault,
}: ChecklistTemplateEditorProps) {
  const [newItem, setNewItem] = useState('');

  const handleAdd = () => {
    const trimmed = newItem.trim();
    if (!trimmed) return;
    onChange([...items, trimmed]);
    setNewItem('');
  };

  const handleUpdate = (index: number, value: string) => {
    const next = [...items];
    next[index] = value;
    onChange(next);
  };

  const handleRemove = (index: number) => {
    onChange(items.filter((_, idx) => idx !== index));
  };

  return (
    <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-slate-900">{title}</h3>
            <p className="mt-0.5 text-[11px] text-slate-500">{description}</p>
          </div>
          <button
            type="button"
            onClick={onRestoreDefault}
            title="Restaurar itens padrão"
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Padrão</span>
          </button>
        </div>

        <div className="mt-3 space-y-2">
          {items.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-3 text-center text-[11px] text-slate-500">
              Nenhum item configurado neste checklist.
            </p>
          ) : (
            items.map((item, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={item}
                  onChange={(e) => handleUpdate(idx, e.target.value)}
                  className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-[#2563eb] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleRemove(idx)}
                  aria-label="Remover item do checklist"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-[#ef4444]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center gap-1.5 border-t border-slate-200 pt-3">
        <input
          type="text"
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={placeholder}
          className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#2563eb] focus:outline-none"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-[#2563eb] px-3 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Adicionar</span>
        </button>
      </div>
    </div>
  );
}

export function SettingsView({
  settings,
  onSaveSettings,
  onSyncAllData,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<'company' | 'supabase' | 'sql'>(
    'company',
  );
  const [formState, setFormState] = useState<Settings>(settings);
  const [showInfiniteApiKey, setShowInfiniteApiKey] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  useEffect(() => {
    setFormState(settings);
  }, [settings]);

  const supabaseConfig = getSupabaseConfig();
  const normalizedPrimary = normalizePrimaryColor(formState.primary_color);
  const previewContrast = getContrastTextColor(normalizedPrimary);
  const parsedInstagram = parseInstagramLink(formState.instagram_url);

  const activeMethods = formState.active_payment_methods ?? {
    pix_manual: Boolean(formState.payment_gateways_config.pix.enabled),
    infinitepay_checkout: Boolean(
      formState.payment_gateways_config.infinitepay?.enabled ??
        formState.enable_infinitepay,
    ),
  };

  const handleInsertContractVariable = (token: string) => {
    const current = formState.pre_rental_contract_template ?? '';
    const separator =
      current.length > 0 && !current.endsWith(' ') && !current.endsWith('\n')
        ? ' '
        : '';
    setFormState((prev) => ({
      ...prev,
      pre_rental_contract_template: `${current}${separator}${token}`,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    try {
      const cleanedPixKey =
        formState.pix_key?.trim() ||
        formState.payment_gateways_config.pix.key_label?.trim() ||
        '';
      const cleanedHandle =
        formState.infinitepay_handle?.trim() ||
        formState.payment_gateways_config.infinitepay?.infinite_tap_handle?.trim() ||
        '';
      const cleanedApiKey =
        formState.infinitepay_api_key?.trim() ||
        formState.payment_gateways_config.infinitepay?.api_key?.trim() ||
        '';

      await onSaveSettings({
        ...formState,
        primary_color: normalizedPrimary,
        site_title:
          formState.site_title?.trim() || 'LocaBrink | Locação de Brinquedos',
        favicon_url: formState.favicon_url?.trim() || null,
        seo_description: formState.seo_description?.trim() || null,
        seo_keywords: formState.seo_keywords?.trim() || null,
        city_region: formState.city_region?.trim() || null,
        og_image_url: formState.og_image_url?.trim() || null,
        pix_key: cleanedPixKey || null,
        infinitepay_handle: cleanedHandle || null,
        infinitepay_api_key: cleanedApiKey || null,
        enable_infinitepay: activeMethods.infinitepay_checkout,
        active_payment_methods: activeMethods,
        prep_checklist_template: (formState.prep_checklist_template ?? [])
          .map((item) => item.trim())
          .filter(Boolean),
        delivery_checklist_template: (
          formState.delivery_checklist_template ?? []
        )
          .map((item) => item.trim())
          .filter(Boolean),
        pickup_checklist_template: (formState.pickup_checklist_template ?? [])
          .map((item) => item.trim())
          .filter(Boolean),
        payment_gateways_config: {
          ...formState.payment_gateways_config,
          pix: {
            ...formState.payment_gateways_config.pix,
            enabled: activeMethods.pix_manual,
            key_label: cleanedPixKey,
          },
          infinitepay: {
            enabled: activeMethods.infinitepay_checkout,
            infinite_tap_handle: cleanedHandle,
            api_key: cleanedApiKey,
          },
        },
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar as configurações.',
      );
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setCopiedSql(false);
    }
  };

  const handleDownloadSql = () => {
    const blob = new Blob([schemaSql], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'locabrink_supabase_schema.sql';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Configurações da Unidade, Contratos & Pagamentos
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Identidade da unidade e responsável, modelos de contratos e checklists, recebimentos Pix/InfinitePay e conexão Supabase.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 self-start rounded-lg border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab('company')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'company'
                ? 'bg-[#2563eb] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Unidade, Contratos & Pix
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('supabase')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'supabase'
                ? 'bg-[#2563eb] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <PlugZap className="h-3.5 w-3.5" />
            <span>Conexão & Equipe</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sql')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'sql'
                ? 'bg-[#2563eb] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>Script SQL Supabase</span>
          </button>
        </div>
      </div>

      {activeTab === 'supabase' ? (
        <SupabaseConnectionPanel
          onOpenSqlTab={() => setActiveTab('sql')}
          onSyncAllData={onSyncAllData}
        />
      ) : activeTab === 'company' ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-8 rounded-xl border border-slate-200 bg-white p-6"
        >
          {/* 1. Identidade da Unidade e Responsável */}
          <section className="space-y-5">
            <div className="flex items-start gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                <Building2 className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Identidade da Unidade e Responsável
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Exibido no menu lateral do painel administrativo e nos cabeçalhos de contratos e documentos oficiais.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="unit_name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nome da Unidade
                </label>
                <input
                  id="unit_name"
                  type="text"
                  value={formState.unit_name ?? ''}
                  onChange={(e) =>
                    setFormState({ ...formState, unit_name: e.target.value })
                  }
                  placeholder="Ex: LocaBrink Pinhais / Matriz"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="ceo_name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nome do Responsável / CEO
                </label>
                <input
                  id="ceo_name"
                  type="text"
                  value={formState.ceo_name ?? ''}
                  onChange={(e) =>
                    setFormState({ ...formState, ceo_name: e.target.value })
                  }
                  placeholder="Nome completo do gestor"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="ceo_role"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Cargo
                </label>
                <input
                  id="ceo_role"
                  type="text"
                  value={formState.ceo_role ?? ''}
                  onChange={(e) =>
                    setFormState({ ...formState, ceo_role: e.target.value })
                  }
                  placeholder="Ex: Diretor Executivo / Gerente"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="company_name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nome da Marca / Locadora *
                </label>
                <input
                  id="company_name"
                  type="text"
                  required
                  value={formState.company_name}
                  onChange={(e) =>
                    setFormState({ ...formState, company_name: e.target.value })
                  }
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <div>
                <label
                  htmlFor="domain"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Domínio Público
                </label>
                <input
                  id="domain"
                  type="text"
                  value={formState.domain ?? ''}
                  onChange={(e) =>
                    setFormState({ ...formState, domain: e.target.value })
                  }
                  placeholder="Ex: minhalocadora.com.br"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="whatsapp_number"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                  <span>WhatsApp Oficial (DDI + DDD + Número)</span>
                </label>
                <input
                  id="whatsapp_number"
                  type="text"
                  value={formState.whatsapp_number ?? ''}
                  onChange={(e) =>
                    setFormState({ ...formState, whatsapp_number: e.target.value })
                  }
                  placeholder="Ex: 5541999990000"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 font-mono text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="instagram_url"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <Instagram className="h-3.5 w-3.5 text-pink-600" />
                  <span>Instagram (@usuário ou link)</span>
                </label>
                <input
                  id="instagram_url"
                  type="text"
                  value={formState.instagram_url ?? ''}
                  onChange={(e) =>
                    setFormState({ ...formState, instagram_url: e.target.value })
                  }
                  placeholder="Ex: @locabrink"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
                {parsedInstagram && (
                  <p className="mt-1 truncate text-[11px] text-slate-500">
                    Link público:{' '}
                    <span className="font-mono text-slate-700">
                      {parsedInstagram.handle}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
              <BrandAssetUploader
                id="brand-ceo-photo-upload"
                label="Foto do Responsável / CEO"
                helperText="Salva no bucket brand-assets e exibida no topo/rodapé do menu admin."
                assetType="ceo_photo"
                value={formState.ceo_photo_url ?? null}
                previewAspect="avatar"
                onChange={(ceo_photo_url) =>
                  setFormState((prev) => ({ ...prev, ceo_photo_url }))
                }
              />

              <BrandAssetUploader
                id="brand-logo-upload"
                label="Logotipo da Empresa"
                helperText="Exibido na vitrine pública, portal do cliente e contratos em PDF."
                assetType="logo"
                value={formState.logo_url}
                previewAspect="logo"
                onChange={(logo_url) =>
                  setFormState((prev) => ({ ...prev, logo_url }))
                }
              />

              <BrandAssetUploader
                id="brand-signature-upload"
                label="Assinatura da Locadora"
                helperText="Carimbada automaticamente nos contratos em PDF gerados pela equipe."
                assetType="signature"
                value={formState.responsible_signature_url}
                previewAspect="signature"
                onChange={(responsible_signature_url) =>
                  setFormState((prev) => ({
                    ...prev,
                    responsible_signature_url,
                  }))
                }
              />

              <div className="space-y-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-slate-700" />
                  <label
                    htmlFor="primary_color_picker"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Cor Primária da Vitrine
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="primary_color_picker"
                    type="color"
                    value={normalizedPrimary}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        primary_color: e.target.value,
                      }))
                    }
                    className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                  />

                  <input
                    type="text"
                    aria-label="Código hexadecimal da cor primária"
                    value={formState.primary_color}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        primary_color: e.target.value,
                      }))
                    }
                    placeholder="#2563eb"
                    className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 uppercase focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PRESET_COLORS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.label}
                      aria-label={`Selecionar cor ${preset.label}`}
                      onClick={() =>
                        setFormState((prev) => ({
                          ...prev,
                          primary_color: preset.hex,
                        }))
                      }
                      className={`h-6 w-6 rounded-md border transition-transform hover:scale-105 ${
                        normalizedPrimary === preset.hex
                          ? 'border-slate-900 ring-2 ring-slate-900/20'
                          : 'border-white shadow-xs'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="truncate text-xs font-bold"
                      style={{ color: normalizedPrimary }}
                    >
                      {formState.unit_name || formState.company_name || 'LocaBrink'}
                    </span>
                    <span
                      className="inline-flex h-7 shrink-0 items-center rounded-md px-2.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: normalizedPrimary,
                        color: previewContrast,
                      }}
                    >
                      Reservar
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 2. SEO & Aparência no Navegador */}
          <section className="space-y-5 border-t border-slate-200 pt-6">
            <div className="flex items-start gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                <Globe className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  SEO & Aparência no Navegador
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Defina o título exibido na aba do navegador e barra de tarefas, o ícone (favicon), a descrição no Google e a imagem de compartilhamento no WhatsApp e redes sociais.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="settings-site-title"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Título da Aba / Barra de Tarefas (site_title)
                    </label>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        (formState.site_title ?? '').length > 60
                          ? 'text-amber-600'
                          : 'text-emerald-700'
                      }`}
                    >
                      {(formState.site_title ?? '').length}/60 caracteres
                    </span>
                  </div>
                  <input
                    id="settings-site-title"
                    type="text"
                    value={formState.site_title ?? ''}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        site_title: e.target.value,
                      }))
                    }
                    placeholder="Ex: LocaBrink | Locação de Brinquedos"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Recomendado até 60 caracteres para exibição limpa na aba do navegador, favoritos e buscas do Google.
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="settings-seo-description"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Descrição para o Google (seo_description)
                    </label>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        (formState.seo_description ?? '').length > 160
                          ? 'text-amber-600'
                          : 'text-emerald-700'
                      }`}
                    >
                      {(formState.seo_description ?? '').length}/160 caracteres
                    </span>
                  </div>
                  <textarea
                    id="settings-seo-description"
                    rows={3}
                    value={formState.seo_description ?? ''}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        seo_description: e.target.value,
                      }))
                    }
                    placeholder="Ex: Locação de brinquedos infláveis, cama elástica e piscina de bolinhas com entrega, montagem e reserva online."
                    className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm leading-relaxed text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="settings-seo-keywords"
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                    >
                      <Search className="h-3.5 w-3.5 text-slate-500" />
                      <span>Palavras-Chave / Tags de Busca</span>
                    </label>
                    <input
                      id="settings-seo-keywords"
                      type="text"
                      value={formState.seo_keywords ?? ''}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          seo_keywords: e.target.value,
                        }))
                      }
                      placeholder="locação de brinquedos infláveis, cama elástica Pinhais, aluguel de brinquedos Curitiba"
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-city-region"
                      className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                    >
                      <MapPin className="h-3.5 w-3.5 text-slate-500" />
                      <span>Região de Atendimento SEO</span>
                    </label>
                    <input
                      id="settings-city-region"
                      type="text"
                      value={formState.city_region ?? ''}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          city_region: e.target.value,
                        }))
                      }
                      placeholder="Ex: Pinhais, Curitiba e Região Metropolitana"
                      className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Preview em tempo real: Aba do Navegador & Resultado do Google */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Pré-visualização em Tempo Real
                  </div>

                  <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                    <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-200/80 px-3 pt-2">
                      <div className="flex max-w-[280px] items-center gap-2 rounded-t-lg border border-b-0 border-slate-200 bg-white px-3 py-1.5 shadow-2xs">
                        {formState.favicon_url ? (
                          <img
                            src={formState.favicon_url}
                            alt="Preview favicon"
                            className="h-4 w-4 shrink-0 rounded-xs object-contain"
                          />
                        ) : (
                          <Globe className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
                        )}
                        <span className="truncate text-xs font-medium text-slate-800">
                          {formState.site_title?.trim() ||
                            'LocaBrink | Locação de Brinquedos'}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        + Nova guia
                      </span>
                    </div>
                    <div className="bg-white px-3 py-1.5 font-mono text-[11px] text-slate-500">
                      https://
                      {formState.domain?.trim() ||
                        (typeof window !== 'undefined'
                          ? window.location.host
                          : 'locabrink.com.br')}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                    <div className="text-[11px] text-slate-500">
                      Prévia na busca do Google
                    </div>
                    <p className="mt-1 truncate text-xs text-emerald-700">
                      https://
                      {formState.domain?.trim() ||
                        (typeof window !== 'undefined'
                          ? window.location.host
                          : 'locabrink.com.br')}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold text-[#1a0dab]">
                      {formState.site_title?.trim() ||
                        'LocaBrink | Locação de Brinquedos'}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                      {formState.seo_description?.trim() ||
                        'Locação de brinquedos infláveis, cama elástica e piscina de bolinhas com entrega, montagem e reserva online.'}
                    </p>
                    {formState.city_region?.trim() && (
                      <p className="mt-1.5 text-[11px] font-medium text-slate-500">
                        Atendimento: {formState.city_region.trim()}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-5 lg:col-span-5">
                <BrandAssetUploader
                  id="site-favicon-upload"
                  label="Favicon do Site (favicon_url)"
                  helperText="Ícone quadrado (PNG, ICO ou SVG) exibido na aba do navegador e barra de tarefas. Salvo no bucket site-assets."
                  assetType="favicon"
                  bucket="site-assets"
                  accept="image/png,image/x-icon,image/vnd.microsoft.icon,image/svg+xml,.ico,.png,.svg"
                  value={formState.favicon_url ?? null}
                  previewAspect="favicon"
                  onChange={(favicon_url) =>
                    setFormState((prev) => ({ ...prev, favicon_url }))
                  }
                />

                <BrandAssetUploader
                  id="site-og-image-upload"
                  label="Imagem de Compartilhamento WhatsApp / Redes (og_image_url)"
                  helperText="Opcional. Aparece como miniatura ao enviar o link do site no WhatsApp, Instagram ou Facebook (recomendado 1200×630 px)."
                  assetType="og_image"
                  bucket="site-assets"
                  accept="image/png,image/jpeg,image/webp"
                  value={formState.og_image_url ?? null}
                  previewAspect="og"
                  onChange={(og_image_url) =>
                    setFormState((prev) => ({ ...prev, og_image_url }))
                  }
                />
              </div>
            </div>
          </section>

          {/* 3. Modelos de Contratos e Checklists */}
          <section className="space-y-5 border-t border-slate-200 pt-6">
            <div className="flex items-start gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563eb]/10 text-[#2563eb]">
                <FileText className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Modelos de Contratos e Checklists
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Personalize o texto oficial do contrato de pré-locação com variáveis automáticas e cada lista de conferência usada pela equipe em /admin e /transporte.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#f8fafc] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="pre_rental_contract_template"
                  className="text-xs font-bold text-slate-900"
                >
                  Contrato de Pré-Locação / Reserva (pre_rental_contract_template)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setFormState((prev) => ({
                      ...prev,
                      pre_rental_contract_template:
                        DEFAULT_PRE_RENTAL_CONTRACT_TEMPLATE,
                    }))
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Restaurar Modelo Padrão</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-500">
                  Variáveis disponíveis:
                </span>
                {CONTRACT_TEMPLATE_VARIABLES.map((v) => (
                  <button
                    key={v.token}
                    type="button"
                    onClick={() => handleInsertContractVariable(v.token)}
                    title={`Inserir ${v.label}`}
                    className="rounded-md border border-[#2563eb]/25 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#2563eb] hover:bg-[#2563eb]/5"
                  >
                    {v.token}
                  </button>
                ))}
              </div>

              <textarea
                id="pre_rental_contract_template"
                rows={7}
                value={formState.pre_rental_contract_template ?? ''}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    pre_rental_contract_template: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white p-3 font-sans text-xs leading-relaxed text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />

              <div>
                <label
                  htmlFor="default_contract_clause"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  Cláusula Resumida de Responsabilidade (Rodapé rápido)
                </label>
                <textarea
                  id="default_contract_clause"
                  rows={2}
                  value={formState.default_contract_clause}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      default_contract_clause: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs leading-relaxed text-slate-900 focus:border-[#2563eb] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-3 flex items-center gap-2">
                <ListChecks className="h-4 w-4 text-[#2563eb]" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Checklists Operacionais Editáveis (adicionados aos itens do kit do brinquedo)
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <ChecklistTemplateEditor
                  title="1. Checklist de Preparação (Depósito)"
                  description="Conferência antes do carregamento no veículo."
                  items={formState.prep_checklist_template ?? []}
                  placeholder="Ex: Extensão 20m testada..."
                  onChange={(items) =>
                    setFormState((prev) => ({
                      ...prev,
                      prep_checklist_template: items,
                    }))
                  }
                  onRestoreDefault={() =>
                    setFormState((prev) => ({
                      ...prev,
                      prep_checklist_template: [...DEFAULT_PREP_CHECKLIST_TEMPLATE],
                    }))
                  }
                />

                <ChecklistTemplateEditor
                  title="2. Checklist de Entrega / Montagem"
                  description="Vistoria técnica realizada no local do evento."
                  items={formState.delivery_checklist_template ?? []}
                  placeholder="Ex: Ancoragem em piso rígido conferida..."
                  onChange={(items) =>
                    setFormState((prev) => ({
                      ...prev,
                      delivery_checklist_template: items,
                    }))
                  }
                  onRestoreDefault={() =>
                    setFormState((prev) => ({
                      ...prev,
                      delivery_checklist_template: [
                        ...DEFAULT_DELIVERY_CHECKLIST_TEMPLATE,
                      ],
                    }))
                  }
                />

                <ChecklistTemplateEditor
                  title="3. Checklist de Retirada / Devolução"
                  description="Vistoria ao desmontar e recolher equipamentos."
                  items={formState.pickup_checklist_template ?? []}
                  placeholder="Ex: Soprador sem danos aparentes..."
                  onChange={(items) =>
                    setFormState((prev) => ({
                      ...prev,
                      pickup_checklist_template: items,
                    }))
                  }
                  onRestoreDefault={() =>
                    setFormState((prev) => ({
                      ...prev,
                      pickup_checklist_template: [
                        ...DEFAULT_PICKUP_CHECKLIST_TEMPLATE,
                      ],
                    }))
                  }
                />
              </div>
            </div>
          </section>

          {/* 3. Pagamentos, Pix e Integrações API */}
          <section className="space-y-5 border-t border-slate-200 pt-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700">
                  <CreditCard className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Pagamentos, Pix e Integrações API
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Configure o percentual padrão de sinal e as formas de recebimento exibidas ao cliente no portal de assinatura e checkout.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#2563eb]/20 bg-[#2563eb]/5 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <label
                    htmlFor="settings-default-deposit-percentage"
                    className="block text-sm font-bold text-slate-900"
                  >
                    Percentual Padrão de Sinal / Entrada (%)
                  </label>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Aplicado automaticamente em todas as novas reservas para calcular o valor do sinal exigido na assinatura (padrão: 30%).
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    id="settings-default-deposit-percentage"
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    value={formState.default_deposit_percentage ?? 30}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      const clamped = Number.isFinite(raw)
                        ? Math.max(1, Math.min(100, Math.round(raw)))
                        : 30;
                      setFormState({
                        ...formState,
                        default_deposit_percentage: clamped,
                      });
                    }}
                    className="h-10 w-24 rounded-lg border border-slate-300 bg-white px-3 text-right font-mono text-sm font-bold text-[#2563eb] tabular-nums focus:border-[#2563eb] focus:outline-none"
                  />
                  <span className="font-mono text-sm font-bold text-slate-600">
                    %
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Pix Manual */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-[#f8fafc] p-5">
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Pix Manual (Chave & Copia e Cola)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Exibe chave Pix e código Copia e Cola para sinal ou quitação.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={activeMethods.pix_manual}
                    aria-label="Ativar ou desativar Pix Manual"
                    onClick={() =>
                      setFormState((prev) => ({
                        ...prev,
                        active_payment_methods: {
                          ...activeMethods,
                          pix_manual: !activeMethods.pix_manual,
                        },
                      }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      activeMethods.pix_manual ? 'bg-[#2563eb]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        activeMethods.pix_manual
                          ? 'translate-x-6'
                          : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="settings-pix-key"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Chave Pix Recebedora
                    </label>
                    <input
                      id="settings-pix-key"
                      type="text"
                      value={formState.pix_key ?? ''}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          pix_key: e.target.value,
                        })
                      }
                      placeholder="CPF, CNPJ, E-mail, Telefone ou Chave Aleatória"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-pix-beneficiary"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Nome do Beneficiário / Titular
                    </label>
                    <input
                      id="settings-pix-beneficiary"
                      type="text"
                      value={formState.pix_beneficiary ?? ''}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          pix_beneficiary: e.target.value,
                        })
                      }
                      placeholder="Nome ou Razão Social da conta"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="settings-pix-copy-paste"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Código Pix Copia e Cola Fixo (opcional)
                    </label>
                    <input
                      id="settings-pix-copy-paste"
                      type="text"
                      value={formState.pix_copy_paste ?? ''}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          pix_copy_paste: e.target.value,
                        })
                      }
                      placeholder="Se vazio, será gerado automaticamente pela Chave Pix"
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="settings-pix-discount"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Desconto Pix Integral (%)
                    </label>
                    <input
                      id="settings-pix-discount"
                      type="number"
                      min={0}
                      max={50}
                      value={formState.payment_gateways_config.pix.discount_percent ?? 0}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          payment_gateways_config: {
                            ...formState.payment_gateways_config,
                            pix: {
                              ...formState.payment_gateways_config.pix,
                              discount_percent: Math.max(
                                0,
                                Math.min(50, Number(e.target.value) || 0),
                              ),
                            },
                          },
                        })
                      }
                      className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 tabular-nums focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* InfinitePay Checkout & Outros */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-[#f8fafc] p-5">
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Checkout Online InfinitePay (API)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Gera links de checkout online com Pix e cartão de crédito até 12x.
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={activeMethods.infinitepay_checkout}
                    aria-label="Ativar ou desativar InfinitePay Checkout"
                    onClick={() =>
                      setFormState((prev) => ({
                        ...prev,
                        enable_infinitepay: !activeMethods.infinitepay_checkout,
                        active_payment_methods: {
                          ...activeMethods,
                          infinitepay_checkout: !activeMethods.infinitepay_checkout,
                        },
                      }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      activeMethods.infinitepay_checkout
                        ? 'bg-[#2563eb]'
                        : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        activeMethods.infinitepay_checkout
                          ? 'translate-x-6'
                          : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="settings-infinitepay-handle"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    InfiniteTag / Handle InfinitePay
                  </label>
                  <input
                    id="settings-infinitepay-handle"
                    type="text"
                    value={formState.infinitepay_handle ?? ''}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        infinitepay_handle: e.target.value,
                      })
                    }
                    placeholder="Ex: $sualocadora"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="settings-infinitepay-key"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    API Key InfinitePay
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="settings-infinitepay-key"
                      type={showInfiniteApiKey ? 'text' : 'password'}
                      autoComplete="off"
                      value={formState.infinitepay_api_key ?? ''}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          infinitepay_api_key: e.target.value,
                        })
                      }
                      placeholder="Cole sua chave de API InfinitePay"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-10 pl-3 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowInfiniteApiKey((prev) => !prev)}
                      aria-label={
                        showInfiniteApiKey
                          ? 'Ocultar API Key InfinitePay'
                          : 'Mostrar API Key InfinitePay'
                      }
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showInfiniteApiKey ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={formState.payment_gateways_config.credit_card.enabled}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          payment_gateways_config: {
                            ...formState.payment_gateways_config,
                            credit_card: {
                              ...formState.payment_gateways_config.credit_card,
                              enabled: e.target.checked,
                            },
                          },
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>
                      Aceitar Cartão (até{' '}
                      {formState.payment_gateways_config.credit_card.max_installments}
                      x)
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={formState.payment_gateways_config.boleto.enabled}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          payment_gateways_config: {
                            ...formState.payment_gateways_config,
                            boleto: { enabled: e.target.checked },
                          },
                        })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                    />
                    <span>Aceitar Boleto (empresas/escolas)</span>
                  </label>
                </div>
              </div>
            </div>
          </section>

          {saveError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {saveError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
            <span className="text-xs text-slate-500">
              Conexão Supabase:{' '}
              {supabaseConfig.isConfigured
                ? 'Variáveis de ambiente configuradas'
                : 'Modo local ativo (dados salvos no navegador)'}
            </span>

            <div className="flex items-center gap-3">
              {savedNotice && (
                <span className="text-xs font-medium text-emerald-700">
                  Configurações salvas com sucesso
                </span>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
              >
                <Save className="h-4 w-4" />
                <span>Salvar Configurações</span>
              </button>
            </div>
          </div>
        </form>
      ) : (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                supabase/schema.sql
              </h2>
              <p className="text-xs text-slate-500">
                Cole este script no SQL Editor do Supabase para atualizar tabelas, colunas de SEO, buckets (brand-assets, site-assets, delivery-proofs) e RLS.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopySql}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {copiedSql ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>SQL Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar SQL</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadSql}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1d4ed8] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Baixar .sql</span>
              </button>
            </div>
          </div>

          <pre className="max-h-[540px] overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100">
            <code>{schemaSql}</code>
          </pre>
        </section>
      )}
    </div>
  );
}
