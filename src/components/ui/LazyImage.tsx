import { useState } from 'react';
import { cn } from '@/lib/utils';

interface LazyImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'loading'> {
  /** Optional explicit aspect ratio so reserved space prevents layout shift */
  aspectRatio?: number;
  /** Wrapper class for sizing/rounding */
  wrapperClassName?: string;
}

/**
 * Responsive, lazy-loaded image with a soft placeholder until ready.
 * Reserves space (aspect-ratio or 100%) so the layout doesn't jump.
 */
const LazyImage = ({
  src,
  alt = '',
  className,
  wrapperClassName,
  aspectRatio,
  sizes = '(max-width: 640px) 90vw, 600px',
  ...rest
}: LazyImageProps) => {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-muted/40',
        wrapperClassName
      )}
      style={aspectRatio ? { aspectRatio: String(aspectRatio) } : undefined}
    >
      {!loaded && !errored && (
        <div className="absolute inset-0 animate-pulse bg-muted/60" aria-hidden="true" />
      )}
      {!errored && (
        <img
          {...rest}
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          sizes={sizes}
          onLoad={() => setLoaded(true)}
          onError={() => setErrored(true)}
          className={cn(
            'h-full w-full transition-opacity duration-300',
            loaded ? 'opacity-100' : 'opacity-0',
            className
          )}
        />
      )}
      {errored && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">
          Image unavailable
        </div>
      )}
    </div>
  );
};

export default LazyImage;