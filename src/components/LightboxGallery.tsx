import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon, X } from 'lucide-react';

interface SafeHotelImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  loading?: 'lazy' | 'eager';
}

export const SafeHotelImage: React.FC<SafeHotelImageProps> = ({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackTitle,
  loading = 'lazy',
}) => {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div className="w-full h-full bg-[#F3F1EA] flex flex-col items-center justify-center p-4 text-center text-[#525C56]">
        <ImageIcon className="w-7 h-7 mb-2 text-[#1B6BB0]/60" />
        <span className="text-xs font-medium text-[#18201B]">{fallbackTitle || alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
};

interface LightboxGalleryProps {
  images: { url: string; title?: string; caption?: string }[];
  initialIndex: number;
  onClose: () => void;
}

export const LightboxGallery: React.FC<LightboxGalleryProps> = ({
  images,
  initialIndex,
  onClose,
}) => {
  const [index, setIndex] = useState(Math.max(0, Math.min(initialIndex, images.length - 1)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % images.length);
      if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + images.length) % images.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [images.length, onClose]);

  if (images.length === 0) return null;
  const active = images[index];

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/90 flex flex-col justify-between p-4 sm:p-6"
    >
      <div className="flex items-center justify-between text-white">
        <div className="text-sm">
          <span className="font-medium">{active.title || 'Hotel Ananda Pashupati'}</span>
          <span className="text-white/60 ml-3 font-mono text-xs tabular-nums">
            {index + 1} / {images.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close gallery"
          className="p-2 rounded-md bg-white/10 hover:bg-white/20 text-white cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="relative flex-1 flex items-center justify-center my-4 min-h-0">
        {images.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((i) => (i - 1 + images.length) % images.length)}
            aria-label="Previous photo"
            className="absolute left-2 sm:left-4 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        <img
          src={active.url}
          alt={active.title || 'Hotel photo'}
          referrerPolicy="no-referrer"
          className="max-h-full max-w-full object-contain rounded-lg"
        />

        {images.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((i) => (i + 1) % images.length)}
            aria-label="Next photo"
            className="absolute right-2 sm:right-4 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-white cursor-pointer"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      <div className="space-y-3">
        {active.caption && (
          <p className="text-center text-xs text-white/80">{active.caption}</p>
        )}
        {images.length > 1 && (
          <div className="flex justify-center gap-2 overflow-x-auto py-1">
            {images.map((img, i) => (
              <button
                key={`${img.url}-${i}`}
                type="button"
                onClick={() => setIndex(i)}
                className={`w-16 h-11 rounded overflow-hidden border-2 shrink-0 cursor-pointer transition-opacity ${
                  i === index ? 'border-[#38A333] opacity-100' : 'border-transparent opacity-50 hover:opacity-80'
                }`}
              >
                <img src={img.url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
