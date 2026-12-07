import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  isValidCpfCnpjLength,
  isValidWhatsAppPhone,
  maskCpfCnpj,
  maskWhatsAppPhone,
} from '../../lib/formatters';
import type { Customer, CustomerFormValues } from '../../types/database';

interface CustomerFormModalProps {
  isOpen: boolean;
  editingCustomer: Customer | null;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (values: CustomerFormValues) => Promise<void>;
}

export function CustomerFormModal({
  isOpen,
  editingCustomer,
  isSaving,
  onClose,
  onSubmit,
}: CustomerFormModalProps) {
  const [fullName, setFullName] = useState('');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [eventAddress, setEventAddress] = useState('');
  const [sameAsBilling, setSameAsBilling] = useState(false);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingCustomer) {
      setFullName(editingCustomer.full_name);
      setCpfCnpj(maskCpfCnpj(editingCustomer.cpf_cnpj));
      setPhone(maskWhatsAppPhone(editingCustomer.phone));
      setEmail(editingCustomer.email ?? '');
      setAddress(editingCustomer.address ?? '');
      setEventAddress(editingCustomer.event_address ?? '');
      setSameAsBilling(
        Boolean(
          editingCustomer.address &&
            editingCustomer.address === editingCustomer.event_address,
        ),
      );
      setNotes(editingCustomer.notes ?? '');
    } else {
      setFullName('');
      setCpfCnpj('');
      setPhone('');
      setEmail('');
      setAddress('');
      setEventAddress('');
      setSameAsBilling(false);
      setNotes('');
    }
    setErrors({});
    setSubmitError(null);
  }, [isOpen, editingCustomer]);

  if (!isOpen) return null;

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};

    if (fullName.trim().length < 3) {
      nextErrors.fullName = 'Informe o nome completo ou razão social.';
    }
    if (!isValidCpfCnpjLength(cpfCnpj)) {
      nextErrors.cpfCnpj =
        'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.';
    }
    if (!isValidWhatsAppPhone(phone)) {
      nextErrors.phone =
        'Informe um WhatsApp/telefone válido com DDD (10 ou 11 dígitos).';
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Formato de e-mail inválido.';
    }
    if (!address.trim()) {
      nextErrors.address = 'Informe o endereço de cobrança.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    const finalEventAddress = sameAsBilling
      ? address.trim()
      : eventAddress.trim() || address.trim();

    try {
      await onSubmit({
        full_name: fullName.trim(),
        cpf_cnpj: cpfCnpj.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        event_address: finalEventAddress,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Erro ao salvar cliente.',
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-form-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="customer-form-title"
              className="font-display text-lg font-bold text-slate-900"
            >
              {editingCustomer ? 'Editar Cliente' : 'Cadastrar Novo Cliente'}
            </h2>
            <p className="text-xs text-slate-500">
              Dados fiscais, contato via WhatsApp, endereço de cobrança e local de entrega.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar formulário de cliente"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6">
          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-[#ef4444]/30 bg-[#ef4444]/5 px-4 py-3 text-xs font-medium text-[#ef4444]"
            >
              {submitError}
            </div>
          )}

          <div>
            <label
              htmlFor="cust-full-name"
              className="block text-xs font-semibold text-slate-700"
            >
              Nome Completo / Razão Social *
            </label>
            <input
              id="cust-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ex: Mariana Oliveira Santos ou Buffet Alegria Ltda"
              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm text-slate-900 focus:outline-none ${
                errors.fullName
                  ? 'border-[#ef4444]'
                  : 'border-slate-200 focus:border-[#2563eb]'
              }`}
            />
            {errors.fullName && (
              <p className="mt-1 text-xs text-[#ef4444]">{errors.fullName}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cust-cpf-cnpj"
                className="block text-xs font-semibold text-slate-700"
              >
                CPF / CNPJ *
              </label>
              <input
                id="cust-cpf-cnpj"
                type="text"
                inputMode="numeric"
                value={cpfCnpj}
                onChange={(e) => setCpfCnpj(maskCpfCnpj(e.target.value))}
                placeholder="000.000.000-00"
                className={`mt-1.5 h-10 w-full rounded-lg border px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                  errors.cpfCnpj
                    ? 'border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.cpfCnpj && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.cpfCnpj}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="cust-phone"
                className="block text-xs font-semibold text-slate-700"
              >
                Telefone / WhatsApp *
              </label>
              <input
                id="cust-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(maskWhatsAppPhone(e.target.value))}
                placeholder="(11) 99999-9999"
                className={`mt-1.5 h-10 w-full rounded-lg border px-3 font-mono text-sm text-slate-900 tabular-nums focus:outline-none ${
                  errors.phone
                    ? 'border-[#ef4444]'
                    : 'border-slate-200 focus:border-[#2563eb]'
                }`}
              />
              {errors.phone && (
                <p className="mt-1 text-xs text-[#ef4444]">{errors.phone}</p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="cust-email"
              className="block text-xs font-semibold text-slate-700"
            >
              E-mail
            </label>
            <input
              id="cust-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cliente@email.com"
              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm text-slate-900 focus:outline-none ${
                errors.email
                  ? 'border-[#ef4444]'
                  : 'border-slate-200 focus:border-[#2563eb]'
              }`}
            />
            {errors.email && (
              <p className="mt-1 text-xs text-[#ef4444]">{errors.email}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="cust-billing-address"
              className="block text-xs font-semibold text-slate-700"
            >
              Endereço de Cobrança *
            </label>
            <input
              id="cust-billing-address"
              type="text"
              value={address}
              onChange={(e) => {
                const val = e.target.value;
                setAddress(val);
                if (sameAsBilling) setEventAddress(val);
              }}
              placeholder="Rua, número, complemento, bairro e cidade/UF"
              className={`mt-1.5 h-10 w-full rounded-lg border px-3 text-sm text-slate-900 focus:outline-none ${
                errors.address
                  ? 'border-[#ef4444]'
                  : 'border-slate-200 focus:border-[#2563eb]'
              }`}
            />
            {errors.address && (
              <p className="mt-1 text-xs text-[#ef4444]">{errors.address}</p>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="cust-event-address"
                className="block text-xs font-semibold text-slate-700"
              >
                Endereço do Evento / Entrega
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={sameAsBilling}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSameAsBilling(checked);
                    if (checked) setEventAddress(address);
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563eb]"
                />
                <span>Mesmo endereço de cobrança</span>
              </label>
            </div>
            <input
              id="cust-event-address"
              type="text"
              disabled={sameAsBilling}
              value={sameAsBilling ? address : eventAddress}
              onChange={(e) => setEventAddress(e.target.value)}
              placeholder="Salão, chácara, condomínio ou endereço onde será montado"
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label
              htmlFor="cust-notes"
              className="block text-xs font-semibold text-slate-700"
            >
              Observações Operacionais
            </label>
            <textarea
              id="cust-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Regras de portaria, horário de montagem, ponto de energia ou observações..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-900 focus:border-[#2563eb] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
            >
              {isSaving
                ? 'Salvando...'
                : editingCustomer
                  ? 'Salvar Alterações'
                  : 'Cadastrar Cliente'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
