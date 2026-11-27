# DiagnoAssist — Solution Pitch

### 1. Project Name
**DiagnoAssist** — AI-Powered Multilingual Healthcare Consultation and Clinical Documentation Platform  
*Submitted for the Gnani AI Challenge | [GitHub Repository](https://github.com/mayurii-26/DiagnoAssist_Gnani_AI_Challenge.git)*

---

### 2. The Problem
Over 70% of India's population communicates in regional languages and cannot comprehend English clinical terms. Yet, clinical records and prescriptions are documented almost exclusively in English. Doctors spend up to 40% of consultation time typing notes into rigid EHRs rather than examining patients, fueling severe clinician burnout. Meanwhile, patients forget up to 80% of verbal clinical advice immediately after a visit. In underserved and rural communities, this communication gap leads to widespread medication errors, non-compliance, and preventable health complications.

### 3. Our Solution
**DiagnoAssist** bridges the linguistic and documentation divide through an ambient clinical teleconsultation platform. Doctors and patients connect via peer-to-peer WebRTC video consultations while ambient speech AI listens in the background. DiagnoAssist eliminates manual typing by automatically transforming spoken consultations into hospital-grade, structured Electronic Medical Records (EMRs). Finalized records and prescriptions are instantly translated into the patient’s native Indian language with voice playback, turning transient verbal advice into accessible, permanent medical intelligence.

### 4. Core Innovation (Powered by Gnani AI)
The technological cornerstone of DiagnoAssist is its end-to-end integration with Gnani AI:
- **Real-Time Speech Intelligence**: Live audio is streamed at 16kHz PCM over WebSockets to **Gnani AI Prisma STT (v3)**, delivering accurate, low-latency speech recognition resilient to Indian accents across English, Hindi, and Marathi.
- **Doctor/Patient Speaker Attribution**: Transcribes dialogue live with synchronized `[Doctor]` and `[Patient]` speaker tags.
- **Structured AI-Generated EMRs**: Automatically synthesizes dialogue into 16-section clinical records with SOAP notes, HPI, ROS, vitals, and structured prescriptions.
- **ICD-10 Diagnostic Mapping**: Automatically maps clinical findings to standardized WHO/MoHFW ICD-10 diagnostic codes linked to verbatim transcript evidence.
- **Ten-Language Translation**: Authenticated EMRs and transcripts are translated across 10 Indian languages via **Gnani Vachana Translation**, preserving alphanumeric dosages and medical codes.
- **Multilingual Voice Chatbot**: 24/7 patient assistant featuring speech input via Gnani STT and natural voice responses via **Gnani Timbre TTS (v2.5)**.

### 5. Models & APIs Used / Planned to Use
- **Gnani AI Prisma STT v3.0** (`wss://api.vachana.ai/stt/v3/stream`): Real-time streaming WebSocket 16kHz PCM speech recognition in English, Hindi, and Marathi.
- **Gnani AI Vachana Translation API**: 10-language clinical translation (Hindi, Marathi, Tamil, Telugu, Bengali, Gujarati, Kannada, Malayalam, Punjabi, English) with concurrency control.
- **Gnani AI Timbre TTS v2.5**: High-fidelity 24kHz WAV speech synthesis (`timbre-v2.5`, Nalini voice) for voice AI.
- **Clinical AI Engine**: Dual-mode architecture featuring Cloud LLMs (**Gemini 1.5 Flash**, **Groq LLaMA 3.3 70B**, **OpenAI GPT-4o-mini**) with seamless fallback to **`diagnoassist-clinical-nlp-v3`** (zero-dependency deterministic clinical rule and entity extraction).
- **WebRTC & Realtime APIs**: Native WebRTC (`RTCPeerConnection`), Web Audio API, and **Supabase Realtime Channels** for serverless signaling and data persistence.

### 6. Who Will Use the Solution (Target Users)
- **Patients (Rural & Regional-Language Communities)**: Over 70% of Indian citizens seeking accessible healthcare who need clear medical records, prescriptions, and voice guidance in their native language.
- **Doctors & Clinicians**: Practicing physicians relieved of the 35–45% EHR typing burden, allowing 100% focus on patient care with one-click authenticated EMRs.
- **Healthcare Organizations & Primary Health Centers (PHCs)**: Rural clinics and telehealth networks requiring standardized, ICD-10 coded documentation.

### 7. Social Impact & Vision
DiagnoAssist democratizes healthcare access across India's 1.4 billion citizens. By eliminating documentation overhead, clinicians can consult more patients with greater attention. By providing authenticated medical records and spoken guidance in 10 regional languages, patients finally understand their diagnosis, dosage schedules, and red-flag symptoms—eliminating critical prescription errors, fostering health literacy, and transforming every doctor-patient conversation into permanent, life-saving knowledge for every citizen in their own voice and language.

### 8. Demo Video
https://drive.google.com/file/d/1d9ScgVPz0IyZUK0V31AfuKWHn2BcbPdX/view?usp=sharing

### 9. Team Contributions
The project was developed collaboratively, with both team members contributing to the core Gnani AI integration, multilingual capabilities, and consultation workflow.

**1. Mayuri Agrawal**
- Contributed equally to the integration of *Gnani AI Prisma through the Vachana streaming Speech-to-Text API* for real-time consultation transcription.
- Implemented the *multilingual chatbot feature*, enabling patients to interact with the chatbot in multiple supported languages.
- Worked on multilingual AI processing, including making consultation transcripts and clinical reports accessible in different languages.
- Contributed to the video consultation workflow, including WebRTC signaling, audio/video streaming, and real-time communication.
- Worked on live transcription synchronization, speaker identification, structured EMR generation, and clinical report integration.

**2. Chinmay Ghag**
- Contributed equally to the integration of *Gnani AI Prisma through the Vachana streaming Speech-to-Text API* for real-time consultation transcription.
- Developed the *AI-powered chatbot*, implementing its core conversational functionality for patient interaction.
- Worked on AI-powered clinical report generation, structured medical information extraction, and EMR processing.
- Contributed to multilingual model integration and clinical report translation.
- Worked on automatic voice diarization, patient selection, consultation history persistence, and improvements to the video consultation pipeline.
- Prepared comprehensive project documentation and the solution pitch.

**Shared Contributions**: Both members collaboratively contributed to Gnani AI integration, multilingual AI capabilities, real-time consultation transcription, testing, debugging, and improving the overall patient-doctor experience.
