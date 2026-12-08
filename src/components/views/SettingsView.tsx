import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  Instagram,
  MessageCircle,
  Palette,
  PlugZap,
  Save,
} from 'lucide-react';
import schemaSql from '../../../supabase/schema.sql?raw';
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

export function SettingsView({
  settings,
  onSaveSettings,
  onSyncAllData,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<'company' | 'supabase' | 'sql'>(
    'company',
  );
  const [formState, setFormState] = useState<Settings>(settings);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    try {
      await onSaveSettings({
        ...formState,
        primary_color: normalizedPrimary,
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
            Configurações da Marca & Sistema
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Logotipo, assinatura nos contratos, cor primária do catálogo público, conexão Supabase e gestão de equipe.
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
            Marca, Empresa & Gateways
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
          className="space-y-6 rounded-xl border border-slate-200 bg-white p-6"
        >
          {/* Dados Gerais e Contato Público */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="company_name"
                className="block text-xs font-semibold text-slate-700"
              >
                Nome da Locadora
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
                placeholder="minhalocadora.com.br"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="whatsapp_number"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                <span>WhatsApp (Botão Flutuante)</span>
              </label>
              <input
                id="whatsapp_number"
                type="text"
                value={formState.whatsapp_number ?? ''}
                onChange={(e) =>
                  setFormState({ ...formState, whatsapp_number: e.target.value })
                }
                placeholder="5511999990000"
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
                placeholder="@locabrink"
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

          {/* Identidade Visual: Logotipo, Assinatura do Responsável e Cor Primária */}
          <div className="border-t border-slate-200 pt-6">
            <div className="mb-4">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Identidade Visual & Assinatura Digital da Empresa
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                As imagens e cores salvas aqui atualizam dinamicamente o cabeçalho, rodapé e botões do catálogo público (/catalogo) e dos PDFs.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <BrandAssetUploader
                id="brand-logo-upload"
                label="Logotipo da Empresa"
                helperText="Exibido no cabeçalho e rodapé do catálogo público e nos contratos em PDF."
                assetType="logo"
                value={formState.logo_url}
                previewAspect="logo"
                onChange={(logo_url) =>
                  setFormState((prev) => ({ ...prev, logo_url }))
                }
              />

              <BrandAssetUploader
                id="brand-signature-upload"
                label="Assinatura do Responsável"
                helperText="Carimbada automaticamente no campo da Locadora ao gerar contratos PDF."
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

              {/* Seletor de Cor Primária do Catálogo Público */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-slate-700" />
                  <label
                    htmlFor="primary_color_picker"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Cor Primária do Catálogo
                  </label>
                </div>

                <div className="flex items-center gap-3">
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
                    className="h-11 w-14 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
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
                    className="h-11 flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 uppercase focus:border-[#2563eb] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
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
                      className={`h-7 w-7 rounded-lg border transition-transform hover:scale-105 ${
                        normalizedPrimary === preset.hex
                          ? 'border-slate-900 ring-2 ring-slate-900/20'
                          : 'border-white shadow-xs'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>

                {/* Preview Ao Vivo da Aplicação da Cor */}
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <span className="block text-[11px] font-medium text-slate-500">
                    Pré-visualização na vitrine
                  </span>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span
                      className="text-xs font-bold"
                      style={{ color: normalizedPrimary }}
                    >
                      {formState.company_name || 'LocaBrink'}
                    </span>
                    <span
                      className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold"
                      style={{
                        backgroundColor: normalizedPrimary,
                        color: previewContrast,
                      }}
                    >
                      Reservar Agora
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Cláusula Contratual */}
          <div className="border-t border-slate-200 pt-5">
            <label
              htmlFor="default_contract_clause"
              className="block text-xs font-semibold text-slate-700"
            >
              Cláusula Padrão de Contrato
            </label>
            <textarea
              id="default_contract_clause"
              rows={4}
              value={formState.default_contract_clause}
              onChange={(e) =>
                setFormState({
                  ...formState,
                  default_contract_clause: e.target.value,
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm leading-relaxed text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          {/* Gateways de Pagamento */}
          <div className="border-t border-slate-200 pt-5">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Gateways e Métodos de Pagamento (payment_gateways_config)
            </h2>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={formState.payment_gateways_config.pix.enabled}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        payment_gateways_config: {
                          ...formState.payment_gateways_config,
                          pix: {
                            ...formState.payment_gateways_config.pix,
                            enabled: e.target.checked,
                          },
                        },
                      })
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                  />
                  <div className="text-sm">
                    <span className="font-semibold text-slate-900">
                      PIX Instantâneo
                    </span>
                    <p className="text-xs text-slate-500">
                      Desconto automático de{' '}
                      {formState.payment_gateways_config.pix.discount_percent}%
                    </p>
                  </div>
                </label>

                <div>
                  <label
                    htmlFor="settings-pix-key"
                    className="block text-[11px] font-semibold text-slate-600"
                  >
                    Chave Pix Recebedora
                  </label>
                  <input
                    id="settings-pix-key"
                    type="text"
                    value={formState.payment_gateways_config.pix.key_label ?? ''}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        payment_gateways_config: {
                          ...formState.payment_gateways_config,
                          pix: {
                            ...formState.payment_gateways_config.pix,
                            key_label: e.target.value,
                          },
                        },
                      })
                    }
                    placeholder="41996284825"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2.5 font-mono text-xs text-slate-900 focus:border-[#2563eb] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-4">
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
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <div className="text-sm">
                  <span className="font-semibold text-slate-900">
                    Cartão de Crédito
                  </span>
                  <p className="text-xs text-slate-500">
                    Parcelamento em até{' '}
                    {
                      formState.payment_gateways_config.credit_card
                        .max_installments
                    }
                    x
                  </p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-4">
                <input
                  type="checkbox"
                  checked={formState.payment_gateways_config.boleto.enabled}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      payment_gateways_config: {
                        ...formState.payment_gateways_config,
                        boleto: {
                          enabled: e.target.checked,
                        },
                      },
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#2563eb]"
                />
                <div className="text-sm">
                  <span className="font-semibold text-slate-900">
                    Boleto Bancário
                  </span>
                  <p className="text-xs text-slate-500">
                    Indicado para escolas e empresas
                  </p>
                </div>
              </label>
            </div>
          </div>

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
                  Configurações da marca salvas com sucesso
                </span>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8]"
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
                Cole este script no SQL Editor do Supabase para criar tabelas, colunas da marca, bucket brand-assets e RLS.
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
