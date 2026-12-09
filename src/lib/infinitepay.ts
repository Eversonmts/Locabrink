export interface InfinitePayServerStatus {
  configured: boolean;
  enabled: boolean;
  hasHandle: boolean;
  hasApiKey: boolean;
  handlePreview: string | null;
  source: 'env' | 'supabase' | 'client' | 'none';
  endpoint: string;
  webhookUrl: string;
}

export interface InfinitePayTestResult {
  ok: boolean;
  status?: number;
  handlePreview?: string | null;
  hasApiKey?: boolean;
  message?: string;
  error?: string;
}

export interface CreateInfinitePayLinkInput {
  rentalId: string;
  mode: 'deposit' | 'full';
  totalPrice?: number;
  downPayment?: number;
  description?: string;
  customer?: {
    name?: string;
    email?: string | null;
    phone?: string;
  };
  enabled?: boolean;
  handle?: string;
  apiKey?: string;
}

export interface CreateInfinitePayLinkResult {
  url: string;
  orderNsu: string;
  amountCents: number;
  mode: 'deposit' | 'full';
  provider: 'infinitepay';
}

export interface VerifyInfinitePayInput {
  rentalId: string;
  orderNsu: string;
  transactionNsu: string;
  slug: string;
  handle?: string;
  apiKey?: string;
}

export interface VerifyInfinitePayResult {
  paid: boolean;
  mode?: 'deposit' | 'full';
  paymentStatus?: 'partial' | 'paid' | null;
  amount?: number | null;
  paidAmount?: number | null;
  captureMethod?: string | null;
  installments?: number | null;
  error?: string;
}

export function isSafeHttpsUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isJsonResponse(res: Response): boolean {
  const contentType = res.headers.get('content-type') || '';
  return contentType.toLowerCase().includes('application/json');
}

export async function getInfinitePayStatus(): Promise<InfinitePayServerStatus | null> {
  try {
    const res = await fetch('/api/payments/infinitepay/status');
    if (!res.ok || !isJsonResponse(res)) return null;
    return (await res.json()) as InfinitePayServerStatus;
  } catch {
    return null;
  }
}

export async function testInfinitePayConnection(params?: {
  handle?: string;
  apiKey?: string;
}): Promise<InfinitePayTestResult> {
  const res = await fetch('/api/payments/infinitepay/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      handle: params?.handle,
      apiKey: params?.apiKey,
    }),
  });
  if (!isJsonResponse(res) || res.status === 404) {
    return {
      ok: false,
      status: res.status,
      error:
        'Endpoint /api/payments/infinitepay/test indisponível. Verifique se as funções /api estão ativas na Vercel ou no servidor Express.',
    };
  }
  const data = (await res.json().catch(() => ({}))) as InfinitePayTestResult;
  if (!res.ok) {
    return {
      ok: false,
      status: data.status ?? res.status,
      error: data.error || 'Não foi possível validar a conexão com a InfinitePay.',
    };
  }
  return data;
}

export async function createInfinitePayLink(
  input: CreateInfinitePayLinkInput,
): Promise<CreateInfinitePayLinkResult> {
  const res = await fetch('/api/payments/infinitepay/create-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  if (!isJsonResponse(res) || res.status === 404) {
    throw new Error(
      'Endpoint /api/payments/infinitepay/create-link indisponível. Verifique se as funções /api estão ativas na Vercel ou no servidor Express.',
    );
  }

  const data = (await res.json().catch(() => ({}))) as Partial<CreateInfinitePayLinkResult> & {
    error?: string;
  };

  if (!res.ok) {
    throw new Error(
      data.error || 'Não foi possível gerar o link de pagamento InfinitePay.',
    );
  }

  if (!isSafeHttpsUrl(data.url) || !data.orderNsu) {
    throw new Error('Link de pagamento InfinitePay inválido.');
  }

  return {
    url: data.url,
    orderNsu: data.orderNsu,
    amountCents: Number(data.amountCents ?? 0),
    mode: data.mode === 'full' ? 'full' : 'deposit',
    provider: 'infinitepay',
  };
}

export async function verifyInfinitePayPayment(
  input: VerifyInfinitePayInput,
): Promise<VerifyInfinitePayResult> {
  const res = await fetch('/api/payments/infinitepay/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!isJsonResponse(res) || res.status === 404) {
    return {
      paid: false,
      error:
        'Endpoint /api/payments/infinitepay/verify indisponível. Verifique se as funções /api estão ativas na Vercel ou no servidor Express.',
    };
  }
  const data = (await res.json().catch(() => ({}))) as VerifyInfinitePayResult;
  if (!res.ok) {
    return {
      paid: false,
      error: data.error || 'Não foi possível verificar o pagamento InfinitePay.',
    };
  }
  return data;
}
