import React, { useCallback, useEffect, useMemo, useState } from 'react';

const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const adminEmail = import.meta.env.VITE_ADMIN_EMAIL || 'gregoriomatrix@gmail.com';
const blankProduct = { id: '', name: '', category: '', kind: 'elaborado', description: '', image: '/limpiaya-logo.webp', price: '', active: true, sort_order: 0 };
const blankService = { id: '', name: '', category: '', description: '', image: '/images/limpieza-general.webp', active: true, sort_order: 0 };
const sections = [
  { id: 'overview', label: 'Resumen', icon: '▦' },
  { id: 'inquiries', label: 'Solicitudes', icon: '▤' },
  { id: 'services', label: 'Servicios', icon: '✳' },
  { id: 'products', label: 'Productos', icon: '▣' },
  { id: 'customers', label: 'Clientes', icon: '♙' },
];
const statuses = { new: 'Nueva', contacted: 'Contactada', quoted: 'Cotizada', closed: 'Cerrada' };

function slug(value) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
function dateLabel(value) { return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)); }

export default function AdminPortal() {
  const [token, setToken] = useState(() => sessionStorage.getItem('limpiaya-admin-token') || '');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [section, setSection] = useState('overview');
  const [products, setProducts] = useState([]);
  const [services, setServices] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [form, setForm] = useState(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const api = useCallback(async (path, options = {}) => {
    const response = await fetch(`${apiBase}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
    const data = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.detail || 'No se pudo completar la operación.');
    return data;
  }, [token]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [p, s, i, c] = await Promise.all([
        api('/v1/admin/products'), api('/v1/admin/services'),
        api('/v1/admin/inquiries?limit=100'), api('/v1/admin/customers?limit=100'),
      ]);
      setProducts(p); setServices(s); setInquiries(i); setCustomers(c); setMessage('');
    } catch (error) {
      if (error.message.includes('Sesión')) { sessionStorage.removeItem('limpiaya-admin-token'); setToken(''); }
      setMessage(error.message);
    } finally { setLoading(false); }
  }, [api]);

  useEffect(() => { if (token && apiBase) refresh(); }, [token, refresh]);

  async function requestCode(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try { await api('/v1/admin/auth/request-code', { method: 'POST', body: JSON.stringify({ email: adminEmail }) }); setCodeSent(true); setMessage('Si el correo está autorizado, el código llegará en unos minutos. Vence en 10 minutos.'); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function verifyCode(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try { const data = await api('/v1/admin/auth/verify-code', { method: 'POST', body: JSON.stringify({ email: adminEmail, code }) }); sessionStorage.setItem('limpiaya-admin-token', data.access_token); setToken(data.access_token); setCode(''); setMessage(''); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function saveCatalogItem(event) {
    event.preventDefault(); if (!form) return;
    setBusy(true); setMessage('');
    const type = form.type;
    const payload = { ...form, id: slug(form.id || form.name), ...(type === 'product' ? { price: form.price === '' ? null : Number(form.price) } : {}), sort_order: Number(form.sort_order) };
    delete payload.type; delete payload.editing;
    try {
      await api(type === 'product' ? `/v1/admin/products${form.editing ? `/${encodeURIComponent(form.id)}` : ''}` : `/v1/admin/services${form.editing ? `/${encodeURIComponent(form.id)}` : ''}`, { method: form.editing ? 'PUT' : 'POST', body: JSON.stringify(payload) });
      setForm(null); await refresh(); setMessage(type === 'product' ? 'Producto guardado correctamente.' : 'Servicio guardado correctamente.');
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function archiveItem(type, item) {
    if (!window.confirm(`¿Desactivar “${item.name}”?`)) return;
    setBusy(true); setMessage('');
    try { await api(`/v1/admin/${type}/${encodeURIComponent(item.id)}`, { method: 'DELETE' }); await refresh(); setMessage('Elemento desactivado.'); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function changeStatus(item, nextStatus) {
    setBusy(true); setMessage('');
    try { const updated = await api(`/v1/admin/inquiries/${item.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) }); setInquiries((current) => current.map((row) => row.id === updated.id ? updated : row)); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  function signOut() { sessionStorage.removeItem('limpiaya-admin-token'); setToken(''); setCodeSent(false); setCode(''); setProducts([]); setServices([]); setInquiries([]); setCustomers([]); setMessage(''); }

  const newCount = inquiries.filter((item) => item.status === 'new').length;
  const activeProducts = products.filter((item) => item.active).length;
  const activeServices = services.filter((item) => item.active).length;
  const visibleInquiries = useMemo(() => inquiries.filter((item) => (filter === 'all' || item.status === filter) && `${item.customer_name} ${item.phone} ${item.service_name} ${item.city}`.toLowerCase().includes(search.toLowerCase())), [inquiries, filter, search]);

  if (!apiBase) return <main className="admin-page"><section className="admin-card admin-login"><p className="eyebrow">Panel privado</p><h1>API local no configurada</h1><p>Define <code>VITE_API_BASE_URL=http://127.0.0.1:8000</code> en <code>.env.local</code> e inicia la API para continuar.</p></section></main>;
  if (!token) return <main className="admin-page admin-login-page"><a href="/" className="admin-brand">Limpiaya <span>Administración</span></a><section className="admin-card admin-login"><div className="admin-login-mark">L</div><p className="eyebrow">ESPACIO DE TRABAJO PRIVADO</p><h1>Te damos la bienvenida</h1><p>Accede al centro de operaciones de Limpiaya. Enviaremos un código de un solo uso a:</p><strong>{adminEmail}</strong>
    {!codeSent ? <form onSubmit={requestCode}><button className="button button-primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código seguro'} <span>→</span></button></form> : <form onSubmit={verifyCode}><label>Código de 6 dígitos<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label><button className="button button-primary" disabled={busy || code.length !== 6}>{busy ? 'Verificando…' : 'Iniciar sesión'}</button><button type="button" className="admin-link-button" onClick={() => { setCodeSent(false); setCode(''); setMessage(''); }}>Solicitar otro código</button></form>}{message && <p className="admin-message" role="status">{message}</p>}</section></main>;

  const title = sections.find((item) => item.id === section)?.label || 'Resumen';
  const catalogType = section === 'services' ? 'service' : 'product';
  const catalogItems = section === 'services' ? services : products;
  const catalogLabel = section === 'services' ? 'servicio' : 'producto';
  const catalogForm = form?.type === catalogType && section === catalogType + 's';

  return <div className="admin-app">
    <aside className="admin-sidebar"><a href="/" className="admin-side-brand"><span className="admin-brand-mark">L</span><span>limpiaya<small>OPERACIONES</small></span></a><p className="admin-nav-label">GESTIÓN</p><nav>{sections.map((item) => <button key={item.id} type="button" className={`admin-nav-item ${section === item.id ? 'is-active' : ''}`} onClick={() => { setSection(item.id); setForm(null); setSearch(''); setFilter('all'); }}><span className="admin-nav-icon">{item.icon}</span>{item.label}{item.id === 'inquiries' && newCount > 0 && <b>{newCount}</b>}</button>)}</nav><div className="admin-sidebar-bottom"><span className="admin-online-dot" /> Sistema operativo <button type="button" onClick={signOut}>Cerrar sesión</button></div></aside>
    <div className="admin-main"><header className="admin-topbar"><div><span className="admin-breadcrumb">Limpiaya <span>/</span> {title}</span><h1>{section === 'overview' ? 'Centro de operaciones' : title}</h1></div><div className="admin-top-actions"><button type="button" className="admin-refresh" onClick={refresh} disabled={loading} aria-label="Actualizar datos">↻</button><span className="admin-avatar">G</span><div className="admin-user"><strong>Administrador</strong><small>{adminEmail}</small></div><button type="button" className="admin-logout" onClick={signOut}>Salir</button></div></header>
      <main className="admin-content">
        {message && <div className="admin-toast" role="status">{message}<button type="button" onClick={() => setMessage('')}>×</button></div>}
        {section === 'overview' && <>
          <div className="admin-welcome"><div><span className="admin-date">PANEL DE CONTROL</span><h2>Todo en orden, Gregorio.</h2><p>Este es el estado actual de tu negocio y la actividad reciente.</p></div><button type="button" className="admin-primary-action" onClick={() => setSection('inquiries')}>Ver solicitudes <span>→</span></button></div>
          <div className="admin-stat-grid"><Stat label="Solicitudes recibidas" value={inquiries.length} note={`${newCount} pendientes de revisar`} icon="▤" tone="blue"/><Stat label="Servicios publicados" value={activeServices} note={`${services.length} en el catálogo`} icon="✳" tone="green"/><Stat label="Productos activos" value={activeProducts} note={`${products.length} en el catálogo`} icon="▣" tone="amber"/><Stat label="Clientes registrados" value={customers.length} note="Contactos en tu base" icon="♙" tone="purple"/></div>
          <section className="admin-panel"><div className="admin-panel-heading"><div><h2>Solicitudes recientes</h2><p>Las últimas consultas que llegaron desde tu sitio.</p></div><button type="button" className="admin-text-action" onClick={() => setSection('inquiries')}>Ver todas <span>→</span></button></div><InquiryTable items={inquiries.slice(0, 5)} onStatus={changeStatus} busy={busy} compact /></section>
          <div className="admin-quick-grid"><QuickCard title="Gestionar servicios" note="Actualiza lo que ofreces a tus clientes" icon="✳" onClick={() => setSection('services')}/><QuickCard title="Administrar productos" note="Mantén tu catálogo al día" icon="▣" onClick={() => setSection('products')}/></div>
        </>}
        {section === 'inquiries' && <><div className="admin-section-intro"><div><h2>Bandeja de solicitudes</h2><p>Da seguimiento a cada consulta y mantén el contacto con tus clientes.</p></div><span className="admin-count-pill">{inquiries.length} registros</span></div><div className="admin-toolbar"><label className="admin-search">⌕<input placeholder="Buscar cliente, ciudad o servicio…" value={search} onChange={(event) => setSearch(event.target.value)}/></label><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">Todos los estados</option>{Object.entries(statuses).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select><button type="button" className="admin-refresh-inline" onClick={refresh}>↻ Actualizar</button></div><section className="admin-panel"><InquiryTable items={visibleInquiries} onStatus={changeStatus} busy={busy}/>{visibleInquiries.length === 0 && <EmptyState title="No encontramos solicitudes" note="Cuando un cliente envíe una consulta, aparecerá aquí."/>}</section></>}
        {(section === 'services' || section === 'products') && <><div className="admin-section-intro"><div><h2>Catálogo de {section === 'services' ? 'servicios' : 'productos'}</h2><p>Administra la información que ven tus clientes en el sitio.</p></div><button className="admin-primary-action" type="button" onClick={() => { setForm({ ...(section === 'services' ? blankService : blankProduct), type: catalogType }); setMessage(''); }}>＋ Agregar {catalogLabel}</button></div>{catalogForm && <section className="admin-panel admin-editor"><div className="admin-panel-heading"><div><h2>{form.editing ? `Editar ${catalogLabel}` : `Nuevo ${catalogLabel}`}</h2><p>Los campos marcados con * son necesarios.</p></div><button type="button" className="admin-close" onClick={() => setForm(null)}>×</button></div><form className="admin-catalog-form" onSubmit={saveCatalogItem}><label>Nombre *<input required minLength="2" maxLength="120" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value, id: form.editing ? form.id : slug(event.target.value) })}/></label><label>Identificador *<input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength="60" value={form.id} onChange={(event) => setForm({ ...form, id: slug(event.target.value) })} disabled={form.editing}/></label><label>Categoría *<input required minLength="2" maxLength="80" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}/></label>{catalogType === 'product' ? <label>Tipo<select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="elaborado">Elaborado por Limpiaya</option><option value="distribuido">Distribuido por Limpiaya</option></select></label> : <div/>}{catalogType === 'product' && <label>Precio en COP<input type="number" min="0" max="999999999" step="100" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })}/></label>}<label>Ruta de imagen *<input required maxLength="240" placeholder="/images/mi-imagen.webp" value={form.image} onChange={(event) => setForm({ ...form, image: event.target.value })}/></label><label className="admin-field-wide">Descripción *<textarea required minLength="5" maxLength="500" rows="3" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })}/></label><label>Orden de aparición<input type="number" min="0" max="10000" value={form.sort_order} onChange={(event) => setForm({ ...form, sort_order: event.target.value })}/></label><label className="admin-switch"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })}/> Visible en el sitio</label><div className="admin-field-wide admin-form-footer"><button className="admin-primary-action" disabled={busy}>{busy ? 'Guardando…' : form.editing ? 'Guardar cambios' : `Crear ${catalogLabel}`}</button><button type="button" className="admin-cancel" onClick={() => setForm(null)}>Cancelar</button></div></form></section>}
          {catalogItems.length === 0 ? <section className="admin-panel"><EmptyState title={`Aún no hay ${section === 'services' ? 'servicios' : 'productos'}`} note={`Agrega tu primer ${catalogLabel} para empezar a mostrarlo en Limpiaya.`}/></section> : <section className="admin-catalog-grid">{catalogItems.map((item) => <article key={item.id} className="admin-catalog-card"><div className="admin-catalog-image"><img src={item.image} alt="" loading="lazy"/><span className={`admin-status ${item.active ? 'status-active' : 'status-muted'}`}>{item.active ? 'Publicado' : 'Oculto'}</span></div><div className="admin-catalog-copy"><span className="admin-category-label">{item.category}{item.kind ? ` · ${item.kind}` : ''}</span><h3>{item.name}</h3><p>{item.description}</p>{item.price != null && <strong>${Number(item.price).toLocaleString('es-CO')} COP</strong>}<div className="admin-card-actions"><button type="button" onClick={() => { setForm({ ...item, price: item.price ?? '', type: catalogType, editing: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Editar</button>{item.active && <button type="button" className="admin-danger-action" disabled={busy} onClick={() => archiveItem(catalogType === 'service' ? 'services' : 'products', item)}>Desactivar</button>}</div></div></article>)}</section>}</>}
        {section === 'customers' && <><div className="admin-section-intro"><div><h2>Directorio de clientes</h2><p>Contactos que han solicitado información a Limpiaya.</p></div><span className="admin-count-pill">{customers.length} clientes</span></div><div className="admin-toolbar"><label className="admin-search">⌕<input placeholder="Buscar por nombre, teléfono o ciudad…" value={search} onChange={(event) => setSearch(event.target.value)}/></label><button type="button" className="admin-refresh-inline" onClick={refresh}>↻ Actualizar</button></div><section className="admin-panel"><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>CLIENTE</th><th>TELÉFONO</th><th>CIUDAD</th><th>REGISTRO</th></tr></thead><tbody>{customers.filter((item) => `${item.name} ${item.phone} ${item.city} ${item.email || ''}`.toLowerCase().includes(search.toLowerCase())).map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.email || 'Sin correo registrado'}</small></td><td><a href={`tel:${item.phone}`}>{item.phone}</a></td><td>{item.city}</td><td>{dateLabel(item.created_at)}</td></tr>)}</tbody></table></div>{customers.length === 0 && <EmptyState title="Tu directorio está vacío" note="Los clientes aparecerán después de enviar una solicitud."/>}</section></>}
        <footer className="admin-footer">Limpiaya · Centro de operaciones <span>{loading ? 'Actualizando datos…' : 'Datos sincronizados'}</span></footer>
      </main>
    </div>
  </div>;
}

