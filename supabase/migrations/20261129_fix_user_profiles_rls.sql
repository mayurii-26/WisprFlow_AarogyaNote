-- =============================================================================
-- Migration: Fix user_profiles RLS — restore policies dropped by earlier
--            production schema migration that re-created the table.
-- Created at: 2026-11-29
-- =============================================================================

-- Ensure RLS is ON (safe to run if already enabled)
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

-- ── is_doctor() helper ────────────────────────────────────────────────────────
-- Uses SECURITY DEFINER so the function can read user_profiles without
-- triggering the policy itself (avoids self-referential RLS recursion).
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

-- ── Policies ──────────────────────────────────────────────────────────────────

-- 1. Every authenticated user can read their own profile row.
DROP POLICY IF EXISTS "Users can read own profile" ON public.user_profiles;
CREATE POLICY "Users can read own profile"
    ON public.user_profiles FOR SELECT TO authenticated
    USING (auth.uid() = id);

-- 2. Any authenticated user can read doctor profiles
--    (needed for the patient-side doctor discovery list).
DROP POLICY IF EXISTS "Authenticated users can read doctor directory" ON public.user_profiles;
CREATE POLICY "Authenticated users can read doctor directory"
    ON public.user_profiles FOR SELECT TO authenticated
    USING (role = 'doctor');

-- 3. Doctors can read all patient profiles
--    (needed for /doctor/patients directory and /doctor/dashboard).
DROP POLICY IF EXISTS "Doctors can read patient profiles" ON public.user_profiles;
CREATE POLICY "Doctors can read patient profiles"
    ON public.user_profiles FOR SELECT TO authenticated
    USING (public.is_doctor() AND role = 'patient');

-- 4. Users can insert their own profile (created by the handle_new_user trigger,
--    but also needed when the anon client calls upsert directly on signup).
DROP POLICY IF EXISTS "Users can insert own profile" ON public.user_profiles;
CREATE POLICY "Users can insert own profile"
    ON public.user_profiles FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = id);

-- 5. Users can update their own profile only.
DROP POLICY IF EXISTS "Users can update own profile" ON public.user_profiles;
CREATE POLICY "Users can update own profile"
    ON public.user_profiles FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);
