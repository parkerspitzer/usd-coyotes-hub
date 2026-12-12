import React from 'react';

/**
 * Neutral text placeholders for program / conference identity.
 * Official USD, Summit League, and MVFC marks are intentionally not used.
 */
export const BRAND_ASSETS = {
  paw: {
    label: 'USD',
    kind: 'monogram',
    defaultHeight: 32,
  },
  'coyote-dark': {
    label: 'USD',
    kind: 'watermark',
    defaultHeight: 64,
  },
  'coyote-light': {
    label: 'USD',
    kind: 'watermark',
    defaultHeight: 64,
  },
  wordmark: {
    label: 'Coyotes Analytics',
    kind: 'wordmark',
    defaultHeight: 22,
  },
  'usd-white': {
    label: 'USD',
    kind: 'monogram',
    defaultHeight: 30,
  },
  summit: {
    label: 'Summit League',
    kind: 'league',
    defaultHeight: 24,
  },
  mvfc: {
    label: 'MVFC',
    kind: 'league',
    defaultHeight: 24,
  },
};

export function BrandMark({
  variant = 'paw',
  height,
  width,
  className = '',
  style,
  alt,
  decorative = false,
}) {
  const asset = BRAND_ASSETS[variant] || BRAND_ASSETS.paw;
  const resolvedHeight = height ?? asset.defaultHeight;
  const numericHeight =
    typeof resolvedHeight === 'number' ? resolvedHeight : parseFloat(resolvedHeight) || asset.defaultHeight;
  const isWatermark = asset.kind === 'watermark';
  const isMonogram = asset.kind === 'monogram';

  const fontSize =
    asset.kind === 'wordmark'
      ? Math.max(11, Math.round(numericHeight * 0.72))
      : asset.kind === 'league'
        ? Math.max(10, Math.round(numericHeight * 0.55))
        : isWatermark
          ? Math.max(48, Math.round(numericHeight * 0.42))
          : Math.max(11, Math.round(numericHeight * 0.42));

  const accessibleLabel = decorative ? undefined : alt ?? asset.label;
  const resolvedWidth = width
    ? typeof width === 'number'
      ? `${width}px`
      : width
    : isWatermark
      ? typeof resolvedHeight === 'number'
        ? `${resolvedHeight}px`
        : resolvedHeight
      : 'auto';

  return (
    <span
      role={decorative ? undefined : 'img'}
      aria-label={accessibleLabel}
      aria-hidden={decorative ? 'true' : undefined}
      className={`brand-mark brand-mark--${variant} brand-mark--${asset.kind} ${className}`.trim()}
      style={{
        height: typeof resolvedHeight === 'number' ? `${resolvedHeight}px` : resolvedHeight,
        width: resolvedWidth,
        minWidth: isMonogram
          ? typeof resolvedHeight === 'number'
            ? `${resolvedHeight}px`
            : resolvedHeight
          : undefined,
        fontSize: `${fontSize}px`,
        ...style,
      }}
    >
      {asset.label}
    </span>
  );
}

export default BrandMark;
