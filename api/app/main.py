import hmac
import json
import re
import secrets
import smtplib
import threading
import time
import hashlib
import base64
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from .config import settings
from .database import Base, SessionLocal, engine, get_session
from .models import AdminLoginCode, Customer, CustomerAccount, Inquiry, Product, Service
from .schemas import AdminCodeRequest, AdminCodeVerify, AdminSessionRead, CustomerAccountRead, CustomerRead, GoogleTokenRequest, InquiryAdminUpdate, InquiryCreate, InquiryRead, ProductBase, ProductCreate, ProductRead, ServiceBase, ServiceCreate, ServiceRead

_bearer = HTTPBearer(auto_error=False)
_rate_lock = threading.Lock()
_inquiry_attempts: dict[str, list[float]] = {}
_RATE_WINDOW_SECONDS = 600
_RATE_LIMIT = 5
_admin_rate_lock = threading.Lock()
_admin_attempts: dict[str, list[float]] = {}
_ADMIN_CODE_TTL_SECONDS = 600
_ADMIN_SESSION_TTL_SECONDS = 1800
_CONSENT_VERSION = "cotizacion-v1"
_CONSENT_TEXT = "Autorizo a Limpiaya a tratar mis datos de contacto y solicitud para responder esta cotización y coordinar el servicio."
_catalog_path = Path(__file__).resolve().parents[2] / "data" / "services.json"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as session:
        if session.scalar(select(Service.id).limit(1)) is None:
            for item in json.loads(_catalog_path.read_text(encoding="utf-8")):
                session.add(Service(**item))
            session.commit()
    yield


