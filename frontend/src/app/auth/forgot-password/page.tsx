"use client";

import { useState, useEffect, FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase";
import AuthBrandPanel from "@/components/AuthBrandPanel";
import {
    DEFAULT_EMAIL_COOLDOWN_SECONDS,
    getAuthCallbackUrl,
    getRemainingCooldownSeconds,
    mapSupabaseAuthError,
    setCooldownSeconds,
} from "@/lib/authErrors";

export default function ForgotPasswordPage() {
    const [email, setEmail] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [cooldownSeconds, setCooldownState] = useState(0);

    useEffect(() => {
        if (cooldownSeconds <= 0) return;
        const timer = window.setInterval(() => {
            setCooldownState((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [cooldownSeconds]);

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (loading) return;

        const cleanEmail = email.trim();
        if (!cleanEmail) {
            setError("Please enter your email address.");
            return;
        }

        const existingCooldown = getRemainingCooldownSeconds("reset", cleanEmail);
        if (existingCooldown > 0) {
            setCooldownState(existingCooldown);
            setError(`Please wait ${existingCooldown} seconds before requesting another reset email.`);
            return;
        }

        setLoading(true);
        setError("");
        setSuccess("");

        try {
            const supabase = createClient();
            const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
                redirectTo: getAuthCallbackUrl("/auth/reset-password"),
            });

            if (resetError) {
                const mapped = mapSupabaseAuthError(resetError, "reset");
                setError(mapped.message);
                const cd = mapped.suggestedCooldownSeconds || DEFAULT_EMAIL_COOLDOWN_SECONDS;
                setCooldownSeconds("reset", cleanEmail, cd);
                setCooldownState(cd);
                return;
            }

            setCooldownSeconds("reset", cleanEmail, DEFAULT_EMAIL_COOLDOWN_SECONDS);
            setCooldownState(DEFAULT_EMAIL_COOLDOWN_SECONDS);
            setSuccess(
                "If an account exists for that email address, we sent a password reset link. Check your inbox and spam folder."
            );
        } catch {
            setError("Unable to send password reset email right now. Please try again shortly.");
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
                        <span className="auth-form-kicker">Account Recovery</span>
                        <h2>Reset your password</h2>
                        <p>Enter your account email to receive a secure password recovery link.</p>
                    </div>

                    <form onSubmit={handleSubmit} noValidate>
                        <div className="auth-field">
                            <label htmlFor="reset-email">Email Address</label>
                            <div className="auth-input-wrap">
                                <svg className="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="2" y="4" width="20" height="16" rx="2" />
                                    <path d="M22 4l-10 8L2 4" />
                                </svg>
                                <input
                                    type="email"
                                    id="reset-email"
                                    placeholder="clinician@phc-health.in"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                />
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
                                `Resend available in ${cooldownSeconds}s`
                            ) : (
                                "Send Password Reset Link"
                            )}
                        </button>

                        {error && <div className="auth-message error">{error}</div>}
                        {success && <div className="auth-message success">{success}</div>}
                    </form>

                    <p className="auth-switch">
                        Remembered your password?{" "}
                        <Link href="/login">Back to Sign in</Link>
                    </p>
                </div>
            </main>
        </div>
    );
}
