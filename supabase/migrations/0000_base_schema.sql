-- =============================================================================
-- AarogyaNote Initial Database Migration: 0000_base_schema.sql
-- =============================================================================
-- Purpose:
--   Complete, idempotent schema for a fresh independent AarogyaNote Supabase
--   project. Aligned strictly to existing backend/frontend data access while
--   enforcing walk-in safety, audit separation (raw transcript vs AI draft vs
--   clinician-approved EMR), and strict Row Level Security (RLS).
--
-- Security Notes:
--   - Do NOT execute against any legacy DiagnoAssist database.
--   - RLS is enabled on all application tables.
--   - No unrestricted public or cross-tenant USING (true) access on PHI.
--   - Nullable patient_id columns support walk-in consultations safely without
--     ever assigning doctor_id as patient_id (enforced by CHECK constraints).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Shared Trigger Functions
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.preserve_original_transcript()
RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.original_transcript IS NULL OR btrim(NEW.original_transcript) = '' THEN
            NEW.original_transcript = NEW.transcript;
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        -- Keep the initial raw STT transcript immutable after initial capture
        IF OLD.original_transcript IS NOT NULL AND btrim(OLD.original_transcript) <> '' THEN
            NEW.original_transcript = OLD.original_transcript;
        END IF;
        IF NEW.transcript IS DISTINCT FROM OLD.transcript AND NEW.edited_transcript IS NULL THEN
            NEW.edited_transcript = NEW.transcript;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 2. Core Identity & Directory Tables
-- -----------------------------------------------------------------------------

-- 2A. user_profiles: Supabase Auth account profiles (doctors, patients, admins)
CREATE TABLE IF NOT EXISTS public.user_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('doctor', 'patient', 'admin')),
    specialty TEXT,
    phone TEXT,
    facility_name TEXT,
    license_number TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_role ON public.user_profiles(role);
CREATE INDEX IF NOT EXISTS idx_user_profiles_name ON public.user_profiles(name);

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
    BEFORE UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper used inside RLS policies without causing self-referential RLS recursion
CREATE OR REPLACE FUNCTION public.is_doctor()
RETURNS boolean AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.user_profiles up
        WHERE up.id = auth.uid()
          AND up.role IN ('doctor', 'admin')
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth;

