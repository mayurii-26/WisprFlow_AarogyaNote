"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { mapSupabaseAuthError } from "@/lib/authErrors";
import AuthBrandPanel from "@/components/AuthBrandPanel";

type Role = "doctor" | "patient";

export default function RoleSelectPage() {
    const router = useRouter();
    const [role, setRole] = useState<Role>("doctor");
    const [loading, setLoading] = useState(false);
    const [checkingUser, setCheckingUser] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const supabase = createClient();
        supabase.auth.getUser().then(({ data: { user } }) => {
            if (!user) {
                router.replace("/login");
                return;
            }
            const existingRole = user.user_metadata?.role as Role | undefined;
            if (existingRole === "doctor" || existingRole === "patient") {
                router.replace(existingRole === "doctor" ? "/doctor/dashboard" : "/patient/dashboard");
                return;
            }
            setCheckingUser(false);
        });
    }, [router]);

    async function handleConfirm() {
        if (loading || checkingUser) return;
        setLoading(true);
        setError("");
        try {
            const supabase = createClient();
            const { data: updateData, error: updateError } = await supabase.auth.updateUser({
                data: { role },
            });
            if (updateError) {
                setError(mapSupabaseAuthError(updateError, "login").message);
                return;
            }

            const activeUser = updateData?.user || (await supabase.auth.getUser()).data.user;
            if (activeUser) {
                const displayName =
                    activeUser.user_metadata?.full_name ||
                    activeUser.user_metadata?.name ||
                    activeUser.email?.split("@")[0] ||
                    "User";
                await supabase
                    .from("user_profiles")
                    .upsert(
                        { id: activeUser.id, name: displayName, role },
                        { onConflict: "id" }
                    );
                if (role === "patient") {
                    await supabase
                        .from("patients")
                        .upsert(
                            {
                                id: activeUser.id,
                                user_profile_id: activeUser.id,
                                full_name: displayName,
                                email: activeUser.email ?? null,
                                is_walkin: false,
                            },
                            { onConflict: "id", ignoreDuplicates: true }
                        );
                }
            }

            const destination = role === "doctor" ? "/doctor/dashboard" : "/patient/dashboard";
            router.push(destination);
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
                        <span className="auth-form-kicker">Workspace Setup</span>
                        <h2>Choose your role</h2>
                        <p>Select how you will use AarogyaNote. This determines your dashboard experience.</p>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "24px" }}>
                        {(["doctor", "patient"] as Role[]).map((r) => (
                            <button
                                key={r}
                                type="button"
                                onClick={() => setRole(r)}
                                className={`auth-role-card${role === r ? " active" : ""}`}
                                style={{ padding: "16px 18px", gap: "14px" }}
                            >
                                <div className="auth-role-icon" style={{ width: "42px", height: "42px" }} aria-hidden="true">
                                    {r === "doctor" ? (
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                                            <polyline points="14 2 14 8 20 8" />
                                            <line x1="12" y1="18" x2="12" y2="12" />
                                            <line x1="9" y1="15" x2="15" y2="15" />
                                        </svg>
                                    ) : (
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                                            <circle cx="12" cy="7" r="4" />
                                        </svg>
                                    )}
                                </div>
                                <div style={{ flex: 1 }}>
                                    <div className="auth-role-title" style={{ fontSize: "0.95rem", textTransform: "capitalize" }}>{r}</div>
                                    <div className="auth-role-sub" style={{ fontSize: "0.8rem" }}>
                                        {r === "doctor"
                                            ? "Physician, specialist, or primary health officer"
                                            : "Patient requesting consultations or viewing records"}
                                    </div>
                                </div>
                                {role === r && (
                                    <span style={{ color: "var(--an-forest)", fontWeight: 700, fontSize: "0.9rem" }} aria-hidden="true">
                                        ✓
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        className="auth-submit-btn"
                        onClick={handleConfirm}
                        disabled={loading || checkingUser}
                    >
                        {checkingUser || loading ? (
                            <span className="auth-spinner" />
                        ) : (
                            `Continue as ${role === "doctor" ? "Doctor" : "Patient"}`
                        )}
                    </button>

                    {error && <div className="auth-message error">{error}</div>}
                </div>
            </main>
        </div>
    );
}
