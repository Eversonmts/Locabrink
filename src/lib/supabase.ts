import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const TOY_PHOTOS_BUCKET = 'toy-photos';
export const SIGNATURES_BUCKET = 'signatures';
export const BRAND_ASSETS_BUCKET = 'brand-assets';

export interface SupabaseConfig {
  url: string | null;
  anonKey: string | null;
  isConfigured: boolean;
}

export function getSupabaseConfig(): SupabaseConfig {
  const url =
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_URL) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
    null;

  const anonKey =
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
    null;

  const cleanUrl = url?.trim() || null;
  const cleanKey = anonKey?.trim() || null;

  const isConfigured = Boolean(
    cleanUrl &&
      cleanKey &&
      !cleanUrl.includes('seu-projeto.supabase.co') &&
      !cleanKey.includes('sua-chave-anon'),
  );

  return { url: cleanUrl, anonKey: cleanKey, isConfigured };
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  const { url, anonKey, isConfigured } = getSupabaseConfig();
  if (!isConfigured || !url || !anonKey) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(url, anonKey, {
      auth: { persistSession: true },
    });
  }

  return cachedClient;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(new Error(`Falha ao ler o arquivo ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function uploadToyPhotoToStorage(
  file: File,
  toyFolderId: string,
): Promise<string> {
  const client = getSupabaseClient();

  if (!client) {
    return readFileAsDataUrl(file);
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const filePath = `${toyFolderId}/${safeName}`;

  const { error: uploadError } = await client.storage
    .from(TOY_PHOTOS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'image/jpeg',
    });

  if (uploadError) {
    return readFileAsDataUrl(file);
  }

  const { data } = client.storage.from(TOY_PHOTOS_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = /data:([^;]+);base64/.exec(header || '');
  const mimeType = mimeMatch?.[1] || 'image/png';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function uploadSignatureToStorage(
  dataUrl: string,
  rentalId: string,
): Promise<string> {
  if (!dataUrl.startsWith('data:image/png;base64,')) {
    throw new Error('Formato de assinatura inválido.');
  }

  const client = getSupabaseClient();
  if (!client) {
    return dataUrl;
  }

  const safeRentalId = rentalId.replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = `${safeRentalId}/signature-${Date.now()}.png`;
  const blob = dataUrlToBlob(dataUrl);

  const { error: uploadError } = await client.storage
    .from(SIGNATURES_BUCKET)
    .upload(filePath, blob, {
      cacheControl: '3600',
      upsert: true,
      contentType: 'image/png',
    });

  if (uploadError) {
    return dataUrl;
  }

  const { data } = client.storage.from(SIGNATURES_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}

export async function uploadBrandAssetToStorage(
  file: File,
  assetType: 'logo' | 'signature',
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    return readFileAsDataUrl(file);
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const filePath = `${assetType}/${assetType}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}.${ext}`;

  const { error: uploadError } = await client.storage
    .from(BRAND_ASSETS_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || 'image/png',
    });

  if (uploadError) {
    return readFileAsDataUrl(file);
  }

  const { data } = client.storage
    .from(BRAND_ASSETS_BUCKET)
    .getPublicUrl(filePath);
  return data.publicUrl;
}
