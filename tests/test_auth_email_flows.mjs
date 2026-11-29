import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const frontendDir = path.join(repoRoot, "frontend");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "aarogyanote-auth-test-"));

// Compile authErrors.ts and authCallbackHelper.ts into temp CommonJS modules using project tsc
const tscBin = path.join(frontendDir, "node_modules", "typescript", "bin", "tsc");
execFileSync(
    process.execPath,
    [
        tscBin,
        "--module",
        "commonjs",
        "--moduleResolution",
        "node",
        "--target",
        "es2022",
        "--esModuleInterop",
        "--strict",
        "--outDir",
        outDir,
        path.join(frontendDir, "src", "lib", "authErrors.ts"),
        path.join(frontendDir, "src", "lib", "authCallbackHelper.ts"),
    ],
    { cwd: frontendDir, stdio: "pipe" }
);

const require = createRequire(import.meta.url);
const authErrors = require(path.join(outDir, "authErrors.js"));
const callbackHelper = require(path.join(outDir, "authCallbackHelper.js"));

test("mapSupabaseAuthError handles rate limit errors and parses wait hint", () => {
    const res1 = authErrors.mapSupabaseAuthError(
        { code: "over_email_send_rate_limit", message: "email rate limit exceeded", status: 429 },
        "signup"
    );
    assert.equal(res1.isRateLimit, true);
    assert.equal(res1.code, "rate_limit_exceeded");
    assert.equal(res1.suggestedCooldownSeconds, 120);
    assert.match(res1.message, /120 seconds/);

    const res2 = authErrors.mapSupabaseAuthError(
        { message: "For security purposes, you can only request this after 45 seconds.", status: 429 },
        "resend"
    );
    assert.equal(res2.isRateLimit, true);
    assert.equal(res2.suggestedCooldownSeconds, 45);
});

test("mapSupabaseAuthError handles duplicate signup, unverified login, invalid creds, and expired links", () => {
    const dup = authErrors.mapSupabaseAuthError(
        { code: "user_already_exists", message: "User already registered" },
        "signup"
    );
    assert.equal(dup.isDuplicate, true);

    const unverified = authErrors.mapSupabaseAuthError(
        { code: "email_not_confirmed", message: "Email not confirmed" },
        "login"
    );
    assert.equal(unverified.isEmailNotConfirmed, true);

    const badCreds = authErrors.mapSupabaseAuthError(
        { code: "invalid_credentials", message: "Invalid login credentials" },
        "login"
    );
    assert.equal(badCreds.code, "invalid_credentials");

    const expiredReset = authErrors.mapSupabaseAuthError(
        { code: "otp_expired", message: "Token has expired or is invalid" },
        "reset"
    );
    assert.equal(expiredReset.isExpiredOrInvalidLink, true);
    assert.match(expiredReset.message, /password reset link/i);

    const smtpErr = authErrors.mapSupabaseAuthError(
        { message: "Error sending confirmation email", status: 500 },
        "signup"
    );
    assert.equal(smtpErr.isDeliveryError, true);
    assert.equal(smtpErr.suggestedCooldownSeconds, 60);

    const disabledProvider = authErrors.mapSupabaseAuthError(
        {
            code: "validation_failed",
            message: "Unsupported provider: provider is not enabled",
            status: 400,
        },
        "login"
    );
    assert.equal(disabledProvider.code, "oauth_provider_disabled");
    assert.match(disabledProvider.message, /Google sign-in is not enabled/i);

    const cancelledOAuth = authErrors.mapCallbackQueryError("oauth_cancelled");
    assert.equal(cancelledOAuth.code, "oauth_cancelled");
    assert.match(cancelledOAuth.message, /cancelled/i);
});

test("isSafeInternalRedirect blocks open redirects", () => {
    assert.equal(authErrors.isSafeInternalRedirect("/auth/reset-password"), "/auth/reset-password");
    assert.equal(authErrors.isSafeInternalRedirect("https://evil.example"), null);
    assert.equal(authErrors.isSafeInternalRedirect("//evil.example"), null);
    assert.equal(authErrors.isSafeInternalRedirect("/\\evil.example"), null);
});

test("resolveAuthCallbackRedirect handles PKCE signup verification and syncs profile", async () => {
    let syncedUserId = null;
    const target = await callbackHelper.resolveAuthCallbackRedirect(
        "https://app.aarogyanote.test/auth/callback?code=pkce-123&type=signup",
        {
            exchangeCodeForSession: async (code) => {
                assert.equal(code, "pkce-123");
                return {
                    data: {
                        user: {
                            id: "doc-1",
                            email: "dr@example.com",
                            user_metadata: { full_name: "Dr. Asha", role: "doctor" },
                        },
                    },
                    error: null,
                };
            },
            verifyOtp: async () => {
                throw new Error("should not call verifyOtp");
            },
            ensureUserProfile: async (user) => {
                syncedUserId = user.id;
            },
        }
    );
    assert.equal(syncedUserId, "doc-1");
    assert.equal(target, "https://app.aarogyanote.test/doctor/dashboard?verified=1");
});

