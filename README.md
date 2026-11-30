# AarogyaNote — AI-Powered Clinical Documentation & Multilingual Telehealth Workspace

[![Live Deployment](https://img.shields.io/badge/Live%20App-aarogyanote.vercel.app-0F766E?style=for-the-badge&logo=vercel&logoColor=white)](https://aarogyanote.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-16.1.6-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%26%20RLS%20PostgreSQL-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![OpenAI Whisper](https://img.shields.io/badge/Speech%20AI-Whisper%20%2B%20GPT%20Diarization-412991?style=for-the-badge&logo=openai&logoColor=white)](https://openai.com/)
[![Gnani AI](https://img.shields.io/badge/Multilingual-Gnani%20Vachana%20%26%20Timbre-0D9488?style=for-the-badge)](https://www.gnani.ai/)

> **Live Deployment:** **https://aarogyanote.vercel.app**

---

## Table of Contents

- [1. Project Overview](#1-project-overview)
- [2. Core Capabilities & Clinical Workflow](#2-core-capabilities--clinical-workflow)
- [3. System Architecture](#3-system-architecture)
- [4. Technology Stack](#4-technology-stack)
- [5. Authentication, Security & Role Isolation](#5-authentication-security--role-isolation)
- [6. Speech-to-Text, Clinical AI & Multilingual Engine](#6-speech-to-text-clinical-ai--multilingual-engine)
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

**AarogyaNote** is a full-stack, AI-assisted clinical documentation and multilingual telehealth platform built for doctors, Primary Health Centres (PHCs), and outpatient clinics across India. (It builds upon and supersedes the earlier *DiagnoAssist* prototype with a dedicated doctor-first workspace, production Supabase auth/RLS isolation, OpenAI Whisper + GPT speaker diarization, Docker containerization, and a redesigned clinical UI.)

During live consultations or in-clinic visits, AarogyaNote captures clinician–patient speech over WebSockets (`16 kHz` mono PCM), produces alternating **`[Doctor]` / `[Patient]`** diarized transcripts, generates a structured **16-section Electronic Medical Record (EMR)** with **WHO ICD-10 diagnostic codes**, enforces physician review and sign-off (`draft` → `approved`), and translates approved clinical records and chatbot guidance across **10 Indian languages** with natural voice playback.

```text
[ Live Clinic / WebRTC Consultation ]
                 │
    16 kHz Mono 16-bit PCM Audio
                 ▼
[ FastAPI WebSocket (/ws/transcribe) ]
                 │
   OpenAI Whisper-1 + GPT Diarization
                 ▼
[ Alternating [Doctor] / [Patient] Transcript ]
                 │
  Hybrid Clinical AI (OpenAI / Gemini / Groq / Rule-Based NLP)
                 ▼
[ 16-Section Standardized EMR + ICD-10 Coding ]
                 │
   Physician Sign-Off (draft -> approved)
                 ▼
[ Gnani Vachana 10-Language NMT + Timbre TTS + Printable PDF ]
```

---

## 2. Core Capabilities & Clinical Workflow

### 1. Doctor-Isolated Patient Registry
- Doctors manage their own clinic-registered and walk-in patients under `/doctor/patients` and `/doctor/patients/[id]`.
- Strict doctor isolation: backend (`GET /patients`, `POST /patients/register`, `DELETE /patients/{id}`) and PostgreSQL RLS policies ensure clinicians only view and manage patients linked to their `primary_doctor_id` or treated encounters.
- Supports duplicate-safe patient selection, local fallback caching scoped per doctor ID, and full longitudinal encounter timelines.

### 2. Guided 3-Step Clinical Consultation Workspace (`/doctor/consultation`)
1. **Select or Register Patient**: Search existing clinic patients or register a walk-in patient inline.
2. **Record / Live Transcribe**: Stream `16 kHz` PCM audio from the browser via Web Audio API (`useGnaniVoice`) or conduct live WebRTC peer-to-peer video consultations (`VideoPanel`) with Supabase Realtime signaling (`room-signaling:<room_id>`). Supports `en-IN` (English), `hi-IN` (Hindi), and `mr-IN` (Marathi) language hints.
3. **Generate, Review & Sign EMR**: Synthesize a structured 16-section clinical report, inspect AI-suggested diagnoses vs. clinician edits inside `ClinicalReportModal`, digitally sign & approve (`POST /consultations/approve-report`), and export print/PDF summaries (`PrintableEMRDocument`).

### 3. Standardized 16-Section EMR Structure
- **Encounter Metadata & Disclosure**: Document ID, encounter type, timestamps, physician authentication, AI disclosure.
- **Clinical Narrative**: Chief Complaint, History of Present Illness (HPI), Past Medical/Surgical/Medication/Allergy History, 7-System Review of Systems (ROS), Vital Signs, Physical Examination, Assessment & Working Impression.
- **Structured Charting**: SOAP Notes (**S**ubjective, **O**bjective, **A**ssessment, **P**lan), Tabulated Symptoms Profile, Differential Diagnoses, WHO/MoHFW **ICD-10 Codes** with verbatim evidence, Treatment Plan (medications, investigations, lifestyle advice, follow-up, emergency red flags), and Consultation Outcome.

### 4. Multilingual Accessibility & Voice AI Assistant
- **10 Supported Languages**: English (`en`), Hindi (`hi`), Marathi (`mr`), Tamil (`ta`), Telugu (`te`), Bengali (`bn`), Gujarati (`gu`), Kannada (`kn`), Malayalam (`ml`), and Punjabi (`pa`).
- **Clinical Record & Transcript Translation**: Translates narrative EMR fields and dialogue lines via **Gnani AI Vachana Translation** while preserving ICD-10 codes, dosages (`500mg`, `1-0-1`), and speaker labels, with caching in `public.clinical_translations`.
- **Voice-Enabled Multilingual Chatbot (`MultilingualChatbot`)**: Answers patient/record queries grounded in Supabase history (`patient_details`, `consultation_requests`, `transcriptions`, `prescriptions`), screens red-flag emergencies first, and speaks responses aloud in 24 kHz WAV audio via **Gnani AI Timbre TTS (`timbre-v2.5`)**.

---

## 3. System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (Next.js 16 / React 19 — Vercel)"]
        Login["/login + 1-Click Demo Evaluator"]
        DoctorUI["Doctor Workspace (/doctor/*)"]
        AudioCap["Web Audio API (16 kHz Mono PCM)"]
        WebRTC["WebRTC Media & VideoPanel"]
        ChatbotUI["Multilingual Voice Chatbot"]
        PrintEMR["Printable EMR & PDF Renderer"]
    end

    subgraph Backend["FastAPI Backend (Python 3.11)"]
        Gateway["REST API & Auth Middleware (JWT / JWKS)"]
        STT_WS["WebSocket STT Handler (/ws/transcribe)"]
        Whisper["OpenAI Whisper-1 + GPT Diarization"]
        ClinicalAI["Hybrid Clinical AI & ICD-10 Engine"]
        MultiSvc["Multilingual Service (Gnani NMT & TTS)"]
    end

    subgraph ExternalAI["External AI Services"]
        OpenAI["OpenAI API (Whisper-1 / GPT-4o-mini)"]
        Gemini["Google Gemini 1.5 Flash (Fallback)"]
        Groq["Groq Llama 3.3 70B (Fallback)"]
        Gnani["Gnani AI (Vachana Translate & Timbre TTS)"]
    end

    subgraph Supabase["Supabase Infrastructure"]
        Auth["Supabase Auth (Email/Password & JWT)"]
        Postgres[("PostgreSQL (12 Tables + RLS)")]
        Realtime["Supabase Realtime (WebRTC Signaling)"]
    end

    Login --> Auth
    DoctorUI <-->|"HTTPS REST + Bearer JWT"| Gateway
    AudioCap <-->|"WS Binary PCM + JSON Auth"| STT_WS
    STT_WS --> Whisper --> OpenAI
    WebRTC <-->|"P2P SRTP Audio/Video"| WebRTC
    WebRTC <-->|"SDP / ICE Signaling"| Realtime

    Gateway --> ClinicalAI
    ClinicalAI -.->|"1st"| OpenAI
    ClinicalAI -.->|"2nd"| Gemini
    ClinicalAI -.->|"3rd"| Groq

    Gateway --> MultiSvc --> Gnani
    ChatbotUI --> Gateway
    DoctorUI --> PrintEMR
    Gateway <-->|"Service Role Client"| Postgres
    DoctorUI <-->|"Browser SSR Client (RLS)"| Postgres
```

---

## 4. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js `16.1.6` (App Router, Turbopack), React `19.2.3`, TypeScript `5.9.3`, `@supabase/ssr`, `@supabase/supabase-js`, Web Audio API, WebRTC (`RTCPeerConnection`) |
| **Backend** | FastAPI `>=0.115.0`, Uvicorn `>=0.34.0`, Python `3.11+`, Pydantic v2 (`pydantic-settings`), PyJWT (`[crypto]`), HTTPX, WebSockets `>=12.0` |
| **Speech-to-Text & Diarization** | OpenAI `whisper-1` + GPT (`gpt-4o-mini` / `OPENAI_MODEL`) via `backend/openai_stt.py` (`GNANI_STT_URL` / `prisma-v3.0` retained as optional config) |
| **Clinical AI & Reasoning** | Cascading Cloud LLM pipeline (**OpenAI** → **Google Gemini** → **Groq**) + deterministic fallback (`diagnoassist-clinical-nlp-v3`) |
| **Multilingual NMT & TTS** | Gnani AI **Vachana Translation API** (`api/v1/translate`) & **Timbre TTS v2.5** (`api/v1/tts/inference`, voice `Nalini`) |
| **Database & Auth** | Supabase Auth (Email/Password JWT) + Supabase PostgreSQL (12 RLS-protected tables) + Supabase Realtime |
| **Deployment & Containers** | Vercel (`https://aarogyanote.vercel.app`), Docker & Docker Compose (`backend/Dockerfile`, `frontend/Dockerfile`), Windows launchers (`run_backend.bat`, `run_frontend.bat`) |

---

## 5. Authentication, Security & Role Isolation

1. **Doctor-First Portal Routing (`frontend/src/middleware.ts` & `frontend/next.config.ts`)**:
   - Root `/` automatically redirects to `/login` so visitors always land on the authentication screen first.
   - Legacy `/patient/*` routes redirect to `/doctor/dashboard` (patients are managed as clinic/walk-in records inside the doctor workspace rather than separate portal users).
   - Unauthenticated requests to `/doctor/*` redirect to `/login`.
2. **1-Click Evaluator Demo Access**:
   - `/login` includes a **1-Click Evaluator Demo** option (`Dr. Evaluator` / `evaluator@aarogyanote.in`) that sets `localStorage` (`an_demo_user`) and an `an_demo_user=true` cookie accepted by Next.js middleware, paired with explicit demo token support in `backend/auth.py` so evaluators can test the workspace immediately (and use live transcription/AI features whenever backend API keys are set).
3. **Supabase Email/Password Auth & Cooldown Protection**:
   - Signup (`/signup`), Login (`/login`), Forgot Password (`/auth/forgot-password`), Reset Password (`/auth/reset-password`), Role Select (`/auth/role-select`), and PKCE/OTP Callback (`/auth/callback`) with friendly rate-limit/error mapping (`authErrors.ts`) and 60-second resend cooldowns.
   - Google OAuth buttons were intentionally removed from the login/signup UI to keep native Supabase email/password JWT authentication clean and self-contained.
4. **Backend JWT & WebSocket Verification (`backend/auth.py`)**:
   - Verifies Supabase access tokens (`exp`, `sub`, `iss`) using `SUPABASE_JWT_SECRET` (HS256), Supabase JWKS (`/.well-known/jwks.json`), or `/auth/v1/user` fallback introspection.
   - WebSocket `/ws/transcribe` authenticates via `Authorization: Bearer <token>` header or initial JSON frame `{"action": "auth", "token": "<token>"}` (never leaking tokens in query strings).
   - Enforces doctor identity checks (`_ensure_doctor_role`, `_ensure_user_matches`) and UUID validation (`require_uuid`) across clinical endpoints.

---

## 6. Speech-to-Text, Clinical AI & Multilingual Engine

### Speech-to-Text Pipeline (`/ws/transcribe` → `backend/openai_stt.py`)
1. Browser streams raw `16 kHz`, 16-bit, mono PCM chunks over WebSocket (`useGnaniVoice.ts`).
2. FastAPI buffers frames and sends periodic `{"type": "recording", "bytes_received": ...}` heartbeats.
3. On `{"action": "stop"}`, PCM bytes are wrapped into WAV in memory, transcribed with **OpenAI Whisper (`whisper-1`)**, and passed to **GPT (`OPENAI_MODEL`, default `gpt-4o-mini`)** with strict chronological alternating Doctor/Patient diarization rules.
4. If `OPENAI_API_KEY` is missing, `/ws/transcribe` immediately sends an explicit configuration warning frame before closing so the UI can guide the user clearly.

### Clinical AI Priority Cascade (`backend/clinical_ai.py`)
Both `generate_clinical_report_ai()` and `call_external_llm_chatbot()` evaluate providers in this exact order:
1. **OpenAI** (`OPENAI_API_KEY`) — model `OPENAI_MODEL` (defaults to `gpt-4o-mini`)
2. **Google Gemini** (`GEMINI_API_KEY`) — model `gemini-1.5-flash`
3. **Groq Cloud** (`GROQ_API_KEY`) — model `llama-3.3-70b-versatile`
4. **Deterministic Clinical NLP Fallback** (`diagnoassist-clinical-nlp-v3`) — multilingual/transliterated regex symptom matching, WHO ICD-10 knowledge base lookup, rule-based medication/investigation generation, and `MULTILINGUAL_CLINICAL_LEXICON` chatbot reasoning.

> **Important Configuration Note:** `clinical_ai.py` and `openai_stt.py` read `OPENAI_MODEL` (default `gpt-4o-mini`) and `OPENAI_BASE_URL` (default `https://api.openai.com/v1`), whereas `backend/.env.example` also lists `OPENAI_CHAT_MODEL` and `OPENAI_EMBEDDING_MODEL`. Set `OPENAI_API_KEY` (and optionally `OPENAI_MODEL`) in `backend/.env` when enabling OpenAI features.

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
| `/doctor/consultation` | 3-step live consultation workspace (patient select, Whisper STT / WebRTC, EMR draft) |
| `/doctor/history` | Archived consultations, transcripts, draft/approved EMR viewer & translator |
| `/doctor/reports` | Redirects to `/doctor/history` |
| `/doctor/profile`, `/doctor/settings` | Clinician profile and clinic/workspace preferences |
| `/patient/*` | Middleware redirects legacy patient portal routes to `/doctor/dashboard` |
| `/dashboard/*` | Legacy workspace layout routes |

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
| `POST /consultations/chatbot` | Multilingual clinical assistant grounded in Supabase history | Bearer JWT |
| `GET /multilingual/supported-languages` | List 10 supported Indian languages (`en`–`pa`) | No |
| `POST /multilingual/detect-language` | Detect Unicode script / language (`hi`/`mr` disambiguation) | Bearer JWT |
| `POST /multilingual/translate` | Translate arbitrary clinical text via Gnani Vachana | Bearer JWT |
| `POST /multilingual/translate-transcript` | Line-by-line dialogue translation preserving speaker tags | Bearer JWT |
| `POST /multilingual/translate-report` | Full 16-section EMR translation + DB cache in `clinical_translations` | Bearer JWT |
| `POST /multilingual/tts` | Synthesize 24 kHz WAV speech via Gnani Timbre TTS (`timbre-v2.5`) | Bearer JWT |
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
| `OPENAI_API_KEY` | **Recommended** | `sk-...` | Enables OpenAI Whisper (`whisper-1`) STT, GPT diarization, and primary Cloud LLM EMR/chatbot |
| `OPENAI_MODEL` | Optional | `gpt-4o-mini` | OpenAI chat model used by `clinical_ai.py` and `openai_stt.py` |
| `OPENAI_BASE_URL` | Optional | `https://api.openai.com/v1` | Custom OpenAI-compatible API endpoint |
| `OPENAI_CHAT_MODEL` | Optional | `""` | Present in `backend/.env.example` template (Python code reads `OPENAI_MODEL`) |
| `OPENAI_EMBEDDING_MODEL` | Optional | `""` | Present in `backend/.env.example` template |
| `GEMINI_API_KEY` | Optional | `AIza...` | Secondary Cloud LLM fallback (`gemini-1.5-flash`) for EMR & chatbot |
| `GROQ_API_KEY` | Optional | `gsk_...` | Tertiary Cloud LLM fallback (`llama-3.3-70b-versatile`) for EMR & chatbot |
| `GNANI_API_KEY` | **Recommended** | `your-gnani-api-key-here` | Gnani AI key (`X-API-Key-ID`) for Vachana 10-language translation & Timbre TTS |
| `GNANI_TRANSLATE_URL` | Optional | `https://api.vachana.ai/api/v1/translate` | Gnani Vachana NMT REST endpoint |
| `GNANI_TTS_URL` | Optional | `https://api.vachana.ai/api/v1/tts/inference` | Gnani Timbre TTS REST endpoint (`timbre-v2.5`) |
| `GNANI_STT_URL` | Optional | `wss://api.vachana.ai/stt/v3/stream` | Gnani Prisma STT WebSocket URL (legacy/optional config) |
| `GNANI_MODEL` | Optional | `prisma-v3.0` | Gnani STT model identifier (legacy/optional config) |
| `CORS_ORIGINS` | **Yes** | `http://localhost:3000,https://aarogyanote.vercel.app` | Comma-separated allowed frontend origins for CORS |
| `ENVIRONMENT` | Optional | `development` | `development`, `staging`, or `production` (controls dev-only JWT fallbacks) |

### Frontend (`frontend/.env.local` or `frontend/.env` / Vercel)

| Variable | Required? | Default / Example | Description |
| :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | **Yes** | `https://your-project-id.supabase.co` | Public Supabase Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Yes** | `your-supabase-anon-key-here` | Public Supabase `anon` / publishable key |
| `NEXT_PUBLIC_API_URL` | **Yes** | `http://localhost:8000` (or deployed backend URL) | FastAPI REST backend base URL |
| `NEXT_PUBLIC_WS_URL` | **Yes** | `ws://localhost:8000` (or `wss://...`) | FastAPI WebSocket base URL for `/ws/transcribe` |
| `NEXT_PUBLIC_TURN_URL` | Optional | `turn:your-turn-server:3478` | TURN relay URL for WebRTC calls behind strict NATs |
| `NEXT_PUBLIC_TURN_USERNAME` | Optional | `""` | TURN authentication username |
| `NEXT_PUBLIC_TURN_CREDENTIAL` | Optional | `""` | TURN authentication credential |

---

## 11. Installation & Local Setup

### Prerequisites
- **Node.js** `20+` (or `v18.18+`) and **npm**
- **Python** `3.11+`
- **Supabase** project with `0000_base_schema.sql` (and latest `20261129_*` / `20261130_*` fixes) applied
- **API Keys**: `OPENAI_API_KEY` (for Whisper STT + GPT diarization + primary Clinical AI) and `GNANI_API_KEY` (for 10-language translation & TTS)

### 1. Clone & Configure Environment Files
```bash
git clone https://github.com/mayurii-26/DiagnoAssist_Gnani_AI_Challenge.git
cd DiagnoAssist_Gnani_AI_Challenge

# Backend env
cp backend/.env.example backend/.env

# Frontend env
cp frontend/.env.example frontend/.env.local
```
Fill in your Supabase, OpenAI, and Gnani AI keys in `backend/.env` and `frontend/.env.local`.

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
*(Windows users can also use `run_backend.bat` at the repo root.)*

### 3. Frontend Setup & Run (Port `3000`)
```bash
cd frontend
npm install
npm run dev
```
*(Windows users can also use `run_frontend.bat` at the repo root.)*

### Local URLs
- **Web App (Login)**: `http://localhost:3000/login`
- **Doctor Dashboard**: `http://localhost:3000/doctor/dashboard`
- **Backend Health**: `http://localhost:8000/` & `http://localhost:8000/health`
- **Backend Swagger Docs**: `http://localhost:8000/docs`
- **Production Frontend**: **https://aarogyanote.vercel.app**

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

# Security, clinical AI, multilingual, and schema tests (requires pytest)
pytest tests/test_backend_security.py tests/test_database_schema.py tests/test_multilingual_service.py
python tests/test_clinical_ai.py
python tests/test_backend_multilingual_api.py
python tests/generate_and_verify_emr_pdf.py
```

*(Note: `tests/test_auth_email_flows.mjs` and `tests/test_patient_navigation.mjs` include assertions written for an earlier dual doctor/patient portal routing phase before `/patient/*` was consolidated into the doctor-first clinic portal.)*

---

## 14. Project Directory Structure

```text
WisprFlow_AarogyaNote/
├── .env.example                              # Root Docker/full-stack environment template
├── docker-compose.yml                        # Multi-container backend + frontend orchestration
├── EMAIL_SETUP_GUIDE.md                      # Custom SMTP & Supabase email verification setup
├── README.md                                 # Project documentation (this file)
├── SOLUTION_PITCH.md                         # Solution pitch summary
├── SPEECH_TO_TEXT_SETUP.md                   # Speech-to-text guide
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
│       └── multilingual_service.py           # Gnani Vachana translation & Timbre TTS client
│
├── frontend/
│   ├── Dockerfile                            # Node 20 Alpine multi-stage Next.js container
│   ├── .env.example                          # Frontend environment variable template
│   ├── next.config.ts                        # Next.js config (/ -> /login redirect)
│   ├── package.json                          # Next.js 16.1.6 / React 19.2.3 dependencies
│   └── src/
│       ├── middleware.ts                     # Auth guard, demo cookie check, /patient/* redirect
│       ├── app/                              # App Router pages (/login, /signup, /auth/*, /doctor/*)
│       ├── components/                       # ClinicalReportModal, MultilingualChatbot, VideoPanel, VoicePanel, PrintableEMRDocument, etc.
│       ├── hooks/                            # useGnaniVoice, useDoctorPresence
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
└── tests/                                    # Backend security, Clinical AI, STT, multilingual, PDF & UI tests
```

---

## 15. Additional Documentation & Guides

- **Live Web App**: [https://aarogyanote.vercel.app](https://aarogyanote.vercel.app)
- **Demo Video**: [Google Drive Walkthrough](https://drive.google.com/file/d/1d9ScgVPz0IyZUK0V31AfuKWHn2BcbPdX/view?usp=sharing)
- **Supabase Database Setup**: [supabase/SETUP_GUIDE.md](supabase/SETUP_GUIDE.md)
- **Production Email & Custom SMTP Setup**: [EMAIL_SETUP_GUIDE.md](EMAIL_SETUP_GUIDE.md)
- **Speech-to-Text Reference**: [SPEECH_TO_TEXT_SETUP.md](SPEECH_TO_TEXT_SETUP.md)

---

### Acknowledgements
- **OpenAI** — Whisper-1 speech recognition, GPT speaker diarization, and structured clinical reasoning.
- **Supabase** — PostgreSQL with Row Level Security (RLS), authentication, and Realtime signaling.
- **World Health Organization (WHO)** — Standardized ICD-10 clinical diagnostic classification.
