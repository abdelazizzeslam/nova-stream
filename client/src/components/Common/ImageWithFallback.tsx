import React, { useEffect, useState } from 'react';
import { Film, Tv } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { resolveEffectiveProxyBase } from '../../utils/platform';
import { buildProxiedUrl } from '../../utils/xtream';

interface ImageWithFallbackProps {
  src?: string;
  alt: string;
  kind?: 'live' | 'vod' | 'series';
  className?: string;
}

export const ImageWithFallback: React.FC<ImageWithFallbackProps> = ({
  src,
  alt,
  kind = 'vod',
  className = '',
}) => {
  const useStreamProxy = useAppStore((s) => s.useStreamProxy);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const finalSrc =
    src && !failed
      ? /^https?:\/\//i.test(src) && useStreamProxy
        ? buildProxiedUrl(src, true, resolveEffectiveProxyBase(customProxyBase))
        : src
      : '';

  if (!finalSrc || failed) {
    const Icon = kind === 'live' ? Tv : Film;
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-800/90 to-slate-950/90 text-cyan-400/70 ${className}`}
        aria-label={alt}
      >
        <Icon className="w-8 h-8 opacity-75" />
      </div>
    );
  }

  return (
    <img
      src={finalSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