test("resolveAuthCallbackRedirect handles token_hash OTP verification and password recovery", async () => {
    const signupTarget = await callbackHelper.resolveAuthCallbackRedirect(
        "https://app.aarogyanote.test/auth/callback?token_hash=th-1&type=email",
        {
            exchangeCodeForSession: async () => {
                throw new Error("should not call exchangeCodeForSession");
            },
            verifyOtp: async ({ token_hash, type }) => {
                assert.equal(token_hash, "th-1");
                assert.equal(type, "email");
                return {
                    data: { user: { id: "pat-1", user_metadata: { role: "patient" } } },
                    error: null,
                };
            },
        }
    );
    assert.equal(signupTarget, "https://app.aarogyanote.test/patient/dashboard?verified=1");

    const resetTarget = await callbackHelper.resolveAuthCallbackRedirect(
        "https://app.aarogyanote.test/auth/callback?token_hash=th-rec&type=recovery&next=%2Fauth%2Freset-password",
        {
            exchangeCodeForSession: async () => ({ data: { user: null }, error: null }),
            verifyOtp: async () => ({
                data: { user: { id: "pat-1", user_metadata: { role: "patient" } } },
                error: null,
            }),
        }
    );
    assert.equal(resetTarget, "https://app.aarogyanote.test/auth/reset-password");
});

test("resolveAuthCallbackRedirect handles expired/invalid links, OAuth cancellation, missing code, OAuth role-select, and unsafe next", async () => {
    const expiredTarget = await callbackHelper.resolveAuthCallbackRedirect(
        "https://app.aarogyanote.test/auth/callback?error=access_denied&error_code=otp_expired",
        {
            exchangeCodeForSession: async () => ({ data: { user: null }, error: null }),
            verifyOtp: async () => ({ data: { user: null }, error: null }),
        }
    );
    assert.equal(expiredTarget, "https://app.aarogyanote.test/login?error=otp_expired");

    const cancelledTarget = await callbackHelper.resolveAuthCallbackRedirect(
        "https://app.aarogyanote.test/auth/callback?error=access_denied&error_description=User+cancelled+the+sign+in",
        {
            exchangeCodeForSession: async () => ({ data: { user: null }, error: null }),
            verifyOtp: async () => ({ data: { user: null }, error: null }),
        }
    );
    assert.equal(cancelledTarget, "https://app.aarogyanote.test/login?error=oauth_cancelled");

    const missingCodeTarget = await callbackHelper.resolveAuthCallbackRedirect(
        "https://app.aarogyanote.test/auth/callback",
        {
            exchangeCodeForSession: async () => ({ data: { user: null }, error: null }),
            verifyOtp: async () => ({ data: { user: null }, error: null }),
        }
    );
    assert.equal(missingCodeTarget, "https://app.aarogyanote.test/login?error=missing_code");

    const oauthRoleSelectTarget = await callbackHelper.resolveAuthCallbackRedirect(
        "https://app.aarogyanote.test/auth/callback?code=oauth-1&next=https%3A%2F%2Fevil.com",
        {
            exchangeCodeForSession: async () => ({
                data: { user: { id: "usr-1", user_metadata: {} } },
                error: null,
            }),
            verifyOtp: async () => ({ data: { user: null }, error: null }),
        }
    );
    assert.equal(oauthRoleSelectTarget, "https://app.aarogyanote.test/auth/role-select");
});

test("login and signup remove Google buttons while preserving OAuth callback and immediate session signup", () => {
    const signupSource = fs.readFileSync(
        path.join(frontendDir, "src", "app", "signup", "page.tsx"),
        "utf8"
    );
    const loginSource = fs.readFileSync(
        path.join(frontendDir, "src", "app", "login", "page.tsx"),
        "utf8"
    );
    const roleSelectSource = fs.readFileSync(
        path.join(frontendDir, "src", "app", "auth", "role-select", "page.tsx"),
        "utf8"
    );

    for (const src of [signupSource, loginSource]) {
        assert.doesNotMatch(src, /Continue with Google/);
        assert.doesNotMatch(src, /auth-google-btn/);
    }

    // Immediate session branch syncs user_profiles, refreshes AuthProvider, and avoids verification instructions
    assert.match(signupSource, /await refreshSession\(\)/);
    assert.match(signupSource, /setPendingVerificationEmail\(null\)/);
    assert.match(signupSource, /\.from\("user_profiles"\)/);
    assert.match(signupSource, /\.from\("patients"\)/);

    // Role select still preserves OAuth profile completion logic
    assert.match(roleSelectSource, /\.from\("user_profiles"\)/);
    assert.match(roleSelectSource, /\.from\("patients"\)/);
    assert.match(roleSelectSource, /updateUser\(\s*\{\s*data:\s*\{\s*role,?\s*\},?\s*\}\s*\)/);
});

test("signup/login/db schema pass metadata and cooldown logic cleanly", () => {
    const signupSource = fs.readFileSync(
        path.join(frontendDir, "src", "app", "signup", "page.tsx"),
        "utf8"
    );
    const loginSource = fs.readFileSync(
        path.join(frontendDir, "src", "app", "login", "page.tsx"),
        "utf8"
    );
    const schemaSource = fs.readFileSync(
        path.join(repoRoot, "supabase", "migrations", "0000_base_schema.sql"),
        "utf8"
    );

    // Signup passes emailRedirectTo + full_name + role and supports resend cooldown
    assert.match(signupSource, /emailRedirectTo/);
    assert.match(signupSource, /data:\s*\{\s*full_name:\s*cleanName,\s*role\s*\}/);
    assert.match(signupSource, /supabase\.auth\.resend\(/);
    assert.match(signupSource, /DEFAULT_EMAIL_COOLDOWN_SECONDS/);

    // Login links to forgot-password and offers resend verification on email_not_confirmed
    assert.match(loginSource, /href="\/auth\/forgot-password"/);
    assert.match(loginSource, /supabase\.auth\.resend\(/);

    // DB trigger extracts full_name and role cleanly
    assert.match(schemaSource, /new\.raw_user_meta_data->>'full_name'/);
    assert.match(schemaSource, /new\.raw_user_meta_data->>'role'/);
    assert.match(schemaSource, /INSERT INTO public\.user_profiles/);
});

test.after(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
});
