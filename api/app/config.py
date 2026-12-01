from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(case_sensitive=False, extra="ignore")

    database_url: str = "sqlite:///./api/limpiaya.db"
    admin_api_key: str = ""
    google_client_id: str = ""
    cors_origins: str = "https://limpiaya.github.io,http://localhost:5173"
    environment: str = "development"

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip().rstrip("/") for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
