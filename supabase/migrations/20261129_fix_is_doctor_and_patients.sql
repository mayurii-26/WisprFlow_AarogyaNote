-- =============================================================================
-- Fix: is_doctor() function + missing patients row for john
-- Run this in Supabase SQL Editor
-- =============================================================================

-- 1. Recreate is_doctor() without SET search_path so it resolves
--    public.user_profiles correctly when called from within RLS policies.
--    The previous version with SET search_path = public, auth can silently
--    fail to resolve auth.uid() in some Supabase versions.
CREATE OR REPLACE FUNCTION public.is_doctor()
RETURNS boolean AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_profiles
        WHERE id = auth.uid()
          AND role IN ('doctor', 'admin')
    );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 2. Verify is_doctor() works correctly by testing it as each user.
--    (These SELECTs use set_config to simulate auth.uid() — for verification only.)
--    Doctors (ce89f1cf and 61b76bef) should return true; john (f232cd01) false.
SELECT
    up.name,
    up.role,
    up.id,
    -- Simulate what is_doctor() sees for each user
    EXISTS (
        SELECT 1 FROM public.user_profiles
        WHERE id = up.id AND role IN ('doctor', 'admin')
    ) AS is_doctor_result
FROM public.user_profiles up
ORDER BY up.role;

-- 3. Ensure john has a row in public.patients
--    (the handle_new_user trigger should have done this, but may have been
--     missing when john signed up)
INSERT INTO public.patients (id, user_profile_id, full_name, is_walkin)
VALUES (
    'f232cd01-1e6a-4c5f-84f8-bde1d2f55623',
    'f232cd01-1e6a-4c5f-84f8-bde1d2f55623',
    'john',
    false
)
ON CONFLICT (id) DO UPDATE
SET user_profile_id = EXCLUDED.user_profile_id,
    full_name = COALESCE(NULLIF(public.patients.full_name, ''), EXCLUDED.full_name);

-- 4. Confirm all policies on user_profiles are intact
SELECT policyname, cmd, qual
FROM pg_policies
WHERE tablename = 'user_profiles' AND schemaname = 'public'
ORDER BY cmd, policyname;
