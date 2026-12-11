import React from 'react';
import StatTerm from './StatTerm.jsx';

const TONE_MAP = {
  positive: 'insight-card--positive',
  strength: 'insight-card--positive',
  negative: 'insight-card--negative',
  warning: 'insight-card--negative',
  risk: 'insight-card--negative',
  caution: 'insight-card--caution',
  watch: 'insight-card--caution',
  brand: 'insight-card--brand',
  neutral: 'insight-card--neutral',
  info: 'insight-card--neutral',
};

/**
 * Architectural USD Coyotes season takeaway callout card.
 * Uses restrained 3px left accents (Coyote Red, Obsidian, Pewter) with zero rainbow clutter.
 * Accepts both explicit props or an `insight` object directly from analytics engines.
 */
export default function InsightCard({
  insight,
  sport,
  title,
  body,
  summary,
  metric,
  metricLabel,
  category,
  tag,
  tone,
  evidence,
  detail,
}) {
  const src = insight || {};
  const resolvedTitle = title ?? src.title ?? src.headline ?? 'Key Takeaway';
  const resolvedBody = body ?? summary ?? src.body ?? src.summary ?? src.description ?? '';
  const resolvedMetric = metric ?? src.metric ?? src.value ?? null;
  const resolvedMetricLabel = metricLabel ?? src.metricLabel ?? src.unit ?? '';
  const resolvedCategory = category ?? tag ?? src.category ?? src.tag ?? src.type ?? '';
  const resolvedTone = String(tone ?? src.tone ?? src.severity ?? 'brand').toLowerCase();
  const resolvedEvidence = evidence ?? detail ?? src.evidence ?? src.detail ?? '';

  const cardClass = TONE_MAP[resolvedTone] || TONE_MAP.brand;

  return (
    <article className={`insight-card ${cardClass}`}>
      <div className="insight-card__top">
        <div className="insight-card__head">
          {resolvedCategory && <span className="insight-card__eyebrow">{resolvedCategory}</span>}
          <h3 className="insight-card__title">{resolvedTitle}</h3>
        </div>
        {resolvedMetric !== null && resolvedMetric !== undefined && (
          <div className="insight-card__metric-block">
            <div className="insight-card__metric">{resolvedMetric}</div>
            {resolvedMetricLabel && (
              <div className="kicker" style={{ fontSize: '0.62rem', marginTop: '3px' }}>
                <StatTerm term={resolvedMetricLabel} sport={sport}>
                  {resolvedMetricLabel}
                </StatTerm>
              </div>
            )}
          </div>
        )}
      </div>

      {resolvedBody && <p className="insight-card__body">{resolvedBody}</p>}

      {resolvedEvidence && (
        <div className="insight-card__footer">
          <span>{resolvedEvidence}</span>
        </div>
      )}
    </article>
  );
}
