# AarogyaNote — AI-Powered Clinical Documentation & Telehealth Workspace

[![Live Deployment](https://img.shields.io/badge/Live%20App-aarogyanote.vercel.app-0F766E?style=for-the-badge&logo=vercel&logoColor=white)](https://aarogyanote.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-16.1.6-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%26%20RLS%20PostgreSQL-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![OpenAI Whisper](https://img.shields.io/badge/Speech%20%26%20Clinical%20AI-OpenAI%20Whisper%20%2B%20GPT-412991?style=for-the-badge&logo=openai&logoColor=white)](https://openai.com/)

> **Live Deployment:** **https://aarogyanote.vercel.app**

---

## Table of Contents

- [1. Project Overview](#1-project-overview)
- [2. Core Capabilities & Clinical Workflow](#2-core-capabilities--clinical-workflow)
- [3. System Architecture](#3-system-architecture)
- [4. Technology Stack](#4-technology-stack)
- [5. Authentication, Security & Role Isolation](#5-authentication-security--role-isolation)
- [6. Speech-to-Text & Clinical AI Pipeline](#6-speech-to-text--clinical-ai-pipeline)
- [7. Frontend Routes & Pages](#7-frontend-routes--pages)
- [8. Backend API & WebSocket Endpoints](#8-backend-api--websocket-endpoints)
- [9. Database Schema & Migrations (Supabase)](#9-database-schema--migrations-supabase)
- [10. Environment Variables & API Keys](#10-environment-variables--api-keys)
- [11. Installation & Local Setup](#11-installation--local-setup)
- [12. Docker Deployment](#12-docker-deployment)
- [13. Verification & Testing](#13-verification--testing)
- [14. Project Directory Structure](#14-project-directory-structure)
- [15. Additional Documentation & Guides](#15-additional-documentation--guides)
- [16. Contributors & Acknowledgements](#16-contributors--acknowledgements)

---

## 1. Project Overview

**AarogyaNote** is a full-stack, AI-assisted clinical documentation and telehealth workspace built for doctors, Primary Health Centres (PHCs), and outpatient clinics across India.

During live consultations or in-clinic visits, AarogyaNote streams `16 kHz` mono PCM audio over WebSockets to FastAPI, transcribes speech with **OpenAI Whisper (`whisper-1`)**, reconstructs chronological alternating **`[Doctor]` / `[Patient]`** dialogue turns using **GPT (`gpt-4o-mini` / `OPENAI_MODEL`)**, and generates a structured **16-section Electronic Medical Record (EMR)** with **WHO ICD-10 diagnostic codes** and treatment recommendations. Doctors review, edit, approve, and export encounter records while keeping every patient strictly isolated per clinician via Supabase Auth and PostgreSQL Row Level Security (RLS).

```text
[ Live Clinic / Voice Consultation ]
                 │
    16 kHz Mono 16-bit PCM Audio
                 ▼
[ FastAPI WebSocket (/ws/transcribe) ]
                 │
   OpenAI Whisper-1 + GPT Diarization
                 ▼
[ Alternating [Doctor] / [Patient] Transcript ]
                 │
  Clinical AI Cascade (OpenAI / Gemini / Groq / Rule-Based NLP)
                 ▼
[ 16-Section Standardized EMR + ICD-10 Coding ]
                 │
   Doctor Review, Sign-Off & History Archive (HTML / Printable EMR)
```

---

## 2. Core Capabilities & Clinical Workflow

### 1. Doctor-Isolated Patient Registry
- Doctors manage clinic-registered and walk-in patients under `/doctor/patients` and `/doctor/patients/[id]`.
- Strict doctor isolation: backend (`GET /patients`, `POST /patients/register`, `DELETE /patients/{patient_id}`) and PostgreSQL RLS policies ensure clinicians only view and manage patients linked to their `primary_doctor_id` or treated encounters.
- Supports duplicate-safe patient selection, doctor-scoped local cache fallback (`an_local_patients_v2_<doctorId>`), and longitudinal encounter timelines.

### 2. Guided 3-Step Clinical Consultation Workspace (`/doctor/consultation`)
1. **Select or Register Patient**: Search existing clinic patients or register a walk-in patient inline.
2. **Record & Transcribe Encounter**: Stream `16 kHz` mono 16-bit PCM audio via Web Audio API over WebSocket (`/ws/transcribe`), with support for `en-IN` (English), `hi-IN` (Hindi), and `mr-IN` (Marathi) language hints, alternating speaker diarization, or direct dialogue editing/input.
3. **Generate, Review & Archive EMR**: Synthesize a structured 16-section clinical report (`POST /consultations/generate-report`), review clinical findings, save transcripts and sessions (`an_local_sessions_v2_<doctorId>` + Supabase), and inspect or export formatted HTML/printable EMR documents in `/doctor/history`.

### 3. Standardized 16-Section EMR Structure
- **Encounter Metadata & Disclosure**: Document ID, encounter type, timestamps, physician details, AI disclosure.
- **Clinical Narrative**: Chief Complaint, History of Present Illness (HPI), Past Medical/Surgical/Medication/Allergy History, 7-System Review of Systems (ROS), Vital Signs, Physical Examination, Assessment & Working Impression.
- **Structured Charting**: SOAP Notes (**S**ubjective, **O**bjective, **A**ssessment, **P**lan), Tabulated Symptoms Profile, Differential Diagnoses, WHO/MoHFW **ICD-10 Codes** with supporting evidence, Treatment Plan (medications, investigations, lifestyle advice, follow-up, emergency red flags), and Consultation Outcome.

---

## 3. System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (Next.js 16 / React 19 — Vercel)"]
        Login["/login + 1-Click Demo Evaluator"]
        DoctorUI["Doctor Workspace (/doctor/*)"]
        AudioCap["Web Audio API (16 kHz Mono PCM)"]
        HistoryUI["Consultation History & HTML EMR Export"]
    end

    subgraph Backend["FastAPI Backend (Python 3.11)"]
        Gateway["REST API & Auth Middleware (JWT / JWKS)"]
        STT_WS["WebSocket STT Handler (/ws/transcribe)"]
        Whisper["OpenAI Whisper-1 + GPT Diarization"]
        ClinicalAI["Hybrid Clinical AI & ICD-10 Engine"]
    end

    subgraph ExternalAI["External AI Providers"]
        OpenAI["OpenAI API (Whisper-1 / GPT-4o-mini)"]
        Gemini["Google Gemini 1.5 Flash (Optional Fallback)"]
        Groq["Groq Llama 3.3 70B (Optional Fallback)"]
    end

    subgraph Supabase["Supabase Infrastructure"]
        Auth["Supabase Auth (Email/Password & JWT)"]
        Postgres[("PostgreSQL (12 Tables + RLS)")]
        Realtime["Supabase Realtime"]
    end

    Login --> Auth
    DoctorUI <-->|"HTTPS REST + Bearer JWT"| Gateway
    AudioCap <-->|"WS Binary PCM + JSON Auth"| STT_WS
    STT_WS --> Whisper --> OpenAI

    Gateway --> ClinicalAI
    ClinicalAI -.->|"1st"| OpenAI
    ClinicalAI -.->|"2nd"| Gemini
    ClinicalAI -.->|"3rd"| Groq

    DoctorUI --> HistoryUI
    Gateway <-->|"Service Role Client"| Postgres
    DoctorUI <-->|"Browser SSR Client (RLS)"| Postgres
    DoctorUI <-->|"Realtime Channels"| Realtime
```

---

## 4. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js `16.1.6` (App Router, Turbopack), React `19.2.3`, TypeScript `5.9.3`, `@supabase/ssr`, `@supabase/supabase-js`, Web Audio API |
| **Backend** | FastAPI `>=0.115.0`, Uvicorn `>=0.34.0`, Python `3.11+`, Pydantic v2 (`pydantic-settings`), PyJWT (`[crypto]`), HTTPX, WebSockets `>=12.0` |
| **Speech-to-Text & Diarization** | OpenAI `whisper-1` + GPT (`OPENAI_MODEL`, default `gpt-4o-mini`) via `backend/openai_stt.py` |
| **Clinical AI & Reasoning** | Cascading Cloud LLM pipeline (**OpenAI** → **Google Gemini** → **Groq**) + deterministic fallback (`diagnoassist-clinical-nlp-v3`) |
| **Database & Auth** | Supabase Auth (Email/Password JWT) + Supabase PostgreSQL (12 RLS-protected tables) + Supabase Realtime |
| **Deployment & Containers** | Vercel (`https://aarogyanote.vercel.app`), Docker & Docker Compose (`backend/Dockerfile`, `frontend/Dockerfile`), Windows launchers (`run_backend.bat`, `run_frontend.bat`) |

---

## 5. Authentication, Security & Role Isolation

1. **Doctor-First Portal Routing (`frontend/src/middleware.ts` & `frontend/next.config.ts`)**:
   - Root `/` automatically redirects to `/login` so visitors always land on the sign-in screen first.
   - Legacy `/patient/*` routes redirect to `/doctor/dashboard` (patients are managed as clinic/walk-in records inside the doctor workspace rather than separate portal users).
   - Unauthenticated requests to `/doctor/*` redirect to `/login`.
2. **1-Click Evaluator Demo Access**:
   - `/login` includes a **1-Click Evaluator Demo** option (`Dr. Evaluator` / `evaluator@aarogyanote.in`) that sets `localStorage` (`an_demo_user`) and an `an_demo_user=true` cookie accepted by Next.js middleware, paired with explicit demo token support (`demo-*`) in `backend/auth.py` so evaluators can test the workspace immediately (and use live Whisper transcription & AI reports whenever backend API keys are configured).
3. **Supabase Email/Password Auth & Cooldown Protection**:
   - Signup (`/signup`), Login (`/login`), Forgot Password (`/auth/forgot-password`), Reset Password (`/auth/reset-password`), Role Select (`/auth/role-select`), and PKCE/OTP Callback (`/auth/callback`) with friendly rate-limit/error mapping (`authErrors.ts`) and 60-second resend cooldowns.
   - Google OAuth buttons were intentionally removed from the login/signup UI to keep native Supabase email/password JWT authentication clean and self-contained.
4. **Backend JWT & WebSocket Verification (`backend/auth.py`)**:
   - Verifies Supabase access tokens (`exp`, `sub`, `iss`) using `SUPABASE_JWT_SECRET` (HS256), Supabase JWKS (`/.well-known/jwks.json`), or `/auth/v1/user` fallback introspection.
   - WebSocket `/ws/transcribe` authenticates via `Authorization: Bearer <token>` header or initial JSON frame `{"action": "auth", "token": "<token>"}` (tokens are never passed in query URLs).
   - Enforces doctor identity checks (`_ensure_doctor_role`, `_ensure_user_matches`) and UUID validation (`require_uuid`) across clinical endpoints.

---

## 6. Speech-to-Text & Clinical AI Pipeline

### Speech-to-Text Pipeline (`/ws/transcribe` → `backend/openai_stt.py`)
1. Browser streams raw `16 kHz`, 16-bit, mono PCM chunks over WebSocket (`useGnaniVoice.ts`).
2. FastAPI buffers incoming frames and sends periodic `{"type": "recording", "bytes_received": ...}` heartbeats.
3. On `{"action": "stop"}`, PCM bytes are wrapped into WAV in memory, transcribed with **OpenAI Whisper (`whisper-1`)**, and passed to **GPT (`OPENAI_MODEL`, default `gpt-4o-mini`)** with strict chronological alternating `[Doctor]` / `[Patient]` diarization rules.
4. If `OPENAI_API_KEY` is missing, `/ws/transcribe` immediately sends an explicit missing-key warning message and closes cleanly so the clinician can still type or paste dialogue directly in the UI.

### Clinical AI Priority Cascade (`backend/clinical_ai.py`)
`generate_clinical_report_ai()` evaluates providers in this order:
1. **OpenAI** (`OPENAI_API_KEY`) — model `OPENAI_MODEL` (defaults to `gpt-4o-mini`)
2. **Google Gemini** (`GEMINI_API_KEY`) — model `gemini-1.5-flash`
3. **Groq Cloud** (`GROQ_API_KEY`) — model `llama-3.3-70b-versatile`
4. **Deterministic Clinical NLP Fallback** (`diagnoassist-clinical-nlp-v3`) — multilingual/transliterated regex symptom matching, WHO ICD-10 knowledge base lookup, and rule-based SOAP/medication/investigation generation.

---

## 7. Frontend Routes & Pages

| Route | Purpose |
| :--- | :--- |
| `/` | Redirects to `/login` (`next.config.ts` & `app/page.tsx`) |
| `/login` | Doctor Portal Sign-In, 1-Click Evaluator Demo Login, Resend Verification |
| `/signup` | Doctor Registration with password validation and verification cooldown |
| `/auth/callback` | PKCE code & `token_hash` verification callback + `user_profiles` sync |
| `/auth/forgot-password`, `/auth/reset-password`, `/auth/role-select` | Password recovery and role metadata flows |
| `/doctor/dashboard` | Clinical overview, patient stats, recent consultations & local session metrics |
| `/doctor/patients` | Doctor-isolated patient directory with add/search/delete |
| `/doctor/patients/[id]` | Individual patient longitudinal medical profile & encounter records |
| `/doctor/consultation` | 3-step live consultation workspace (patient select, Whisper STT, EMR generation) |
| `/doctor/history` | Archived consultations, transcripts, EMR viewer & downloadable HTML report export |
| `/doctor/reports` | Redirects to `/doctor/history` |
| `/doctor/profile`, `/doctor/settings` | Clinician profile and clinic/workspace preferences |
| `/patient/*` | Middleware redirects legacy patient routes to `/doctor/dashboard` |

---

## 8. Backend API & WebSocket Endpoints

| Method & Path | Description | Auth Required |
| :--- | :--- | :--- |
| `GET /` | Service health & metadata (`status: "healthy"`, `docs_url: "/docs"`) | No |
| `GET /health` | Simple health probe (`{"status": "ok"}`) | No |
| `POST /auth/login` | Supabase email/password login returning access token | No |
| `POST /patients/register` | Register walk-in/clinic patient scoped to doctor (`public.patients`) | Doctor JWT |
| `GET /patients` | List doctor-isolated patients (`primary_doctor_id` / treated) | Doctor JWT |
| `DELETE /patients/{patient_id}` / `by-name/{patient_name}` | Delete patient record owned by doctor | Doctor JWT |
| `POST /consultations/transcripts`, `GET /consultations/transcripts` | Save and retrieve consultation transcripts (`is_walkin` safe) | Bearer JWT |
| `POST /consultations/requests`, `GET /consultations/requests` | Create and list consultation requests | Bearer JWT |
| `POST /consultations/requests/{request_id}/respond` & `/cancel` | Accept/decline/cancel consultation requests | Bearer JWT |
| `GET /consultations/rooms/{room_id}/verify` | Verify room participation before WebRTC session | Bearer JWT |
| `POST /consultations/generate-report` | Generate structured 16-section EMR draft from transcript | Doctor JWT |
| `POST /consultations/approve-report` | Physician digital sign-off (`draft` → `approved` + `consultation_approvals`) | Doctor JWT |
| `GET /consultations/reports` | Retrieve EMR reports (drafts restricted to attending doctor) | Bearer JWT |
| `POST /consultations/chatbot` | Clinical assistant endpoint grounded in Supabase history | Bearer JWT |
| `WS /ws/transcribe?lang=en-IN` | Live PCM audio streaming → OpenAI Whisper + GPT diarization | WS Bearer / JSON Auth |

---

## 9. Database Schema & Migrations (Supabase)

All schema objects, triggers (`on_auth_user_created`), Realtime publications, and Row Level Security (RLS) policies are consolidated in [`supabase/migrations/0000_base_schema.sql`](supabase/migrations/0000_base_schema.sql) across **12 RLS-enabled tables**:

- `public.user_profiles`
- `public.user_presence`
- `public.patients`
- `public.consultation_requests`
- `public.video_calls`
- `public.call_signals`
- `public.transcriptions`
- `public.patient_details`
- `public.consultation_corrections`
- `public.consultation_approvals`
- `public.prescriptions`
- `public.clinical_translations`

Additional incremental fix migrations included in `supabase/migrations/`:
- `20261129_fix_is_doctor_and_patients.sql` — Fixes `public.is_doctor()` RLS resolution and patient row consistency.
- `20261129_fix_user_profiles_rls.sql` — Hardens `user_profiles` RLS policies.
- `20261130_fix_service_role_grants.sql` — Grants schema/table/default privileges to `service_role`, `authenticated`, and `anon` to resolve `42501` permission errors.

For fresh Supabase provisioning steps, see [`supabase/SETUP_GUIDE.md`](supabase/SETUP_GUIDE.md). For production Custom SMTP / Auth email delivery setup, see [`EMAIL_SETUP_GUIDE.md`](EMAIL_SETUP_GUIDE.md).

---

## 10. Environment Variables & API Keys

> **Security Notice:** Never commit real `.env` files, `SUPABASE_SERVICE_KEY`, `SUPABASE_JWT_SECRET`, or third-party API keys to Git. Use `.env.example` templates and set secrets in your hosting provider (Vercel / Render / Docker env).

### Backend (`backend/.env`)

| Variable | Required? | Default / Example | Description |
| :--- | :--- | :--- | :--- |
| `SUPABASE_URL` | **Yes** | `https://your-project-id.supabase.co` | Independent AarogyaNote Supabase Project URL |
| `SUPABASE_SERVICE_KEY` | **Yes** | `your-supabase-service-role-key-here` | Supabase `service_role` key (**backend-only**, bypasses RLS for verified routes) |
| `SUPABASE_JWT_SECRET` | Optional | `""` | Legacy HS256 JWT secret (optional when using asymmetric JWKS or `/auth/v1/user` verification) |
| `OPENAI_API_KEY` | **Recommended** | `your-openai-api-key-here` | Required for live `/ws/transcribe` OpenAI Whisper (`whisper-1`) STT + GPT diarization, and primary Cloud LLM for EMR generation |
| `OPENAI_MODEL` | Optional | `gpt-4o-mini` | OpenAI chat model used for diarization (`openai_stt.py`) and EMR generation (`clinical_ai.py`) |
| `OPENAI_BASE_URL` | Optional | `https://api.openai.com/v1` | Custom OpenAI-compatible API endpoint |
| `GEMINI_API_KEY` | Optional | `""` | Secondary Cloud LLM fallback (`gemini-1.5-flash`) for EMR generation |
| `GROQ_API_KEY` | Optional | `""` | Tertiary Cloud LLM fallback (`llama-3.3-70b-versatile`) for EMR generation |
| `CORS_ORIGINS` | **Yes** | `http://localhost:3000,https://aarogyanote.vercel.app` | Comma-separated allowed frontend origins for CORS |
| `ENVIRONMENT` | Optional | `development` | `development`, `staging`, or `production` (controls dev-only JWT fallbacks) |

### Frontend (`frontend/.env.local` or `frontend/.env` / Vercel)

| Variable | Required? | Default / Example | Description |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | **Yes** | `https://your-project-id.supabase.co` | Public Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Yes** | `your-supabase-anon-key-here` | Public Supabase `anon` / publishable key |
| `NEXT_PUBLIC_API_URL` | **Yes** | `http://localhost:8000` (or deployed backend URL) | FastAPI REST backend base URL |
| `NEXT_PUBLIC_WS_URL` | **Yes** | `ws://localhost:8000` (or `wss://...`) | FastAPI WebSocket base URL for `/ws/transcribe` |
| `NEXT_PUBLIC_TURN_URL` | Optional | `""` | TURN relay URL for WebRTC NAT traversal |
| `NEXT_PUBLIC_TURN_USERNAME` | Optional | `""` | TURN authentication username |
| `NEXT_PUBLIC_TURN_CREDENTIAL` | Optional | `""` | TURN authentication credential |

---

## 11. Installation & Local Setup

### Prerequisites
- **Node.js** `20+` (or `v18.18+`) and **npm**
- **Python** `3.11+`
- **Supabase** project with `0000_base_schema.sql` (and `20261129_*` / `20261130_*` migrations) applied
- **OpenAI API Key** (`OPENAI_API_KEY`) for Whisper speech transcription, GPT diarization, and Cloud LLM EMR synthesis (deterministic fallback runs if omitted)

### 1. Clone & Configure Environment Files
```bash
git clone https://github.com/mayurii-26/DiagnoAssist_Gnani_AI_Challenge.git
cd DiagnoAssist_Gnani_AI_Challenge

# Backend env
cp backend/.env.example backend/.env

# Frontend env
cp frontend/.env.example frontend/.env.local
```
Fill in your Supabase and OpenAI keys in `backend/.env` and `frontend/.env.local`.

### 2. Backend Setup & Run (Port `8000`)
```bash
cd backend
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1
# Linux / macOS
# source .venv/bin/activate

pip install -r requirements.txt
python -m uvicorn main:app --reload --host 0.0.0.0 --port 8000
```
*(Windows users can also double-click `run_backend.bat` at the repo root.)*

### 3. Frontend Setup & Run (Port `3000`)
```bash
cd frontend
npm install
npm run dev
```
*(Windows users can also double-click `run_frontend.bat` at the repo root.)*

### Local & Production URLs
- **Production Deployment**: **https://aarogyanote.vercel.app**
- **Local Web App (Login)**: `http://localhost:3000/login`
- **Doctor Dashboard**: `http://localhost:3000/doctor/dashboard`
- **Backend Health**: `http://localhost:8000/` & `http://localhost:8000/health`
- **Backend Swagger Docs**: `http://localhost:8000/docs`

---

## 12. Docker Deployment

The repository includes `docker-compose.yml`, `backend/Dockerfile`, and `frontend/Dockerfile` with zero-key startup defaults for local container evaluation:

```bash
# Copy root environment template if overriding defaults
cp .env.example .env

# Build and start both backend (8000) and frontend (3000)
docker compose up --build
```

Services exposed:
- `wisperflow-backend` → `http://localhost:8000`
- `wisperflow-frontend` → `http://localhost:3000`

---

## 13. Verification & Testing

### Frontend TypeScript & Build Verification
```bash
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```

### Backend Syntax & Unit / Integration Verification
```bash
# Python syntax check across all backend modules
python -m py_compile backend/main.py backend/auth.py backend/config.py backend/clinical_ai.py backend/openai_stt.py backend/services/multilingual_service.py

# Security, clinical AI, and schema tests (requires pytest)
pytest tests/test_backend_security.py tests/test_database_schema.py
python tests/test_clinical_ai.py
python tests/generate_and_verify_emr_pdf.py
```

---

## 14. Project Directory Structure

```text
WisprFlow_AarogyaNote/
├── .env.example                              # Root Docker/full-stack environment template
├── docker-compose.yml                        # Multi-container backend + frontend orchestration
├── EMAIL_SETUP_GUIDE.md                      # Custom SMTP & Supabase email verification setup
├── README.md                                 # Project documentation (this file)
├── run_backend.bat                           # Windows backend launcher script
├── run_frontend.bat                          # Windows frontend launcher script
├── test_speech.wav                           # Sample clinical audio file for tests
│
├── backend/
│   ├── Dockerfile                            # Python 3.11 FastAPI container image
│   ├── .env.example                          # Backend environment variable template
│   ├── requirements.txt                      # Python dependencies
│   ├── auth.py                               # Supabase JWT / JWKS / WebSocket auth & demo token
│   ├── clinical_ai.py                        # Hybrid Cloud LLM + deterministic ICD-10 NLP engine
│   ├── config.py                             # Pydantic v2 centralized Settings
│   ├── main.py                               # FastAPI REST endpoints & /ws/transcribe handler
│   ├── openai_stt.py                         # OpenAI Whisper-1 STT + GPT Doctor/Patient diarization
│   └── services/
│       └── multilingual_service.py           # Legacy translation/TTS helper module
│
├── frontend/
│   ├── Dockerfile                            # Node 20 Alpine multi-stage Next.js container
│   ├── .env.example                          # Frontend environment variable template
│   ├── next.config.ts                        # Next.js config (/ -> /login redirect)
│   ├── package.json                          # Next.js 16.1.6 / React 19.2.3 dependencies
│   └── src/
│       ├── middleware.ts                     # Auth guard, demo cookie check, /patient/* redirect
│       ├── app/                              # App Router pages (/login, /signup, /auth/*, /doctor/*)
│       ├── components/                       # AppShell, AuthBrandPanel, AuthProvider, Sidebar, TopBar, etc.
│       ├── hooks/                            # useGnaniVoice (16 kHz PCM WS capture), useDoctorPresence
│       └── lib/                              # apiConfig, authErrors, authCallbackHelper, consultationService, navigationConfig, supabase
│
├── supabase/
│   ├── SETUP_GUIDE.md                        # Fresh Supabase provisioning & verification guide
│   └── migrations/
│       ├── 0000_base_schema.sql              # Consolidated 12-table schema, triggers & RLS
│       ├── 20261105_* / 20261106_*           # Historical phase migrations (idempotent)
│       ├── 20261129_fix_is_doctor_and_patients.sql
│       ├── 20261129_fix_user_profiles_rls.sql
│       └── 20261130_fix_service_role_grants.sql
│
└── tests/                                    # Backend security, Clinical AI, schema, PDF & UI tests
```

---

## 15. Additional Documentation & Guides

- **Live Web App**: [https://aarogyanote.vercel.app](https://aarogyanote.vercel.app)
- **Supabase Database Setup**: [supabase/SETUP_GUIDE.md](supabase/SETUP_GUIDE.md)
- **Production Email & Custom SMTP Setup**: [EMAIL_SETUP_GUIDE.md](EMAIL_SETUP_GUIDE.md)

---

## 16. Contributors & Acknowledgements

Developed collaboratively by:
- **Mayuri Agrawal** ([@mayurii-26](https://github.com/mayurii-26)) — Consultation workflow, live transcription synchronization, and structured EMR integration.
- **Chinmay Ghag** ([@chinmay56](https://github.com/chinmay56)) — OpenAI Whisper & GPT diarization pipeline, clinical AI & ICD-10 extraction, doctor-isolated patient registry, evaluator demo auth, Docker deployment, and project documentation.

### Acknowledgements
- **OpenAI** — Whisper-1 speech recognition, GPT speaker diarization, and structured clinical reasoning.
- **Supabase** — PostgreSQL with Row Level Security (RLS), authentication, and Realtime channels.
- **World Health Organization (WHO)** — Standardized ICD-10 clinical diagnostic classification.