-- 2B. user_presence: Online clinician heartbeat tracking
CREATE TABLE IF NOT EXISTS public.user_presence (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    is_online BOOLEAN NOT NULL DEFAULT false,
    last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_presence_online_last_seen
    ON public.user_presence(is_online, last_seen DESC);

DROP TRIGGER IF EXISTS trg_user_presence_updated_at ON public.user_presence;
CREATE TRIGGER trg_user_presence_updated_at
    BEFORE UPDATE ON public.user_presence
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.mark_stale_doctors_offline()
RETURNS void AS $$
BEGIN
    UPDATE public.user_presence
    SET is_online = false,
        updated_at = now()
    WHERE is_online = true
      AND last_seen < (now() - interval '90 seconds');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- 2C. patients: Clinical patient directory & longitudinal medical summary
-- Supports portal-linked accounts (user_profile_id SET) AND walk-in/clinic
-- records created by clinicians without a portal login (user_profile_id NULL).
CREATE TABLE IF NOT EXISTS public.patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_profile_id UUID UNIQUE REFERENCES public.user_profiles(id) ON DELETE SET NULL,
    primary_doctor_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
    patient_code TEXT UNIQUE,
    full_name TEXT,
    age INTEGER CHECK (age IS NULL OR (age >= 0 AND age <= 150)),
    gender TEXT CHECK (gender IS NULL OR gender IN ('male', 'female', 'other', 'unknown')),
    phone TEXT,
    email TEXT,
    blood_group TEXT,
    allergies JSONB NOT NULL DEFAULT '[]'::jsonb,
    chronic_conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
    medical_history TEXT,
    summary TEXT,
    structured_diagnosis JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_walkin BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patients_user_profile_id ON public.patients(user_profile_id);
CREATE INDEX IF NOT EXISTS idx_patients_primary_doctor_id ON public.patients(primary_doctor_id);
CREATE INDEX IF NOT EXISTS idx_patients_full_name ON public.patients(full_name);

DROP TRIGGER IF EXISTS trg_patients_updated_at ON public.patients;
CREATE TRIGGER trg_patients_updated_at
    BEFORE UPDATE ON public.patients
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-sync user_profiles and patients on auth.users signup / metadata update
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
    v_name TEXT;
    v_role TEXT;
BEGIN
    v_name := COALESCE(
        NULLIF(btrim(new.raw_user_meta_data->>'full_name'), ''),
        NULLIF(btrim(new.raw_user_meta_data->>'name'), ''),
        NULLIF(split_part(COALESCE(new.email, ''), '@', 1), ''),
        'User'
    );
    v_role := lower(COALESCE(NULLIF(btrim(new.raw_user_meta_data->>'role'), ''), 'patient'));
    IF v_role NOT IN ('doctor', 'patient', 'admin') THEN
        v_role := 'patient';
    END IF;

    INSERT INTO public.user_profiles (id, name, role)
    VALUES (new.id, v_name, v_role)
    ON CONFLICT (id) DO UPDATE
    SET
        name = EXCLUDED.name,
        role = EXCLUDED.role,
        updated_at = now();

    IF v_role = 'patient' THEN
        INSERT INTO public.patients (id, user_profile_id, full_name, email, is_walkin)
        VALUES (new.id, new.id, v_name, new.email, false)
        ON CONFLICT (id) DO UPDATE
        SET
            user_profile_id = EXCLUDED.user_profile_id,
            full_name = COALESCE(NULLIF(public.patients.full_name, ''), EXCLUDED.full_name),
            email = COALESCE(public.patients.email, EXCLUDED.email),
            updated_at = now();
    END IF;

    RETURN new;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user trigger encountered an issue for user %: %', new.id, SQLERRM;
    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT OR UPDATE OF raw_user_meta_data ON auth.users
    FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 3. Consultation Workflow Tables (Requests, Encounters, WebRTC Signaling)
-- -----------------------------------------------------------------------------

-- 3A. consultation_requests: Incoming telehealth / triage requests
CREATE TABLE IF NOT EXISTS public.consultation_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    doctor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    patient_record_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    patient_name TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending', 'accepted', 'active', 'in_progress',
            'rejected', 'completed', 'ended', 'expired', 'cancelled'
        )),
    room_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    CONSTRAINT chk_consultation_requests_patient_not_doctor
        CHECK (patient_id <> doctor_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_pending_patient_request
    ON public.consultation_requests(patient_id)
    WHERE (status = 'pending');

CREATE INDEX IF NOT EXISTS idx_consultation_requests_doctor_status
    ON public.consultation_requests(doctor_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_requests_patient_status
    ON public.consultation_requests(patient_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_requests_room_id
    ON public.consultation_requests(room_id);

DROP TRIGGER IF EXISTS trg_consultation_requests_updated_at ON public.consultation_requests;
CREATE TRIGGER trg_consultation_requests_updated_at
    BEFORE UPDATE ON public.consultation_requests
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3B. video_calls: Active/completed consultation sessions (voice & telehealth)
CREATE TABLE IF NOT EXISTS public.video_calls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    patient_record_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    room_id TEXT NOT NULL,
    consultation_mode TEXT NOT NULL DEFAULT 'voice'
        CHECK (consultation_mode IN ('voice', 'video', 'telehealth', 'in_person')),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending', 'accepted', 'active', 'in_progress',
            'rejected', 'completed', 'ended', 'expired', 'cancelled'
        )),
    is_walkin BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    CONSTRAINT chk_video_calls_patient_not_doctor
        CHECK (patient_id IS NULL OR patient_id <> doctor_id)
);

