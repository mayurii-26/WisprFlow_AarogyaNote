# AarogyaNote Independent Supabase Database Setup Guide

This guide walks through provisioning a **brand-new, independent Supabase project** for **AarogyaNote** without touching or connecting to the legacy DiagnoAssist database.

---

## 1. Create a New Supabase Project
1. Sign in to [Supabase Dashboard](https://supabase.com/dashboard) and click **New project**.
2. Choose your organization, name the project `aarogyanote-prod` (or `aarogyanote-dev`), choose a region, and generate a strong database password.
3. Wait until project provisioning finishes.

---

## 2. Run the Initial SQL Migration (`0000_base_schema.sql`)
1. In the left sidebar of your **new** AarogyaNote Supabase project, open **SQL Editor**.
2. Click **+ New query**.
3. Open [0000_base_schema.sql](file:///C:/Users/DELL/Downloads/WisprFlow_AarogyaNote/supabase/migrations/0000_base_schema.sql) from this repository and copy its **entire contents** into the SQL Editor.
4. Click **Run** (`Ctrl+Enter` / `Cmd+Enter`).
5. Confirm it completes with zero errors (`Success. No rows returned`).

> **Note on Legacy Migration Files**: `0000_base_schema.sql` supersedes and consolidates all schema objects, triggers, Realtime publications, and tightened RLS rules needed for a fresh database. You do **not** need to run the older `20261105_*` or `20261106_*` files separately in the SQL Editor (though if you push via Supabase CLI `supabase db push`, the legacy files have been reconciled to remain idempotent after `0000_base_schema.sql`).

---

## 3. Verify Schema, RLS & Triggers in SQL Editor
Run the following read-only verification queries in a new SQL Editor tab:

```sql
-- 1. Verify all expected tables exist
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Verify active RLS policies per table
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3. Verify auth signup sync trigger exists on auth.users
SELECT trigger_name, event_manipulation
FROM information_schema.triggers
WHERE event_object_schema = 'auth'
  AND event_object_table = 'users';
```

Expected checks:
- All 12 `public` tables (`call_signals`, `clinical_translations`, `consultation_approvals`, `consultation_corrections`, `consultation_requests`, `patient_details`, `patients`, `prescriptions`, `transcriptions`, `user_presence`, `user_profiles`, `video_calls`) show `rowsecurity = true`.
- `on_auth_user_created` appears on `auth.users`.

---

## 4. Configure Supabase Auth Settings & Custom SMTP
1. Go to **Authentication → URL Configuration**:
   - **Site URL**: `http://localhost:3000` (development) or your deployed AarogyaNote frontend URL.
   - **Redirect URLs**: Add `http://localhost:3000/auth/callback`, `http://localhost:3000/auth/reset-password`, and `http://localhost:3000/auth/role-select` (plus production equivalents).
2. Go to **Authentication → Providers → Email** and confirm **Enable Email provider** and **Confirm email** are enabled.
3. For production email delivery (and to eliminate `email rate limit exceeded` from Supabase's ~2 emails/hour built-in sender), configure Custom SMTP following [EMAIL_SETUP_GUIDE.md](file:///C:/Users/DELL/Downloads/WisprFlow_AarogyaNote/EMAIL_SETUP_GUIDE.md).

---

## 5. Connect AarogyaNote Environment Variables (Names Only)
From **Project Settings → API** in the **new** AarogyaNote project:
1. Update `backend/.env` (never commit `.env`):
   - `SUPABASE_URL` — Project URL of the new AarogyaNote project
   - `SUPABASE_SERVICE_KEY` — Service-role secret key (**backend-only**, never place in `frontend/`)
   - `SUPABASE_JWT_SECRET` — Legacy JWT secret (optional if using JWKS or `/auth/v1/user` verification; recommended if issuing local HS256 tokens)
   - `CORS_ORIGINS` — e.g. `http://localhost:3000`
   - `ENVIRONMENT` — `development` or `production`
2. Update `frontend/.env.local` (or `frontend/.env`):
   - `NEXT_PUBLIC_SUPABASE_URL` — New AarogyaNote Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — New AarogyaNote `anon` public key
   - `NEXT_PUBLIC_API_URL` — Backend REST base URL (e.g. `http://localhost:8000`)
   - `NEXT_PUBLIC_WS_URL` — Backend WebSocket base URL (e.g. `ws://localhost:8000`)

---

## 6. Post-Setup Smoke Test
1. Sign up one doctor account and one patient account via `/signup`.
2. Confirm rows appear in `public.user_profiles` (and `public.patients` for the patient account) with no signup errors.
3. Verify the doctor can save a walk-in consultation transcript (`POST /consultations/transcripts` with a walk-in reference) and confirm `transcriptions.patient_id` is `NULL` with `is_walkin = true` rather than assigning `doctor_id` as `patient_id`.
4. Verify draft reports (`status = 'draft'`) are visible only to the attending doctor and only become visible to the patient after clinician sign-off (`status = 'approved'` + entry in `public.consultation_approvals`).
