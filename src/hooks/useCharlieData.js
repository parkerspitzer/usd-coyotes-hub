import { useEffect, useState } from 'react';

const FILES = {
  mbb: '/data/charlie/mbb-2026-27.json',
  wbb: '/data/charlie/wbb-2026-27.json',
  mbbLogs: '/data/charlie/mbb-2026-27-gamelogs.json',
  wbbLogs: '/data/charlie/wbb-2026-27-gamelogs.json',
  football: '/data/charlie/football-2026.json',
  cards: '/data/charlie/cards.json',
};

const pending = new Map();

function loadJson(url) {
  if (!pending.has(url)) {
    pending.set(
      url,
      fetch(url, { cache: 'no-cache' })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
    );
  }
  return pending.get(url);
}

/**
 * Charlie's nightly files. The site's ESPN/Sidearm pipeline is unchanged.
 * A failed file leaves that slot null; the rest of the sport view still renders.
 */
export function useCharlieData() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all(Object.values(FILES).map((url) => loadJson(url)))
      .then((rows) => {
        if (cancelled) return;
        const keys = Object.keys(FILES);
        const next = {};
        keys.forEach((key, index) => {
          next[key] = rows[index];
        });
        setData(next);
        setError(keys.some((key) => next[key] == null));
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { charlie: data, charlieError: error, charlieReady: data != null };
}
