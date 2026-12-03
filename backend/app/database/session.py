from typing import Generator
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, Session
from app.config.settings import settings
from app.database.base import Base

# Create the SQLAlchemy engine
# pool_pre_ping checks connectivity before handing out connections from the pool
engine = create_engine(
    settings.DATABASE_URL.replace(
        "postgresql://", "postgresql+psycopg2://", 1
    ),
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    echo=False,
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
    class_=Session,
)

def get_db() -> Generator[Session, None, None]:
    """
    FastAPI dependency that yields a SQLAlchemy database session
    and ensures proper closing on request completion.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def init_db() -> None:
    """Create all database tables defined in metadata and ensure schema columns exist."""
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        conn.execute(text(
            "ALTER TABLE documents "
            "ADD COLUMN IF NOT EXISTS processing_status VARCHAR(50) NOT NULL DEFAULT 'UPLOADED', "
            "ADD COLUMN IF NOT EXISTS processing_error TEXT, "
            "ADD COLUMN IF NOT EXISTS processed_at TIMESTAMP WITHOUT TIME ZONE"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_documents_processing_status ON documents (processing_status)"
        ))
