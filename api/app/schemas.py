import re
from datetime import datetime
from typing import Annotated
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


ShortText = Annotated[str, Field(strip_whitespace=True)]


class ServiceBase(BaseModel):
    name: Annotated[str, Field(min_length=2, max_length=120, strip_whitespace=True)]
    category: Annotated[str, Field(min_length=2, max_length=80, strip_whitespace=True)]
    image: Annotated[str, Field(min_length=1, max_length=240)]
    description: Annotated[str, Field(min_length=5, max_length=500, strip_whitespace=True)]
    active: bool = True
    sort_order: int = Field(default=0, ge=0, le=10000)

    @field_validator("image")
    @classmethod
    def image_must_be_local(cls, value: str) -> str:
        if not value.startswith("/images/") or value.startswith("//") or ".." in value:
            raise ValueError("La imagen debe ser una ruta local dentro de /images/")
        return value


class ServiceCreate(ServiceBase):
    id: Annotated[str, Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", min_length=2, max_length=60)]


class ServiceRead(ServiceBase):
    model_config = ConfigDict(from_attributes=True)
    id: str


class InquiryCreate(BaseModel):
    name: Annotated[str, Field(min_length=2, max_length=100, strip_whitespace=True)]
    phone: Annotated[str, Field(min_length=7, max_length=25, strip_whitespace=True)]
    email: EmailStr | None = None
    city: Annotated[str, Field(min_length=2, max_length=80, strip_whitespace=True)]
    service_id: Annotated[str, Field(min_length=2, max_length=60)]
    message: Annotated[str | None, Field(max_length=1000, strip_whitespace=True)] = None
    consent: bool
    website: Annotated[str, Field(max_length=200)] = ""

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        if not re.fullmatch(r"\+?[0-9 ().-]{7,25}", value) or not 7 <= len(re.sub(r"\D", "", value)) <= 15:
            raise ValueError("Escribe un teléfono válido")
        return value

    @field_validator("email", mode="before")
    @classmethod
    def empty_email_is_none(cls, value):
        return value or None


class InquiryRead(BaseModel):
    id: int
    customer_id: int
    customer_name: str
    phone: str
    email: str | None
    city: str
    service_id: str
    service_name: str
    message: str | None
    status: str
    consent_version: str
    consent_text: str
    consented_at: datetime
    created_at: datetime


class InquiryStatusUpdate(BaseModel):
    status: Literal["new", "contacted", "quoted", "closed"]


class InquiryAdminUpdate(BaseModel):
    status: Literal["new", "contacted", "quoted", "closed"] | None = None
    customer_name: Annotated[str, Field(min_length=2, max_length=100, strip_whitespace=True)] | None = None
    phone: Annotated[str, Field(min_length=7, max_length=25, strip_whitespace=True)] | None = None
    email: EmailStr | None = None
    city: Annotated[str, Field(min_length=2, max_length=80, strip_whitespace=True)] | None = None
    service_id: Annotated[str, Field(min_length=2, max_length=60)] | None = None
    message: Annotated[str, Field(max_length=1000, strip_whitespace=True)] | None = None

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str | None) -> str | None:
        if value is not None and (not re.fullmatch(r"\+?[0-9 ().-]{7,25}", value) or not 7 <= len(re.sub(r"\D", "", value)) <= 15):
            raise ValueError("Escribe un teléfono válido")
        return value

    @field_validator("email", mode="before")
    @classmethod
    def empty_email_is_none(cls, value):
        return value or None


class GoogleTokenRequest(BaseModel):
    credential: Annotated[str, Field(min_length=100, max_length=8192)]


class CustomerAccountRead(BaseModel):
    id: int
    email: EmailStr
    name: str


class CustomerRead(BaseModel):
    id: int
    name: str
    phone: str
    email: str | None
    city: str
    created_at: datetime
    updated_at: datetime


class AdminCodeRequest(BaseModel):
    email: EmailStr


class AdminCodeVerify(BaseModel):
    email: EmailStr
    code: Annotated[str, Field(pattern=r"^\d{6}$")]


class AdminSessionRead(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class ProductBase(BaseModel):
    name: Annotated[str, Field(min_length=2, max_length=120, strip_whitespace=True)]
    category: Annotated[str, Field(min_length=2, max_length=80, strip_whitespace=True)]
    kind: Literal["elaborado", "distribuido"]
    description: Annotated[str, Field(min_length=5, max_length=500, strip_whitespace=True)]
    image: Annotated[str, Field(min_length=1, max_length=240)] = "/limpiaya-logo.webp"
    price: float | None = Field(default=None, ge=0, le=999999999)
    active: bool = True
    sort_order: int = Field(default=0, ge=0, le=10000)

    @field_validator("image")
    @classmethod
    def image_must_be_local(cls, value: str) -> str:
        if value != "/limpiaya-logo.webp" and (not value.startswith("/images/") or ".." in value or value.startswith("//")):
            raise ValueError("La imagen debe ser una ruta local dentro de /images/")
        return value


class ProductCreate(ProductBase):
    id: Annotated[str, Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", min_length=2, max_length=60)]


class ProductRead(ProductBase):
    model_config = ConfigDict(from_attributes=True)
    id: str