app = FastAPI(
    title="Limpiaya API",
    version="1.0.0",
    description="Servicios públicos y solicitudes de cotización de Limpiaya.",
    docs_url=None if settings.environment == "production" else "/docs",
    redoc_url=None,
    openapi_url=None if settings.environment == "production" else "/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=600,
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/v1/admin") or request.url.path == "/v1/inquiries" else "public, max-age=60, stale-while-revalidate=300"
    if settings.environment == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


def _session_token(email: str, expires: int, nonce: str) -> str:
    payload = f"{email}|{expires}|{nonce}"
    signature = hmac.new(settings.admin_session_secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(f"{payload}|{signature}".encode()).decode().rstrip("=")


def _valid_admin_session(token: str) -> bool:
    if not settings.admin_session_secret:
        return False
    try:
        decoded = base64.urlsafe_b64decode(token + "=" * (-len(token) % 4)).decode()
        email, expires_text, nonce, signature = decoded.split("|", 3)
        expires = int(expires_text)
    except (ValueError, UnicodeDecodeError):
        return False
    payload = f"{email}|{expires}|{nonce}"
    expected = hmac.new(settings.admin_session_secret.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return (
        hmac.compare_digest(signature, expected)
        and hmac.compare_digest(email.casefold(), settings.admin_email.casefold())
        and int(time.time()) < expires
    )


def require_admin(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> None:
    supplied = credentials.credentials if credentials else ""
    if supplied and _valid_admin_session(supplied):
        return
    if settings.admin_api_key and supplied and hmac.compare_digest(supplied, settings.admin_api_key):
        return
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sesión administrativa inválida o vencida", headers={"WWW-Authenticate": "Bearer"})


def _limit_admin_code_requests(request: Request, email: str) -> None:
    client = request.client.host if request.client else "unknown"
    now = time.monotonic()
    keys = {f"ip:{client}", f"email:{email.casefold()}"}
    with _admin_rate_lock:
        for key in keys:
            attempts = [instant for instant in _admin_attempts.get(key, []) if now - instant < 900]
            if len(attempts) >= 3:
                _admin_attempts[key] = attempts
                raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Espera unos minutos antes de solicitar otro código")
            attempts.append(now)
            _admin_attempts[key] = attempts


def _send_admin_code(code: str) -> None:
    required = (settings.smtp_host, settings.smtp_user, settings.smtp_password, settings.smtp_from)
    if not all(required) or not settings.admin_email:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Configura el correo SMTP del administrador en .env")
    message = EmailMessage()
    message["Subject"] = "Código seguro de acceso a Limpiaya"
    message["From"] = settings.smtp_from
    message["To"] = settings.admin_email
    message.set_content(
        f"Tu código de acceso al panel administrativo de Limpiaya es: {code}\n\n"
        "Vence en 10 minutos y solo se puede usar una vez. Si no solicitaste este acceso, ignora este correo."
    )
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=12) as smtp:
            smtp.ehlo()
            if settings.smtp_starttls:
                smtp.starttls()
                smtp.ehlo()
            smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(message)
    except (OSError, smtplib.SMTPException):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="No se pudo enviar el código. Revisa la configuración SMTP.") from None


def enforce_inquiry_rate_limit(request: Request) -> None:
    client = request.client.host if request.client else "unknown"
    now = time.monotonic()
    with _rate_lock:
        attempts = [instant for instant in _inquiry_attempts.get(client, []) if now - instant < _RATE_WINDOW_SECONDS]
        if len(attempts) >= _RATE_LIMIT:
            _inquiry_attempts[client] = attempts
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Intenta de nuevo más tarde")
        attempts.append(now)
        _inquiry_attempts[client] = attempts
        if len(_inquiry_attempts) > 1000:
            for address, values in list(_inquiry_attempts.items()):
                if not values or now - values[-1] >= _RATE_WINDOW_SECONDS:
                    _inquiry_attempts.pop(address, None)


@app.get("/health", tags=["status"])
def health(session: Session = Depends(get_session)):
    session.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.get("/v1/services", response_model=list[ServiceRead], tags=["services"])
def list_services(session: Session = Depends(get_session)):
    return session.scalars(select(Service).where(Service.active.is_(True)).order_by(Service.sort_order, Service.name)).all()


@app.get("/v1/products", response_model=list[ProductRead], tags=["products"])
def list_products(session: Session = Depends(get_session)):
    return session.scalars(select(Product).where(Product.active.is_(True)).order_by(Product.sort_order, Product.name)).all()


@app.post("/v1/inquiries", status_code=status.HTTP_201_CREATED, tags=["inquiries"])
def create_inquiry(payload: InquiryCreate, request: Request, session: Session = Depends(get_session)):
    if payload.website:
        return {"status": "accepted"}
    enforce_inquiry_rate_limit(request)
    if not payload.consent:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Debes autorizar el uso de tus datos para enviar la solicitud")

    service = session.get(Service, payload.service_id)
    if service is None or not service.active:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Selecciona un servicio disponible")

    digits = re.sub(r"\D", "", payload.phone)
    canonical_phone = f"+{digits}"
    customer = session.scalar(select(Customer).where(Customer.phone == canonical_phone))
    if customer is None:
        customer = Customer(name=payload.name, phone=canonical_phone, email=str(payload.email) if payload.email else None, city=payload.city)
        session.add(customer)
        session.flush()
    else:
        customer.name = payload.name
        customer.email = str(payload.email) if payload.email else None
        customer.city = payload.city

    inquiry = Inquiry(
        customer=customer,
        service=service,
        message=payload.message or None,
        consent_version=_CONSENT_VERSION,
        consent_text=_CONSENT_TEXT,
        consented_at=datetime.now(timezone.utc),
    )
    session.add(inquiry)
    session.commit()
    return {"status": "received", "inquiry_id": inquiry.id}


@app.post("/v1/auth/google", response_model=CustomerAccountRead, tags=["auth"])
def sign_in_with_google(payload: GoogleTokenRequest, request: Request, session: Session = Depends(get_session)):
    if not settings.google_client_id:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="El inicio de sesión con Google aún no está configurado")
    enforce_inquiry_rate_limit(request)
    try:
        identity = id_token.verify_oauth2_token(payload.credential, GoogleRequest(), settings.google_client_id)
    except (ValueError, GoogleAuthError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No se pudo verificar la sesión de Google") from None

    email = identity.get("email")
    subject = identity.get("sub")
    if not subject or not email or identity.get("email_verified") is not True:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google no confirmó el correo de esta cuenta")

    account = session.scalar(select(CustomerAccount).where(CustomerAccount.google_subject == subject))
    if account is None:
        account = CustomerAccount(google_subject=subject, email=email, name=identity.get("name") or email)
        session.add(account)
    else:
        account.email = email
        account.name = identity.get("name") or email
        account.last_login_at = datetime.now(timezone.utc)
    session.commit()
    session.refresh(account)
    return CustomerAccountRead(id=account.id, email=account.email, name=account.name)


@app.delete("/v1/auth/google", status_code=status.HTTP_204_NO_CONTENT, tags=["auth"])
def delete_google_account(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    session: Session = Depends(get_session),
):
    if not settings.google_client_id:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="El inicio de sesión con Google aún no está configurado")
    enforce_inquiry_rate_limit(request)
    try:
        identity = id_token.verify_oauth2_token(credentials.credentials if credentials else "", GoogleRequest(), settings.google_client_id)
    except (ValueError, GoogleAuthError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No se pudo verificar la sesión de Google") from None
    account = session.scalar(select(CustomerAccount).where(CustomerAccount.google_subject == identity.get("sub")))
    if account is not None:
        session.delete(account)
        session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.post("/v1/admin/auth/request-code", status_code=status.HTTP_202_ACCEPTED, tags=["admin-auth"])
def request_admin_code(payload: AdminCodeRequest, request: Request, session: Session = Depends(get_session)):
    email = str(payload.email).casefold()
    allowed = bool(settings.admin_email and hmac.compare_digest(email, settings.admin_email.casefold()))
    _limit_admin_code_requests(request, email if allowed else "unauthorized")
    if not allowed:
        return {"status": "accepted", "message": "Si el correo está autorizado, recibirás un código."}
    if not settings.admin_session_secret:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="La sesión administrativa aún no está configurada")

    code = f"{secrets.randbelow(1_000_000):06d}"
    code_hash = hmac.new(settings.admin_session_secret.encode(), f"{email}:{code}".encode(), hashlib.sha256).hexdigest()
    now = datetime.now(timezone.utc)
    challenge = AdminLoginCode(email=email, code_hash=code_hash, expires_at=now + timedelta(seconds=_ADMIN_CODE_TTL_SECONDS))
    session.add(challenge)
    session.commit()
    _send_admin_code(code)
    return {"status": "accepted", "message": "Si el correo está autorizado, recibirás un código."}


@app.post("/v1/admin/auth/verify-code", response_model=AdminSessionRead, tags=["admin-auth"])
def verify_admin_code(payload: AdminCodeVerify, session: Session = Depends(get_session)):
    email = str(payload.email).casefold()
    if not settings.admin_email or not hmac.compare_digest(email, settings.admin_email.casefold()) or not settings.admin_session_secret:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Código inválido o vencido")
    challenge = session.scalar(
        select(AdminLoginCode)
        .where(AdminLoginCode.email == email, AdminLoginCode.consumed_at.is_(None))
        .order_by(AdminLoginCode.created_at.desc())
        .limit(1)
    )
    now = datetime.now(timezone.utc)
    if challenge is None or challenge.attempts >= 5:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Código inválido o vencido")
    expires_at = challenge.expires_at.replace(tzinfo=timezone.utc) if challenge.expires_at.tzinfo is None else challenge.expires_at
    expected = hmac.new(settings.admin_session_secret.encode(), f"{email}:{payload.code}".encode(), hashlib.sha256).hexdigest()
    challenge.attempts += 1
    if now >= expires_at or not hmac.compare_digest(challenge.code_hash, expected):
        if challenge.attempts >= 5 or now >= expires_at:
            challenge.consumed_at = now
        session.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Código inválido o vencido")
    challenge.consumed_at = now
    session.commit()
    expires = int(time.time()) + _ADMIN_SESSION_TTL_SECONDS
    token = _session_token(email, expires, secrets.token_urlsafe(18))
    return AdminSessionRead(access_token=token, expires_in=_ADMIN_SESSION_TTL_SECONDS)


@app.get("/v1/admin/inquiries", response_model=list[InquiryRead], dependencies=[Depends(require_admin)], tags=["admin"])
def list_inquiries(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=50, ge=1, le=100),
    session: Session = Depends(get_session),
):
    inquiries = session.scalars(
        select(Inquiry).options(joinedload(Inquiry.customer), joinedload(Inquiry.service)).order_by(Inquiry.created_at.desc()).offset(offset).limit(limit)
    ).all()
    return [
        InquiryRead(
            id=item.id,
            customer_id=item.customer.id,
            customer_name=item.customer.name,
            phone=item.customer.phone,
            email=item.customer.email,
            city=item.customer.city,
            service_id=item.service.id,
            service_name=item.service.name,
            message=item.message,
            status=item.status,
            consent_version=item.consent_version,
            consent_text=item.consent_text,
            consented_at=item.consented_at,
            created_at=item.created_at,
        )
        for item in inquiries
    ]


