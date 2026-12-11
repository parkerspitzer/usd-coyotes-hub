/**
 * Runtime feature flags.
 *
 * SYNC_ENABLED controls the live Sync / Import UI that talks to pipeline/server.py.
 * - Local dev (`npm run dev`): enabled.
 * - Public production build (Vercel): disabled. Data is refreshed by the scheduled
 *   GitHub Action, which commits public/data/*.json and triggers a redeploy.
 * - Set VITE_ENABLE_SYNC=true at build time to force it on (e.g. a private host
 *   running the sync server alongside the site).
 */
export const SYNC_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_SYNC === 'true';
