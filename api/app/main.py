import hmac
import json
import re
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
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
from .models import Customer, CustomerAccount, Inquiry, Service
from .schemas import CustomerAccountRead, CustomerRead, GoogleTokenRequest, InquiryCreate, InquiryRead, ServiceBase, ServiceCreate, ServiceRead

_bearer = HTTPBearer(auto_error=False)
_rate_lock = threading.Lock()
_inquiry_attempts: dict[str, list[float]] = {}
_RATE_WINDOW_SECONDS = 600
_RATE_LIMIT = 5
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
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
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


def require_admin(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> None:
    if not settings.admin_api_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="La administración de la API no está configurada")
    supplied = credentials.credentials if credentials else ""
    if not hmac.compare_digest(supplied, settings.admin_api_key):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Credenciales inválidas", headers={"WWW-Authenticate": "Bearer"})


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
