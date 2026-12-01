import React, { useEffect, useMemo, useRef, useState } from 'react';
import catalog from '../data/services.json';
import AdminPortal from './admin.jsx';

const phone = '573202500887';
const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const filters = ['Todos', 'Hogares y empresas', 'Empresas', 'Mantenimiento'];

function GoogleSignIn() {
  const buttonRef = useRef(null);
  const credentialRef = useRef('');
  const [account, setAccount] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!googleClientId || !apiBase || account || !buttonRef.current) return undefined;
    let cancelled = false;
    const initialize = () => {
      if (cancelled || !buttonRef.current || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async ({ credential }) => {
          setMessage('Verificando tu cuenta…');
          try {
            const response = await fetch(`${apiBase}/v1/auth/google`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ credential }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.detail || 'No se pudo iniciar sesión.');
            credentialRef.current = credential;
            setAccount(data);
            setMessage('');
          } catch (error) {
            setMessage(error.message || 'No se pudo conectar con la API.');
          }
        },
        auto_select: false,
      });
      window.google.accounts.id.renderButton(buttonRef.current, {
        type: 'standard', theme: 'outline', size: 'large', shape: 'pill',
        text: 'signin_with', logo_alignment: 'left', width: 260,
      });
    };

    const existingScript = document.querySelector('script[data-google-identity]');
    if (window.google?.accounts?.id) initialize();
    else if (existingScript) existingScript.addEventListener('load', initialize, { once: true });
    else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.dataset.googleIdentity = 'true';
      script.addEventListener('load', initialize, { once: true });
      script.addEventListener('error', () => setMessage('No se pudo cargar el inicio de sesión de Google.'), { once: true });
      document.head.appendChild(script);
    }
    return () => { cancelled = true; };
  }, [account]);

  if (!googleClientId || !apiBase) return null;
  async function removeAccount() {
    if (!window.confirm('¿Quieres eliminar tu cuenta de cliente de Limpiaya?')) return;
    setMessage('Eliminando tu cuenta…');
    try {
      const response = await fetch(`${apiBase}/v1/auth/google`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${credentialRef.current}` },
      });
      if (!response.ok) throw new Error('No se pudo eliminar la cuenta. Escríbenos para recibir ayuda.');
      credentialRef.current = '';
      setAccount(null);
      setMessage('La cuenta se eliminó.');
    } catch (error) {
      setMessage(error.message || 'No se pudo conectar con la API.');
    }
  }
  return <div className="customer-login" aria-live="polite">
    {account ? <div className="account-summary"><span>Sesión iniciada como <strong>{account.name}</strong></span><div><button type="button" onClick={() => { credentialRef.current = ''; setAccount(null); setMessage(''); window.google?.accounts?.id?.disableAutoSelect(); }}>Cerrar sesión</button><button type="button" className="delete-account" onClick={removeAccount}>Eliminar cuenta</button></div></div> : <>
      <div><strong>¿Ya eres cliente?</strong><span>Accede de forma segura con tu cuenta de Google.</span></div>
      <div ref={buttonRef} className="google-signin-button" />
    </>}
    {message && <p className="login-message" role="status">{message}</p>}
    <a className="login-privacy" href="/privacidad.html">Consulta el aviso de privacidad.</a>
  </div>;
}

function Icon({ name, size = 20, className = '' }) {
  const paths = {
    arrow: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    phone: <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z" />,
    menu: <><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" /></>,
    close: <><path d="m18 6-12 12" /><path d="m6 6 12 12" /></>,
    sparkle: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1 2.5 2.5 1-2.5 1L19 21l-1-2.5-2.5-1 2.5-1L19 14Z" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>,
    whatsapp: <><path d="M20.5 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.7A8.5 8.5 0 1 1 20.5 11.5Z" /><path d="M8.4 8.1c.2-.5.5-.5.8-.5h.6c.2 0 .4.1.5.4l.8 1.9c.1.3.1.5-.1.7l-.6.7c-.2.2-.2.4 0 .7.5.8 1.2 1.5 2.1 2 .3.2.5.1.7-.1l.8-.9c.2-.2.4-.3.7-.2l1.8.9c.3.1.4.3.4.5 0 .3-.2 1.3-.8 1.8-.5.5-1.3.8-2.2.6-1.1-.2-2.5-.8-4.1-2.2-1.4-1.3-2.3-2.9-2.6-4-.3-1.1.3-1.9.7-2.3Z" /></>,
  };
  return <svg aria-hidden="true" className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function WhatsAppLink({ children, className = '', message = 'Hola, quiero solicitar una cotización para un servicio de limpieza.', ...props }) {
  return <a {...props} className={`whatsapp-link ${className}`} href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function App() {
  const [showAdmin, setShowAdmin] = useState(() => window.location.hash === '#admin');
  const [services, setServices] = useState(catalog);
  const [products, setProducts] = useState([]);
  const [filter, setFilter] = useState('Todos');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const [chosenService, setChosenService] = useState('');

  useEffect(() => {
    const handleHashChange = () => setShowAdmin(window.location.hash === '#admin');
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    const targets = '.site-main > section, .trust-row, .service-card, .product-card';
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || !('IntersectionObserver' in window)) {
      document.querySelectorAll(targets).forEach((node) => node.classList.add('is-visible'));
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -36px 0px' });
    const observeNewNodes = () => document.querySelectorAll(targets).forEach((node) => {
      if (!node.classList.contains('is-visible')) observer.observe(node);
    });
    observeNewNodes();
    const mutations = new MutationObserver(observeNewNodes);
    mutations.observe(document.querySelector('main') || document.body, { childList: true, subtree: true });
    return () => { observer.disconnect(); mutations.disconnect(); };
  }, [showAdmin]);

  useEffect(() => {
    if (!apiBase) return;
    const controller = new AbortController();
    fetch(`${apiBase}/v1/services`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((data) => { if (Array.isArray(data) && data.length) setServices(data); })
      .catch(() => {});
    fetch(`${apiBase}/v1/products`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((data) => { if (Array.isArray(data)) setProducts(data); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const shownServices = useMemo(() => filter === 'Todos' ? services : services.filter((item) => item.category === filter), [services, filter]);

  if (showAdmin) return <AdminPortal />;

  async function submitInquiry(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setResult(null);
    if (values.website) { setResult({ type: 'success', text: 'Gracias. Recibimos tu solicitud.' }); form.reset(); return; }

    const selectedService = services.find((item) => item.id === values.service);
    const serviceName = selectedService?.name || values.service;
    const message = `Hola, soy ${values.name}. Quiero cotizar: ${serviceName}. Ciudad: ${values.city}. Teléfono: ${values.phone}.${values.message ? ` Detalles: ${values.message}` : ''}`;
    if (!apiBase) {
      setResult({ type: 'fallback', text: 'La recepción de solicitudes en línea estará disponible pronto. Puedes continuar por WhatsApp.' , href: `https://wa.me/${phone}?text=${encodeURIComponent(message)}` });
      return;
    }

    setSending(true);
    try {
      const response = await fetch(`${apiBase}/v1/inquiries`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: values.name, phone: values.phone, email: values.email || null, city: values.city, service_id: values.service, message: values.message || null, consent: values.consent === 'on', website: values.website || '' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'No se pudo enviar. Intenta por WhatsApp.');
      setResult({ type: 'success', text: '¡Listo! Recibimos tu solicitud. Nos comunicaremos contigo pronto.' });
      form.reset();
      setChosenService('');
    } catch (error) {
      setResult({ type: 'fallback', text: error.message || 'No se pudo conectar con el servicio. Continúa por WhatsApp.', href: `https://wa.me/${phone}?text=${encodeURIComponent(message)}` });
    } finally {
      setSending(false);
    }
  }

  return <>
    <header className="site-header">
      <div className="shell header-inner">
        <a className="brand" href="#inicio" aria-label="Limpiaya, inicio"><img src="/limpiaya-logo.webp" width="160" height="48" alt="Limpiaya" /></a>
        <nav className={menuOpen ? 'main-nav is-open' : 'main-nav'} aria-label="Navegación principal">
          <a href="#servicios" onClick={() => setMenuOpen(false)}>Servicios</a>
          <a href="#nosotros" onClick={() => setMenuOpen(false)}>Nosotros</a>
          <a href="#cobertura" onClick={() => setMenuOpen(false)}>Cobertura</a>
          <a href="#contacto" onClick={() => setMenuOpen(false)}>Contacto</a>
        </nav>
        <WhatsAppLink className="header-cta"><Icon name="whatsapp" size={18} /> Cotiza ahora</WhatsAppLink>
        <button className="menu-toggle" type="button" aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Icon name={menuOpen ? 'close' : 'menu'} size={23} /></button>
      </div>
    </header>

    <main className="site-main">
      <section className="hero" id="inicio">
        <div className="shell hero-grid">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> Limpieza profesional en Ibagué y Tolima</div>
            <h1>Espacios limpios.<br /><span>Más tiempo para ti.</span></h1>
            <p className="hero-lead">Cuidamos hogares, oficinas y negocios con servicios de limpieza y mantenimiento hechos a tu medida.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="#contacto">Solicitar cotización <Icon name="arrow" size={19} /></a>
              <a className="button button-quiet" href="#servicios">Explorar servicios</a>
            </div>
            <div className="hero-note"><Icon name="pin" size={18} /> Atención local en Ibagué y municipios del Tolima</div>
          </div>
          <div className="hero-visual">
            <div className="hero-photo"><img src="/images/hero-limpieza.webp" alt="Profesional realizando limpieza de ventanas" width="1800" height="1300" fetchPriority="high" /></div>
            <div className="hero-stamp"><span className="stamp-icon"><Icon name="sparkle" size={21} /></span><span><strong>Un espacio que se siente bien</strong><small>Servicio cercano y confiable</small></span></div>
            <div className="hero-leaf leaf-one" /><div className="hero-leaf leaf-two" />
          </div>
        </div>
        <div className="shell trust-row" id="nosotros">
          <div><span className="trust-icon"><Icon name="check" /></span><span><strong>Atención personalizada</strong><small>Escuchamos lo que necesitas</small></span></div>
          <div><span className="trust-icon"><Icon name="clock" /></span><span><strong>Coordinamos contigo</strong><small>Agenda según tu disponibilidad</small></span></div>
          <div><span className="trust-icon"><Icon name="shield" /></span><span><strong>Cuidado en cada detalle</strong><small>Personas y espacios primero</small></span></div>
        </div>
      </section>

      <section className="services-section section" id="servicios">
        <div className="shell">
          <div className="section-heading">
            <div><p className="eyebrow">Soluciones para cada espacio</p><h2>Lo dejamos <span>impecable.</span></h2></div>
            <p>Desde una limpieza puntual hasta el mantenimiento de tu negocio, encuentra el servicio que necesitas.</p>
          </div>
          <div className="filter-row" aria-label="Filtrar servicios">
            {filters.map((item) => <button type="button" key={item} className={filter === item ? 'filter-chip active' : 'filter-chip'} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}
          </div>
          <div className="service-grid">
            {shownServices.map((service, index) => <article className="service-card" key={service.id}>
              <div className="service-image"><img src={service.image} alt={service.name} loading="lazy" decoding="async" width="800" height="800" /></div>
              <div className="service-content"><span className="service-category">{service.category}</span><h3>{service.name}</h3><p>{service.description}</p><a href="#contacto" onClick={() => setChosenService(service.id)} className="service-link">Cotizar servicio <Icon name="arrow" size={17} /></a></div>
            </article>)}
          </div>
          <div className="services-end"><span>¿No encuentras lo que buscas?</span><WhatsAppLink className="text-link" message="Hola, tengo una consulta sobre sus servicios.">Cuéntanos qué necesitas <Icon name="arrow" size={17} /></WhatsAppLink></div>
        </div>
      </section>

      <section className="products-section section" id="productos">
        <div className="shell">
          <div className="section-heading"><div><p className="eyebrow">Tienda Limpiaya</p><h2>Productos para <span>cuidar tus espacios.</span></h2></div><p>Productos elaborados y seleccionados por Limpiaya para la limpieza y el mantenimiento.</p></div>
          {products.length ? <div className="product-grid">{products.map((product) => <article className="product-card" key={product.id}><div className="product-image"><img src={product.image} alt={product.name} loading="lazy" decoding="async" /></div><div><span className="service-category">{product.kind === 'elaborado' ? 'ELABORADO POR LIMPIAYA' : 'DISTRIBUIDO POR LIMPIAYA'} · {product.category}</span><h3>{product.name}</h3><p>{product.description}</p>{product.price != null && <strong>${Number(product.price).toLocaleString('es-CO')} COP</strong>}<WhatsAppLink className="service-link" message={`Hola, quisiera información sobre ${product.name}.`}>Consultar producto <Icon name="arrow" size={17} /></WhatsAppLink></div></article>)}</div> : <div className="products-empty"><strong>Muy pronto encontrarás aquí el catálogo Limpiaya.</strong><span>Estamos preparando nuestros productos elaborados y distribuidos.</span></div>}
        </div>
      </section>

      <section className="coverage-section section" id="cobertura">
        <div className="shell coverage-grid">
          <div className="coverage-copy"><p className="eyebrow eyebrow-light">Cerca de ti</p><h2>De Ibagué para<br /><span>todo el Tolima.</span></h2><p>Atendemos hogares, comercios y empresas en Ibagué y municipios del centro y norte del Tolima.</p><div className="coverage-tags"><span>Ibagué</span><span>Líbano</span><span>Armero Guayabal</span><span>Venadillo</span><span>Alvarado</span><span>El Espinal</span><span>Y más municipios</span></div><a className="button button-white" href="https://www.google.com/maps/search/?api=1&query=Ibagu%C3%A9%2C%20Tolima%2C%20Colombia" target="_blank" rel="noopener noreferrer">Ver zona en Google Maps <Icon name="arrow" size={18} /></a></div>
          <div className="coverage-art" aria-hidden="true"><div className="map-ring ring-a" /><div className="map-ring ring-b" /><div className="map-ring ring-c" /><div className="map-pin"><Icon name="pin" size={31} /></div><div className="map-label"><strong>Ibagué</strong><span>Estamos aquí</span></div><div className="map-dots dots-a" /><div className="map-dots dots-b" /></div>
        </div>
      </section>

      <section className="contact-section section" id="contacto">
        <div className="shell contact-grid">
          <div className="contact-copy"><p className="eyebrow">Hablemos de tu espacio</p><h2>Una cotización,<br /><span>sin complicaciones.</span></h2><p>Cuéntanos qué necesitas. Te ayudamos a encontrar la solución adecuada y coordinamos la atención contigo.</p><div className="contact-methods"><a href="tel:+573202500887"><span className="method-icon"><Icon name="phone" /></span><span><small>Llámanos</small><strong>+57 320 250 0887</strong></span></a><a href="mailto:limpiaya.servicio@gmail.com"><span className="method-icon"><Icon name="arrow" /></span><span><small>Escríbenos</small><strong>limpiaya.servicio@gmail.com</strong></span></a></div><WhatsAppLink className="contact-whatsapp"><Icon name="whatsapp" size={21} /> También atendemos por WhatsApp <Icon name="arrow" size={17} /></WhatsAppLink><GoogleSignIn /></div>
          <form className="inquiry-form" onSubmit={submitInquiry}>
            <div className="form-heading"><span>01 / Cuéntanos</span><h3>Solicita tu cotización</h3><p>Te contactaremos para entender mejor el servicio.</p></div>
            <div className="form-grid">
              <label>Nombre completo<input name="name" autoComplete="name" minLength="2" maxLength="100" required placeholder="¿Cómo te llamas?" /></label>
              <label>Teléfono<input name="phone" autoComplete="tel" inputMode="tel" minLength="7" maxLength="25" required placeholder="Tu número de contacto" /></label>
              <label className="field-full">Correo electrónico <span>(opcional)</span><input name="email" type="email" autoComplete="email" maxLength="254" placeholder="nombre@correo.com" /></label>
              <label>Ciudad o municipio<input name="city" autoComplete="address-level2" minLength="2" maxLength="80" required defaultValue="Ibagué" /></label>
              <label>Servicio<select name="service" required value={chosenService} onChange={(event) => setChosenService(event.target.value)}><option value="" disabled>Selecciona un servicio</option>{services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label>
              <label className="field-full">Detalles <span>(opcional)</span><textarea name="message" rows="3" maxLength="1000" placeholder="Cuéntanos un poco más sobre lo que necesitas" /></label>
              <label className="honeypot" aria-hidden="true">Sitio web<input name="website" tabIndex="-1" autoComplete="off" /></label>
              <label className="consent field-full"><input type="checkbox" name="consent" required /><span>Autorizo el uso de mis datos para responder esta solicitud. <a href="#privacidad">Conoce cómo los cuidamos.</a></span></label>
            </div>
            <button className="button button-primary submit-button" type="submit" disabled={sending}>{sending ? 'Enviando…' : 'Enviar solicitud'} <Icon name="arrow" size={18} /></button>
            {result && <div className={`form-result ${result.type}`} role={result.type === 'success' ? 'status' : 'alert'}>{result.text}{result.href && <a className="whatsapp-link" href={result.href} target="_blank" rel="noopener noreferrer">Abrir WhatsApp <Icon name="arrow" size={16} /></a>}</div>}
            <p className="form-privacy"><Icon name="shield" size={15} /> Tus datos se usan solo para atender esta solicitud.</p>
          </form>
        </div>
      </section>
    </main>

    <footer className="site-footer" id="privacidad">
      <div className="shell footer-main"><div className="footer-brand"><img src="/limpiaya-logo.webp" width="144" height="44" alt="Limpiaya" /><p>Hacemos que cuidar tus espacios sea más sencillo.</p></div><div className="footer-links"><span>Estamos en</span><strong>Ibagué, Tolima · Colombia</strong><a href="https://www.google.com/maps/search/?api=1&query=Ibagu%C3%A9%2C%20Tolima%2C%20Colombia" target="_blank" rel="noopener noreferrer">Abrir mapa <Icon name="arrow" size={15} /></a></div><div className="footer-links"><span>Contacto</span><a href="tel:+573202500887">+57 320 250 0887</a><a href="mailto:limpiaya.servicio@gmail.com">limpiaya.servicio@gmail.com</a><a href="/privacidad.html">Aviso de privacidad</a><a href="#admin">Administración</a></div></div>
      <div className="shell footer-bottom"><span>© {new Date().getFullYear()} Limpiaya. Todos los derechos reservados.</span><span>Tu información se usa para gestionar tu solicitud y cuenta.</span></div>
    </footer>
    <WhatsAppLink className="floating-whatsapp" aria-label="Escríbenos por WhatsApp"><Icon name="whatsapp" size={24} /><span>Escríbenos</span></WhatsAppLink>
  </>;
}

export default App;
