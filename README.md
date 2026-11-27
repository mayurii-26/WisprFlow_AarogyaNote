# DiagnoAssist — AI-Powered Multilingual Healthcare Platform

[![Gnani AI](https://img.shields.io/badge/Powered%20By-Gnani%20AI%20Prisma%20STT-0D9488?style=for-the-badge)](https://www.gnani.ai/)
[![Next.js](https://img.shields.io/badge/Next.js-16.1.6-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Database%20%26%20Realtime-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![WebRTC](https://img.shields.io/badge/WebRTC-Peer--to--Peer%20Video-333333?style=for-the-badge&logo=webrtc&logoColor=white)](https://webrtc.org/)

---

## Table of Contents
- [1. Project Overview](#1-project-overview)
- [2. Problem Statement](#2-problem-statement)
- [3. Our Solution](#3-our-solution)
- [4. Key Features](#4-key-features)
- [5. System Architecture](#5-system-architecture)
- [6. Technology Stack](#6-technology-stack)
- [7. Gnani AI Integration](#7-gnani-ai-integration)
- [8. Application Workflow](#8-application-workflow)
- [9. EMR Generation Workflow](#9-emr-generation-workflow)
- [10. Multilingual Accessibility & Social Impact](#10-multilingual-accessibility--social-impact)
- [11. Installation & Setup](#11-installation--setup)
- [12. Environment Variables](#12-environment-variables)
- [13. Running the Application](#13-running-the-application)
- [14. Project Directory Structure](#14-project-directory-structure)
- [15. Verification & Testing Suite](#15-verification--testing-suite)
- [16. Future Scope](#16-future-scope)
- [17. Contributors & Team Contributions](#17-contributors--team-contributions)
- [18. Acknowledgements](#18-acknowledgements)

---

## 1. Project Overview

**DiagnoAssist** is an intelligent teleconsultation and automated clinical documentation platform developed for the **Gnani AI Challenge**.

It connects patients and doctors via **real-time WebRTC video consultations** while **Gnani AI Prisma Speech-to-Text (STT v3)** transcribes the encounter in real time. Following the call, DiagnoAssist synthesizes a structured, hospital-grade **16-section Electronic Medical Record (EMR)** with **ICD-10 clinical diagnostic codes**.

Finalized records and consultation transcripts are translated into **10 Indian languages** via **Gnani AI Vachana Translation**, and an AI healthcare chatbot with **Gnani AI Timbre Text-to-Speech (TTS)** voice output provides spoken medical guidance for patients in their native language.

```
       [ Live WebRTC Teleconsultation ]
                     │
         Two-Way Audio (16 kHz PCM)
                     ▼
   [ Gnani AI Prisma Speech-to-Text (v3) ]
                     │
       Real-Time Diarized Transcript
                     ▼
    [ Clinical AI & ICD-10 Coding Engine ]
                     │
      16-Section Hospital-Grade EMR
                     ▼
    [ Gnani AI Vachana 10-Language Translation ]
                     │
  [ Vernacular EMR Reports & Voice AI Chatbot ]
```

---

## 2. Problem Statement

Healthcare delivery in India faces four core challenges:
1. **Language Barriers**: Over 70% of rural patients communicate in regional languages, while clinical records are almost exclusively in English.
2. **Clinician Burnout**: Doctors spend up to 40% of consultation time manually typing notes into EHRs instead of examining patients.
3. **Lost Clinical Information**: Patients forget up to 80% of verbal clinical advice immediately following consultations.
4. **Rural Healthcare Inequity**: Remote populations struggle with access to medical specialists and cannot understand complex, untranslated medical summaries.

---

## 3. Our Solution

DiagnoAssist transforms natural spoken consultations into permanent, structured, and accessible medical intelligence:
- **Ambient Speech AI**: Hands-free real-time consultation transcription powered by **Gnani AI Prisma STT**.
- **Automated Hospital-Grade EMRs**: Generates standardized 16-section clinical records with SOAP notes, vitals, and structured prescriptions.
- **ICD-10 Diagnostic Codification**: Automatically maps symptoms and diagnoses to WHO / MoHFW ICD-10 codes with verbatim evidence.
- **Physician-in-the-Loop Sign-Off**: Clinicians review, edit, and digitally authenticate drafts before they become permanent records.
- **10-Language Vernacular Access**: Patients receive authenticated clinical records translated into their native language, complete with voice playback.

---

## 4. Key Features

### 1. Teleconsultation Suite
- **Doctor Discovery & Live Presence**: Real-time indicators showing available practitioners online.
- **Consultation Requests**: Structured symptom intake form with real-time doctor chime alerts (`D5` to `A5` chord).
- **WebRTC Peer-to-Peer Calls**: Low-latency HD video and two-way audio with serverless signaling via Supabase Realtime Channels.

### 2. Ambient Speech Intelligence
- **Gnani AI Prisma STT (v3)**: 16 kHz mono 16-bit PCM streaming over secure WebSockets with low-latency Voice Activity Detection (VAD).
- **Speaker Attribution**: Live consultation feed distinguishing between `[Doctor]` and `[Patient]` with timestamps on both screens.
- **Indian Dialect Resilience**: Built-in accuracy across Indian accents in English (`en-IN`), Hindi (`hi-IN`), and Marathi (`mr-IN`).
- **Consultation History**: Automatic archiving of complete consultation dialogue into PostgreSQL.

### 3. Automated Clinical Documentation & EMR
- **16-Section Standardized EMR**: Chief Complaint, HPI, Review of Systems, Vitals, Physical Exam, SOAP notes, and Treatment Plans.
- **ICD-10 Diagnostic Mapping**: Automatically pairs symptoms with standardized WHO ICD-10 codes (e.g., `G43.9` Migraine, `R51.9` Headache).
- **Dual-Mode Clinical AI**: Cloud LLM acceleration (Gemini 1.5 Flash / Groq / OpenAI) with seamless fallback to built-in `diagnoassist-clinical-nlp-v3`.
- **Physician Sign-Off**: One-click authentication locks the EMR, applies a digital timestamp, and updates status from `draft` to `approved`.

### 4. Multilingual Accessibility & Voice AI
- **10-Language Translation**: Full EMR and transcript translation across 10 Indian languages via **Gnani Vachana Translation**.
- **Preserved Medical Codes**: International codes (`G43`, `500mg`, `1-0-1`) remain intact while clinical narratives are translated.
- **Print & PDF Export**: Pixel-perfect print-ready document renderer (`@media print`) for downloading authenticated EMRs.
- **Voice Healthcare Chatbot**: 24/7 patient assistant with speech input via Gnani STT and natural speech output via **Gnani Timbre TTS (v2.5)**.

---

## 5. System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend Layer (Next.js 16 / React 19)"]
        UI["Patient & Doctor Portals"]
        WebRTC_Client["WebRTC Media Engine (Audio/Video)"]
        Audio_Capture["Web Audio API (16kHz PCM Stream)"]
        Chatbot_UI["Multilingual Voice Chatbot"]
        EMR_View["Printable EMR & PDF Engine"]
    end

    subgraph Backend["FastAPI Backend Server (Python 3.11)"]
        API_Gateway["REST & WebSocket Gateway"]
        WS_Proxy["Gnani STT WebSocket Proxy (/ws/transcribe)"]
        NLP_Engine["Clinical NLP & ICD-10 Extraction Engine"]
        Multi_Service["Multilingual Service (Translate & TTS)"]
    end

    subgraph GnaniAI["Gnani AI Cloud Platform"]
        Prisma_STT["Gnani Prisma STT v3 (wss://api.vachana.ai/stt/v3/stream)"]
        Vachana_Trans["Gnani Vachana Translate (api/v1/translate)"]
        Timbre_TTS["Gnani Timbre TTS v2.5 (api/v1/tts/inference)"]
    end

    subgraph Database["Supabase Cloud Infrastructure"]
        PG_DB[("PostgreSQL Database (RLS Enforced)")]
        RT_Signaling["Supabase Realtime (WebRTC Signaling Channels)"]
        Auth_Service["Supabase Auth (JWT & Roles)"]
    end

    %% Communication Flows
    UI <-->|"REST API"| API_Gateway
    Audio_Capture <-->|"16kHz PCM"| WS_Proxy
    WS_Proxy <-->|"Secure WebSocket"| Prisma_STT
    WebRTC_Client <-->|"P2P Audio/Video"| WebRTC_Client
    WebRTC_Client <-->|"Signaling Broadcast"| RT_Signaling
    
    API_Gateway --> NLP_Engine
    API_Gateway --> Multi_Service
    Multi_Service <-->|"Translation API"| Vachana_Trans
    Multi_Service <-->|"TTS API"| Timbre_TTS
    
    API_Gateway <-->|"Database Client"| PG_DB
    UI <-->|"Supabase Client"| PG_DB
    UI <-->|"Auth Session"| Auth_Service
```

### Communication Flow Matrix

| Source | Destination | Protocol / Transport | Purpose |
| :--- | :--- | :--- | :--- |
| **Browser (Client)** | **FastAPI Backend** | `ws://localhost:8000/ws/transcribe` | Streams raw 16kHz 16-bit PCM audio frames |
| **FastAPI Backend** | **Gnani AI Cloud** | `wss://api.vachana.ai/stt/v3/stream` | Secure upstream STT stream with `x-api-key-id` |
| **Doctor Browser** | **Patient Browser** | WebRTC (`RTCPeerConnection`) | Peer-to-peer SRTP audio and VP8/H.264 video |
| **Browser (Client)** | **Supabase Realtime** | WebSocket Broadcast | SDP offer/answer exchanges and live transcript sync |
| **FastAPI Backend** | **Gnani Vachana API** | `POST api.vachana.ai/api/v1/translate`| Translates clinical text into 10 Indian languages |
| **FastAPI Backend** | **Gnani Timbre API** | `POST api.vachana.ai/api/v1/tts/inference` | Synthesizes 24kHz WAV speech for chatbot responses |
| **Clients & Server**| **Supabase Database**| PostgreSQL / REST / RLS | Encrypted records, transcripts, and requests |

---

## 6. Technology Stack

- **Frontend**: Next.js 16.1.6 (App Router), React 19.2.3, TypeScript 5.x, Web Audio API, WebRTC (`RTCPeerConnection`), `@supabase/supabase-js`.
- **Backend**: FastAPI 0.115+, Uvicorn 0.34+, Python 3.11+, WebSockets 12.0+, HTTPX 0.27+, Pydantic v2.
- **Speech & Voice AI**: 
  - **Gnani AI Prisma STT v3.0** (`wss://api.vachana.ai/stt/v3/stream`)
  - **Gnani AI Vachana Translation API** (`https://api.vachana.ai/api/v1/translate`)
  - **Gnani AI Timbre TTS v2.5** (`https://api.vachana.ai/api/v1/tts/inference`, Nalini voice)
- **Clinical AI Engine**: Hybrid Cloud LLMs (Gemini 1.5 Flash / Groq / OpenAI) with built-in deterministic `diagnoassist-clinical-nlp-v3`.
- **Database & Security**: Supabase PostgreSQL with Row Level Security (RLS) policies and Realtime Channels.

---

## 7. Gnani AI Integration

```
       [ Microphones ]
             │ (16kHz PCM)
             ▼
   [ FastAPI Proxy:8000 ]
             │ (x-api-key-id)
             ▼
 [ Gnani Prisma STT v3 ] ──(Voice Activity Detection)──► Transcripts ([Doctor] / [Patient])
             │                                                          │
             ▼                                                          ▼
 [ Gnani Vachana Translation ] ──(10 Indian Languages)──► Vernacular Clinical EMR
             │
             ▼
 [ Gnani Timbre TTS v2.5 ] ──────(24kHz WAV Audio)─────► Voice-Enabled Chatbot
```

1. **Gnani Prisma STT v3**: Ingests 16kHz mono 16-bit PCM audio via secure WebSocket proxy, emitting low-latency transcripts across English (`en-IN`), Hindi (`hi-IN`), and Marathi (`mr-IN`).
2. **Gnani Vachana Translation**: Translates complete 16-section EMRs and dialogue across 10 Indian languages (**English, Hindi, Marathi, Tamil, Telugu, Bengali, Gujarati, Kannada, Malayalam, Punjabi**), preserving medical codes with concurrency mutex protection.
3. **Gnani Timbre TTS v2.5**: Synthesizes 24kHz linear PCM/WAV speech (`timbre-v2.5`, Nalini voice) for natural audio responses in the patient chatbot.

---

## 8. Application Workflow

```mermaid
sequenceDiagram
    autonumber
    actor Patient as Patient
    participant P_Client as Patient Portal
    participant RT as Supabase Realtime
    participant D_Client as Doctor Portal
    actor Doctor as Doctor
    participant Backend as FastAPI Backend
    participant Gnani as Gnani AI Platform
    participant DB as PostgreSQL (RLS)

    %% Step 1: Request
    Patient->>P_Client: Select Doctor & Submit Symptoms
    P_Client->>DB: INSERT consultation_requests (status: 'pending')
    DB-->>D_Client: Realtime Notification (Audio Chime)
    Doctor->>D_Client: Review & Accept Request
    D_Client->>DB: UPDATE consultation_requests (status: 'accepted', room_id: UUID)
    
    %% Step 2: WebRTC Call
    P_Client->>RT: Join Room (room-signaling:UUID)
    D_Client->>RT: Join Room (room-signaling:UUID)
    D_Client->>RT: Broadcast Offer (SDP)
    RT->>P_Client: Deliver Offer
    P_Client->>RT: Broadcast Answer (SDP)
    RT->>D_Client: Deliver Answer
    Note over P_Client,D_Client: P2P Audio/Video Established via WebRTC

    %% Step 3: Speech Transcription
    P_Client->>Backend: WebSocket Audio Stream (16kHz PCM)
    D_Client->>Backend: WebSocket Audio Stream (16kHz PCM)
    Backend->>Gnani: Upstream Audio (wss://api.vachana.ai/stt/v3/stream)
    Gnani-->>Backend: Finalized Transcripts
    Backend-->>P_Client: Stream Diarized Text ([Doctor] / [Patient])
    Backend-->>D_Client: Stream Diarized Text ([Doctor] / [Patient])

    %% Step 4: EMR Generation
    Doctor->>D_Client: Click "End Consultation"
    D_Client->>Backend: POST /consultations/generate-report (Transcript)
    Backend->>Backend: Extract Chief Complaint, HPI, ROS, Vitals, SOAP, ICD-10
    Backend-->>D_Client: Return Draft EMR (Status: 'draft')

    %% Step 5: Review & Sign-Off
    Doctor->>D_Client: Review, Edit & Click "Sign & Approve EMR"
    D_Client->>Backend: POST /consultations/approve-report
    Backend->>DB: Persist Approved EMR in patient_details (Status: 'approved')
    
    %% Step 6: Vernacular Translation
    Patient->>P_Client: View Approved EMR & Select Language
    P_Client->>Backend: POST /multilingual/translate-report
    Backend->>Gnani: Translate Narrative Sections (Vachana API)
    Gnani-->>Backend: Translated EMR
    Backend-->>P_Client: Display Vernacular EMR & Enable PDF Export
```

---

## 9. EMR Generation Workflow

```mermaid
flowchart TD
    T[Raw Consultation Transcript] --> P[Diarization & Utterance Normalization]
    P --> C{Clinical Processing Mode}
    
    C -->|API Keys Available| LLM[Cloud LLM Acceleration<br>Gemini 1.5 Flash / Groq / OpenAI]
    C -->|Fallback / Offline| NLP[Built-in Clinical NLP Engine<br>diagnoassist-clinical-nlp-v3]
    
    LLM --> JSON[Structured Clinical JSON Output]
    NLP --> JSON
    
    subgraph Structure["16-Section Standardized EMR"]
        JSON --> S1[1. Chief Complaint & 2. HPI]
        JSON --> S2[3. Past History & 4. Review of Systems]
        JSON --> S3[5. Vitals & 6. Physical Exam]
        JSON --> S4[7. Impression & 8. Structured SOAP Notes]
        JSON --> S5[9. Symptoms Profile & Severity]
        JSON --> S6[10. Differential Diagnoses]
        JSON --> S7[11. ICD-10 Diagnostic Codes]
        JSON --> S8[12. Treatment Plan: Rx, Labs, Advice]
        JSON --> S9[13. Emergency Red Flags & Follow-Up]
    end
    
    Structure --> DR[Doctor Review & Verification]
    DR --> APP[Physician Authentication & Digital Sign-off]
    APP --> TRAN[Gnani Vachana 10-Language Translation Engine]
    TRAN --> EXP[Print-Ready PDF Export & Patient Portal Sync]
```

### EMR Clinical Sections

| Section | Description | Key Content Captured |
| :--- | :--- | :--- |
| **Chief Complaint** | Reason for encounter | Primary symptoms, duration, and patient onset narrative |
| **HPI** | History of Present Illness | Chronological symptom timeline, pain character, aggravating factors |
| **Past History** | Medical & surgical background | Pre-existing conditions, past surgeries, current meds, allergies |
| **Review of Systems**| 7-system clinical review | Constitutional, Neurological, HEENT, Respiratory, CV, GI, Musculoskeletal |
| **Vital Signs** | Physiological observations | BP, Pulse, Temperature, Respiration, SpO2, and video telemetry |
| **SOAP Notes** | Hospital charting | **S**ubjective story, **O**bjective observations, **A**ssessment, **P**lan |
| **Symptoms Profile** | Tabulated symptom table | Symptom name, severity tag (Mild/Moderate/Severe), duration, notes |
| **Differential Diagnoses**| Diagnostic evaluation | Suspected conditions, confidence ratings, and clinical rationale |
| **ICD-10 Coding** | Standardized medical billing | Official WHO ICD-10 alphanumeric codes with verbatim evidence |
| **Treatment Plan** | Therapeutic management | Medications (dosage, route, frequency), diagnostic tests, lifestyle advice |
| **Emergency Advice** | Patient safety alerts | Red-flag symptoms requiring immediate emergency hospital admission |

---

## 10. Multilingual Accessibility & Social Impact

```
                    ┌─────────────────────────┐
                    │ 1.4 Billion Population  │
                    │ 22 Official Languages   │
                    └────────────┬────────────┘
                                 │
                   Language & Literacy Divide
                                 │
        ┌────────────────────────┴────────────────────────┐
        ▼                                                 ▼
[ English Clinical Records ]              [ DiagnoAssist Solution ]
• 70%+ rural incomprehension             • 10 Indian languages supported
• Lost verbal advice                     • Real-time speech transcription
• Medication non-compliance              • Vernacular EMR translation
• Clinical safety risks                  • Voice-enabled chatbot assistance
                                         • Downloadable native-script PDFs
```

- **Specialist Reach**: Urban doctors can consult rural patients without language barriers.
- **Medication Compliance**: Translates complex dosages into native scripts (`1-0-1 after meals` $\rightarrow$ `एक गोली सुबह, एक गोली रात को खाने के बाद`).
- **Permanent Health History**: Teleconsultation records are permanently archived and accessible on any device.
- **Voice Accessibility**: Patients who struggle to read written text can listen to medical advice spoken aloud via Gnani Timbre TTS.

---

## 11. Installation & Setup

### Prerequisites
- **Node.js**: `v18.18+` | **Python**: `v3.11+`
- **Supabase Account**: Active PostgreSQL database
- **Gnani AI Account**: API Key for Prisma STT, Vachana Translate, and Timbre TTS

### Quick Setup

```bash
# 1. Clone Repository
git clone https://github.com/mayurii-26/DiagnoAssist_Gnani_AI_Challenge.git
cd DiagnoAssist_Gnani_AI_Challenge

# 2. Setup Backend
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1    # On Windows (or 'source venv/bin/activate' on Linux/macOS)
pip install -r requirements.txt
cp .env.example .env          # Configure your credentials

# 3. Setup Frontend
cd ../frontend
npm install                   # Configure frontend/.env.local
```

### Database Migrations
Execute the migrations in `supabase/migrations/` sequentially in your Supabase SQL Editor:
`20261105_phase1_consultation.sql` $\rightarrow$ `20261105_phase3_transcriptions.sql` $\rightarrow$ `20261105_phase4_clinical_reports.sql` $\rightarrow$ `20261106_clinical_translations.sql` $\rightarrow$ `20261106_fix_auth_signup.sql` $\rightarrow$ `20261106_production_emr_schema.sql`.

---

## 12. Environment Variables

### Backend (`backend/.env`)
```env
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_KEY=your-supabase-service-role-key-here
GNANI_API_KEY=your-gnani-api-key-here
GNANI_STT_URL=wss://api.vachana.ai/stt/v3/stream
GNANI_MODEL=prisma-v3.0
GNANI_TRANSLATE_URL=https://api.vachana.ai/api/v1/translate
GNANI_TTS_URL=https://api.vachana.ai/api/v1/tts/inference

# Optional Cloud LLMs (Falls back to built-in clinical NLP if omitted)
GEMINI_API_KEY=your-gemini-api-key
GROQ_API_KEY=your-groq-api-key
OPENAI_API_KEY=your-openai-api-key
```

### Frontend (`frontend/.env.local`)
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key-here
```

---

## 13. Running the Application

```bash
# Terminal 1: FastAPI Backend
cd backend
python -m uvicorn main:app --reload --port 8000

# Terminal 2: Next.js Frontend
cd frontend
npm run dev
```

- **Web App**: `http://localhost:3000`
- **Patient Dashboard**: `http://localhost:3000/patient/dashboard`
- **Doctor Dashboard**: `http://localhost:3000/doctor/dashboard`
- **Backend API Docs**: `http://localhost:8000/docs`

---

## 14. Project Directory Structure

```
DiagnoAssist_Gnani_AI_Challenge/
├── README.md                                  # Complete Project Documentation
├── SOLUTION_PITCH.md                          # 1-Page Competition Solution Pitch
├── SPEECH_TO_TEXT_SETUP.md                    # Gnani Prisma STT Guide
├── test_speech.wav                            # Sample clinical voice audio for tests
│
├── backend/                                   # FastAPI Backend Application Server
│   ├── clinical_ai.py                         # Clinical NLP, SOAP synthesis & ICD-10 coding
│   ├── main.py                                # REST API endpoints & WebSocket proxy
│   ├── requirements.txt                       # Python dependencies
│   └── services/
│       └── multilingual_service.py            # Gnani Vachana translation & Timbre TTS service
│
├── frontend/                                  # Next.js 16 App Router Frontend
│   ├── src/
│   │   ├── app/                               # Patient & Doctor dashboard routes
│   │   ├── components/                        # VideoPanel, EMR Modal, Voice Chatbot, Printable EMR
│   │   ├── hooks/                             # useGnaniVoice, useDoctorPresence
│   │   └── lib/                               # consultationService, supabase client
│   └── package.json
│
├── supabase/migrations/                       # Database migrations & RLS policies
└── tests/                                     # Verification scripts (Gnani STT, Translation, EMR PDF)
```

---

## 15. Verification & Testing Suite

```bash
# 1. Gnani Prisma STT Live Audio Test
python tests/test_gnani_real_speech.py

# 2. 10-Language Translation & Concurrency Test
python tests/test_backend_multilingual_api.py

# 3. Clinical AI & ICD-10 Extraction Test
python tests/test_clinical_ai.py

# 4. EMR PDF Generation & Print Verification
python tests/generate_and_verify_emr_pdf.py
```

---

## 16. Future Scope

1. **Live Bidirectional Voice Translation**: Simultaneous translated voice synthesis during active calls.
2. **Ayushman Bharat (ABDM) Integration**: Linking with ABHA IDs to publish records to India's unified health network.
3. **Offline-First PWA for Rural Clinics**: Enabling ASHA workers to record consultations offline and sync when connected.
4. **IoT Vitals Ingestion**: Bluetooth pulse oximeters, ECG, and BP monitors feeding directly into EMR vitals.
5. **Multi-Party Telehealth**: Supporting multi-specialist clinical conferences.

---

## 17. Demo Video

https://drive.google.com/file/d/1d9ScgVPz0IyZUK0V31AfuKWHn2BcbPdX/view?usp=sharing

## 18. Contributors & Team Contributions

The project was developed collaboratively for the **Gnani AI Challenge**, with both team members contributing to the core Gnani AI integration, multilingual capabilities, and consultation workflow.

### 1. Mayuri Agrawal ([@mayurii-26](https://github.com/mayurii-26))
- Contributed equally to the integration of *Gnani AI Prisma through the Vachana streaming Speech-to-Text API* for real-time consultation transcription.
- Implemented the *multilingual chatbot feature*, enabling patients to interact with the chatbot in multiple supported languages.
- Worked on multilingual AI processing, including making consultation transcripts and clinical reports accessible in different languages.
- Contributed to the video consultation workflow, including WebRTC signaling, audio/video streaming, and real-time communication.
- Worked on live transcription synchronization, speaker identification, structured EMR generation, and clinical report integration.

### 2. Chinmay Ghag ([@chinmay56](https://github.com/chinmay56))
- Contributed equally to the integration of *Gnani AI Prisma through the Vachana streaming Speech-to-Text API* for real-time consultation transcription.
- Developed the *AI-powered chatbot*, implementing its core conversational functionality for patient interaction.
- Worked on AI-powered clinical report generation, structured medical information extraction, and EMR processing.
- Contributed to multilingual model integration and clinical report translation.
- Worked on automatic voice diarization, patient selection, consultation history persistence, and improvements to the video consultation pipeline.
- Prepared comprehensive project documentation and the solution pitch.

### Shared Contributions
Both members collaboratively contributed to Gnani AI integration, multilingual AI capabilities, real-time consultation transcription, testing, debugging, and improving the overall patient-doctor experience.

---

## 18. Acknowledgements

- **Gnani AI**: For voice and speech technologies across Indian languages (**Prisma STT v3**, **Vachana Translation**, and **Timbre TTS**).
- **Supabase**: For PostgreSQL database infrastructure, authentication, and low-latency Realtime Channels.
- **World Health Organization (WHO)**: For standardized ICD-10 clinical diagnostic coding standards.