CREATE INDEX IF NOT EXISTS idx_video_calls_doctor_created
    ON public.video_calls(doctor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_calls_patient_created
    ON public.video_calls(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_calls_room_id
    ON public.video_calls(room_id);

DROP TRIGGER IF EXISTS trg_video_calls_updated_at ON public.video_calls;
CREATE TRIGGER trg_video_calls_updated_at
    BEFORE UPDATE ON public.video_calls
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3C. call_signals: Optional WebRTC signaling audit log
CREATE TABLE IF NOT EXISTS public.call_signals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id TEXT NOT NULL,
    sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    signal_type TEXT NOT NULL,
    signal_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_call_signals_room_created
    ON public.call_signals(room_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. Clinical Documentation Tables (Transcripts, Reports, Corrections, Approvals)
-- -----------------------------------------------------------------------------

-- 4A. transcriptions (maps to consultation_transcripts):
-- Preserves original_transcript alongside edited/current transcript & walk-in metadata.
CREATE TABLE IF NOT EXISTS public.transcriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    patient_record_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    room_id TEXT,
    transcript TEXT NOT NULL,
    original_transcript TEXT,
    edited_transcript TEXT,
    duration INTEGER NOT NULL DEFAULT 0 CHECK (duration >= 0),
    language TEXT NOT NULL DEFAULT 'en-IN',
    stt_provider TEXT NOT NULL DEFAULT 'gnani_prisma',
    audio_url TEXT,
    named_entities JSONB NOT NULL DEFAULT '{}'::jsonb,
    icd_codes JSONB,
    is_walkin BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_transcriptions_patient_not_doctor
        CHECK (patient_id IS NULL OR patient_id <> doctor_id)
);

CREATE INDEX IF NOT EXISTS idx_transcriptions_doctor_id
    ON public.transcriptions(doctor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transcriptions_patient_id
    ON public.transcriptions(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transcriptions_room_id
    ON public.transcriptions(room_id);

DROP TRIGGER IF EXISTS trg_transcriptions_updated_at ON public.transcriptions;
CREATE TRIGGER trg_transcriptions_updated_at
    BEFORE UPDATE ON public.transcriptions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_transcriptions_preserve_original ON public.transcriptions;
CREATE TRIGGER trg_transcriptions_preserve_original
    BEFORE INSERT OR UPDATE ON public.transcriptions
    FOR EACH ROW EXECUTE FUNCTION public.preserve_original_transcript();

-- 4B. patient_details (maps to clinical_reports):
-- Stores AI draft snapshot separately from clinician-edited / approved EMR report.
CREATE TABLE IF NOT EXISTS public.patient_details (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    patient_record_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    doctor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    room_id TEXT,
    transcription_id UUID REFERENCES public.transcriptions(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'in_review', 'approved', 'archived')),
    summary TEXT NOT NULL DEFAULT '',
    ai_generated_content JSONB,
    structured_diagnosis JSONB NOT NULL DEFAULT '{}'::jsonb,
    approved_content JSONB,
    approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    consultation_date TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_patient_details_patient_not_doctor
        CHECK (patient_id IS NULL OR doctor_id IS NULL OR patient_id <> doctor_id)
);

CREATE INDEX IF NOT EXISTS idx_patient_details_patient_id
    ON public.patient_details(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patient_details_doctor_id
    ON public.patient_details(doctor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patient_details_room_id
    ON public.patient_details(room_id);
CREATE INDEX IF NOT EXISTS idx_patient_details_status
    ON public.patient_details(status);
CREATE INDEX IF NOT EXISTS idx_patient_details_transcription_id
    ON public.patient_details(transcription_id);

DROP TRIGGER IF EXISTS trg_patient_details_updated_at ON public.patient_details;
CREATE TRIGGER trg_patient_details_updated_at
    BEFORE UPDATE ON public.patient_details
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4C. consultation_corrections: Audit log of clinician edits to transcripts / AI fields
CREATE TABLE IF NOT EXISTS public.consultation_corrections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transcription_id UUID REFERENCES public.transcriptions(id) ON DELETE CASCADE,
    clinical_report_id UUID REFERENCES public.patient_details(id) ON DELETE CASCADE,
    doctor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    target_type TEXT NOT NULL CHECK (target_type IN ('transcript', 'clinical_report', 'field')),
    field_name TEXT NOT NULL,
    original_value JSONB,
    corrected_value JSONB NOT NULL,
    correction_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_corrections_target_ref
        CHECK (transcription_id IS NOT NULL OR clinical_report_id IS NOT NULL),
    CONSTRAINT chk_corrections_patient_not_doctor
        CHECK (patient_id IS NULL OR patient_id <> doctor_id)
);

CREATE INDEX IF NOT EXISTS idx_consultation_corrections_report
    ON public.consultation_corrections(clinical_report_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_corrections_transcript
    ON public.consultation_corrections(transcription_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_corrections_doctor
    ON public.consultation_corrections(doctor_id, created_at DESC);

-- 4D. consultation_approvals: Explicit clinician attestation & sign-off audit record
CREATE TABLE IF NOT EXISTS public.consultation_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinical_report_id UUID NOT NULL REFERENCES public.patient_details(id) ON DELETE CASCADE,
    transcription_id UUID REFERENCES public.transcriptions(id) ON DELETE SET NULL,
    doctor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    approval_status TEXT NOT NULL DEFAULT 'approved'
        CHECK (approval_status IN ('approved', 'amended', 'revoked')),
    attestation_confirmed BOOLEAN NOT NULL DEFAULT true CHECK (attestation_confirmed = true),
    clinician_notes TEXT NOT NULL DEFAULT '',
    approved_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_approvals_patient_not_doctor
        CHECK (patient_id IS NULL OR patient_id <> doctor_id)
);

CREATE INDEX IF NOT EXISTS idx_consultation_approvals_report
    ON public.consultation_approvals(clinical_report_id, approved_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_approvals_doctor
    ON public.consultation_approvals(doctor_id, approved_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultation_approvals_patient
    ON public.consultation_approvals(patient_id, approved_at DESC);

-- 4E. prescriptions: Structured medication orders linked to clinical_reports
CREATE TABLE IF NOT EXISTS public.prescriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinical_report_id UUID REFERENCES public.patient_details(id) ON DELETE CASCADE,
    patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    patient_record_id UUID REFERENCES public.patients(id) ON DELETE SET NULL,
    doctor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    medication_name TEXT NOT NULL,
    dosage TEXT,
    frequency TEXT,
    duration TEXT,
    instructions TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_prescriptions_patient_not_doctor
        CHECK (patient_id IS NULL OR patient_id <> doctor_id)
);

CREATE INDEX IF NOT EXISTS idx_prescriptions_patient_id
    ON public.prescriptions(patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prescriptions_report_id
    ON public.prescriptions(clinical_report_id);

DROP TRIGGER IF EXISTS trg_prescriptions_updated_at ON public.prescriptions;
CREATE TRIGGER trg_prescriptions_updated_at
    BEFORE UPDATE ON public.prescriptions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4F. clinical_translations: Cached translations of transcripts and reports
CREATE TABLE IF NOT EXISTS public.clinical_translations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type TEXT NOT NULL CHECK (source_type IN ('clinical_report', 'transcript')),
    source_id TEXT NOT NULL,
    doctor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    original_language TEXT NOT NULL DEFAULT 'en',
    target_language TEXT NOT NULL,
    translated_content JSONB NOT NULL,
    provider TEXT NOT NULL DEFAULT 'gnani_vachana',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(source_type, source_id, target_language)
);

CREATE INDEX IF NOT EXISTS idx_clinical_translations_lookup
    ON public.clinical_translations(source_type, source_id, target_language);

DROP TRIGGER IF EXISTS trg_clinical_translations_updated_at ON public.clinical_translations;
CREATE TRIGGER trg_clinical_translations_updated_at
    BEFORE UPDATE ON public.clinical_translations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. Row Level Security (RLS) Enablement & Ownership Policies
-- -----------------------------------------------------------------------------

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultation_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_translations ENABLE ROW LEVEL SECURITY;

-- 5.1 user_profiles policies
DROP POLICY IF EXISTS "Users can read own profile" ON public.user_profiles;
CREATE POLICY "Users can read own profile"
    ON public.user_profiles FOR SELECT TO authenticated
    USING (auth.uid() = id);

DROP POLICY IF EXISTS "Authenticated users can read doctor directory" ON public.user_profiles;
CREATE POLICY "Authenticated users can read doctor directory"
    ON public.user_profiles FOR SELECT TO authenticated
    USING (role = 'doctor');

DROP POLICY IF EXISTS "Doctors can read patient profiles" ON public.user_profiles;
CREATE POLICY "Doctors can read patient profiles"
    ON public.user_profiles FOR SELECT TO authenticated
    USING (public.is_doctor() AND role = 'patient');

DROP POLICY IF EXISTS "Users can insert own profile" ON public.user_profiles;
CREATE POLICY "Users can insert own profile"
    ON public.user_profiles FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.user_profiles;
CREATE POLICY "Users can update own profile"
    ON public.user_profiles FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- 5.2 user_presence policies
DROP POLICY IF EXISTS "Authenticated users can read doctor presence" ON public.user_presence;
CREATE POLICY "Authenticated users can read doctor presence"
    ON public.user_presence FOR SELECT TO authenticated
    USING (
        auth.uid() = user_id
        OR EXISTS (
            SELECT 1 FROM public.user_profiles up
            WHERE up.id = user_presence.user_id AND up.role = 'doctor'
        )
    );

DROP POLICY IF EXISTS "Users can insert own presence" ON public.user_presence;
CREATE POLICY "Users can insert own presence"
    ON public.user_presence FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own presence" ON public.user_presence;
CREATE POLICY "Users can update own presence"
    ON public.user_presence FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 5.3 patients policies
DROP POLICY IF EXISTS "Patients can read own patient record" ON public.patients;
CREATE POLICY "Patients can read own patient record"
    ON public.patients FOR SELECT TO authenticated
    USING (auth.uid() = user_profile_id);

DROP POLICY IF EXISTS "Patients can update own demographic record" ON public.patients;
CREATE POLICY "Patients can update own demographic record"
    ON public.patients FOR UPDATE TO authenticated
    USING (auth.uid() = user_profile_id)
    WITH CHECK (auth.uid() = user_profile_id);

DROP POLICY IF EXISTS "Doctors can read managed or consulting patients" ON public.patients;
CREATE POLICY "Doctors can read managed or consulting patients"
    ON public.patients FOR SELECT TO authenticated
    USING (
        public.is_doctor()
        AND (
            primary_doctor_id = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.transcriptions t
                WHERE t.doctor_id = auth.uid()
                  AND (t.patient_record_id = patients.id OR (patients.user_profile_id IS NOT NULL AND t.patient_id = patients.user_profile_id))
            )
            OR EXISTS (
                SELECT 1 FROM public.patient_details pd
                WHERE pd.doctor_id = auth.uid()
                  AND (pd.patient_record_id = patients.id OR (patients.user_profile_id IS NOT NULL AND pd.patient_id = patients.user_profile_id))
            )
            OR EXISTS (
                SELECT 1 FROM public.consultation_requests cr
                WHERE cr.doctor_id = auth.uid()
                  AND (cr.patient_record_id = patients.id OR (patients.user_profile_id IS NOT NULL AND cr.patient_id = patients.user_profile_id))
            )
        )
    );

DROP POLICY IF EXISTS "Doctors can create patient records" ON public.patients;
CREATE POLICY "Doctors can create patient records"
    ON public.patients FOR INSERT TO authenticated
    WITH CHECK (
        public.is_doctor()
        AND (primary_doctor_id IS NULL OR primary_doctor_id = auth.uid())
    );

DROP POLICY IF EXISTS "Doctors can update own managed patient records" ON public.patients;
CREATE POLICY "Doctors can update own managed patient records"
    ON public.patients FOR UPDATE TO authenticated
    USING (public.is_doctor() AND primary_doctor_id = auth.uid())
    WITH CHECK (public.is_doctor() AND primary_doctor_id = auth.uid());

-- 5.4 consultation_requests policies
DROP POLICY IF EXISTS "Patients can read own consultation requests" ON public.consultation_requests;
CREATE POLICY "Patients can read own consultation requests"
    ON public.consultation_requests FOR SELECT TO authenticated
    USING (auth.uid() = patient_id);

DROP POLICY IF EXISTS "Doctors can read assigned consultation requests" ON public.consultation_requests;
CREATE POLICY "Doctors can read assigned consultation requests"
    ON public.consultation_requests FOR SELECT TO authenticated
    USING (auth.uid() = doctor_id);

DROP POLICY IF EXISTS "Patients can create consultation requests" ON public.consultation_requests;
CREATE POLICY "Patients can create consultation requests"
    ON public.consultation_requests FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = patient_id);

DROP POLICY IF EXISTS "Doctors can update assigned requests" ON public.consultation_requests;
CREATE POLICY "Doctors can update assigned requests"
    ON public.consultation_requests FOR UPDATE TO authenticated
    USING (auth.uid() = doctor_id)
    WITH CHECK (auth.uid() = doctor_id);

DROP POLICY IF EXISTS "Patients can cancel pending requests" ON public.consultation_requests;
CREATE POLICY "Patients can cancel pending requests"
    ON public.consultation_requests FOR UPDATE TO authenticated
    USING (auth.uid() = patient_id AND status = 'pending')
    WITH CHECK (auth.uid() = patient_id AND status = 'cancelled');

-- 5.5 video_calls policies
DROP POLICY IF EXISTS "Participants can read video calls" ON public.video_calls;
CREATE POLICY "Participants can read video calls"
    ON public.video_calls FOR SELECT TO authenticated
    USING (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id));

DROP POLICY IF EXISTS "Participants can create video calls" ON public.video_calls;
CREATE POLICY "Participants can create video calls"
    ON public.video_calls FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id));

DROP POLICY IF EXISTS "Participants can update video calls" ON public.video_calls;
CREATE POLICY "Participants can update video calls"
    ON public.video_calls FOR UPDATE TO authenticated
    USING (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id))
    WITH CHECK (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id));

