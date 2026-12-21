import { useEffect, useState } from 'react';
import { getDeterministicColor, getInitials, mediaUrl } from './formatUtils.js';

/**
 * Circular Reddit-style avatar or community icon.
 * Renders `/api/media/:fileId` if valid, otherwise falls back to a deterministic colored badge.
 */
export default function Avatar({
  src,
  fileId,
  name = '',
  size = 32,
  kind = 'user', // 'user' | 'community'
  className = '',
  alt,
}) {
  const resolvedSrc = mediaUrl(fileId || src);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedSrc]);

  const dim = typeof size === 'number' ? `${size}px` : size;
  const numericSize = typeof size === 'number' ? size : 32;
  const fontSize = Math.max(10, Math.round(numericSize * (kind === 'community' ? 0.44 : 0.46)));
  const bg = getDeterministicColor(name || kind);
  const label = kind === 'community' ? 'r/' : getInitials(name, 'U');
  const displayLabel = kind === 'community' && numericSize >= 28 ? 'r/' : getInitials(name, kind === 'community' ? 'r' : 'U');
  const finalLabel = kind === 'community' ? (numericSize >= 32 ? 'r/' : getInitials(name, 'r')) : label;

  const baseStyle = {
    width: dim,
    height: dim,
    minWidth: dim,
    minHeight: dim,
  };

  if (resolvedSrc && !imgFailed) {
    return (
      <img
        src={resolvedSrc}
        alt={alt || (name ? `${kind === 'community' ? 'r/' : 'u/'}${name}` : 'Avatar')}
        onError={() => setImgFailed(true)}
        style={baseStyle}
        className={`rounded-full object-cover select-none bg-bg-pill shrink-0 ${className}`}
        loading="lazy"
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={alt || name || 'Avatar'}
      style={{
        ...baseStyle,
        backgroundColor: bg,
        color: '#FFFFFF',
        fontSize: `${fontSize}px`,
        lineHeight: 1,
      }}
      className={`inline-flex items-center justify-center rounded-full font-bold select-none shrink-0 ${className}`}
    >
      {finalLabel || displayLabel}
    </span>
  );
}
