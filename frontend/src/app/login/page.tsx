"use client";

import { useState, useEffect, Suspense, FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { useAuth } from "@/components/AuthProvider";
import AuthBrandPanel from "@/components/AuthBrandPanel";
import Link from "next/link";
import {
    DEFAULT_EMAIL_COOLDOWN_SECONDS,
    getAuthCallbackUrl,
    getRemainingCooldownSeconds,
    mapCallbackQueryError,
    mapSupabaseAuthError,
    setCooldownSeconds,
} from "@/lib/authErrors";

type Role = "doctor" | "patient";

function LoginFormContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { refreshSession } = useAuth();
    const [role, setRole] = useState<Role>("doctor");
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
            const storedRole = freshUser?.user_metadata?.role as Role | undefined;

            if (!storedRole) {
                await supabase.auth.updateUser({ data: { role } });
            } else if (storedRole !== role) {
                await supabase.auth.signOut();
                const expected = storedRole === "doctor" ? "Doctor" : "Patient";
                setError(
                    `This email is registered as a ${expected} account. ` +
                    `Please select "${expected}" above to sign in.`
                );
                return;
            }

            if (freshUser) {
                const displayName =
                    freshUser.user_metadata?.full_name ||
                    freshUser.user_metadata?.name ||
                    freshUser.email?.split("@")[0] ||
                    "User";
                const resolvedRole = storedRole || role;
                await supabase
                    .from("user_profiles")
                    .upsert(
                        { id: freshUser.id, name: displayName, role: resolvedRole },
                        { onConflict: "id", ignoreDuplicates: true }
                    );
            }

            await refreshSession();
            setSuccess("Login successful! Redirecting…");
            const destination = role === "doctor" ? "/doctor/dashboard" : "/patient/dashboard";
            router.replace(destination);
            router.refresh();
        } catch {
            setError("Something went wrong. Please try again.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="auth-page">
            <AuthBrandPanel />

            <main className="auth-form-panel">
                <div className="auth-form-card">
                    <div className="auth-form-header">
                        <span className="auth-form-kicker">Account Access</span>
                        <h2>Sign in to AarogyaNote</h2>
                        <p>Select your portal role and enter your registered credentials.</p>
                    </div>

                    {/* Visual Role Selector Cards */}
                    <div className="auth-role-grid" role="group" aria-label="Select portal role">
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
                                <div className="auth-role-sub">PHC physician or clinician</div>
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
                                <div className="auth-role-sub">Visits &amp; health records</div>
                            </div>
                        </button>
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
                                `Sign In to ${role === "doctor" ? "Doctor Workspace" : "Patient Portal"}`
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
