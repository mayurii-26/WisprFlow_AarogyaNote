"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";

interface PatientPrefs {
    consultationAlerts: boolean;
    reportAlerts: boolean;
    preferredLanguage: string;
}

const DEFAULT_PREFS: PatientPrefs = {
    consultationAlerts: true,
    reportAlerts: true,
    preferredLanguage: "en-IN",
};

export default function PatientSettingsPage() {
    const { user, signOut } = useAuth();
    const [prefs, setPrefs] = useState<PatientPrefs>(DEFAULT_PREFS);
    const [savedBanner, setSavedBanner] = useState(false);

    useEffect(() => {
        if (!user?.id || typeof window === "undefined") return;
        try {
            const raw = window.localStorage.getItem(`aarogyanote_patient_prefs:${user.id}`);
            if (raw) {
                const parsed = JSON.parse(raw) as Partial<PatientPrefs>;
                queueMicrotask(() => {
                    setPrefs({ ...DEFAULT_PREFS, ...parsed });
                });
            }
        } catch {
            // Ignore malformed local storage
        }
    }, [user?.id]);

    function updatePref<K extends keyof PatientPrefs>(key: K, value: PatientPrefs[K]) {
        const next = { ...prefs, [key]: value };
        setPrefs(next);
        setSavedBanner(true);
        if (user?.id && typeof window !== "undefined") {
            try {
                window.localStorage.setItem(`aarogyanote_patient_prefs:${user.id}`, JSON.stringify(next));
            } catch {
                // Ignore storage quota errors
            }
        }
        window.setTimeout(() => setSavedBanner(false), 2000);
    }

    return (
        <div style={{ paddingBottom: "40px", maxWidth: "920px" }}>
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Portal Preferences</div>
                    <h1>Settings</h1>
                    <p>Manage patient account preferences, portal shortcuts, and session security</p>
                </div>
            </div>

            <div className="card" style={{ marginBottom: 20 }}>
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon forest">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="3" />
                                <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1.08-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1.08 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001.08 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1.08z" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">Quick Account Sections</div>
                            <div className="card-subtitle">Manage your patient profile and clinical records</div>
                        </div>
                    </div>
                </div>
                <div className="card-body">
                    {[
                        {
                            href: "/patient/profile",
                            label: "Personal Information",
                            desc: "Update your name, contact phone, allergies, and medical history",
                        },
                        {
                            href: "/patient/records",
                            label: "Medical Records",
                            desc: "View clinician-approved EMR reports and ICD-10 summaries",
                        },
                        {
                            href: "/patient/history",
                            label: "My Consultations",
                            desc: "Review past consultations and multilingual transcripts",
                        },
                        {
                            href: "/auth/forgot-password",
                            label: "Password Recovery",
                            desc: "Request a password reset email for your account",
                        },
                    ].map((item) => (
                        <Link
                            key={item.href}
                            href={item.href}
                            style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "14px 16px",
                                borderRadius: "var(--an-radius-sm)",
                                background: "var(--an-ivory-soft)",
                                border: "1px solid var(--an-border)",
                                textDecoration: "none",
                                marginBottom: 10,
                            }}
                        >
                            <div>
                                <div style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--an-forest)" }}>{item.label}</div>
                                <div style={{ fontSize: "0.78rem", color: "var(--an-muted)", marginTop: 2 }}>{item.desc}</div>
                            </div>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: "var(--an-muted)" }}>
                                <polyline points="9 18 15 12 9 6" />
                            </svg>
                        </Link>
                    ))}
                </div>
            </div>

            <div className="card">
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon info">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">Browser Preferences &amp; Session</div>
                            <div className="card-subtitle">Saved locally in this browser</div>
                        </div>
                    </div>
                    {savedBanner && <span className="an-pill green">Saved</span>}
                </div>
                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.88rem" }}>
                        <span>Consultation status notifications</span>
                        <input
                            type="checkbox"
                            checked={prefs.consultationAlerts}
                            onChange={(e) => updatePref("consultationAlerts", e.target.checked)}
                            style={{ accentColor: "var(--an-forest)" }}
                        />
                    </label>
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.88rem" }}>
                        <span>Approved report readiness indicators</span>
                        <input
                            type="checkbox"
                            checked={prefs.reportAlerts}
                            onChange={(e) => updatePref("reportAlerts", e.target.checked)}
                            style={{ accentColor: "var(--an-forest)" }}
                        />
                    </label>
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.88rem", gap: 12 }}>
                        <span>Default speech / intake language</span>
                        <select
                            className="an-select"
                            value={prefs.preferredLanguage}
                            onChange={(e) => updatePref("preferredLanguage", e.target.value)}
                            style={{ width: "auto", minWidth: 160 }}
                        >
                            <option value="en-IN">English (IN)</option>
                            <option value="hi-IN">Hindi (IN)</option>
                            <option value="mr-IN">Marathi (IN)</option>
                        </select>
                    </label>
                    <div style={{ paddingTop: 12, borderTop: "1px solid var(--an-border)", display: "flex", justifyContent: "flex-end" }}>
                        <button type="button" onClick={signOut} className="an-btn-secondary">
                            Sign Out
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
