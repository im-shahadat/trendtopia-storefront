import { loadStickerCatalog } from './stickerCatalog.js';

// Allow 12s for a request before declaring stock unavailable, within the 60s freshness budget.
export function watchCatalog(mobile, { onCategories, onCatalog, onUnavailable }) {
  let active;
  let timeout;
  let interval;
  let busy = false;
  const cancel = () => {
    clearTimeout(timeout);
    clearInterval(interval);
    active?.abort();
    busy = false;
  };

  async function refresh() {
    if (busy || (mobile && document.hidden)) return;
    active?.abort(); // also stop an outstanding menu from a previous generation
    const request = new AbortController();
    active = request;
    busy = true;
    if (mobile) timeout = setTimeout(() => {
      request.abort();
      busy = false;
      onUnavailable(true);
    }, 12_000);
    try {
      const result = await loadStickerCatalog(request.signal, {
        onCategories: mobile ? onCategories : undefined,
      });
      if (!request.signal.aborted) {
        if (result.categories) onCategories(result.categories);
        onCatalog(result);
      }
    } catch {
      if (!request.signal.aborted) onUnavailable(true);
    } finally {
      if (active === request) {
        clearTimeout(timeout);
        busy = false;
      }
    }
  }

  function hide() {
    cancel();
    onUnavailable(false);
  }
  function resume() {
    if (document.hidden || busy) return;
    clearInterval(interval);
    interval = setInterval(refresh, 45_000);
    refresh();
  }
  const visibility = () => document.hidden ? hide() : resume();
  const restored = event => { if (event.persisted) resume(); };
  if (!mobile) {
    refresh();
    return cancel;
  }
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', restored);
  window.addEventListener('focus', resume);
  window.addEventListener('online', resume);
  resume();
  return () => {
    cancel();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', restored);
    window.removeEventListener('focus', resume);
    window.removeEventListener('online', resume);
  };
}
