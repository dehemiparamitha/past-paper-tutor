# Paperwise — GCE O/L Science Past Paper AI Tutor

Paperwise is a full-stack Retrieval-Augmented Generation (RAG) study assistant built for Sri Lankan GCE O/L Science students. It lets students ask questions grounded in official past papers, textbooks, and marking schemes, explore high-yield syllabus topics, and generate practice questions with AI-assisted grading.

---

## Demo Video

> **To embed your video on GitHub:** Edit `README.md` directly on GitHub and drag-and-drop your `.mp4` / `.mov` recording here — GitHub will automatically upload and render an inline video player.  
> Alternatively, replace the placeholder below with a link to your hosted video (YouTube / Google Drive / Loom):

<!-- Replace this comment with your GitHub-uploaded video URL or YouTube link -->
```text
[Watch Paperwise Demo Video](https://your-video-link-here)
```

---

## Key Features

### Student Workspace
- **Past Paper AI Tutor (`/chat`)** — Answers questions using uploaded GCE O/L Science past papers, textbooks, and marking schemes, with structured sections and sub-question breakdowns (`Part (a)`, `Part (b)`, etc.).
- **Similar Past Paper Search** — Detects question-search queries (e.g. *"Show me past paper questions about the urinary system"*) and retrieves matching past paper questions with year, question number, and type.
- **Per-User Persistent Chat History** — Saves conversations and messages per authenticated student in PostgreSQL (`chat_sessions` & `chat_messages`), with a resizable sidebar (`240px–440px`).
- **Topic Analytics (`/analytics`)** — Surfaces syllabus topic frequencies, trends, and exam priority tiers.
- **Practice Generator (`/practice`)** — Generates MCQ, Structured Essay, and Essay questions by topic, grade, and difficulty, with hints, marking schemes, and automated answer evaluation.
- **Authentication & Onboarding** — Email/password and Google OAuth sign-in, plus a 6-step student profile setup (district, exam, grade, study preferences).

### Admin Workspace
- **Document Management (`/admin/documents`)** — Role-protected admin interface to upload PDFs (past papers, textbooks, marking schemes) to Amazon S3, automatically extract text and index embeddings into ChromaDB, view/download PDFs, retry failed jobs, and delete documents.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, React Router, `react-markdown`, `@react-oauth/google` |
| **Backend** | FastAPI, Python 3.12, SQLAlchemy, Pydantic, PyJWT, bcrypt |
| **AI & RAG** | LangChain, Google Gemini (`langchain-google-genai`), ChromaDB, PyMuPDF (`pymupdf`) |
| **Storage & DB** | PostgreSQL 16, ChromaDB, Amazon S3 (`boto3`) |
| **Infrastructure** | Docker Compose, Nginx, AWS EC2, GitHub Actions CI/CD |

---

## Project Structure

```text
past-paper-tutor/
├── .github/workflows/
│   └── deploy.yml              # CI/CD pipeline (build, validate, SSH deploy to EC2)
├── backend/
│   ├── app/
│   │   ├── api/routes/         # auth, chat, documents, practice, questions
│   │   ├── config/             # settings & environment config
│   │   ├── database/           # SQLAlchemy engine, session, init_db
│   │   ├── models/             # User, Document, Topic, Question, ChatSession, ChatMessage
│   │   ├── rag/                # PDF loader, chunker, retriever, vectorstore
│   │   ├── repositories/       # Data access layer
│   │   ├── schemas/            # Pydantic request/response schemas
│   │   └── services/           # rag_service, chat_service, document_service, practice_service, s3_service, user_service
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/         # AuthPage, ProfileSetup, AdminDocuments, PracticeGenerator, TopicAnalytics, SimilarQuestions, LandingPage
│   │   ├── context/            # AuthContext
│   │   ├── services/           # api.ts (authFetch + token refresh), intent.ts
│   │   ├── styles/             # tokens.css
│   │   └── types/              # api.ts
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
└── docker-compose.yml          # db (PostgreSQL), chroma, backend, frontend
```

---

## Local Development Setup

### Prerequisites
- Python 3.12+
- Node.js 20+
- PostgreSQL 16 (local or Docker)
- ChromaDB (local or Docker)
- Google Gemini API key (and optional AWS credentials for local S3 uploads)

### 1. Backend
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```

The frontend runs at `http://localhost:5173` and connects to `http://localhost:8000` by default (configurable via `VITE_API_URL`).

---

## Environment Variables

Configure these in `.env` (root for Docker Compose) and `backend/.env` (for local backend):

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `POSTGRES_PASSWORD` | PostgreSQL password (Docker Compose) |
| `GEMINI_API_KEY` | Google Gemini API key |
| `CHROMA_HOST` / `CHROMA_PORT` | ChromaDB host and port |
| `AWS_REGION` | AWS S3 region (e.g. `ap-southeast-2`) |
| `S3_BUCKET_NAME` | Private S3 bucket for PDFs |
| `AWS_S3_PREFIX` | S3 key prefix (default `documents/`) |
| `VITE_API_URL` | Backend base URL for frontend build |

---

## Deployment (AWS EC2 + Docker Compose)

Pushing to `main` or `feature/aws-deployment` triggers [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):
1. **Build & Validate**: Type-checks and builds the React frontend (`npm run build`) and compile-checks the Python backend (`python -m compileall backend/app`).
2. **Deploy to EC2**: Connects via SSH, syncs the target branch on EC2, and runs `docker compose up -d --build backend frontend`.