-- 5.6 call_signals policies
DROP POLICY IF EXISTS "Room participants can read call signals" ON public.call_signals;
CREATE POLICY "Room participants can read call signals"
    ON public.call_signals FOR SELECT TO authenticated
    USING (
        sender_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.video_calls vc
            WHERE vc.room_id = call_signals.room_id
              AND (vc.doctor_id = auth.uid() OR vc.patient_id = auth.uid())
        )
        OR EXISTS (
            SELECT 1 FROM public.consultation_requests cr
            WHERE cr.room_id = call_signals.room_id
              AND (cr.doctor_id = auth.uid() OR cr.patient_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS "Room participants can send call signals" ON public.call_signals;
CREATE POLICY "Room participants can send call signals"
    ON public.call_signals FOR INSERT TO authenticated
    WITH CHECK (
        sender_id = auth.uid()
        AND (
            EXISTS (
                SELECT 1 FROM public.video_calls vc
                WHERE vc.room_id = call_signals.room_id
                  AND (vc.doctor_id = auth.uid() OR vc.patient_id = auth.uid())
            )
            OR EXISTS (
                SELECT 1 FROM public.consultation_requests cr
                WHERE cr.room_id = call_signals.room_id
                  AND (cr.doctor_id = auth.uid() OR cr.patient_id = auth.uid())
            )
        )
    );

-- 5.7 transcriptions policies
DROP POLICY IF EXISTS "Participants can read transcriptions" ON public.transcriptions;
CREATE POLICY "Participants can read transcriptions"
    ON public.transcriptions FOR SELECT TO authenticated
    USING (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id));

DROP POLICY IF EXISTS "Participants can insert transcriptions" ON public.transcriptions;
CREATE POLICY "Participants can insert transcriptions"
    ON public.transcriptions FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id));

