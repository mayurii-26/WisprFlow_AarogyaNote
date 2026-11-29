# AarogyaNote Production Email & Custom SMTP Setup Guide

## Why Custom SMTP Is Required
By default, Supabase Auth sends signup confirmation and password-recovery emails through its **built-in email service**, which enforces a strict low hourly limit (typically ~2 emails/hour) and displays `email rate limit exceeded` during normal multi-user signup, resend, or password recovery flows.

For production AarogyaNote deployments, keep **Confirm email** enabled in Supabase Auth and configure a dedicated custom SMTP provider (such as **Resend**, **Brevo**, or **SendGrid**) directly in the Supabase Dashboard.

> **Security Rule**: SMTP passwords and provider API keys must **never** be placed in `frontend/.env*` or committed to Git. Supabase Auth manages SMTP sending server-side inside your independent AarogyaNote Supabase project.

---

## 1. Exact SMTP Fields Required in Supabase Dashboard

In your **AarogyaNote Supabase Dashboard**:
1. Go to **Project Settings → Authentication → SMTP Settings** (or **Authentication → Emails / SMTP Settings** depending on Dashboard version).
2. Enable **Enable Custom SMTP**.
3. Enter the **Sender details** and **SMTP provider settings**:

| Supabase Field | What to Enter | Source |
| :--- | :--- | :--- |
| **Sender email** | Verified sender address on your domain (e.g. `no-reply@yourdomain.com`) | Your domain + SMTP provider |
| **Sender name** | `AarogyaNote` | Display name shown in patient/clinician inboxes |
| **Host** | Provider SMTP hostname (see provider table below) | SMTP provider dashboard |
| **Port** | `465` (SSL/TLS) or `587` (STARTTLS) or `2525` | SMTP provider dashboard |
| **Username** | Provider SMTP username | SMTP provider dashboard |
| **Password** | Provider SMTP password or API key (stored as secret in Supabase) | SMTP provider dashboard |
| **Minimum interval per user** | `60` seconds (recommended; matches AarogyaNote frontend cooldown) | Supabase SMTP / Rate Limit settings |

---

## 2. Recommended Production SMTP Providers

Obtain credentials directly from one of the providers below after verifying your sending domain:

| Provider | Host | Recommended Port | Username | Password (Keep Secret) |
| :--- | :--- | :--- | :--- | :--- |
| **Resend** *(Recommended for prod)* | `smtp.resend.com` | `465` (TLS) or `587` | `resend` | Your Resend API Key (`re_...`) with sending permission |
| **Brevo** | `smtp-relay.brevo.com` | `587` | Your Brevo SMTP login email | Brevo **SMTP Key** (generated under *SMTP & API → SMTP*) |
| **SendGrid** | `smtp.sendgrid.net` | `587` or `465` | `apikey` *(literal string)* | Your SendGrid API Key (`SG....`) with *Mail Send* access |
| **Gmail SMTP** *(Dev / Beta testing)* | `smtp.gmail.com` | `587` (STARTTLS) | Your full Gmail address | 16-character **Google App Password** *(requires 2-Step Verification on your Google Account)* |

> **Gmail SMTP Verification Note**:
> - When using Gmail SMTP in **Supabase Dashboard → Authentication → SMTP Settings**, ensure **Sender email** matches your Gmail address (`smtp.gmail.com`, port `587`).
> - AarogyaNote sends signup confirmation, resend verification, and password reset emails through **Supabase Auth** (`signUp`, `resend`, `resetPasswordForEmail`), so **no Gmail SMTP username or App Password is required in `frontend/.env` or `backend/.env`**.
> - Personal `@gmail.com` accounts are subject to Google daily sending limits (~500 emails/day) and rewrite the `From` header to your Gmail address; for higher-volume production traffic or custom-domain branding, switch to Resend, Brevo, or SendGrid later.

### Provider Domain Verification Checklist (Required Before Production)
Before raising rate limits or sending to real users, verify your custom domain with your SMTP provider by adding the DNS records they provide:
- **SPF (`TXT`)**: Authorizes the SMTP provider to send mail for your domain.
- **DKIM (`CNAME` or `TXT`)**: Cryptographically signs AarogyaNote verification and recovery emails so Gmail/Outlook do not route them to Spam.
- **DMARC (`TXT`)**: Recommended policy record (e.g. `v=DMARC1; p=none;` initially, then `p=quarantine`).

---

## 3. Configure Supabase Auth URLs, Confirmation & Rate Limits

In your **AarogyaNote Supabase Dashboard**:

1. **Email Provider Settings** (**Authentication → Providers → Email**):
   - Keep **Enable Email provider** turned **ON**.
   - Keep **Confirm email** turned **ON** for production security.
