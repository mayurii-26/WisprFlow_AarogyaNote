"use client";

import { useEffect, useState, FormEvent } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
    loadClinicianPreferences,
    saveClinicianPreferences,
    type ClinicianPreferences,
} from "@/lib/demoClinicalData";

export default function DoctorProfilePage() {
    const { user, signOut } = useAuth();
    const [prefs, setPrefs] = useState<ClinicianPreferences | null>(null);
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        setPrefs(loadClinicianPreferences());
    }, []);

    const fullName =
        (user?.user_metadata?.full_name as string | undefined) ||
        user?.email?.split("@")[0] ||
        "Doctor";
    const email = user?.email || "";
    const role = (user?.user_metadata?.role as string | undefined) || "doctor";
    const initials = fullName
        .replace(/^Dr\.?\s*/i, "")
        .substring(0, 2)
        .toUpperCase() || "DR";

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (!prefs) return;
        saveClinicianPreferences(prefs);
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
    };

    return (
        <div style={{ paddingBottom: "40px", maxWidth: "920px" }}>
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Clinician Dossier</div>
                    <h1>User Profile</h1>
                    <p>Your account identity and practice details</p>
                </div>
                <button
                    type="button"
                    className="an-btn-secondary"
                    onClick={signOut}
                >
                    Sign Out
                </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                {/* Auth identity */}
                <div className="an-hero-banner" style={{ marginBottom: 0 }}>
                    <div
                        style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "18px",
                            flexWrap: "wrap",
                        }}
                    >
                        <div
                            style={{
                                width: "68px",
                                height: "68px",
                                borderRadius: "16px",
                                background: "var(--an-forest)",
                                color: "var(--an-ivory)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: 700,
                                fontSize: "1.4rem",
                                flexShrink: 0,
                            }}
                        >
                            {initials}
                        </div>
                        <div>
                            <div
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "8px",
                                    flexWrap: "wrap",
                                }}
                            >
                                <h2
                                    style={{
                                        margin: 0,
                                        fontSize: "1.28rem",
                                        fontWeight: 700,
                                        color: "var(--an-forest)",
                                    }}
                                >
                                    {fullName}
                                </h2>
                                <span
                                    className="an-pill sage"
                                    style={{ textTransform: "capitalize" }}
                                >
                                    {role}
                                </span>
                            </div>
                            {email && (
                                <div
                                    style={{
                                        fontSize: "0.86rem",
                                        color: "var(--an-text)",
                                        marginTop: "4px",
                                    }}
                                >
                                    {email}
                                </div>
                            )}
                            {user?.id && (
                                <div
                                    style={{
                                        fontSize: "0.75rem",
                                        color: "var(--an-muted)",
                                        marginTop: "3px",
                                    }}
                                >
                                    Auth ID: <code>{user.id}</code>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Practice details form */}
                {prefs && (
                    <form onSubmit={handleSubmit} className="card">
                        <div className="card-header">
                            <div>
                                <div className="card-title">Clinical Practice Details</div>
                                <div className="card-subtitle">
                                    Displayed on the dashboard header and printable EMR headers
                                </div>
                            </div>
                        </div>
                        <div
                            className="card-body"
                            style={{ display: "flex", flexDirection: "column", gap: "14px" }}
                        >
                            {saved && (
                                <div className="an-alert success" style={{ marginBottom: 0 }}>
                                    ✓ Practice profile saved.
                                </div>
                            )}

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
                                        Clinic / Health Center Name
                                    </label>
                                    <input
                                        type="text"
                                        className="an-input"
                                        value={prefs.clinicName}
                                        onChange={(e) =>
                                            setPrefs({ ...prefs, clinicName: e.target.value })
                                        }
                                        placeholder="e.g. City Health Clinic"
                                    />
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
                                        Specialty / Role
                                    </label>
                                    <input
                                        type="text"
                                        className="an-input"
                                        value={prefs.specialty}
                                        onChange={(e) =>
                                            setPrefs({ ...prefs, specialty: e.target.value })
                                        }
                                        placeholder="e.g. General Medicine"
                                    />
                                </div>
                            </div>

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
                                        Medical Registration / License No.
                                    </label>
                                    <input
                                        type="text"
                                        className="an-input"
                                        value={prefs.regNumber}
                                        onChange={(e) =>
                                            setPrefs({ ...prefs, regNumber: e.target.value })
                                        }
                                        placeholder="e.g. MCI-MH-XXXX"
                                    />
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
                                        Contact Phone
                                    </label>
                                    <input
                                        type="text"
                                        className="an-input"
                                        value={prefs.phone}
                                        onChange={(e) =>
                                            setPrefs({ ...prefs, phone: e.target.value })
                                        }
                                        placeholder="+91 XXXXX XXXXX"
                                    />
                                </div>
                            </div>

                            <div style={{ display: "flex", justifyContent: "flex-end" }}>
                                <button type="submit" className="an-btn-primary">
                                    Save Practice Details
                                </button>
                            </div>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}