@app.patch("/v1/admin/inquiries/{inquiry_id}", response_model=InquiryRead, dependencies=[Depends(require_admin)], tags=["admin"])
def update_inquiry(inquiry_id: int, payload: InquiryAdminUpdate, session: Session = Depends(get_session)):
    inquiry = session.scalar(
        select(Inquiry).options(joinedload(Inquiry.customer), joinedload(Inquiry.service)).where(Inquiry.id == inquiry_id)
    )
    if inquiry is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud no encontrada")
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Indica al menos un cambio")
    if "status" in changes and changes["status"] is not None:
        inquiry.status = changes["status"]
    for field in ("customer_name", "phone", "email", "city"):
        if field in changes:
            setattr(inquiry.customer, {"customer_name": "name"}.get(field, field), changes[field])
    if "service_id" in changes and changes["service_id"] is not None:
        service = session.get(Service, changes["service_id"])
        if service is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="El servicio seleccionado no existe")
        inquiry.service_id = service.id
    if "message" in changes:
        inquiry.message = changes["message"]
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ese teléfono ya está asociado a otro cliente") from error
    session.refresh(inquiry)
    return InquiryRead(
        id=inquiry.id,
        customer_id=inquiry.customer.id,
        customer_name=inquiry.customer.name,
        phone=inquiry.customer.phone,
        email=inquiry.customer.email,
        city=inquiry.customer.city,
        service_id=inquiry.service.id,
        service_name=inquiry.service.name,
        message=inquiry.message,
        status=inquiry.status,
        consent_version=inquiry.consent_version,
        consent_text=inquiry.consent_text,
        consented_at=inquiry.consented_at,
        created_at=inquiry.created_at,
    )


