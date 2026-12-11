import React, { useEffect, useState } from 'react';

/**
 * Extract 1-2 clean uppercase initials from a player name.
 */
function getInitials(name) {
  if (!name || typeof name !== 'string') return 'SD';
  const parts = name
    .replace(/[^a-zA-Z\s'-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'SD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatJersey(jersey) {
  if (jersey === null || jersey === undefined) return '';
  const cleaned = String(jersey).replace(/^#+/, '').trim();
  return cleaned ? `#${cleaned}` : '';
}

/**
 * Broadcast-grade athletic player headshot avatar with guaranteed zero-broken-image fallback.
 *
 * Props:
 * - src: string | null (headshot URL from ESPN or GoYotes Sidearm)
 * - name: string (player display name)
 * - jersey: string | number | null (optional jersey number for fallback badge)
 * - size: number (diameter in px, default 36)
 * - team: 'usd' | 'opp' (brand palette for ring and monogram fallback)
 * - className: string (optional extra class)
 * - style: React.CSSProperties (optional style overrides)
 */
export default function PlayerAvatar({
  src,
  name = '',
  jersey = null,
  size = 36,
  team = 'usd',
  className = '',
  style,
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const numericSize = Number(size) || 36;
  const isUsd = team !== 'opp';
  const rawSrc = typeof src === 'string' ? src.trim() : '';
  const cleanSrc = rawSrc
    ? rawSrc.startsWith('//')
      ? `https:${rawSrc}`
      : rawSrc
    : null;
  const showImage = Boolean(cleanSrc) && !imgFailed;

  const jerseyLabel = formatJersey(jersey);
  const initials = getInitials(name);
  const fallbackText = jerseyLabel && jerseyLabel.length <= 4 ? jerseyLabel : initials;

  const fontSize =
    numericSize >= 64
      ? fallbackText.startsWith('#')
        ? Math.round(numericSize * 0.34)
        : Math.round(numericSize * 0.33)
      : numericSize >= 44
      ? Math.round(numericSize * 0.34)
      : Math.max(10, Math.round(numericSize * 0.34));

  const ringColor = isUsd ? 'rgba(173, 0, 0, 0.72)' : 'rgba(110, 115, 123, 0.45)';
  const fallbackBg = isUsd
    ? 'linear-gradient(145deg, #1b1d22 0%, #0b0b0d 62%, #590005 100%)'
    : 'linear-gradient(145deg, #585d66 0%, #3a3e46 100%)';
  const photoBg = isUsd
    ? 'linear-gradient(180deg, #f3f4f7 0%, #e4e7ed 100%)'
    : 'linear-gradient(180deg, #eef0f4 0%, #dfe3ea 100%)';

  const containerStyle = {
    width: `${numericSize}px`,
    height: `${numericSize}px`,
    minWidth: `${numericSize}px`,
    minHeight: `${numericSize}px`,
    borderRadius: '999px',
    overflow: 'hidden',
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    background: showImage ? photoBg : fallbackBg,
    border: `${numericSize >= 56 ? 2 : 1.5}px solid ${ringColor}`,
    boxSizing: 'border-box',
    userSelect: 'none',
    verticalAlign: 'middle',
    ...style,
  };

  return (
    <span
      className={`player-avatar player-avatar--${isUsd ? 'usd' : 'opp'} ${className}`.trim()}
      style={containerStyle}
      title={name ? `${name}${jerseyLabel ? ` (${jerseyLabel})` : ''}` : undefined}
      aria-label={name ? `${name} headshot` : 'Player avatar'}
    >
      {showImage ? (
        <img
          src={cleanSrc}
          alt={name || 'Player headshot'}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          onLoad={(e) => {
            if (!e.currentTarget.naturalWidth || !e.currentTarget.naturalHeight) {
              setImgFailed(true);
            }
          }}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            objectFit: 'cover',
            objectPosition: 'top center',
          }}
        />
      ) : (
        <span
          aria-hidden="true"
          style={{
            fontFamily: fallbackText.startsWith('#')
              ? 'var(--font-mono, monospace)'
              : 'var(--font-display, sans-serif)',
            fontSize: `${fontSize}px`,
            fontWeight: 700,
            letterSpacing: fallbackText.startsWith('#') ? '-0.02em' : '0.04em',
            lineHeight: 1,
            color: '#ffffff',
            textTransform: 'uppercase',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {fallbackText}
        </span>
      )}
    </span>
  );
}