DROP POLICY IF EXISTS "Participants can update transcriptions" ON public.transcriptions;
CREATE POLICY "Participants can update transcriptions"
    ON public.transcriptions FOR UPDATE TO authenticated
    USING (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id))
    WITH CHECK (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id));

-- 5.8 patient_details (clinical_reports) policies
-- Doctors view/create/edit their own drafts & approved reports.
-- Patients can ONLY view their own finalized ('approved') reports and cannot mutate reports.
DROP POLICY IF EXISTS "Doctors can read own clinical reports" ON public.patient_details;
CREATE POLICY "Doctors can read own clinical reports"
    ON public.patient_details FOR SELECT TO authenticated
    USING (auth.uid() = doctor_id);

DROP POLICY IF EXISTS "Patients can read own approved clinical reports" ON public.patient_details;
CREATE POLICY "Patients can read own approved clinical reports"
    ON public.patient_details FOR SELECT TO authenticated
    USING (
        patient_id IS NOT NULL
        AND auth.uid() = patient_id
        AND status = 'approved'
    );

DROP POLICY IF EXISTS "Doctors can insert clinical reports" ON public.patient_details;
CREATE POLICY "Doctors can insert clinical reports"
    ON public.patient_details FOR INSERT TO authenticated
    WITH CHECK (public.is_doctor() AND auth.uid() = doctor_id);

