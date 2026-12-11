from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config.settings import settings
from app.api.routes.auth import router as auth_router
from app.api.routes.documents import router as documents_router
from app.api.routes.questions import router as questions_router
from app.api.routes.chat import router as chat_router
from app.api.routes.practice import router as practice_router
from app.database.session import init_db

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="Intelligent AI Past Paper Tutor API with PostgreSQL Document Modeling and Chroma Semantic Retrieval",
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
def on_startup():
    """Attempt database table initialization and ensure default admin exists."""
    try:
        init_db()
        print("✓ Database initialized successfully.")
    except Exception as e:
        print(f"! Database initialization note: {e}")

    try:
        from app.database.session import SessionLocal
        from app.services.user_service import UserService
        with SessionLocal() as db:
            service = UserService(db)
            service.seed_admin_user(email="admin@paperwise.lk")
            service.seed_admin_user(email="admin@paperwise.com")
            print("✓ Default admin accounts verified (admin@paperwise.lk, admin@paperwise.com).")
    except Exception as e:
        print(f"! Admin auto-seed note: {e}")

@app.get("/")
@app.get("/api")
@app.get("/api/")
async def root():
    return {
        "name": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "status": "online",
        "docs_url": "/docs",
    }

# Register all modular routers (chat_router before questions_router so /api/questions/similar isn't shadowed by /{question_id})
app.include_router(auth_router)
app.include_router(documents_router)
app.include_router(chat_router)
app.include_router(questions_router)
app.include_router(practice_router)
