-- =============================================================================
-- Migration: Clinical Translations Caching Table
-- Created at: 2026-11-06
-- Description:
--   Stores and caches translations of clinical encounter reports and transcripts
--   to avoid unnecessary re-translation and latency.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.clinical_translations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type TEXT NOT NULL CHECK (source_type IN ('clinical_report', 'transcript')),
    source_id TEXT NOT NULL,
    original_language TEXT NOT NULL DEFAULT 'en',
    target_language TEXT NOT NULL,
    translated_content JSONB NOT NULL,
    provider TEXT NOT NULL DEFAULT 'gnani_vachana',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(source_type, source_id, target_language)
);

ALTER TABLE public.clinical_translations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.clinical_translations
    ADD COLUMN IF NOT EXISTS doctor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS patient_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$
BEGIN
    DROP POLICY IF EXISTS "Allow authenticated read translations" ON public.clinical_translations;
    DROP POLICY IF EXISTS "Allow authenticated insert translations" ON public.clinical_translations;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
          AND tablename = 'clinical_translations' 
          AND policyname = 'Authorized users can read own translations'
    ) THEN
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
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' 
          AND tablename = 'clinical_translations' 
          AND policyname = 'Authorized users can insert own translations'
    ) THEN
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
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_clinical_translations_lookup 
    ON public.clinical_translations(source_type, source_id, target_language);

