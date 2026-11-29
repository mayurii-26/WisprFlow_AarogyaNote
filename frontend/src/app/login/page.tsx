"use client";

import { useState, useEffect, Suspense, FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import Link from "next/link";
import {
    DEFAULT_EMAIL_COOLDOWN_SECONDS,
    getAuthCallbackUrl,
    getRemainingCooldownSeconds,
    mapCallbackQueryError,
    mapSupabaseAuthError,
    setCooldownSeconds,
} from "@/lib/authErrors";

type Role = "doctor";

function LoginFormContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { refreshSession } = useAuth();
    const role: Role = "doctor";
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [resendLoading, setResendLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [needsVerification, setNeedsVerification] = useState(false);
    const [cooldownSeconds, setCooldownState] = useState(0);

    useEffect(() => {
        const errParam = searchParams.get("error");
        const verifiedParam = searchParams.get("verified");
        const resetParam = searchParams.get("reset");

        queueMicrotask(() => {
            if (errParam) {
                const mapped = mapCallbackQueryError(errParam);
                if (mapped) {
                    setError(mapped.message);
                }
            } else if (verifiedParam === "1") {
                setSuccess("Email verified successfully! Sign in below to continue.");
            } else if (resetParam === "success") {
                setSuccess("Your password has been updated. Sign in with your new password.");
            }
        });
    }, [searchParams]);

    useEffect(() => {
        if (cooldownSeconds <= 0) return;
        const timer = window.setInterval(() => {
            setCooldownState((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [cooldownSeconds]);

    function startCooldown(targetEmail: string, seconds: number) {
        setCooldownSeconds("resend", targetEmail, seconds);
        setCooldownState(seconds);
    }

    async function handleResendVerification() {
        const cleanEmail = email.trim();
        if (!cleanEmail || resendLoading || cooldownSeconds > 0) return;
        const storedCooldown = getRemainingCooldownSeconds("resend", cleanEmail);
        if (storedCooldown > 0) {
            setCooldownState(storedCooldown);
            return;
        }

        setResendLoading(true);
        setError("");
        setSuccess("");
        try {
            const supabase = createClient();
            const { error: resendErr } = await supabase.auth.resend({
                type: "signup",
                email: cleanEmail,
                options: {
                    emailRedirectTo: getAuthCallbackUrl(),
                },
            });
            if (resendErr) {
                const mapped = mapSupabaseAuthError(resendErr, "resend");
                setError(mapped.message);
                startCooldown(cleanEmail, mapped.suggestedCooldownSeconds || DEFAULT_EMAIL_COOLDOWN_SECONDS);
                return;
            }
            startCooldown(cleanEmail, DEFAULT_EMAIL_COOLDOWN_SECONDS);
            setSuccess(`Verification email sent to ${cleanEmail}. Check your inbox and spam folder.`);
        } catch {
            setError("Unable to resend confirmation email right now. Please try again shortly.");
        } finally {
            setResendLoading(false);
        }
    }

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (loading) return;

        const cleanEmail = email.trim();
        if (!cleanEmail || !password) {
            setError("Please fill in all fields.");
            return;
        }
        setLoading(true);
        setError("");
        setSuccess("");
        setNeedsVerification(false);

        try {
            const supabase = createClient();
            const { error: authError } = await supabase.auth.signInWithPassword({
                email: cleanEmail,
                password,
            });
            if (authError) {
                const mapped = mapSupabaseAuthError(authError, "login");
                setError(mapped.message);
                if (mapped.isEmailNotConfirmed) {
                    setNeedsVerification(true);
                    const remaining = getRemainingCooldownSeconds("resend", cleanEmail);
                    if (remaining > 0) setCooldownState(remaining);
                }
                return;
            }

            // Role-exclusivity check (fresh server read, not stale JWT)
            const { data: { user: freshUser } } = await supabase.auth.getUser();
            const storedRole = freshUser?.user_metadata?.role as string | undefined;

            if (!storedRole) {
                await supabase.auth.updateUser({ data: { role: "doctor" } });
            } else if (storedRole === "patient") {
                await supabase.auth.signOut();
                setError("Patient accounts cannot log in here. This portal is for doctors only.");
                return;
            }

            if (freshUser) {
                const displayName =
                    freshUser.user_metadata?.full_name ||
                    freshUser.user_metadata?.name ||
                    freshUser.email?.split("@")[0] ||
                    "User";
                await supabase
                    .from("user_profiles")
                    .upsert(
                        { id: freshUser.id, name: displayName, role: "doctor" },
                        { onConflict: "id", ignoreDuplicates: true }
                    );
            }

            await refreshSession();
            setSuccess("Login successful! Redirecting…");
            router.replace("/doctor/dashboard");
            router.refresh();
        } catch {
            setError("Something went wrong. Please try again.");
        } finally {
            setLoading(false);
        }
    }

    async function handleDemoLogin() {
        if (loading) return;
        setLoading(true);
        setError("");
        setSuccess("");
        const demoUser = {
            id: "64d5d2e6-91ec-48ed-944a-1b61e3e60adc",
            email: "dr.chinmay@aarogyanote.in",
            user_metadata: {
                role: "doctor",
                full_name: "Dr. Chinmay",
                name: "Dr. Chinmay",
            },
            app_metadata: { provider: "email", role: "doctor" },
            aud: "authenticated",
            created_at: new Date().toISOString(),
        };

        try {
            if (typeof window !== "undefined") {
                localStorage.setItem("an_demo_user", JSON.stringify(demoUser));
            }
            await refreshSession();
            setSuccess("Demo access verified! Opening Doctor Workspace…");
            router.replace("/doctor/dashboard");
            router.refresh();
        } catch (err: any) {
            setError(err?.message || "Failed to launch demo mode.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="auth-page" style={{ gridTemplateColumns: "1fr" }}>
            <main className="auth-form-panel" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                <div className="auth-form-card">
                    <div className="auth-form-header">
                        <span className="auth-form-kicker">Doctor Portal</span>
                        <h2>Sign in to AarogyaNote</h2>
                        <p>Enter your registered credentials to access your clinical workspace.</p>
                    </div>

                    <form onSubmit={handleSubmit} noValidate>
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
                                    placeholder="Enter your password"
                                    autoComplete="current-password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                />
                                <button
                                    type="button"
                                    className="auth-toggle-pw"
                                    onClick={() => setShowPassword(!showPassword)}
                                    aria-label="Toggle password visibility"
                                >
                                    {showPassword ? (
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" />
                                            <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
                                            <line x1="1" y1="1" x2="23" y2="23" />
                                        </svg>
                                    ) : (
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                            <circle cx="12" cy="12" r="3" />
                                        </svg>
                                    )}
                                </button>
                            </div>
                        </div>

                        <div className="auth-options">
                            <label className="auth-checkbox">
                                <input type="checkbox" />
                                <span>Remember this device</span>
                            </label>
                            <Link href="/auth/forgot-password" className="auth-forgot">
                                Forgot password?
                            </Link>
                        </div>

                        <button type="submit" className="auth-submit-btn" disabled={loading}>
                            {loading ? (
                                <span className="auth-spinner" />
                            ) : (
                                "Sign In to Doctor Workspace"
                            )}
                        </button>

                        {error && <div className="auth-message error">{error}</div>}
                        {needsVerification && email.trim() && (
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
                        )}
                        {success && <div className="auth-message success">{success}</div>}
                    </form>

                    <div style={{ margin: "20px 0 16px", textAlign: "center", position: "relative" }}>
                        <div style={{ borderBottom: "1px solid var(--an-border)", position: "absolute", top: "50%", left: 0, right: 0 }} />
                        <span style={{ position: "relative", background: "#fff", padding: "0 12px", fontSize: "0.74rem", color: "var(--an-muted)", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 700 }}>
                            Evaluator Quick Access
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={handleDemoLogin}
                        disabled={loading}
                        style={{
                            width: "100%",
                            padding: "11px 16px",
                            background: "var(--an-sage-pale)",
                            color: "var(--an-forest)",
                            border: "1.5px solid var(--an-forest)",
                            borderRadius: "8px",
                            fontWeight: 700,
                            fontSize: "0.88rem",
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "8px",
                            transition: "all 0.15s ease",
                            marginBottom: "16px",
                        }}
                    >
                        ⚡ 1-Click Demo Login (Dr. Chinmay)
                    </button>

                    <p className="auth-switch">
                        New to AarogyaNote?{" "}
                        <Link href="/signup">Create an account</Link>
                    </p>
                </div>
            </main>
        </div>
    );
}

export default function LoginPage() {
    return (
        <Suspense fallback={<div className="auth-page" />}>
            <LoginFormContent />
        </Suspense>
    );
}
