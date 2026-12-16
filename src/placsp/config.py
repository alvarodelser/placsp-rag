import os
from dataclasses import dataclass

def _env(k, d): return os.getenv(k, d)

@dataclass
class Config:
    vectorizer_url: str
    weaviate_url: str
    weaviate_api_key: str
    weaviate_class: str
    data_dir: str
    codelist_dir: str
    embed_batch_size: int
    embed_workers: int
    extract_workers: int
    build_memory: str
    build_threads: int
    upsert_batch_size: int
    request_timeout: float
    neo4j_url: str
    neo4j_user: str
    neo4j_password: str
    docs_workers: int = 2
    docs_delay: float = 0.5
    docs_days: int = 14
    docs_minutes: float = 60
    invente_fetch: bool = True

def load_config() -> Config:
    return Config(
        vectorizer_url=_env("VECTORIZER_URL", "http://wiig-embed:8089"),
        weaviate_url=_env("WEAVIATE_URL", "http://placsp-weaviate:8080"),
        weaviate_api_key=_env("WEAVIATE_API_KEY", ""),
        weaviate_class=_env("PLACSP_CLASS", "Placsp_licitaciones"),
        data_dir=_env("PLACSP_DATA_DIR", "./data"),
        codelist_dir=_env("PLACSP_CODELIST_DIR", "./codelists"),
        embed_batch_size=int(_env("PLACSP_EMBED_BATCH", "48")),
        embed_workers=int(_env("PLACSP_EMBED_WORKERS", "2")),
        extract_workers=int(_env("PLACSP_EXTRACT_WORKERS", "2")),
        build_memory=_env("PLACSP_BUILD_MEMORY", "4GB"),
        build_threads=int(_env("PLACSP_BUILD_THREADS", "4")),
        upsert_batch_size=int(_env("PLACSP_UPSERT_BATCH", "100")),
        request_timeout=float(_env("PLACSP_TIMEOUT", "600")),
        neo4j_url=_env("NEO4J_URL", ""),
        neo4j_user=_env("NEO4J_USER", "neo4j"),
        neo4j_password=_env("NEO4J_PASSWORD", ""),
        docs_workers=int(_env("PLACSP_DOCS_WORKERS", "2")),
        docs_delay=float(_env("PLACSP_DOCS_DELAY", "0.5")),
        docs_days=int(_env("PLACSP_DOCS_DAYS", "14")),
        docs_minutes=float(_env("PLACSP_DOCS_MINUTES", "60")),
        # The INVENTE host's robots.txt disallows everything: 0 to leave it to a file dropped by hand.
        invente_fetch=_env("PLACSP_INVENTE_FETCH", "1") != "0",
    )
