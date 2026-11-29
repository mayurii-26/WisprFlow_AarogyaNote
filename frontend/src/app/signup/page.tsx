"use client";

import { useState, useEffect, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import AuthBrandPanel from "@/components/AuthBrandPanel";
import Link from "next/link";
import {
    DEFAULT_EMAIL_COOLDOWN_SECONDS,
    getAuthCallbackUrl,
    getRemainingCooldownSeconds,
    mapSupabaseAuthError,
    setCooldownSeconds,
} from "@/lib/authErrors";

type Role = "doctor" | "patient";

export default function SignUpPage() {
    const router = useRouter();
    const { refreshSession } = useAuth();
    const [role, setRole] = useState<Role>("doctor");
    const [fullName, setFullName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [resendLoading, setResendLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
    const [cooldownSeconds, setCooldownState] = useState(0);

    useEffect(() => {
        if (cooldownSeconds <= 0) return;
        const timer = window.setInterval(() => {
            setCooldownState((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [cooldownSeconds]);

    function startCooldown(action: string, targetEmail: string, seconds: number) {
        setCooldownSeconds(action, targetEmail, seconds);
        setCooldownState(seconds);
    }

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (loading) return;

        const cleanEmail = email.trim();
        const cleanName = fullName.trim();
        if (!cleanName || !cleanEmail || !password || !confirmPassword) {
            setError("Please fill in all fields.");
            return;
        }
        if (password.length < 6) {
            setError("Password must be at least 6 characters.");
            return;
        }
        if (password !== confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        const existingCooldown = getRemainingCooldownSeconds("signup", cleanEmail);
        if (existingCooldown > 0) {
            setCooldownState(existingCooldown);
            setError(`Please wait ${existingCooldown} seconds before requesting another confirmation email.`);
            return;
        }

        setLoading(true);
        setError("");
        setSuccess("");

        try {
            const supabase = createClient();
            const emailRedirectTo = getAuthCallbackUrl();
            const { data, error: authError } = await supabase.auth.signUp({
                email: cleanEmail,
                password,
                options: {
                    emailRedirectTo,
                    data: { full_name: cleanName, role },
                },
            });

            if (authError) {
                const mapped = mapSupabaseAuthError(authError, "signup");
                setError(mapped.message);
                if (mapped.suggestedCooldownSeconds > 0) {
                    startCooldown("signup", cleanEmail, mapped.suggestedCooldownSeconds);
                }
                return;
            }

            // Supabase returns an empty identities array when email already exists and confirmation is enabled
            if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
                setError(
                    "An account with this email already exists. Please go to the Login page to sign in or reset your password."
                );
                return;
            }

            if (data.session) {
                const activeUser = data.session.user ?? data.user;
                const resolvedRole = (activeUser?.user_metadata?.role as Role | undefined) ?? role;
                const resolvedName =
                    activeUser?.user_metadata?.full_name ||
                    activeUser?.user_metadata?.name ||
                    cleanName;

                if (activeUser) {
                    await supabase
                        .from("user_profiles")
                        .upsert(
                            { id: activeUser.id, name: resolvedName, role: resolvedRole },
                            { onConflict: "id" }
                        );
                    if (resolvedRole === "patient") {
                        await supabase
                            .from("patients")
                            .upsert(
                                {
                                    id: activeUser.id,
                                    user_profile_id: activeUser.id,
                                    full_name: resolvedName,
                                    email: activeUser.email ?? cleanEmail,
                                    is_walkin: false,
                                },
                                { onConflict: "id", ignoreDuplicates: true }
                            );
                    }
                }

                await refreshSession();
                setPendingVerificationEmail(null);
                setSuccess("Account created! Redirecting…");
                const destination =
                    resolvedRole === "doctor"
                        ? "/doctor/dashboard"
                        : resolvedRole === "patient"
                          ? "/patient/dashboard"
                          : "/auth/role-select";
                router.replace(destination);
                router.refresh();
            } else {
                setPendingVerificationEmail(cleanEmail);
                startCooldown("resend", cleanEmail, DEFAULT_EMAIL_COOLDOWN_SECONDS);
                setSuccess(
                    "Account created! Check your inbox for the verification link before signing in."
                );
            }
        } catch {
            setError("Something went wrong while creating your account. Please try again.");
        } finally {
            setLoading(false);
        }
    }

    async function handleResendVerification() {
        if (!pendingVerificationEmail || resendLoading || cooldownSeconds > 0) return;
        const storedCooldown = getRemainingCooldownSeconds("resend", pendingVerificationEmail);
        if (storedCooldown > 0) {
            setCooldownState(storedCooldown);
            return;
        }

        setResendLoading(true);
        setError("");
        setSuccess("");
        try {
            const supabase = createClient();
            const { error: resendError } = await supabase.auth.resend({
                type: "signup",
                email: pendingVerificationEmail,
                options: {
                    emailRedirectTo: getAuthCallbackUrl(),
                },
            });

            if (resendError) {
                const mapped = mapSupabaseAuthError(resendError, "resend");
                setError(mapped.message);
                startCooldown(
                    "resend",
                    pendingVerificationEmail,
                    mapped.suggestedCooldownSeconds || DEFAULT_EMAIL_COOLDOWN_SECONDS
                );
                return;
            }

            startCooldown("resend", pendingVerificationEmail, DEFAULT_EMAIL_COOLDOWN_SECONDS);
            setSuccess(`A new verification email has been sent to ${pendingVerificationEmail}.`);
        } catch {
            setError("Failed to resend verification email. Please try again shortly.");
        } finally {
            setResendLoading(false);
        }
    }

    const EyeOpen = () => (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    );

    const EyeOff = () => (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" />
            <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
            <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
    );

    return (
        <div className="auth-page">
            <AuthBrandPanel
                headline="Purpose-built voice documentation for modern clinics &amp; patients."
                subtitle="Join AarogyaNote as a clinical provider to record and approve structured encounters, or register as a patient to book consultations and access verified EMR summaries."
            />

            <main className="auth-form-panel">
                <div className="auth-form-card">
                    <div className="auth-form-header">
                        <span className="auth-form-kicker">
                            {pendingVerificationEmail ? "Email Verification" : "New Registration"}
                        </span>
                        <h2>{pendingVerificationEmail ? "Verify your email" : "Create your AarogyaNote account"}</h2>
                        <p>
                            {pendingVerificationEmail
                                ? "One step left to activate your clinical workspace access"
                                : "Choose your account type and enter your details below"}
                        </p>
                    </div>

                    {pendingVerificationEmail ? (
                        <div>
                            <div className="auth-verify-card">
                                <h3>Confirmation email sent</h3>
                                <p>
                                    We sent a verification link to{" "}
                                    <strong>{pendingVerificationEmail}</strong>. Open the email and
                                    click the link to verify your address and sign in.
                                </p>
                                <p style={{ marginBottom: 0 }}>
                                    Didn&apos;t see it? Check your spam or junk folder before resending.
                                </p>
                            </div>

                            <button
                                type="button"
                                className="auth-secondary-btn"
                                onClick={handleResendVerification}
                                disabled={resendLoading || cooldownSeconds > 0}
                            >
                                {resendLoading
                                    ? "Sending…"
                                    : cooldownSeconds > 0
                                      ? `Resend verification email (${cooldownSeconds}s)`
                                      : "Resend verification email"}
                            </button>

                            {error && <div className="auth-message error">{error}</div>}
                            {success && <div className="auth-message success">{success}</div>}

                            <p className="auth-switch">
                                Verified your email?{" "}
                                <Link href="/login">Continue to Sign in</Link>
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Distinct Role Selection Cards */}
                            <div style={{ marginBottom: "6px", fontSize: "0.78rem", fontWeight: 600, color: "var(--an-text-strong)" }}>
                                I am registering as a
                            </div>
                            <div className="auth-role-grid" role="group" aria-label="Choose registration role">
                                <button
                                    type="button"
                                    className={`auth-role-card${role === "doctor" ? " active" : ""}`}
                                    onClick={() => setRole("doctor")}
                                >
                                    <div className="auth-role-icon" aria-hidden="true">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                                            <polyline points="14 2 14 8 20 8" />
                                            <line x1="12" y1="18" x2="12" y2="12" />
                                            <line x1="9" y1="15" x2="15" y2="15" />
                                        </svg>
                                    </div>
                                    <div>
                                        <div className="auth-role-title">Doctor</div>
                                        <div className="auth-role-sub">Dictate notes &amp; sign clinical EMRs</div>
                                    </div>
                                </button>

                                <button
                                    type="button"
                                    className={`auth-role-card${role === "patient" ? " active" : ""}`}
                                    onClick={() => setRole("patient")}
                                >
                                    <div className="auth-role-icon" aria-hidden="true">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                                            <circle cx="12" cy="7" r="4" />
                                        </svg>
                                    </div>
                                    <div>
                                        <div className="auth-role-title">Patient</div>
                                        <div className="auth-role-sub">Consult doctors &amp; view reports</div>
                                    </div>
                                </button>
                            </div>

                            <form onSubmit={handleSubmit} noValidate>
                                <div className="auth-field">
                                    <label htmlFor="fullName">Full Name</label>
                                    <div className="auth-input-wrap">
                                        <svg className="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                                            <circle cx="12" cy="7" r="4" />
                                        </svg>
                                        <input
                                            type="text"
                                            id="fullName"
                                            placeholder={role === "doctor" ? "Dr. Ananya Deshmukh" : "Aarav Patel"}
                                            autoComplete="name"
                                            value={fullName}
                                            onChange={(e) => setFullName(e.target.value)}
                                        />
                                    </div>
                                </div>

                                <div className="auth-field">
                                    <label htmlFor="email">Email Address</label>
                                    <div className="auth-input-wrap">
                                        <svg className="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <rect x="2" y="4" width="20" height="16" rx="2" />
                                            <path d="M22 4l-10 8L2 4" />
                                        </svg>
                                        <input
                                            type="email"
                                            id="email"
                                            placeholder={role === "doctor" ? "clinician@phc-health.in" : "patient@email.com"}
                                            autoComplete="email"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                        />
                                    </div>
                                </div>

                                <div className="auth-field-row">
                                    <div className="auth-field">
                                        <label htmlFor="password">Password</label>
                                        <div className="auth-input-wrap">
                                            <svg className="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                                <path d="M7 11V7a5 5 0 0110 0v4" />
                                            </svg>
                                            <input
                                                type={showPassword ? "text" : "password"}
                                                id="password"
                                                placeholder="Min. 6 chars"
                                                autoComplete="new-password"
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                            />
                                            <button
                                                type="button"
                                                className="auth-toggle-pw"
                                                onClick={() => setShowPassword(!showPassword)}
                                                aria-label="Toggle password visibility"
                                            >
                                                {showPassword ? <EyeOff /> : <EyeOpen />}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="auth-field">
                                        <label htmlFor="confirmPassword">Confirm</label>
                                        <div className="auth-input-wrap">
                                            <svg className="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                <polyline points="20 6 9 17 4 12" />
                                            </svg>
                                            <input
                                                type={showPassword ? "text" : "password"}
                                                id="confirmPassword"
                                                placeholder="Repeat password"
                                                autoComplete="new-password"
                                                value={confirmPassword}
                                                onChange={(e) => setConfirmPassword(e.target.value)}
                                            />
                                        </div>
                                    </div>
                                </div>

                                <button
                                    type="submit"
                                    className="auth-submit-btn"
                                    disabled={loading || cooldownSeconds > 0}
                                >
                                    {loading ? (
                                        <span className="auth-spinner" />
                                    ) : cooldownSeconds > 0 ? (
                                        `Please wait (${cooldownSeconds}s)`
                                    ) : (
                                        `Create ${role === "doctor" ? "Doctor" : "Patient"} Account`
                                    )}
                                </button>

                                {error && <div className="auth-message error">{error}</div>}
                                {success && <div className="auth-message success">{success}</div>}
                            </form>

                            <p className="auth-switch">
                                Already registered?{" "}
                                <Link href="/login">Sign in to your account</Link>
                            </p>
                        </>
                    )}
                </div>
            </main>
        </div>
    );
}