function Stat({ label, value, note, icon, tone }) { return <article className="admin-stat"><span className={`admin-stat-icon tone-${tone}`}>{icon}</span><span className="admin-stat-label">{label}</span><strong>{value}</strong><small>{note}</small></article>; }
function QuickCard({ title, note, icon, onClick }) { return <button type="button" className="admin-quick-card" onClick={onClick}><span>{icon}</span><div><strong>{title}</strong><small>{note}</small></div><b>→</b></button>; }
function EmptyState({ title, note }) { return <div className="admin-empty"><span>▤</span><strong>{title}</strong><p>{note}</p></div>; }
function InquiryTable({ items, onStatus, busy, compact = false }) {
  if (!items.length) return <EmptyState title="Todavía no hay solicitudes" note="Cuando llegue una consulta desde la página, podrás gestionarla desde aquí."/>;
  return <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>CLIENTE</th><th>SERVICIO</th><th>FECHA</th><th>ESTADO</th><th>SEGUIMIENTO</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.customer_name}</strong><small>{item.city} · <a href={`tel:${item.phone}`}>{item.phone}</a></small>{item.message && !compact && <small className="admin-inquiry-message">{item.message}</small>}</td><td>{item.service_name}</td><td>{dateLabel(item.created_at)}</td><td><span className={`admin-status status-${item.status}`}>{statuses[item.status] || item.status}</span></td><td><select aria-label={`Cambiar estado de solicitud ${item.id}`} value={item.status} disabled={busy} onChange={(event) => onStatus(item, event.target.value)}>{Object.entries(statuses).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></td></tr>)}</tbody></table></div>;
}
