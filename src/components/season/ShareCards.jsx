import { useEffect, useId, useState } from 'react';

export default function ShareCards({ cards = [], title = 'Share cards' }) {
  const titleId = useId();
  const [active, setActive] = useState(null);

  useEffect(() => {
    if (!active) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setActive(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  if (!cards.length) return null;

  return (
    <section className="desk-block" aria-labelledby={titleId}>
      <div className="desk-block__head">
        <h3 id={titleId} className="panel__title">
          {title}
        </h3>
        <p className="desk-block__note">X-ready PNGs from the nightly cards. Open one to view it full size, then download.</p>
      </div>
      <div className="desk-cards">
        {cards.map((card) => (
          <button key={card.file} type="button" className="desk-cards__item" onClick={() => setActive(card)}>
            <img src={card.file} alt="" width={card.width} height={card.height} />
            <span>{card.title}</span>
          </button>
        ))}
      </div>
      {active && (
        <div className="desk-card-lightbox" role="presentation" onClick={() => setActive(null)}>
          <div
            className="desk-card-lightbox__panel"
            role="dialog"
            aria-modal="true"
            aria-label={active.title}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="desk-card-lightbox__bar">
              <strong>{active.title}</strong>
              <div className="desk-card-lightbox__actions">
                <a href={active.file} download={active.file.split('/').pop()}>
                  Download PNG
                </a>
                <button type="button" className="btn btn--sm btn--ink" onClick={() => setActive(null)}>
                  Close
                </button>
              </div>
            </div>
            <img src={active.file} alt={active.alt || active.title} />
          </div>
        </div>
      )}
    </section>
  );
}
