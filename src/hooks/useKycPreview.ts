import { useState, useEffect, useCallback } from 'react';
import { fetchKycImagePreview } from '../lib/api';

export function useKycPreview(guestId: number | null, side: 'front' | 'back', fallbackUrl?: string | null) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = useCallback(async () => {
    if (!guestId) return;
    setLoading(true);
    setError(null);
    try {
      const url = await fetchKycImagePreview(guestId, side);
      setPreviewUrl(url || fallbackUrl || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load KYC preview');
      setPreviewUrl(fallbackUrl || null);
    } finally {
      setLoading(false);
    }
  }, [guestId, side, fallbackUrl]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  return { previewUrl, loading, error, refresh: loadPreview };
}