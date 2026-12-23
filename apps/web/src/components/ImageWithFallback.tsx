import { useState } from 'react';
import { Icon } from './ui';

interface ImageWithFallbackProps {
  src?: string | null;
  alt: string;
  loading?: 'eager' | 'lazy';
  missingText?: string;
  failedText?: string;
  compact?: boolean;
  /** Ô quá nhỏ cho chữ: chỉ hiện icon, chữ nằm trong tooltip và aria-label. */
  iconOnly?: boolean;
}

export function ImageWithFallback({
  src,
  alt,
  loading = 'lazy',
  missingText = 'Chưa có ảnh',
  failedText = 'Ảnh đang được cập nhật',
  compact = false,
  iconOnly = false,
}: ImageWithFallbackProps) {
  const [failedSource, setFailedSource] = useState<string>();
  const source = src?.trim();
  const failed = source !== undefined && failedSource === source;

  if (!source || failed) {
    const fallbackText = failed ? failedText : missingText;
    return (
      <span
        className={compact ? 'product-image-fallback is-compact' : 'product-image-fallback'}
        role={alt ? 'img' : undefined}
        aria-label={alt ? `${alt}. ${fallbackText}` : undefined}
        aria-hidden={alt ? undefined : true}
        title={iconOnly ? fallbackText : undefined}
      >
        <Icon name="spark" size={compact || iconOnly ? 17 : 25} />
        {!iconOnly && <span>{fallbackText}</span>}
      </span>
    );
  }

  return (
    <img
      className="product-image"
      src={source}
      alt={alt}
      loading={loading}
      decoding="async"
      onError={() => setFailedSource(source)}
    />
  );
}