DROP POLICY IF EXISTS "Doctors can update own clinical reports" ON public.patient_details;
CREATE POLICY "Doctors can update own clinical reports"
    ON public.patient_details FOR UPDATE TO authenticated
    USING (public.is_doctor() AND auth.uid() = doctor_id)
    WITH CHECK (public.is_doctor() AND auth.uid() = doctor_id);

-- 5.9 consultation_corrections policies (clinician-only audit trail)
DROP POLICY IF EXISTS "Doctors can read own corrections" ON public.consultation_corrections;
CREATE POLICY "Doctors can read own corrections"
    ON public.consultation_corrections FOR SELECT TO authenticated
    USING (auth.uid() = doctor_id);

DROP POLICY IF EXISTS "Doctors can insert corrections" ON public.consultation_corrections;
CREATE POLICY "Doctors can insert corrections"
    ON public.consultation_corrections FOR INSERT TO authenticated
    WITH CHECK (public.is_doctor() AND auth.uid() = doctor_id);

-- 5.10 consultation_approvals policies (clinician sign-off audit trail)
DROP POLICY IF EXISTS "Doctors can read own approvals" ON public.consultation_approvals;
CREATE POLICY "Doctors can read own approvals"
    ON public.consultation_approvals FOR SELECT TO authenticated
    USING (auth.uid() = doctor_id);

