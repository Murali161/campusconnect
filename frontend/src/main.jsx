import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, eventDate, eventOpen, eventPlace } from './api';
import './style.css';

const dateText = (value) => {
  if (!value) return 'Date to be announced';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
const initials = (name = 'CampusConnect') => name.split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase();
const newForm = () => ({ title: '', capacity: 40 });

function App() {
  const [role, setRole] = useState(localStorage.getItem('cc_role') || 'Student');
  const [userId, setUserId] = useState(localStorage.getItem('cc_user') || '');
  const [view, setView] = useState('events');
  const [events, setEvents] = useState([]);
  const [myRegs, setMyRegs] = useState([]);
  const [roster, setRoster] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All categories');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(newForm());
  const [activeEvent, setActiveEvent] = useState(null);

  const load = useCallback(async (initial = false) => {
    if (initial) setLoading(true);
    try {
      const list = await api('/api/events');
      const eventList = Array.isArray(list) ? list : [];
      setEvents(eventList);
      const counts = await Promise.all(eventList.map(async event => {
        try { return [event.id, await api(`/api/events/${event.id}/registrations`)]; }
        catch { return [event.id, []]; }
      }));
      setRoster(Object.fromEntries(counts));
      if (userId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
        const registrations = await api(`/api/me/registrations?user_id=${encodeURIComponent(userId)}`);
        setMyRegs(Array.isArray(registrations) ? registrations : []);
      } else setMyRegs([]);
      setError('');
    } catch (err) { setError(err.message); }
    finally { if (initial) setLoading(false); }
  }, [userId]);

  useEffect(() => { load(true); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => load(false), 12000);
    const focus = () => load(false);
    window.addEventListener('focus', focus);
    return () => { clearInterval(timer); window.removeEventListener('focus', focus); };
  }, [load]);
  useEffect(() => { localStorage.setItem('cc_role', role); setView(role === 'Student' ? 'events' : 'manage'); }, [role]);
  useEffect(() => { localStorage.setItem('cc_user', userId); }, [userId]);
  useEffect(() => { if (notice) { const t = setTimeout(() => setNotice(''), 3200); return () => clearTimeout(t); } }, [notice]);

  const validUser = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId);
  const regByEvent = useMemo(() => new Map(myRegs.map(r => [String(r.event_id || r.events?.id), r])), [myRegs]);
  const categories = useMemo(() => ['All categories', ...new Set(events.map(e => e.category).filter(Boolean))], [events]);
  const visibleEvents = useMemo(() => events.filter(e => {
    const owner = e.organizer_id || e.user_id || e.created_by;
    if (role === 'Organizer' && validUser && owner && String(owner) !== userId) return false;
    const match = `${e.title || ''} ${e.description || ''} ${eventPlace(e)} ${e.category || ''}`.toLowerCase().includes(query.toLowerCase());
    return match && (category === 'All categories' || e.category === category);
  }), [events, query, category, role, validUser, userId]);

  const refreshRoster = async (eventId) => {
    try { const people = await api(`/api/events/${eventId}/registrations`); setRoster(old => ({ ...old, [eventId]: people })); }
    catch (err) { setError(err.message); }
  };
  const startCreate = () => { setForm(newForm()); setActiveEvent(null); setModal('event'); };
  const startEdit = (event) => {
    setActiveEvent(event);
    setForm({ title: event.title || '', capacity: event.capacity ?? 40 });
    setModal('event');
  };
  const saveEvent = async (e) => {
    e.preventDefault(); setBusy('save'); setError('');
    try {
      const payload = { title: form.title, capacity: Number(form.capacity), organizer_id: userId, status: activeEvent?.status || 'open' };
      await api(activeEvent ? `/api/events/${activeEvent.id}` : '/api/events', { method: activeEvent ? 'PATCH' : 'POST', body: payload });
      setModal(null); setNotice(activeEvent ? 'Event updated' : 'Event created'); await load(false);
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const register = async (event) => {
    if (!validUser) { setError('Enter a valid user UUID in the top bar to register.'); return; }
    setBusy(event.id); setError('');
    try { await api('/api/registrations', { method: 'POST', body: { user_id: userId, event_id: event.id } }); setNotice('You’re registered. See you there!'); await load(false); }
    catch (err) { setError(err.message); await load(false); }
    finally { setBusy(''); }
  };
  const deregister = async (eventId) => {
    if (!validUser) return;
    setBusy(eventId); setError('');
    try { await api('/api/registrations', { method: 'DELETE', body: { user_id: userId, event_id: eventId } }); setNotice('Registration cancelled'); await load(false); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const toggleClose = async (event) => {
    setBusy(event.id); setError('');
    try { await api(`/api/events/${event.id}`, { method: 'PATCH', body: { status: eventOpen(event) ? 'closed' : 'open' } }); setNotice(eventOpen(event) ? 'Registration closed' : 'Registration reopened'); await load(false); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const deleteEvent = async (event) => {
    if (!window.confirm(`Delete “${event.title}”? This may also remove its registrations.`)) return;
    setBusy(event.id); setError('');
    try { await api(`/api/events/${event.id}`, { method: 'DELETE' }); setNotice('Event deleted'); await load(false); }
    catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };
  const showRoster = async (event) => { setActiveEvent(event); await refreshRoster(event.id); setModal('roster'); };

  const countFor = (id) => roster[id]?.length ?? 0;
  const card = (event, registered = false) => {
    const count = countFor(event.id);
    const capacity = Number(event.capacity) || 0;
    const remaining = Math.max(0, capacity - count);
    const open = eventOpen(event);
    const cover = event.image_url;
    return <article className="event-card" key={event.id}>
      <div className={`event-cover ${cover ? 'with-image' : ''}`} style={cover ? { backgroundImage: `linear-gradient(180deg,transparent,#15122aaa),url(${cover})` } : {}}>
        {!cover && <span className="cover-mark">{(event.category || 'Campus').slice(0, 1).toUpperCase()}</span>}
        <span className="pill cover-pill">{event.category || 'Campus event'}</span>
      </div>
      <div className="card-body">
        <div className="card-date">◷ <span>{eventDate(event) ? dateText(eventDate(event)) : open ? 'Registration is open' : 'Registration is closed'}</span></div>
        <h3>{event.title || 'Untitled event'}</h3>
        <p className="event-desc">{event.description || `Sign up to reserve one of ${capacity || 'the'} available seats.`}</p>
        {eventPlace(event) && <div className="meta-line">⌖ <span>{eventPlace(event)}</span></div>}
        <div className="card-foot"><span className={remaining === 0 ? 'seats full' : 'seats'}>{remaining === 0 ? 'Full' : `${remaining} seats left`}</span><span className="app-count">{count} registered</span></div>
        {role === 'Student' ? <button className={registered ? 'btn btn-muted full-btn' : 'btn btn-primary full-btn'} disabled={busy === event.id || (!registered && (!open || remaining === 0 || !validUser))} onClick={() => registered ? deregister(event.id) : register(event)}>{busy === event.id ? 'Please wait…' : registered ? 'Cancel registration' : !open ? 'Registration closed' : remaining === 0 ? 'Event full' : 'Register now'}</button> : <div className="action-row"><button className="btn btn-outline" onClick={() => showRoster(event)}>Applicants · {count}</button><button className="btn btn-outline" onClick={() => startEdit(event)}>Edit</button><button className="btn btn-quiet" onClick={() => toggleClose(event)}>{open ? 'Close' : 'Reopen'}</button><button aria-label="Delete event" className="btn btn-danger" onClick={() => deleteEvent(event)}>Delete</button></div>}
      </div>
    </article>;
  };

  return <div className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-icon">✣</div><span>Campus<span className="brand-light">Connect</span></span></div>
      <nav className="nav-links">{role === 'Student' ? <><button className={view === 'events' ? 'nav active' : 'nav'} onClick={() => setView('events')}>Discover events</button><button className={view === 'mine' ? 'nav active' : 'nav'} onClick={() => setView('mine')}>My registrations <span className="nav-count">{myRegs.length}</span></button></> : <><button className={view === 'manage' ? 'nav active' : 'nav'} onClick={() => setView('manage')}>Manage events</button><button className={view === 'manage' ? 'nav' : 'nav active'} onClick={() => setView('manage')}>Applicants</button></>}</nav>
      <div className="top-actions"><div className="role-switch" aria-label="Switch workspace"><button className={role === 'Student' ? 'selected' : ''} onClick={() => setRole('Student')}>Student</button><button className={role === 'Organizer' ? 'selected' : ''} onClick={() => setRole('Organizer')}>Organizer</button></div><input className="user-input" aria-label="Current user UUID" placeholder="Paste your user UUID" value={userId} onChange={e => setUserId(e.target.value.trim())}/><div className="avatar" title="Current user">{initials(role)}</div></div>
    </header>
    <main className="main-content">
      <section className="welcome-row"><div><div className="eyebrow">CAMPUS LIFE, CONNECTED</div><h1>{role === 'Student' ? view === 'mine' ? 'Your registrations' : 'Find your next thing.' : 'Your events, in one place.'}</h1><p>{role === 'Student' ? view === 'mine' ? 'Keep track of the campus moments you signed up for.' : 'Discover workshops, talks, and gatherings happening around campus.' : 'Create experiences and keep your attendee list up to date.'}</p></div>{role === 'Organizer' && <button className="btn btn-primary create-btn" onClick={startCreate}><b>＋</b> Create event</button>}</section>
      {error && <div className="alert error-alert"><span>{error}</span><button onClick={() => setError('')}>×</button></div>}
      {!validUser && <div className="identity-note"><span>ⓘ</span><div><b>Choose your campus user</b><p>Paste the UUID for a row in your existing <code>users</code> table. This demo switches users without signing in.</p></div></div>}
      {role === 'Student' && view === 'events' && <div className="filters"><label className="search-box"><span>⌕</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search events, places, topics…"/></label><select value={category} onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c}>{c}</option>)}</select><span className="results-count">{visibleEvents.length} {visibleEvents.length === 1 ? 'event' : 'events'}</span></div>}
      {loading ? <div className="loading"><span className="spinner"/>Loading events…</div> : (role === 'Student' && view === 'mine' ? <section className="event-grid">{myRegs.length ? myRegs.map(r => { const event = r.events || events.find(e => String(e.id) === String(r.event_id)); return event ? card(event, true) : null; }) : <div className="empty-state"><div>♧</div><h2>No registrations yet</h2><p>When you register for an event, it’ll show up here.</p><button className="btn btn-primary" onClick={() => setView('events')}>Explore events</button></div>}</section> : <section className="event-grid">{visibleEvents.map(e => card(e, regByEvent.has(String(e.id))))}{!visibleEvents.length && <div className="empty-state"><div>⌕</div><h2>{events.length ? 'No events match that search' : 'No events yet'}</h2><p>{role === 'Organizer' ? 'Create your first campus event to get started.' : 'Try a different search, or check back soon.'}</p>{role === 'Organizer' && <button className="btn btn-primary" onClick={startCreate}>Create event</button>}</div>}</section>)}
      <footer>CampusConnect <span>·</span> Bringing campus together, one event at a time.</footer>
    </main>
    {notice && <div className="toast">✓ {notice}</div>}
    {modal === 'event' && <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && setModal(null)}><section className="modal"><button className="modal-close" onClick={() => setModal(null)}>×</button><div className="eyebrow">ORGANIZER STUDIO</div><h2>{activeEvent ? 'Edit event' : 'Create an event'}</h2><p className="modal-intro">Set an event name and the number of seats available.</p><form onSubmit={saveEvent} className="event-form"><label>Event title<input required maxLength="120" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. Spring Robotics Demo Day"/></label><label>Seat capacity<input required min={Math.max(1, countFor(activeEvent?.id))} type="number" value={form.capacity} onChange={e => setForm({ ...form, capacity: e.target.value })}/><span className="form-help">{activeEvent ? `${countFor(activeEvent.id)} students are registered.` : 'Students can register until all seats are taken.'}</span></label><div className="form-actions"><button type="button" className="btn btn-outline" onClick={() => setModal(null)}>Cancel</button><button disabled={busy === 'save'} className="btn btn-primary">{busy === 'save' ? 'Saving…' : activeEvent ? 'Save changes' : 'Publish event'}</button></div></form></section></div>}
    {modal === 'roster' && <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && setModal(null)}><section className="modal roster-modal"><button className="modal-close" onClick={() => setModal(null)}>×</button><div className="eyebrow">ATTENDEE LIST</div><h2>{activeEvent?.title}</h2><p className="modal-intro">{countFor(activeEvent?.id)} registered · capacity {activeEvent?.capacity ?? '—'}</p><div className="roster-list">{(roster[activeEvent?.id] || []).length ? roster[activeEvent.id].map((r, i) => <div className="roster-person" key={r.id || i}><div className="person-avatar">{initials(r.users?.email || 'Student')}</div><div><b>{r.users?.name || r.users?.full_name || r.users?.email || `Student ${i + 1}`}</b><span>{r.users?.email || r.user_id}</span></div><span className="reg-status">Registered</span></div>) : <div className="empty-roster">No students have registered yet.</div>}</div><button className="btn btn-outline roster-refresh" onClick={() => refreshRoster(activeEvent?.id)}>Refresh list</button></section></div>}
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
