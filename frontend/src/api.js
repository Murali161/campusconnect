const baseUrl = (import.meta.env.VITE_API_URL || 'https://campusconnect-s4mi.onrender.com').replace(/\/$/, '');
let requestSequence = 0;

export async function api(path, options = {}) {
  const { timeoutMs = 60000, ...fetchOptions } = options;
  const requestId = ++requestSequence;
  const controller = new AbortController();
  let response;
  let data = {};
  const headers = { Accept: 'application/json', ...(fetchOptions.headers || {}) };
  if (fetchOptions.body !== undefined && fetchOptions.body !== null && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }
  const slowTimer = window.setTimeout(() => window.dispatchEvent(new CustomEvent('cc:request-slow', { detail: requestId })), 3000);
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
      body: fetchOptions.body && typeof fetchOptions.body !== 'string' ? JSON.stringify(fetchOptions.body) : fetchOptions.body,
    });
    const raw = await response.text();
    if (raw) {
      try { data = JSON.parse(raw); }
      catch { data = { error: raw.slice(0, 240) }; }
    }
  } catch (err) {
    if (err.name === 'AbortError') throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds. Please try again.`);
    throw new Error('Cannot reach CampusConnect right now. Check your connection and try again.');
  } finally {
    window.clearTimeout(slowTimer);
    window.clearTimeout(timeout);
    window.dispatchEvent(new CustomEvent('cc:request-done', { detail: requestId }));
  }
  if (!response.ok) throw new Error(data.error || data.message || `Request failed (${response.status})`);
  return data;
}

export const eventDate = (event) => event.event_date || event.date || event.starts_at || '';
export const eventPlace = (event) => event.location || event.venue || '';
export const eventOpen = (event) => !['closed', 'cancelled', 'canceled'].includes(String(event.status || '').toLowerCase()) && event.is_open !== false;
