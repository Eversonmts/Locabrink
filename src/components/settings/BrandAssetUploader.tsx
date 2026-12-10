import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2, Upload } from 'lucide-react';
import {
  uploadBrandAssetToStorage,
  uploadSiteAssetToStorage,
} from '../../lib/supabase';

interface BrandAssetUploaderProps {
  id: string;
  label: string;
  helperText: string;
  assetType: 'logo' | 'signature' | 'ceo_photo' | 'favicon' | 'og_image';
  bucket?: 'brand-assets' | 'site-assets';
  value: string | null;
  accept?: string;
  previewAspect?: 'logo' | 'signature' | 'avatar' | 'favicon' | 'og';
  onChange: (nextUrl: string | null) => void;
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export function BrandAssetUploader({
  id,
  label,
  helperText,
  assetType,
  bucket,
  value,
  accept = 'image/png,image/jpeg,image/webp,image/svg+xml',
  previewAspect = 'logo',
  onChange,
}: BrandAssetUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const resolvedBucket =
    bucket ??
    (assetType === 'favicon' || assetType === 'og_image'
      ? 'site-assets'
      : 'brand-assets');

  const processFile = async (file: File) => {
    setUploadError(null);
    const hasImageExt = /\.(png|jpg|jpeg|webp|svg|ico)$/i.test(file.name);
    if (!file.type.startsWith('image/') && !hasImageExt) {
      setUploadError(
        assetType === 'favicon'
          ? 'Envie um arquivo válido para favicon (PNG, ICO ou SVG).'
          : 'Envie um arquivo de imagem válido (PNG, JPG, WebP ou SVG).',
      );
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setUploadError('O arquivo excede o limite de 5 MB.');
      return;
    }

    setIsUploading(true);
    try {
      const publicUrl =
        assetType === 'favicon' || assetType === 'og_image'
          ? await uploadSiteAssetToStorage(file, assetType)
          : await uploadBrandAssetToStorage(file, assetType);
      onChange(publicUrl);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar a imagem para o Storage.',
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const formatHint =
    assetType === 'favicon'
      ? 'PNG, ICO ou SVG (quadrada) até 5 MB'
      : assetType === 'og_image'
        ? 'PNG, JPG ou WebP (1200×630) até 5 MB'
        : 'PNG, JPG, WebP ou SVG até 5 MB';

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-semibold text-slate-700">
          {label}
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#ef4444] hover:underline"
          >
            <Trash2 className="h-3 w-3" />
            <span>Remover</span>
          </button>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-slate-500">{helperText}</p>

      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        onChange={handleFileSelect}
        className="sr-only"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed p-4 transition-colors ${
          isDragging
            ? 'border-[#2563eb] bg-[#2563eb]/5'
            : 'border-slate-300 bg-[#f8fafc]'
        }`}
      >
        {value ? (
          <div className="flex w-full flex-col items-center gap-3">
            <div
              className={`flex w-full items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-3 ${
                previewAspect === 'signature'
                  ? 'h-24'
                  : previewAspect === 'favicon'
                    ? 'h-20'
                    : 'h-28'
              }`}
            >
              <img
                src={value}
                alt={label}
                referrerPolicy="no-referrer"
                className={
                  previewAspect === 'avatar'
                    ? 'h-20 w-20 rounded-full border border-slate-200 object-cover'
                    : previewAspect === 'favicon'
                      ? 'h-12 w-12 rounded-md object-contain'
                      : previewAspect === 'og'
                        ? 'h-full w-full max-w-[240px] rounded-md object-cover'
                        : 'max-h-full max-w-full object-contain'
                }
              />
            </div>

            {value.startsWith('http') && (
              <p
                title={value}
                className="w-full truncate rounded-md bg-white px-2.5 py-1 text-center font-mono text-[10px] text-slate-500 ring-1 ring-slate-200"
              >
                {value}
              </p>
            )}

            <button
              type="button"
              disabled={isUploading}
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb]" />
              ) : (
                <Upload className="h-3.5 w-3.5 text-[#2563eb]" />
              )}
              <span>{isUploading ? 'Enviando...' : 'Substituir Imagem'}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center py-4 text-center disabled:opacity-60"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-[#2563eb] shadow-xs ring-1 ring-slate-200">
              {isUploading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <ImagePlus className="h-5 w-5" />
              )}
            </div>
            <span className="mt-2.5 text-xs font-semibold text-slate-800">
              {isUploading
                ? 'Enviando para o Supabase Storage...'
                : 'Clique ou arraste uma imagem aqui'}
            </span>
            <span className="mt-0.5 text-[11px] text-slate-500">
              {formatHint} · bucket {resolvedBucket}
            </span>
          </button>
        )}
      </div>

      {uploadError && (
        <p role="alert" className="text-xs font-medium text-[#ef4444]">
          {uploadError}
        </p>
      )}
    </div>
  );
}