@app.get("/v1/admin/customers", response_model=list[CustomerRead], dependencies=[Depends(require_admin)], tags=["admin"])
def list_customers(
    offset: int = Query(default=0, ge=0, le=100000),
    limit: int = Query(default=50, ge=1, le=100),
    session: Session = Depends(get_session),
):
    return session.scalars(select(Customer).order_by(Customer.created_at.desc()).offset(offset).limit(limit)).all()


@app.delete("/v1/admin/customers/{customer_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_admin)], tags=["admin"])
def delete_customer(customer_id: int, session: Session = Depends(get_session)):
    customer = session.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente no encontrado")
    session.delete(customer)
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/v1/admin/services", response_model=list[ServiceRead], dependencies=[Depends(require_admin)], tags=["admin"])
def list_all_services(session: Session = Depends(get_session)):
    return session.scalars(select(Service).order_by(Service.sort_order, Service.name)).all()


@app.post("/v1/admin/services", response_model=ServiceRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_admin)], tags=["admin"])
def create_service(payload: ServiceCreate, session: Session = Depends(get_session)):
    service = Service(**payload.model_dump())
    session.add(service)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ya existe un servicio con ese identificador") from error
    session.refresh(service)
    return service


@app.put("/v1/admin/services/{service_id}", response_model=ServiceRead, dependencies=[Depends(require_admin)], tags=["admin"])
def update_service(service_id: str, payload: ServiceBase, session: Session = Depends(get_session)):
    service = session.get(Service, service_id)
    if service is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Servicio no encontrado")
    for key, value in payload.model_dump().items():
        setattr(service, key, value)
    session.commit()
    session.refresh(service)
    return service


@app.delete("/v1/admin/services/{service_id}", response_model=ServiceRead, dependencies=[Depends(require_admin)], tags=["admin"])
def deactivate_service(service_id: str, session: Session = Depends(get_session)):
    service = session.get(Service, service_id)
    if service is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Servicio no encontrado")
    service.active = False
    session.commit()
    session.refresh(service)
    return service


@app.get("/v1/admin/products", response_model=list[ProductRead], dependencies=[Depends(require_admin)], tags=["admin"])
def list_all_products(session: Session = Depends(get_session)):
    return session.scalars(select(Product).order_by(Product.sort_order, Product.name)).all()


@app.post("/v1/admin/products", response_model=ProductRead, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_admin)], tags=["admin"])
def create_product(payload: ProductCreate, session: Session = Depends(get_session)):
    product = Product(**payload.model_dump())
    session.add(product)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Ya existe un producto con ese identificador") from error
    session.refresh(product)
    return product


@app.put("/v1/admin/products/{product_id}", response_model=ProductRead, dependencies=[Depends(require_admin)], tags=["admin"])
def update_product(product_id: str, payload: ProductBase, session: Session = Depends(get_session)):
    product = session.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Producto no encontrado")
    for key, value in payload.model_dump().items():
        setattr(product, key, value)
    session.commit()
    session.refresh(product)
    return product


@app.delete("/v1/admin/products/{product_id}", response_model=ProductRead, dependencies=[Depends(require_admin)], tags=["admin"])
def deactivate_product(product_id: str, session: Session = Depends(get_session)):
    product = session.get(Product, product_id)
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Producto no encontrado")
    product.active = False
    session.commit()
    session.refresh(product)
    return product
