const baseUrl = (import.meta.env.VITE_API_URL || 'https://campusconnect-s4mi.onrender.com').replace(/\/$/, '');

export async function api(path, options = {}) {
  let response;
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (options.body !== undefined && options.body !== null && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
    });
  } catch {
    throw new Error('Cannot reach CampusConnect right now. Check your connection and try again.');
  }
  const raw = await response.text();
  let data = {};
  if (raw) {
    try { data = JSON.parse(raw); }
    catch { data = { error: raw.slice(0, 240) }; }
  }
  if (!response.ok) throw new Error(data.error || data.message || `Request failed (${response.status})`);
  return data;
}

export const eventDate = (event) => event.event_date || event.date || event.starts_at || '';
export const eventPlace = (event) => event.location || event.venue || '';
export const eventOpen = (event) => !['closed', 'cancelled', 'canceled'].includes(String(event.status || '').toLowerCase()) && event.is_open !== false;
