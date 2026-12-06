import React, { useEffect, useState } from 'react';
import { ensureImageCached } from '../../lib/imageCache';

const FALLBACK_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#E6F4F0"/><rect x="30" y="34" width="60" height="52" rx="10" fill="#CAEAD6"/><path d="M44 68l12-14 10 11 8-9 12 12H44z" fill="#166534"/></svg>'
  );

interface CachedImageProps {
  src: string;
  alt: string;
  className?: string;
}

export const CachedImage: React.FC<CachedImageProps> = ({ src, alt, className = '' }) => {
  const [failed, setFailed] = useState(false);
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    setFailed(false);
    setRetried(false);
    if (src && !src.startsWith('data:')) {
      void ensureImageCached(src);
    }
  }, [src]);

  const effectiveSrc = !src || failed
    ? FALLBACK_SVG
    : retried
      ? `${src}${src.includes('?') ? '&' : '?'}v=2`
      : src;

  const handleError = () => {
    if (!retried && src && !src.startsWith('data:')) {
      setRetried(true);
      return;
    }
    setFailed(true);
  };

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={handleError}
      className={className}
    />
  );
};