2. **Redirect URLs** (**Authentication → URL Configuration**):
   - **Site URL**: `http://localhost:3000` (local dev) or your production HTTPS origin (e.g. `https://app.aarogyanote.com`).
   - **Redirect URLs** (add all applicable origins):
     - `http://localhost:3000/auth/callback`
     - `http://localhost:3000/auth/reset-password`
     - `http://localhost:3000/auth/role-select`
     - `https://your-production-domain.com/auth/callback`
     - `https://your-production-domain.com/auth/reset-password`
     - `https://your-production-domain.com/auth/role-select`
3. **Auth Rate Limits** (**Authentication → Rate Limits**):
   - Once Custom SMTP is active, review **Rate limit for sending emails** (default drops to low built-in limit if Custom SMTP is off; with Custom SMTP enabled, configure e.g. `30`–`60` emails/hour or higher per your traffic needs, while keeping per-user minimum interval at `60` seconds).
4. **Email Templates** (**Authentication → Email Templates**):
   - **Confirm signup**: keep default `{{ .ConfirmationURL }}` (AarogyaNote passes `emailRedirectTo = <origin>/auth/callback`) or link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup`.
   - **Reset password**: keep `{{ .ConfirmationURL }}` (AarogyaNote passes `redirectTo = <origin>/auth/callback?next=/auth/reset-password`) or link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/auth/reset-password`.

---

## 4. Verification Checklist After Enabling Custom SMTP
1. Click **Save** in **SMTP Settings** and trigger a test signup from `/signup`.
2. Confirm the signup response enters the **"Verify your email"** confirmation state (rather than redirecting without a session) and delivers an email from your verified custom sender domain (or Gmail sender address).
3. Click the confirmation link in the email and verify `/auth/callback` exchanges the code/token, creates/syncs `public.user_profiles` (with `full_name` and `role`), and redirects to the role dashboard or `/login?verified=1`.
4. Test **Resend verification email** (respects the 60s cooldown), **Forgot password** → **Reset password**, and **Sign in before verification** (blocks login cleanly and offers Resend verification).

---

## 5. Google OAuth Setup Guide (Supabase Dashboard + Google Cloud Console)

If Google Sign-In returns `{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}`, the Google provider is not yet enabled or configured in your **independent AarogyaNote Supabase project**.

### Step A — Obtain Google OAuth Credentials (Google Cloud Console)
1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a dedicated project for **AarogyaNote**.
2. Go to **APIs & Services → OAuth consent screen** (or **Google Auth platform → Branding / Audience**):
   - Choose **External** (or **Internal** for Google Workspace only).
   - Fill in App name (`AarogyaNote`), User support email, and Developer contact email.
   - Add scopes: `openid`, `email`, `profile` (standard Supabase Auth scopes).
   - While testing in *Testing* mode, add your Gmail/test emails under **Test users** (or publish the app to production once ready).
3. Go to **APIs & Services → Credentials → + Create Credentials → OAuth client ID**:
   - **Application type**: **Web application**
   - **Name**: `AarogyaNote Web Client`
   - **Authorized JavaScript origins**:
     - `http://localhost:3000`
     - `https://your-production-domain.com` *(when deployed)*
   - **Authorized redirect URIs** *(CRITICAL — must be your Supabase project callback, NOT `/auth/callback` on localhost)*:
     - `https://<YOUR_AAROGYANOTE_SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback`
     *(You can copy this exact Callback URL from Supabase Dashboard → Authentication → Providers → Google.)*
4. Click **Create** and copy the **Client ID** and **Client Secret**.

### Step B — Enable Google Provider in Supabase Dashboard
1. Open your **AarogyaNote Supabase Dashboard → Authentication → Providers → Google**.
2. Toggle **Enable Sign in with Google** **ON**.
3. Paste the Google **Client ID** and **Client Secret**.
4. Confirm **Authentication → URL Configuration → Redirect URLs** includes:
   - `http://localhost:3000/auth/callback`
   - `http://localhost:3000/auth/role-select`
   - (plus your production `https://...` equivalents)
5. Click **Save**.

### Step C — Verify Live Google OAuth Flow
1. Click **Continue with Google** on `/login` or `/signup`.
2. Verify it redirects to Google's account chooser, then to `https://<PROJECT_REF>.supabase.co/auth/v1/callback`, and back to AarogyaNote `/auth/callback`.
3. First-time Google users without a stored `role` are sent to `/auth/role-select`, where selecting Doctor/Patient updates `user_metadata.role` and syncs `public.user_profiles` (and `public.patients` for patients).
