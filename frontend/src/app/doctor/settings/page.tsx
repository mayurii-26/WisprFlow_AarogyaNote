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
        queueMicrotask(() => {
            setPrefs(loadClinicianPreferences());
        });
    }, []);

    if (!prefs) {
        return <div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>Loading settings...</div>;
    }

    const handleSave = () => {
        saveClinicianPreferences(prefs);
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 2500);
    };

    return (
        <div style={{ paddingBottom: "40px", maxWidth: "920px" }}>
            <div className="an-demo-banner">
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className="an-pill sage">Local Preferences</span>
                    <span>Settings are stored locally in your browser during this phase.</span>
                </div>
            </div>

            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Workspace Configuration</div>
                    <h1>Settings</h1>
                    <p>Configure voice-first documentation defaults and clinical preferences</p>
                </div>
                <button type="button" className="an-btn-primary" onClick={handleSave}>
                    Save Preferences
                </button>
            </div>

            {savedNotice && (
                <div className="an-alert success">
                    ✓ Preferences saved locally in this browser.
                </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon forest">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                                    <path d="M19 10v2a7 7 0 01-14 0v-2" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Voice &amp; Documentation Defaults</div>
                                <div className="card-subtitle">Applied automatically when opening New Consultation</div>
                            </div>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                        <div className="an-two-col">
                            <div>
                                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "5px" }}>
                                    Default Consultation Language
                                </label>
                                <select
                                    className="an-select"
                                    value={prefs.defaultLanguage}
                                    onChange={(e) =>
                                        setPrefs({ ...prefs, defaultLanguage: e.target.value as ClinicianPreferences["defaultLanguage"] })
                                    }
                                >
                                    <option value="en-IN">English (India)</option>
                                    <option value="hi-IN">Hindi (हिन्दी)</option>
                                    <option value="mr-IN">Marathi (मराठी)</option>
                                </select>
                            </div>

                            <div>
                                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "5px" }}>
                                    Clinical Note Structure
                                </label>
                                <select
                                    className="an-select"
                                    value={prefs.noteTemplate}
                                    onChange={(e) =>
                                        setPrefs({ ...prefs, noteTemplate: e.target.value as ClinicianPreferences["noteTemplate"] })
                                    }
                                >
                                    <option value="soap_standard">Standard Outpatient SOAP + Structured EMR</option>
                                    <option value="opd_concise">Concise OPD Summary</option>
                                    <option value="detailed_emr">Comprehensive 16-Section EMR</option>
                                </select>
                            </div>
                        </div>

                        <label style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "0.86rem", cursor: "pointer" }}>
                            <input
                                type="checkbox"
                                checked={prefs.voiceReadbackEnabled}
                                onChange={(e) => setPrefs({ ...prefs, voiceReadbackEnabled: e.target.checked })}
                                style={{ accentColor: "var(--an-forest)" }}
                            />
                            <span>Enable browser Speech Synthesis read-back in Clinical Review</span>
                        </label>
                    </div>
                </div>

                <div className="card">
                    <div className="card-header">
                        <div>
                            <div className="card-title">Speech Recognition &amp; Backend Integrations</div>
                            <div className="card-subtitle">Current transport and storage configuration</div>
                        </div>
                        <span className="an-pill terracotta">Client Session Active</span>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.85rem" }}>
                        <div style={{ padding: "12px 14px", borderRadius: "var(--an-radius-sm)", background: "var(--an-warning-light)", border: "1px solid var(--an-warning-border)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                            <div>
                                <strong style={{ color: "var(--an-text-strong)" }}>Speech-to-Text Engine:</strong> Gnani AI Prisma (Temporary Legacy Provider)
                                <div style={{ fontSize: "0.78rem", color: "var(--an-warning)" }}>Scheduled for replacement with Whisper STT in the backend migration phase.</div>
                            </div>
                            <span className="an-pill amber">Legacy Active</span>
                        </div>

                        <div style={{ padding: "12px 14px", borderRadius: "var(--an-radius-sm)", background: "var(--an-ivory-soft)", border: "1px solid var(--an-border)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                            <div>
                                <strong style={{ color: "var(--an-text-strong)" }}>Demo Local Storage &amp; Auth:</strong> Supabase Authentication Active
                                <div style={{ fontSize: "0.78rem", color: "var(--an-muted)" }}>Authentication remains live; synthetic consultation drafts stay in local demo storage.</div>
                            </div>
                            <span className="an-pill slate">Demo Mode</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
