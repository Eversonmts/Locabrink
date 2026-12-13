import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Upload,
  X,
} from 'lucide-react';
import { formatBRL } from '../../lib/formatters';
import { resolveRentalAccountingSplit } from '../../lib/partnerPayouts';
import type { Rental, TeamPartner, Toy } from '../../types/database';

interface PartnerPayoutModalProps {
  isOpen: boolean;
  rental: Rental | null;
  partner?: TeamPartner | null;
  toys?: Toy[];
  partners?: TeamPartner[];
  onClose: () => void;
  onConfirm: (params: {
    rentalId: string;
    file?: File | null;
    existingReceiptUrl?: string | null;
  }) => Promise<void>;
}

function isPdfUrl(url?: string | null): boolean {
  if (!url) return false;
  return /\.pdf($|\?)/i.test(url);
}

export function PartnerPayoutModal({
  isOpen,
  rental,
  partner,
  toys = [],
  partners = [],
  onClose,
  onConfirm,
}: PartnerPayoutModalProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedFile(null);
    setError(null);
  }, [rental?.id, isOpen]);

  useEffect(() => {
    if (!selectedFile || !selectedFile.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile]);

  if (!isOpen || !rental) return null;

  const computedSplit = resolveRentalAccountingSplit({
    rental,
    toys,
    partners: partner ? [partner, ...partners.filter((p) => p.id !== partner.id)] : partners,
  });
  const payoutAmount = computedSplit.isPartnerRental
    ? computedSplit.payoutAmount
    : Number(rental.partner_payout_amount ?? 0);
  const payoutPct = computedSplit.isPartnerRental
    ? computedSplit.payoutPercentage
    : Number(rental.partner_payout_percentage ?? 0);
  const locabrinkNet = Math.max(0, Number(rental.total_price ?? 0) - payoutAmount);
  const partnerDisplayName =
    partner?.name ?? computedSplit.partnerName ?? 'Parceiro vinculado';
  const toyNames = rental.toy_ids
    .map((tid) => toys.find((t) => t.id === tid)?.name)
    .filter((name): name is string => Boolean(name))
    .join(', ');
  const isAlreadyPaid = rental.partner_payout_status === 'paid';
  const existingReceipt = rental.partner_payout_receipt_url ?? null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const mime = (file.type || '').toLowerCase();
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const isImage =
      mime.startsWith('image/') ||
      ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'].includes(ext);
    const isPdf = mime === 'application/pdf' || ext === 'pdf';
    if (!isImage && !isPdf) {
      setError(
        'Formato inválido. Selecione uma imagem (JPG, PNG, WEBP) ou PDF.',
      );
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('O arquivo excede o limite de 10 MB.');
      return;
    }
    setSelectedFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await onConfirm({
        rentalId: rental.id,
        file: selectedFile,
        existingReceiptUrl: existingReceipt,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar o pagamento do repasse.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="partner-payout-modal-title"
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#2563eb]">
              Repasse de Parceiro · #{rental.id.slice(0, 8)}
            </span>
            <h2
              id="partner-payout-modal-title"
              className="mt-0.5 font-display text-lg font-bold text-slate-900"
            >
              {isAlreadyPaid
                ? 'Comprovante do Repasse Pago'
                : 'Marcar Repasse como Pago'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar modal de repasse"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-[#f8fafc] p-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-[11px] font-medium text-slate-500">
                  Parceiro Beneficiário
                </span>
                <span className="mt-0.5 block text-sm font-bold text-slate-900">
                  {partnerDisplayName}
                </span>
                {toyNames && (
                  <span className="mt-0.5 block text-[11px] text-slate-600">
                    {toyNames}
                  </span>
                )}
              </div>
              <div className="text-right">
                <span className="block text-[11px] font-medium text-slate-500">
                  Valor a Transferir ({payoutPct}%)
                </span>
                <span className="mt-0.5 block font-mono text-lg font-bold text-emerald-700 tabular-nums">
                  {formatBRL(payoutAmount)}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] text-slate-500 tabular-nums">
                  Total {formatBRL(rental.total_price)} · LocaBrink{' '}
                  {formatBRL(locabrinkNet)}
                </span>
              </div>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#ef4444]/30 bg-[#ef4444]/5 p-3 text-xs font-medium text-[#ef4444]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {existingReceipt && !selectedFile && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
              <div className="flex min-w-0 items-center gap-2 text-emerald-800">
                <FileText className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate font-medium">
                  Comprovante atual anexado
                </span>
              </div>
              <a
                href={existingReceipt}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#2563eb] hover:underline"
              >
                <span>Abrir</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          <div>
            <label
              htmlFor="partner-payout-receipt-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Adicionar Comprovante (Imagem ou PDF)
            </label>
            <label
              htmlFor="partner-payout-receipt-input"
              className="mt-1.5 flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-[#f8fafc] px-4 py-5 text-center transition-colors hover:border-[#2563eb] hover:bg-blue-50/40"
            >
              <Upload className="h-5 w-5 text-[#2563eb]" />
              <span className="text-xs font-semibold text-slate-800">
                {selectedFile
                  ? selectedFile.name
                  : existingReceipt
                    ? 'Clique para substituir o comprovante (opcional)'
                    : 'Clique para selecionar comprovante PIX / transferência (opcional)'}
              </span>
              <span className="text-[11px] text-slate-500">
                PNG, JPG, WEBP ou PDF · Máximo 10 MB
              </span>
            </label>
            <input
              id="partner-payout-receipt-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/gif,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
              onChange={handleFileChange}
              className="sr-only"
            />
          </div>

          {previewUrl && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
              <img
                src={previewUrl}
                alt="Pré-visualização do comprovante"
                className="mx-auto max-h-48 w-auto rounded-lg object-contain"
              />
            </div>
          )}

          {selectedFile &&
            !previewUrl &&
            (isPdfUrl(selectedFile.name) ||
              selectedFile.type === 'application/pdf') && (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700">
                <FileText className="h-4 w-4 text-[#2563eb]" />
                <span className="truncate">{selectedFile.name}</span>
              </div>
            )}

          <p className="text-[11px] leading-relaxed text-slate-500">
            Ao confirmar, o repasse será marcado como <strong>Pago</strong> no
            extrato do parceiro e a despesa correspondente no Fluxo de Caixa
            receberá baixa automática.
          </p>

          <div className="flex flex-col-reverse gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-10 rounded-lg border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {isSubmitting
                  ? 'Enviando e confirmando...'
                  : isAlreadyPaid
                    ? 'Salvar Alterações do Comprovante'
                    : 'Enviar Comprovante e Confirmar Pagamento'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
