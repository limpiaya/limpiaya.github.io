# Limpiaya

Sitio PWA en React/Vite para GitHub Pages y API independiente en FastAPI/PostgreSQL. GitHub Pages publica únicamente el sitio estático; la API y su base de datos deben ejecutarse en un servidor HTTPS con almacenamiento persistente.

## Sitio web

Requiere Node.js 22 o superior.

```bash
npm ci
VITE_API_BASE_URL=http://localhost:8000 npm run dev
```

Para levantar la API de desarrollo sin Docker, prepara un entorno virtual en la raíz del proyecto:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r api/requirements.txt
uvicorn api.app.main:app --reload
```

Sin API disponible, el sitio sigue mostrando el catálogo y ofrece WhatsApp; las solicitudes no se almacenan en el navegador.

La compilación de producción es `npm run build`; Vite genera `dist/` con JavaScript y CSS minimizados y nombres con hash. Las fotos usadas por la página son derivados WebP responsivos guardados en `public/images/`. El service worker guarda el shell de la app y agrega a caché las imágenes visitadas.

### Publicación en GitHub Pages

1. En GitHub, configura **Settings → Pages → Build and deployment → GitHub Actions**.
2. Si ya publicaste la API, crea una variable de repositorio llamada `VITE_API_BASE_URL` con su URL HTTPS pública, por ejemplo `https://api.tu-dominio.co`. Es una URL pública, no una clave secreta. La web toma el ID público de OAuth desde `.env.production`.
3. Asegúrate de incluir `https://limpiaya.github.io` en `CORS_ORIGINS` de la API.
4. El workflow `.github/workflows/pages.yml` compila y publica `dist/` al hacer push a `main`.

## API, clientes y servicios

La API sirve el catálogo de servicios, guarda las solicitudes de cotización y mantiene registros de clientes a partir del teléfono de contacto. El acceso con Google valida el ID token en servidor y crea un registro de cuenta con el identificador, nombre y correo verificado; el cliente también puede eliminar su cuenta. El catálogo inicial se comparte con el sitio desde `data/services.json`.

Requiere Docker Compose y `openssl` y `age` en la máquina de administración.

1. Genera los secretos con valores distintos:

   ```bash
   openssl rand -hex 32
   openssl rand -hex 32
   openssl rand -hex 32
   ```

2. Genera un par de claves age: guarda la clave privada fuera del servidor y conserva el destinatario público `age1...` para cifrar respaldos.

   ```bash
   age-keygen -o /ruta/segura/limpiaya-age.txt
   age-keygen -y /ruta/segura/limpiaya-age.txt
   ```

   El segundo comando muestra el destinatario público que va en `BACKUP_AGE_RECIPIENT`.
3. Copia `.env.example` a `.env` y completa `POSTGRES_PASSWORD`, `ADMIN_API_KEY`, `ADMIN_SESSION_SECRET`, `ADMIN_EMAIL`, `GOOGLE_CLIENT_ID`, `BACKUP_AGE_RECIPIENT` y SMTP. Para Gmail, crea una contraseña de aplicación y guárdala solo en `.env`. No subas `.env` ni la clave privada ni el secreto OAuth.
4. Inicia los servicios:

   ```bash
   docker compose up -d --build
   ```

La API queda disponible localmente en `http://127.0.0.1:8000`; el puerto no queda expuesto a la red pública. Colócala detrás de un proxy HTTPS en el servidor que la hospede y define la URL pública en la variable de GitHub Pages. El servicio de respaldo crea un dump de PostgreSQL cifrado cada 24 horas y borra respaldos con más de 30 días. Los archivos quedan en `backups/` con permisos restringidos; conserva una copia cifrada fuera del servidor.

Para abrir un respaldo cifrado se necesita la clave privada de age correspondiente. Restaura únicamente en una base vacía o de recuperación:

```bash
age --decrypt --identity /ruta/segura/age-key.txt backups/limpiaya-FECHA.dump.age \
  | docker compose exec -T db pg_restore --no-owner --no-acl -U limpiaya -d limpiaya
```

La API valida las solicitudes, requiere autorización de datos y aplica límites de envío. El panel privado se abre en `http://localhost:5173/#admin`; envía un código de un solo uso al correo administrador configurado en `ADMIN_EMAIL`. Configura SMTP en `.env` para que el código llegue al correo (para Gmail, usa una contraseña de aplicación, nunca la contraseña principal). Los códigos vencen en 10 minutos, permiten cinco intentos y se almacenan como hash. Las sesiones firmadas vencen en 30 minutos. El panel permite crear, editar y desactivar productos elaborados o distribuidos por Limpiaya.

El catálogo público de productos se consulta en `GET /v1/products`; las operaciones de administración requieren el token de sesión por `Authorization: Bearer`. La API conserva `ADMIN_API_KEY` para administración desde la línea de comandos. Las imágenes deben existir dentro del sitio, bajo `/images/`, y no se cargan desde URLs externas.

Endpoints principales:

- `GET /health`
- `GET /v1/services`
- `GET /v1/products`
- `POST /v1/inquiries`
- `POST|DELETE /v1/auth/google` (crear/validar o eliminar cuenta de cliente)
- `GET /v1/admin/inquiries`
- `GET /v1/admin/customers`
- `DELETE /v1/admin/customers/{id}`
- `GET|POST /v1/admin/services`
- `PUT|DELETE /v1/admin/services/{id}` (DELETE desactiva el servicio)
- `POST /v1/admin/auth/request-code` y `POST /v1/admin/auth/verify-code`
- `GET|POST /v1/admin/products`
- `PUT|DELETE /v1/admin/products/{id}` (DELETE desactiva el producto)

## Antes de recibir datos reales

- Completa la identificación legal del responsable de datos y revisa el aviso de privacidad para tu empresa, proveedor de alojamiento, tiempos de conservación y procedimiento de atención. El formulario registra la aceptación y la versión del texto, pero este repositorio no reemplaza la aprobación de una política final.
- Despliega la API sobre HTTPS, establece el secreto de administrador, limita el acceso administrativo y verifica que los respaldos cifrados se puedan restaurar.
- Google Auth está configurado en modo de prueba para `https://limpiaya.github.io`; el correo administrador está agregado como tester. Añade los correos autorizados como testers y completa la verificación de Google para permitir el acceso general. La interfaz de acceso solo se muestra cuando también está configurada `VITE_API_BASE_URL` con una API HTTPS. Google Maps se abre como búsqueda externa y no solicita ubicación del visitante ni carga SDK o clave en la página.

La autorización y el uso de datos deben informar su finalidad y conservar evidencia consultable. Consulta la [Ley 1581 de 2012](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981) y los lineamientos de la [Superintendencia de Industria y Comercio](https://sedeelectronica.sic.gov.co/politica-de-tratamiento-de-datos-personales); revisa los textos con quien sea responsable de la protección de datos de Limpiaya antes de activar la captura en producción.