DROP POLICY IF EXISTS "Patients can read own approval summaries" ON public.consultation_approvals;
CREATE POLICY "Patients can read own approval summaries"
    ON public.consultation_approvals FOR SELECT TO authenticated
    USING (
        patient_id IS NOT NULL
        AND auth.uid() = patient_id
        AND approval_status = 'approved'
    );

DROP POLICY IF EXISTS "Doctors can record approvals" ON public.consultation_approvals;
CREATE POLICY "Doctors can record approvals"
    ON public.consultation_approvals FOR INSERT TO authenticated
    WITH CHECK (public.is_doctor() AND auth.uid() = doctor_id);

-- 5.11 prescriptions policies
DROP POLICY IF EXISTS "Participants can read prescriptions" ON public.prescriptions;
CREATE POLICY "Participants can read prescriptions"
    ON public.prescriptions FOR SELECT TO authenticated
    USING (auth.uid() = doctor_id OR (patient_id IS NOT NULL AND auth.uid() = patient_id));

DROP POLICY IF EXISTS "Doctors can manage own prescriptions" ON public.prescriptions;
CREATE POLICY "Doctors can manage own prescriptions"
    ON public.prescriptions FOR ALL TO authenticated
    USING (public.is_doctor() AND auth.uid() = doctor_id)
    WITH CHECK (public.is_doctor() AND auth.uid() = doctor_id);

-- 5.12 clinical_translations policies (strict participant ownership; no USING (true))
DROP POLICY IF EXISTS "Authorized users can read own translations" ON public.clinical_translations;
CREATE POLICY "Authorized users can read own translations"
    ON public.clinical_translations FOR SELECT TO authenticated
    USING (
        auth.uid() = doctor_id
        OR (patient_id IS NOT NULL AND auth.uid() = patient_id)
        OR (
            source_type = 'transcript'
            AND EXISTS (
                SELECT 1 FROM public.transcriptions t
                WHERE t.id::text = clinical_translations.source_id
                  AND (t.doctor_id = auth.uid() OR t.patient_id = auth.uid())
            )
        )
        OR (
            source_type = 'clinical_report'
            AND EXISTS (
                SELECT 1 FROM public.patient_details pd
                WHERE pd.id::text = clinical_translations.source_id
                  AND (
                      pd.doctor_id = auth.uid()
                      OR (pd.patient_id = auth.uid() AND pd.status = 'approved')
                  )
            )
        )
    );

DROP POLICY IF EXISTS "Authorized users can insert own translations" ON public.clinical_translations;
CREATE POLICY "Authorized users can insert own translations"
    ON public.clinical_translations FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = doctor_id
        OR (
            source_type = 'transcript'
            AND EXISTS (
                SELECT 1 FROM public.transcriptions t
                WHERE t.id::text = clinical_translations.source_id
                  AND (t.doctor_id = auth.uid() OR t.patient_id = auth.uid())
            )
        )
        OR (
            source_type = 'clinical_report'
            AND EXISTS (
                SELECT 1 FROM public.patient_details pd
                WHERE pd.id::text = clinical_translations.source_id
                  AND (
                      pd.doctor_id = auth.uid()
                      OR (pd.patient_id = auth.uid() AND pd.status = 'approved')
                  )
            )
        )
    );

DROP POLICY IF EXISTS "Doctors can update own translations" ON public.clinical_translations;
CREATE POLICY "Doctors can update own translations"
    ON public.clinical_translations FOR UPDATE TO authenticated
    USING (auth.uid() = doctor_id)
    WITH CHECK (auth.uid() = doctor_id);

-- -----------------------------------------------------------------------------
-- 6. Supabase Realtime Publication Setup (Idempotent)
-- -----------------------------------------------------------------------------

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_presence;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.consultation_requests;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.video_calls;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.patient_details;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
