// Auth token is kept strictly in JS memory (never localStorage/sessionStorage)
let authBearerToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authBearerToken = token;
}

export function getAuthToken(): string | null {
  return authBearerToken;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (authBearerToken) {
    headers.Authorization = `Bearer ${authBearerToken}`;
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  let data: Record<string, unknown> = {};
  const rawText = await response.text();
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (response.ok) {
        throw new Error('Unexpected non-JSON response from server.');
      }
    }
  }
  if (!response.ok) {
    const errObj = data?.error as { message?: string } | undefined;
    const message = errObj?.message || (typeof data?.message === 'string' ? data.message : '') || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchKycImagePreview(guestId: number, side: 'front' | 'back'): Promise<string | null> {
  try {
    const res = await apiRequest<{ previewUrl: string }>(`/api/v1/admin/guests/${guestId}/kyc-preview/${side}`);
    return res.previewUrl || null;
  } catch {
    return null;
  }
}

export async function fetchKycImageBlob(guestId: number, side: 'front' | 'back'): Promise<Blob | null> {
  try {
    const response = await fetch(`/api/v1/admin/guests/${guestId}/kyc-image/${side}`, {
      headers: authBearerToken ? { Authorization: `Bearer ${authBearerToken}` } : {},
    });
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    return null;
  }
}
