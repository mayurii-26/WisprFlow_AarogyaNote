"use client";

import { useEffect, useState } from "react";
import {
    loadClinicianPreferences,
    saveClinicianPreferences,
    type ClinicianPreferences,
} from "@/lib/demoClinicalData";

export default function DoctorSettingsPage() {
    const [prefs, setPrefs] = useState<ClinicianPreferences | null>(null);
    const [savedNotice, setSavedNotice] = useState(false);

    useEffect(() => {
        setPrefs(loadClinicianPreferences());
    }, []);

    if (!prefs) {
        return (
            <div
                style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}
            >
                Loading settings…
            </div>
        );
    }

    const handleSave = () => {
        saveClinicianPreferences(prefs);
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 2500);
    };

    return (
        <div style={{ paddingBottom: "40px", maxWidth: "920px" }}>
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Workspace Configuration</div>
                    <h1>Settings</h1>
                    <p>Configure voice documentation defaults and clinical preferences</p>
                </div>
                <button
                    type="button"
                    className="an-btn-primary"
                    onClick={handleSave}
                >
                    Save Preferences
                </button>
            </div>

            {savedNotice && (
                <div className="an-alert success">✓ Preferences saved.</div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon forest">
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                >
                                    <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                                    <path d="M19 10v2a7 7 0 01-14 0v-2" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">
                                    Voice &amp; Documentation Defaults
                                </div>
                                <div className="card-subtitle">
                                    Applied when opening a new consultation
                                </div>
                            </div>
                        </div>
                    </div>
                    <div
                        className="card-body"
                        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
                    >
                        <div className="an-two-col">
                            <div>
                                <label
                                    style={{
                                        display: "block",
                                        fontSize: "0.8rem",
                                        fontWeight: 600,
                                        marginBottom: "5px",
                                    }}
                                >
                                    Default Consultation Language
                                </label>
                                <select
                                    className="an-select"
                                    value={prefs.defaultLanguage}
                                    onChange={(e) =>
                                        setPrefs({
                                            ...prefs,
                                            defaultLanguage: e.target
                                                .value as ClinicianPreferences["defaultLanguage"],
                                        })
                                    }
                                >
                                    <option value="en-IN">English (India)</option>
                                    <option value="hi-IN">Hindi (हिन्दी)</option>
                                    <option value="mr-IN">Marathi (मराठी)</option>
                                </select>
                            </div>

                            <div>
                                <label
                                    style={{
                                        display: "block",
                                        fontSize: "0.8rem",
                                        fontWeight: 600,
                                        marginBottom: "5px",
                                    }}
                                >
                                    Clinical Note Structure
                                </label>
                                <select
                                    className="an-select"
                                    value={prefs.noteTemplate}
                                    onChange={(e) =>
                                        setPrefs({
                                            ...prefs,
                                            noteTemplate: e.target
                                                .value as ClinicianPreferences["noteTemplate"],
                                        })
                                    }
                                >
                                    <option value="soap_standard">
                                        Standard Outpatient SOAP + Structured EMR
                                    </option>
                                    <option value="opd_concise">Concise OPD Summary</option>
                                    <option value="detailed_emr">
                                        Comprehensive 16-Section EMR
                                    </option>
                                </select>
                            </div>
                        </div>

                        <label
                            style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "10px",
                                fontSize: "0.86rem",
                                cursor: "pointer",
                            }}
                        >
                            <input
                                type="checkbox"
                                checked={prefs.voiceReadbackEnabled}
                                onChange={(e) =>
                                    setPrefs({ ...prefs, voiceReadbackEnabled: e.target.checked })
                                }
                                style={{ accentColor: "var(--an-forest)" }}
                            />
                            <span>Enable browser Speech Synthesis read-back in Clinical Review</span>
                        </label>
                    </div>
                </div>

                <div className="card">
                    <div className="card-header">
                        <div>
                            <div className="card-title">
                                Speech Recognition &amp; Backend Integrations
                            </div>
                            <div className="card-subtitle">
                                Active transport and storage configuration
                            </div>
                        </div>
                    </div>
                    <div
                        className="card-body"
                        style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "10px",
                            fontSize: "0.85rem",
                        }}
                    >
                        <div
                            style={{
                                padding: "12px 14px",
                                borderRadius: "var(--an-radius-sm)",
                                background: "var(--an-ivory-soft)",
                                border: "1px solid var(--an-border)",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: "8px",
                            }}
                        >
                            <div>
                                <strong style={{ color: "var(--an-text-strong)" }}>
                                    Speech-to-Text Engine:
                                </strong>{" "}
                                Gnani AI Prisma STT v3
                                <div
                                    style={{
                                        fontSize: "0.78rem",
                                        color: "var(--an-muted)",
                                    }}
                                >
                                    Streams 16kHz PCM via FastAPI WebSocket proxy.
                                </div>
                            </div>
                            <span className="an-pill sage">Active</span>
                        </div>

                        <div
                            style={{
                                padding: "12px 14px",
                                borderRadius: "var(--an-radius-sm)",
                                background: "var(--an-ivory-soft)",
                                border: "1px solid var(--an-border)",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: "8px",
                            }}
                        >
                            <div>
                                <strong style={{ color: "var(--an-text-strong)" }}>
                                    Database &amp; Auth:
                                </strong>{" "}
                                Supabase (PostgreSQL + RLS)
                                <div
                                    style={{
                                        fontSize: "0.78rem",
                                        color: "var(--an-muted)",
                                    }}
                                >
                                    Authentication is live. All clinical records are stored in the cloud database.
                                </div>
                            </div>
                            <span className="an-pill green">Connected</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
