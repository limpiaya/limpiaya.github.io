import React, { useCallback, useEffect, useMemo, useState } from 'react';

const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const adminEmail = import.meta.env.VITE_ADMIN_EMAIL || 'gregoriomatrix@gmail.com';
const blankProduct = { id: '', name: '', category: '', kind: 'elaborado', description: '', image: '/limpiaya-logo.webp', price: '', active: true, sort_order: 0 };
const blankService = { id: '', name: '', category: '', description: '', image: '/images/limpieza-general.webp', active: true, sort_order: 0 };
const sections = [
  { id: 'overview', label: 'Resumen', icon: 'grid' },
  { id: 'inquiries', label: 'Solicitudes', icon: 'message' },
  { id: 'services', label: 'Servicios', icon: 'sparkles' },
  { id: 'products', label: 'Productos', icon: 'package' },
  { id: 'customers', label: 'Clientes', icon: 'users' },
];
const statuses = { new: 'Nueva', contacted: 'Contactada', quoted: 'Cotizada', closed: 'Cerrada' };
const pageSize = 10;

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
  const [productSearch, setProductSearch] = useState('');
  const [productVisibility, setProductVisibility] = useState('all');
  const [productKind, setProductKind] = useState('all');
  const [pages, setPages] = useState({ inquiries: 1, products: 1, services: 1, customers: 1 });
  const [editingInquiry, setEditingInquiry] = useState(null);
  const [inquiryDraft, setInquiryDraft] = useState(null);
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
  async function toggleCatalogVisibility(type, item) {
    setBusy(true); setMessage('');
    const { id, ...fields } = item;
    const payload = { ...fields, active: !item.active };
    if (type === 'products') payload.price = item.price == null ? null : Number(item.price);
    try {
      await api(`/v1/admin/${type}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) });
      await refresh(); setMessage(item.active ? 'Elemento ocultado del sitio.' : 'Elemento publicado en el sitio.');
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  function openInquiry(item) {
    setEditingInquiry(item);
    setInquiryDraft({ customer_name: item.customer_name, phone: item.phone, email: item.email || '', city: item.city, service_id: item.service_id, message: item.message || '', status: item.status });
  }
  async function saveInquiry(event) {
    event.preventDefault(); if (!editingInquiry || !inquiryDraft) return;
    setBusy(true); setMessage('');
    try {
      const updated = await api(`/v1/admin/inquiries/${editingInquiry.id}`, { method: 'PATCH', body: JSON.stringify({ ...inquiryDraft, email: inquiryDraft.email || null, message: inquiryDraft.message || null }) });
      setInquiries((current) => current.map((row) => row.id === updated.id ? updated : row));
      setCustomers((current) => current.map((row) => row.id === updated.customer_id ? { ...row, name: updated.customer_name, phone: updated.phone, email: updated.email, city: updated.city } : row));
      setEditingInquiry(null); setInquiryDraft(null); setMessage('Solicitud actualizada correctamente.');
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  function signOut() { sessionStorage.removeItem('limpiaya-admin-token'); setToken(''); setCodeSent(false); setCode(''); setProducts([]); setServices([]); setInquiries([]); setCustomers([]); setMessage(''); }

  const newCount = inquiries.filter((item) => item.status === 'new').length;
  const activeProducts = products.filter((item) => item.active).length;
  const activeServices = services.filter((item) => item.active).length;
  const visibleInquiries = useMemo(() => inquiries.filter((item) => (filter === 'all' || item.status === filter) && `${item.customer_name} ${item.phone} ${item.email || ''} ${item.service_name} ${item.city} ${item.message || ''}`.toLowerCase().includes(search.toLowerCase())), [inquiries, filter, search]);
  const visibleProducts = useMemo(() => products.filter((item) => (productVisibility === 'all' || (productVisibility === 'active' ? item.active : !item.active)) && (productKind === 'all' || item.kind === productKind) && `${item.name} ${item.id} ${item.category} ${item.description} ${item.kind}`.toLowerCase().includes(productSearch.toLowerCase())), [products, productVisibility, productKind, productSearch]);
  const visibleCustomers = useMemo(() => customers.filter((item) => `${item.name} ${item.phone} ${item.city} ${item.email || ''}`.toLowerCase().includes(search.toLowerCase())), [customers, search]);
  const pageItems = (items, key) => items.slice((pages[key] - 1) * pageSize, pages[key] * pageSize);
  const setPage = (key, page) => setPages((current) => ({ ...current, [key]: page }));

  if (!apiBase) return <main className="admin-page"><section className="admin-card admin-login"><p className="eyebrow">Panel privado</p><h1>API local no configurada</h1><p>Define <code>VITE_API_BASE_URL=http://127.0.0.1:8000</code> en <code>.env.local</code> e inicia la API para continuar.</p></section></main>;
  if (!token) return <main className="admin-page admin-login-page"><a href="/" className="admin-login-brand"><img src="/limpiaya-logo.webp" alt="Limpiaya" width="176" height="52" /></a><section className="admin-card admin-login"><div className="admin-login-mark"><AdminIcon name="lock" /></div><p className="eyebrow">ACCESO DE ADMINISTRACIÓN</p><h1>Te damos la bienvenida</h1><p>Accede al centro de operaciones de Limpiaya. Enviaremos un código de un solo uso a:</p><strong>{adminEmail}</strong>
    {!codeSent ? <form onSubmit={requestCode}><button className="button button-primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código seguro'} <span>→</span></button></form> : <form onSubmit={verifyCode}><label>Código de 6 dígitos<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label><button className="button button-primary" disabled={busy || code.length !== 6}>{busy ? 'Verificando…' : 'Iniciar sesión'}</button><button type="button" className="admin-link-button" onClick={() => { setCodeSent(false); setCode(''); setMessage(''); }}>Solicitar otro código</button></form>}{message && <p className="admin-message" role="status">{message}</p>}</section></main>;

  const title = sections.find((item) => item.id === section)?.label || 'Resumen';
  const catalogType = section === 'services' ? 'service' : 'product';
  const catalogItems = section === 'services' ? services : products;
  const visibleCatalogItems = section === 'products' ? visibleProducts : catalogItems;
  const catalogPageKey = section === 'services' ? 'services' : 'products';
  const currentCatalogItems = pageItems(visibleCatalogItems, catalogPageKey);
  const catalogLabel = section === 'services' ? 'servicio' : 'producto';
  const catalogForm = form?.type === catalogType && section === catalogType + 's';

  return <div className="admin-app">
    <aside className="admin-sidebar"><a href="/" className="admin-side-brand"><span className="admin-brand-mark">L</span><span>limpiaya<small>OPERACIONES</small></span></a><p className="admin-nav-label">GESTIÓN</p><nav>{sections.map((item) => <button key={item.id} type="button" className={`admin-nav-item ${section === item.id ? 'is-active' : ''}`} onClick={() => { setSection(item.id); setForm(null); setSearch(''); setFilter('all'); }}><span className="admin-nav-icon"><AdminIcon name={item.icon} /></span>{item.label}{item.id === 'inquiries' && newCount > 0 && <b>{newCount}</b>}</button>)}</nav><div className="admin-sidebar-bottom"><span className="admin-online-dot" /> Sistema operativo <button type="button" onClick={signOut}>Cerrar sesión</button></div></aside>
    <div className="admin-main"><header className="admin-topbar"><div><span className="admin-breadcrumb">Limpiaya <span>/</span> {title}</span><h1>{section === 'overview' ? 'Centro de operaciones' : title}</h1></div><div className="admin-top-actions"><button type="button" className="admin-refresh" onClick={refresh} disabled={loading} aria-label="Actualizar datos">↻</button><span className="admin-avatar">G</span><div className="admin-user"><strong>Administrador</strong><small>{adminEmail}</small></div><button type="button" className="admin-logout" onClick={signOut}>Salir</button></div></header>
      <main className="admin-content">
        {message && <div className="admin-toast" role="status">{message}<button type="button" onClick={() => setMessage('')}>×</button></div>}
        {section === 'overview' && <>
          <div className="admin-welcome"><div><span className="admin-date">PANEL DE CONTROL</span><h2>Todo en orden, Gregorio.</h2><p>Este es el estado actual de tu negocio y la actividad reciente.</p></div><button type="button" className="admin-primary-action" onClick={() => setSection('inquiries')}>Ver solicitudes <span>→</span></button></div>
          <div className="admin-stat-grid"><Stat label="Solicitudes recibidas" value={inquiries.length} note={`${newCount} pendientes de revisar`} icon="message" tone="blue"/><Stat label="Servicios publicados" value={activeServices} note={`${services.length} en el catálogo`} icon="sparkles" tone="green"/><Stat label="Productos publicados" value={activeProducts} note={`${products.length - activeProducts} ocultos · ${products.length} en total`} icon="package" tone="amber"/><Stat label="Clientes registrados" value={customers.length} note="Contactos en tu base" icon="users" tone="purple"/></div>
          <section className="admin-panel"><div className="admin-panel-heading"><div><h2>Solicitudes recientes</h2><p>Las últimas consultas que llegaron desde tu sitio.</p></div><button type="button" className="admin-text-action" onClick={() => setSection('inquiries')}>Ver todas <span>→</span></button></div><InquiryTable items={inquiries.slice(0, 5)} onStatus={changeStatus} onEdit={openInquiry} busy={busy} compact /></section>
          <div className="admin-quick-grid"><QuickCard title="Gestionar servicios" note="Actualiza lo que ofreces a tus clientes" icon="sparkles" onClick={() => setSection('services')}/><QuickCard title="Administrar productos" note="Mantén tu catálogo al día" icon="package" onClick={() => setSection('products')}/></div>
        </>}
        {section === 'inquiries' && <><div className="admin-section-intro"><div><h2>Bandeja de solicitudes</h2><p>Abre cada registro para revisar o corregir sus datos y actualizar su seguimiento.</p></div><span className="admin-count-pill">{visibleInquiries.length} de {inquiries.length} registros</span></div><div className="admin-toolbar"><label className="admin-search">⌕<input placeholder="Buscar cliente, correo, teléfono, ciudad o mensaje…" value={search} onChange={(event) => { setSearch(event.target.value); setPage('inquiries', 1); }}/></label><select aria-label="Filtrar solicitudes por estado" value={filter} onChange={(event) => { setFilter(event.target.value); setPage('inquiries', 1); }}><option value="all">Todos los estados</option>{Object.entries(statuses).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select><button type="button" className="admin-refresh-inline" onClick={refresh}>↻ Actualizar</button></div><section className="admin-panel"><InquiryTable items={pageItems(visibleInquiries, 'inquiries')} onStatus={changeStatus} onEdit={openInquiry} busy={busy} emptyTitle="Sin resultados con esos filtros" emptyNote="Ajusta el estado o el texto de búsqueda para ver otras solicitudes."/></section><Pagination total={visibleInquiries.length} page={pages.inquiries} pageSize={pageSize} onChange={(page) => setPage('inquiries', page)}/></>}
        {(section === 'services' || section === 'products') && <><div className="admin-section-intro"><div><h2>Catálogo de {section === 'services' ? 'servicios' : 'productos'}</h2><p>Administra la información que ven tus clientes en el sitio.</p></div><button className="admin-primary-action" type="button" onClick={() => { setForm({ ...(section === 'services' ? blankService : blankProduct), type: catalogType }); setMessage(''); }}>＋ Agregar {catalogLabel}</button></div>{catalogForm && <section className="admin-panel admin-editor"><div className="admin-panel-heading"><div><h2>{form.editing ? `Editar ${catalogLabel}` : `Nuevo ${catalogLabel}`}</h2><p>Los campos marcados con * son necesarios.</p></div><button type="button" className="admin-close" onClick={() => setForm(null)}>×</button></div><form className="admin-catalog-form" onSubmit={saveCatalogItem}><label>Nombre *<input required minLength="2" maxLength="120" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value, id: form.editing ? form.id : slug(event.target.value) })}/></label><label>Identificador *<input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength="60" value={form.id} onChange={(event) => setForm({ ...form, id: slug(event.target.value) })} disabled={form.editing}/></label><label>Categoría *<input required minLength="2" maxLength="80" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}/></label>{catalogType === 'product' ? <label>Tipo<select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="elaborado">Elaborado por Limpiaya</option><option value="distribuido">Distribuido por Limpiaya</option></select></label> : <div/>}{catalogType === 'product' && <label>Precio en COP<input type="number" min="0" max="999999999" step="100" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })}/></label>}<label>Ruta de imagen *<input required maxLength="240" placeholder="/images/mi-imagen.webp" value={form.image} onChange={(event) => setForm({ ...form, image: event.target.value })}/></label><label className="admin-field-wide">Descripción *<textarea required minLength="5" maxLength="500" rows="3" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })}/></label><label>Orden de aparición<input type="number" min="0" max="10000" value={form.sort_order} onChange={(event) => setForm({ ...form, sort_order: event.target.value })}/></label><label className="admin-switch"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })}/> Visible en el sitio</label><div className="admin-field-wide admin-form-footer"><button className="admin-primary-action" disabled={busy}>{busy ? 'Guardando…' : form.editing ? 'Guardar cambios' : `Crear ${catalogLabel}`}</button><button type="button" className="admin-cancel" onClick={() => setForm(null)}>Cancelar</button></div></form></section>}
          {section === 'products' && <div className="admin-catalog-toolbar"><label className="admin-search">⌕<input aria-label="Buscar producto" placeholder="Buscar producto, categoría o descripción…" value={productSearch} onChange={(event) => { setProductSearch(event.target.value); setPage('products', 1); }}/></label><select aria-label="Filtrar productos por visibilidad" value={productVisibility} onChange={(event) => { setProductVisibility(event.target.value); setPage('products', 1); }}><option value="all">Todos ({products.length})</option><option value="active">Publicados ({activeProducts})</option><option value="inactive">Ocultos ({products.length - activeProducts})</option></select><select aria-label="Filtrar productos por tipo" value={productKind} onChange={(event) => { setProductKind(event.target.value); setPage('products', 1); }}><option value="all">Todos los tipos</option><option value="elaborado">Elaborados</option><option value="distribuido">Distribuidos</option></select><span className="admin-count-pill">{visibleProducts.length} resultados</span></div>}
          {catalogItems.length === 0 ? <section className="admin-panel"><EmptyState title={`Aún no hay ${section === 'services' ? 'servicios' : 'productos'}`} note={`Agrega tu primer ${catalogLabel} para empezar a mostrarlo en Limpiaya.`}/></section> : visibleCatalogItems.length === 0 ? <section className="admin-panel"><EmptyState title="No hay resultados con esos filtros" note="Cambia la búsqueda, la visibilidad o el tipo para ver otros productos."/></section> : <><section className="admin-catalog-grid">{currentCatalogItems.map((item) => <article key={item.id} className="admin-catalog-card"><div className="admin-catalog-image"><img src={item.image} alt={item.name} loading="lazy"/><span className={`admin-status ${item.active ? 'status-active' : 'status-muted'}`}>{item.active ? 'Publicado en el sitio' : 'Oculto del sitio'}</span></div><div className="admin-catalog-copy"><span className="admin-category-label">{item.category}{item.kind ? ` · ${item.kind}` : ''}</span><h3>{item.name}</h3><p>{item.description}</p>{item.price != null && <strong>${Number(item.price).toLocaleString('es-CO')} COP</strong>}<div className="admin-card-actions"><button type="button" onClick={() => { setForm({ ...item, price: item.price ?? '', type: catalogType, editing: true }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Editar</button><button type="button" className={item.active ? 'admin-danger-action' : 'admin-publish-action'} disabled={busy} onClick={() => toggleCatalogVisibility(catalogType === 'service' ? 'services' : 'products', item)}>{item.active ? 'Ocultar' : 'Publicar'}</button></div></div></article>)}</section><Pagination total={visibleCatalogItems.length} page={pages[catalogPageKey]} pageSize={pageSize} onChange={(page) => setPage(catalogPageKey, page)}/></>}</>}
        {section === 'customers' && <><div className="admin-section-intro"><div><h2>Directorio de clientes</h2><p>Contactos que han solicitado información a Limpiaya.</p></div><span className="admin-count-pill">{visibleCustomers.length} de {customers.length} clientes</span></div><div className="admin-toolbar"><label className="admin-search">⌕<input placeholder="Buscar por nombre, teléfono o ciudad…" value={search} onChange={(event) => { setSearch(event.target.value); setPage('customers', 1); }}/></label><button type="button" className="admin-refresh-inline" onClick={refresh}>↻ Actualizar</button></div><section className="admin-panel"><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>CLIENTE</th><th>TELÉFONO</th><th>CIUDAD</th><th>REGISTRO</th></tr></thead><tbody>{pageItems(visibleCustomers, 'customers').map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.email || 'Sin correo registrado'}</small></td><td><a href={`tel:${item.phone}`}>{item.phone}</a></td><td>{item.city}</td><td>{dateLabel(item.created_at)}</td></tr>)}</tbody></table></div>{customers.length === 0 && <EmptyState title="Tu directorio está vacío" note="Los clientes aparecerán después de enviar una solicitud."/>}{customers.length > 0 && visibleCustomers.length === 0 && <EmptyState title="Sin clientes con esa búsqueda" note="Prueba con otro nombre, teléfono o ciudad."/>}</section><Pagination total={visibleCustomers.length} page={pages.customers} pageSize={pageSize} onChange={(page) => setPage('customers', page)}/></>}
        {editingInquiry && inquiryDraft && <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setEditingInquiry(null); setInquiryDraft(null); } }}><section className="admin-inquiry-modal" role="dialog" aria-modal="true" aria-labelledby="inquiry-modal-title"><div className="admin-panel-heading"><div><span className="admin-date">SOLICITUD #{editingInquiry.id} · {dateLabel(editingInquiry.created_at)}</span><h2 id="inquiry-modal-title">Ver y editar solicitud</h2></div><button type="button" className="admin-close" aria-label="Cerrar" onClick={() => { setEditingInquiry(null); setInquiryDraft(null); }}>×</button></div><form className="admin-inquiry-form" onSubmit={saveInquiry}><label>Nombre del cliente<input required minLength="2" maxLength="100" value={inquiryDraft.customer_name} onChange={(event) => setInquiryDraft({ ...inquiryDraft, customer_name: event.target.value })}/></label><label>Teléfono<input required minLength="7" maxLength="25" value={inquiryDraft.phone} onChange={(event) => setInquiryDraft({ ...inquiryDraft, phone: event.target.value })}/></label><label>Correo electrónico<input type="email" maxLength="254" value={inquiryDraft.email} onChange={(event) => setInquiryDraft({ ...inquiryDraft, email: event.target.value })}/></label><label>Ciudad o municipio<input required minLength="2" maxLength="80" value={inquiryDraft.city} onChange={(event) => setInquiryDraft({ ...inquiryDraft, city: event.target.value })}/></label><label>Servicio<select required value={inquiryDraft.service_id} onChange={(event) => setInquiryDraft({ ...inquiryDraft, service_id: event.target.value })}>{services.map((item) => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' · inactivo'}</option>)}</select></label><label>Estado<select value={inquiryDraft.status} onChange={(event) => setInquiryDraft({ ...inquiryDraft, status: event.target.value })}>{Object.entries(statuses).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label className="admin-inquiry-wide">Mensaje del cliente<textarea maxLength="1000" rows="5" value={inquiryDraft.message} onChange={(event) => setInquiryDraft({ ...inquiryDraft, message: event.target.value })}/></label><p className="admin-inquiry-consent">Autorización registrada: {editingInquiry.consent_version} · {dateLabel(editingInquiry.consented_at)}</p><div className="admin-form-footer admin-inquiry-wide"><button className="admin-primary-action" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button><button type="button" className="admin-cancel" onClick={() => { setEditingInquiry(null); setInquiryDraft(null); }}>Cancelar</button></div></form></section></div>}
        <footer className="admin-footer">Limpiaya · Centro de operaciones <span>{loading ? 'Actualizando datos…' : 'Datos sincronizados'}</span></footer>
      </main>
    </div>
  </div>;
}

function Stat({ label, value, note, icon, tone }) { return <article className="admin-stat"><span className={`admin-stat-icon tone-${tone}`}><AdminIcon name={icon} /></span><span className="admin-stat-label">{label}</span><strong>{value}</strong><small>{note}</small></article>; }
function QuickCard({ title, note, icon, onClick }) { return <button type="button" className="admin-quick-card" onClick={onClick}><span><AdminIcon name={icon} /></span><div><strong>{title}</strong><small>{note}</small></div><b>→</b></button>; }
function EmptyState({ title, note }) { return <div className="admin-empty"><span><AdminIcon name="message" /></span><strong>{title}</strong><p>{note}</p></div>; }
function Pagination({ total, page, pageSize, onChange }) {
  const pageCount = Math.ceil(total / pageSize);
  if (pageCount < 2) return null;
  const currentPage = Math.min(page, pageCount);
  const firstItem = (currentPage - 1) * pageSize + 1;
  const lastItem = Math.min(currentPage * pageSize, total);
  return <nav className="admin-pagination" aria-label="Paginación de registros"><span>Mostrando {firstItem}–{lastItem} de {total}</span><div><button type="button" aria-label="Página anterior" disabled={currentPage === 1} onClick={() => onChange(currentPage - 1)}>← Anterior</button><span>Página {currentPage} de {pageCount}</span><button type="button" aria-label="Página siguiente" disabled={currentPage === pageCount} onClick={() => onChange(currentPage + 1)}>Siguiente →</button></div></nav>;
}
function InquiryTable({ items, onStatus, onEdit, busy, compact = false, emptyTitle = 'Todavía no hay solicitudes', emptyNote = 'Cuando llegue una consulta desde la página, podrás gestionarla desde aquí.' }) {
  if (!items.length) return <EmptyState title={emptyTitle} note={emptyNote}/>;
  return <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>CLIENTE</th><th>SERVICIO</th><th>FECHA</th><th>ESTADO</th><th>SEGUIMIENTO</th><th>GESTIÓN</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td><strong>{item.customer_name}</strong><small>{item.city} · <a href={`tel:${item.phone}`}>{item.phone}</a></small>{item.message && !compact && <small className="admin-inquiry-message">{item.message}</small>}</td><td>{item.service_name}</td><td>{dateLabel(item.created_at)}</td><td><span className={`admin-status status-${item.status}`}>{statuses[item.status] || item.status}</span></td><td><select aria-label={`Cambiar estado de solicitud ${item.id}`} value={item.status} disabled={busy} onChange={(event) => onStatus(item, event.target.value)}>{Object.entries(statuses).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></td><td><button type="button" className="admin-inquiry-action" onClick={() => onEdit(item)}>Ver / editar</button></td></tr>)}</tbody></table></div>;
}

function AdminIcon({ name }) {
  const common = { viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false' };
  const icons = {
    grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.7"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.7"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.7"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.7"/></>,
    message: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11h8M8 14h5"/></>,
    sparkles: <><path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/></>,
    package: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4.5 7.8 7.5 4.4 7.5-4.4M12 12.2V21M8 5.3l8 4.5"/></>,
    users: <><path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20"/><circle cx="9.5" cy="7" r="4"/><path d="M17 11a4 4 0 0 0 0-8M17 14.5h1a4 4 0 0 1 4 4V20"/></>,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2.2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
  };
  return <svg {...common}>{icons[name] || icons.grid}</svg>;
}
