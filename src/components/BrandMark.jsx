import React from 'react';

export const BRAND_ASSETS = {
  paw: {
    src: '/brand/sd-paw.svg',
    alt: 'University of South Dakota Coyotes SD Paw',
    defaultHeight: 32,
  },
  'coyote-dark': {
    src: '/brand/coyote-head-dark.png',
    alt: 'USD Coyotes Athletics Mark',
    defaultHeight: 64,
  },
  'coyote-light': {
    src: '/brand/coyote-head-light.png',
    alt: 'USD Coyotes Athletics Mark',
    defaultHeight: 64,
  },
  wordmark: {
    src: '/brand/we-are-south-dakota.svg',
    alt: 'We Are South Dakota',
    defaultHeight: 22,
  },
  'usd-white': {
    src: '/brand/usd-wordmark-white.svg',
    alt: 'University of South Dakota',
    defaultHeight: 30,
  },
  summit: {
    src: '/brand/summit-league.svg',
    alt: 'The Summit League',
    defaultHeight: 24,
  },
  mvfc: {
    src: '/brand/mvfc-valley.png',
    alt: 'Missouri Valley Football Conference',
    defaultHeight: 24,
  },
};

/**
 * Official University of South Dakota Coyotes & conference brand mark renderer.
 * Uses locally bundled SVG/PNG assets from /public/brand/ for zero network failures.
 */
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

  return (
    <img
      src={asset.src}
      alt={decorative ? '' : alt ?? asset.alt}
      aria-hidden={decorative ? 'true' : undefined}
      draggable={false}
      loading="eager"
      decoding="async"
      className={`brand-mark brand-mark--${variant} ${className}`.trim()}
      style={{
        height: typeof resolvedHeight === 'number' ? `${resolvedHeight}px` : resolvedHeight,
        width: width ? (typeof width === 'number' ? `${width}px` : width) : 'auto',
        display: 'block',
        objectFit: 'contain',
        flexShrink: 0,
        userSelect: 'none',
        ...style,
      }}
    />
  );
}

export default BrandMark;
