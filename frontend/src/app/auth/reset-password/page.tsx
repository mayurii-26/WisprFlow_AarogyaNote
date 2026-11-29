"use client";

import { useState, useEffect, FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { mapSupabaseAuthError } from "@/lib/authErrors";
import AuthBrandPanel from "@/components/AuthBrandPanel";

export default function ResetPasswordPage() {
    const router = useRouter();
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [checkingSession, setCheckingSession] = useState(true);
    const [hasRecoverySession, setHasRecoverySession] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    useEffect(() => {
        const supabase = createClient();
        supabase.auth.getUser().then(({ data: { user } }) => {
            setHasRecoverySession(Boolean(user));
            setCheckingSession(false);
        });

        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
            if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session?.user) {
                setHasRecoverySession(true);
                setCheckingSession(false);
            }
        });

        return () => subscription.unsubscribe();
    }, []);

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (loading) return;

        if (!password || !confirmPassword) {
            setError("Please enter and confirm your new password.");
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

        setLoading(true);
        setError("");
        setSuccess("");

        try {
            const supabase = createClient();
            const { error: updateError } = await supabase.auth.updateUser({ password });
            if (updateError) {
                setError(mapSupabaseAuthError(updateError, "update_password").message);
                return;
            }

            await supabase.auth.signOut();
            setSuccess("Password updated successfully! Redirecting to Sign in…");
            setTimeout(() => {
                router.replace("/login?reset=success");
                router.refresh();
            }, 800);
        } catch {
            setError("Could not update your password. Please request a new reset link.");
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
                        <span className="auth-form-kicker">Security Update</span>
                        <h2>Set a new password</h2>
                        <p>Choose a strong password for your AarogyaNote account.</p>
                    </div>

                    {checkingSession ? (
                        <div className="auth-message info">Verifying recovery session…</div>
                    ) : !hasRecoverySession ? (
                        <div>
                            <div className="auth-message error">
                                This password reset session has expired or is invalid. Please request a new recovery link.
                            </div>
                            <p className="auth-switch">
                                <Link href="/auth/forgot-password">Request a new reset link</Link>
                            </p>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} noValidate>
                            <div className="auth-field">
                                <label htmlFor="new-password">New Password</label>
                                <div className="auth-input-wrap">
                                    <svg className="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                        <path d="M7 11V7a5 5 0 0110 0v4" />
                                    </svg>
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        id="new-password"
                                        placeholder="Min. 6 characters"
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
                                        {showPassword ? "Hide" : "Show"}
                                    </button>
                                </div>
                            </div>

                            <div className="auth-field">
                                <label htmlFor="confirm-new-password">Confirm New Password</label>
                                <div className="auth-input-wrap">
                                    <svg className="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        id="confirm-new-password"
                                        placeholder="Repeat new password"
                                        autoComplete="new-password"
                                        value={confirmPassword}
                                        onChange={(e) => setConfirmPassword(e.target.value)}
                                    />
                                </div>
                            </div>

                            <button type="submit" className="auth-submit-btn" disabled={loading}>
                                {loading ? <span className="auth-spinner" /> : "Update Password"}
                            </button>

                            {error && <div className="auth-message error">{error}</div>}
                            {success && <div className="auth-message success">{success}</div>}
                        </form>
                    )}

                    <p className="auth-switch">
                        <Link href="/login">Back to Sign in</Link>
                    </p>
                </div>
            </main>
        </div>
    );
}
