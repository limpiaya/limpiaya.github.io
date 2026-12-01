import React, { useEffect, useState } from 'react';

const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const adminEmail = import.meta.env.VITE_ADMIN_EMAIL || 'gregoriomatrix@gmail.com';
const emptyProduct = { id: '', name: '', category: '', kind: 'elaborado', description: '', image: '/limpiaya-logo.webp', price: '', active: true, sort_order: 0 };

function productSlug(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export default function AdminPortal() {
  const [token, setToken] = useState(() => sessionStorage.getItem('limpiaya-admin-token') || '');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState(emptyProduct);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function api(path, options = {}) {
    const response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
    });
    const data = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.detail || 'No se pudo completar la operación.');
    return data;
  }

  async function loadProducts() {
    const data = await api('/v1/admin/products');
    setProducts(data);
  }

  useEffect(() => {
    if (!token || !apiBase) return;
    loadProducts().catch((error) => {
      if (error.message.includes('Sesión')) {
        sessionStorage.removeItem('limpiaya-admin-token');
        setToken('');
      }
      setMessage(error.message);
    });
  }, [token]);

  async function requestCode(event) {
    event.preventDefault();
    setBusy(true); setMessage('');
    try {
      await api('/v1/admin/auth/request-code', { method: 'POST', body: JSON.stringify({ email: adminEmail }) });
      setCodeSent(true); setMessage('Si el correo está autorizado, el código llegará en unos minutos. Vence en 10 minutos.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function verifyCode(event) {
    event.preventDefault();
    setBusy(true); setMessage('');
    try {
      const data = await api('/v1/admin/auth/verify-code', { method: 'POST', body: JSON.stringify({ email: adminEmail, code }) });
      sessionStorage.setItem('limpiaya-admin-token', data.access_token);
      setToken(data.access_token); setCode(''); setMessage('');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function saveProduct(event) {
    event.preventDefault();
    setBusy(true); setMessage('');
    const payload = { ...form, id: productSlug(form.id || form.name), price: form.price === '' ? null : Number(form.price), sort_order: Number(form.sort_order) };
    try {
      await api(form.editing ? `/v1/admin/products/${encodeURIComponent(form.id)}` : '/v1/admin/products', {
        method: form.editing ? 'PUT' : 'POST', body: JSON.stringify(payload),
      });
      setForm(emptyProduct); await loadProducts(); setMessage('Producto guardado.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function deactivateProduct(product) {
    if (!window.confirm(`¿Desactivar “${product.name}”?`)) return;
    setBusy(true); setMessage('');
    try { await api(`/v1/admin/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' }); await loadProducts(); setMessage('Producto desactivado.'); }
    catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  function signOut() {
    sessionStorage.removeItem('limpiaya-admin-token'); setToken(''); setCodeSent(false); setCode(''); setProducts([]); setMessage('');
  }

  return <main className="admin-page">
    <div className="admin-top"><a href="/" className="admin-brand">Limpiaya <span>Administración</span></a>{token && <button type="button" className="admin-logout" onClick={signOut}>Cerrar sesión</button>}</div>
    <div className="admin-shell">
      {!apiBase ? <section className="admin-card"><p className="eyebrow">Panel privado</p><h1>API local no configurada</h1><p>Define <code>VITE_API_BASE_URL=http://127.0.0.1:8000</code> en <code>.env.local</code> e inicia la API para continuar.</p></section> : !token ? <section className="admin-card admin-login">
        <p className="eyebrow">Acceso restringido</p><h1>Administración de Limpiaya</h1><p>Solo la dirección autorizada puede iniciar sesión. Enviaremos un código de un solo uso al correo:</p><strong>{adminEmail}</strong>
        {!codeSent ? <form onSubmit={requestCode}><button className="button button-primary" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código de acceso'}</button></form> : <form onSubmit={verifyCode}><label>Código de 6 dígitos<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength="6" required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label><button className="button button-primary" disabled={busy || code.length !== 6}>{busy ? 'Verificando…' : 'Iniciar sesión'}</button><button type="button" className="admin-link-button" onClick={() => { setCodeSent(false); setCode(''); setMessage(''); }}>Solicitar otro código</button></form>}
        {message && <p className="admin-message" role="status">{message}</p>}
      </section> : <>
        <section className="admin-card admin-heading"><div><p className="eyebrow">Catálogo</p><h1>Productos Limpiaya</h1><p>Administra productos elaborados y distribuidos por Limpiaya.</p></div><span>{products.length} productos</span></section>
        <section className="admin-card"><h2>{form.editing ? 'Editar producto' : 'Agregar producto'}</h2><form className="admin-product-form" onSubmit={saveProduct}>
          <label>Nombre<input required minLength="2" maxLength="120" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value, id: form.editing ? form.id : productSlug(event.target.value) })} /></label>
          <label>Identificador<input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength="60" value={form.id} onChange={(event) => setForm({ ...form, id: productSlug(event.target.value) })} disabled={form.editing} /></label>
          <label>Categoría<input required minLength="2" maxLength="80" placeholder="Aseo, desinfección…" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></label>
          <label>Tipo<select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}><option value="elaborado">Elaborado por Limpiaya</option><option value="distribuido">Distribuido por Limpiaya</option></select></label>
          <label>Precio en COP (opcional)<input type="number" min="0" max="999999999" step="100" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
          <label>Ruta de imagen local<input required maxLength="240" placeholder="/images/producto.webp" value={form.image} onChange={(event) => setForm({ ...form, image: event.target.value })} /></label>
          <label className="admin-full">Descripción<textarea required minLength="5" maxLength="500" rows="3" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
          <label>Orden<input type="number" min="0" max="10000" value={form.sort_order} onChange={(event) => setForm({ ...form, sort_order: event.target.value })} /></label>
          <label className="admin-check"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> Visible en la tienda</label>
          <div className="admin-full admin-form-actions"><button className="button button-primary" disabled={busy}>{form.editing ? 'Guardar cambios' : 'Agregar producto'}</button>{form.editing && <button className="admin-link-button" type="button" onClick={() => setForm(emptyProduct)}>Cancelar edición</button>}</div>
        </form>{message && <p className="admin-message" role="status">{message}</p>}</section>
        <section className="admin-product-list" aria-label="Productos registrados">{products.map((product) => <article className="admin-card admin-product" key={product.id}><img src={product.image} alt="" /><div><span>{product.kind} · {product.category} · {product.active ? 'Visible' : 'Oculto'}</span><h3>{product.name}</h3><p>{product.description}</p>{product.price != null && <strong>${Number(product.price).toLocaleString('es-CO')} COP</strong>}</div><div className="admin-product-actions"><button type="button" onClick={() => setForm({ ...product, price: product.price ?? '', editing: true })}>Editar</button>{product.active && <button type="button" onClick={() => deactivateProduct(product)}>Desactivar</button>}</div></article>)}</section>
      </>}
    </div>
  </main>;
}
