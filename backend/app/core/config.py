from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # --- App ---
    app_name: str = "Candidate Scoring & Review Dashboard"
    environment: str = "development"

    # --- Database ---
    database_url: str

    # --- Auth / JWT ---
    jwt_secret_key: str
    jwt_algorithm: str 
    access_token_expire_minutes: int

    # --- CORS ---
    cors_origins: str

    # --- Mock AI summary ---
    mock_ai_delay_seconds: int

    # --- Pagination ---
    default_page_size: int = 20
    max_page_size: int = 50


    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
