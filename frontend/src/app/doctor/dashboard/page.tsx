"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import {
    getConsultationHistory,
    getRegisteredPatients,
    loadLocalSessions,
    type CompletedConsultation,
    type RegisteredPatient,
    type SessionRecord,
} from "@/lib/consultationService";
import { loadClinicianPreferences } from "@/lib/demoClinicalData";

function formatDisplayDate(iso?: string) {
    if (!iso) return "";
    try {
        return new Date(iso).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
    } catch {
        return iso;
    }
}

export default function DoctorDashboardPage() {
    const { user } = useAuth();

    const [recentConsultations, setRecentConsultations] = useState<CompletedConsultation[]>([]);
    const [localSessions, setLocalSessions] = useState<SessionRecord[]>([]);
    const [patients, setPatients] = useState<RegisteredPatient[]>([]);
    const [patientSearch, setPatientSearch] = useState("");
    const [clinicName, setClinicName] = useState("");
    const [specialty, setSpecialty] = useState("");
    const [loading, setLoading] = useState(true);

    const loadData = useCallback(async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            // Strictly load local sessions belonging to this doctor
            const local = loadLocalSessions(user.id);
            setLocalSessions(local);

            const [consultations, dbPatients] = await Promise.all([
                getConsultationHistory(user.id, "doctor"),
                getRegisteredPatients(user.id),
            ]);

            // Merge DB patients + doctor-scoped local patients
            let localPatients: RegisteredPatient[] = [];
            if (typeof window !== "undefined") {
                try {
                    const docKey = `an_local_patients_v2_${user.id}`;
                    localPatients = JSON.parse(localStorage.getItem(docKey) || "[]");
                } catch {}
            }

            const uniquePatientsMap = new Map<string, RegisteredPatient>();
            [...dbPatients, ...localPatients].forEach((p) => {
                if (p && p.id && p.name) uniquePatientsMap.set(p.id, p);
            });
            const myPatients = Array.from(uniquePatientsMap.values());

            // Merge DB + local, dedupe by roomId, ensure strict doctor isolation
            const dbIds = new Set(consultations.map(c => c.roomId || c.id));
            const localOnly = local.filter(s => s.doctorId === user.id && !dbIds.has(s.roomId));
            const allRecent = [
                ...consultations.filter(c => !c.doctorId || c.doctorId === user.id),
                ...localOnly.map(s => ({
                    id: s.roomId,
                    roomId: s.roomId,
                    doctorId: s.doctorId,
                    patientId: s.patientId,
                    doctorName: s.doctorName,
                    patientName: s.patientName,
                    reason: s.report?.chief_complaint || "Voice consultation",
                    duration: s.durationSecs,
                    transcript: s.transcript,
                    createdAt: s.createdAt,
                    status: "ended",
                } as CompletedConsultation)),
            ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

            setRecentConsultations(allRecent.slice(0, 5));
            setPatients(myPatients);

            const prefs = loadClinicianPreferences();
            setClinicName(prefs.clinicName);
            setSpecialty(prefs.specialty);
        } catch (err) {
            console.error("Failed to load dashboard data:", err);
        } finally {
            setLoading(false);
        }
    }, [user?.id]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const clinicianName =
        user?.user_metadata?.full_name ||
        user?.email?.split("@")[0] ||
        "Doctor";
    const initials = clinicianName
        .replace(/^Dr\.?\s*/i, "")
        .substring(0, 2)
        .toUpperCase() || "DR";

    const filteredPatients = patients.filter((p) => {
        const q = patientSearch.trim().toLowerCase();
        if (!q) return true;
        return (
            p.name.toLowerCase().includes(q) ||
            p.id.toLowerCase().includes(q) ||
            (p.phone || "").toLowerCase().includes(q)
        );
    });

    return (
        <div style={{ paddingBottom: "36px" }}>
            {/* Hero */}
            <section className="an-hero-banner" aria-label="Clinician command summary">
                <div style={{ display: "flex", alignItems: "center", gap: "16px", minWidth: 0 }}>
                    <div
                        style={{
                            width: "56px",
                            height: "56px",
                            borderRadius: "14px",
                            background: "var(--an-forest)",
                            color: "var(--an-ivory)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontWeight: 700,
                            fontSize: "1.15rem",
                            flexShrink: 0,
                        }}
                    >
                        {initials}
                    </div>
                    <div style={{ minWidth: 0 }}>
                        <div className="an-eyebrow">Clinical Dashboard</div>
                        <h1
                            style={{
                                fontSize: "1.5rem",
                                fontWeight: 700,
                                color: "var(--an-forest)",
                                margin: 0,
                                letterSpacing: "-0.02em",
                            }}
                        >
                            Good day, {clinicianName}
                        </h1>
                        {(specialty || clinicName) && (
                            <p style={{ margin: "4px 0 0", fontSize: "0.86rem", color: "var(--an-muted)" }}>
                                {[specialty, clinicName].filter(Boolean).join(" · ")}
                            </p>
                        )}
                    </div>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                    <Link href="/doctor/patients" className="an-btn-secondary">
                        Patient Directory
                    </Link>
                    <Link href="/doctor/history" className="an-btn-secondary">
                        Consultation History
                    </Link>
                    <Link href="/doctor/consultation" className="an-btn-primary">
                        <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                            <path d="M19 10v2a7 7 0 01-14 0v-2" />
                        </svg>
                        Start Voice Consultation
                    </Link>
                </div>
            </section>

            {/* KPI Grid */}
            <div className="an-kpi-grid">
                <div className="an-kpi-card accent-forest">
                    <div className="an-kpi-top">
                        <span className="an-kpi-label">Registered Patients</span>
                    </div>
                    <div className="an-kpi-value">{patients.length}</div>
                    <div className="an-kpi-meta">In the system</div>
                </div>

                <div className="an-kpi-card accent-forest">
                    <div className="an-kpi-top">
                        <span className="an-kpi-label">Consultations</span>
                        <span className="an-pill sage">Total</span>
                    </div>
                    <div className="an-kpi-value">{recentConsultations.length + Math.max(0, localSessions.length - recentConsultations.filter(c => localSessions.some(s => s.roomId === (c.roomId || c.id))).length)}</div>
                    <div className="an-kpi-meta">Voice-assisted encounters logged</div>
                </div>


            </div>

            <div className="an-command-grid">
                {/* Recent Consultations */}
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
                                    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                                    <polyline points="14 2 14 8 20 8" />
                                    <line x1="16" y1="13" x2="8" y2="13" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Recent Consultations</div>
                                <div className="card-subtitle">Latest encounters from your account</div>
                            </div>
                        </div>
                        <Link
                            href="/doctor/history"
                            style={{
                                fontSize: "0.82rem",
                                fontWeight: 700,
                                color: "var(--an-forest)",
                                textDecoration: "none",
                            }}
                        >
                            Full Archive →
                        </Link>
                    </div>

                    <div className="card-body" style={{ padding: 0 }}>
                        {loading ? (
                            <div
                                style={{
                                    padding: "32px",
                                    textAlign: "center",
                                    color: "var(--an-muted)",
                                }}
                            >
                                Loading consultations…
                            </div>
                        ) : recentConsultations.length === 0 ? (
                            <div
                                style={{
                                    padding: "36px 20px",
                                    textAlign: "center",
                                    color: "var(--an-muted)",
                                    fontSize: "0.88rem",
                                }}
                            >
                                No consultations found. Start a voice consultation to begin.
                            </div>
                        ) : (
                            recentConsultations.map((item, idx) => (
                                <div
                                    key={item.id}
                                    style={{
                                        padding: "14px 20px",
                                        borderBottom:
                                            idx === recentConsultations.length - 1
                                                ? "none"
                                                : "1px solid var(--d-border-light)",
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        gap: "12px",
                                        flexWrap: "wrap",
                                    }}
                                >
                                    <div
                                        style={{
                                            display: "flex",
                                            alignItems: "flex-start",
                                            gap: "12px",
                                            minWidth: 0,
                                            flex: "1 1 220px",
                                        }}
                                    >
                                        <div
                                            style={{
                                                width: "36px",
                                                height: "36px",
                                                borderRadius: "10px",
                                                background: "var(--an-sage-pale)",
                                                color: "var(--an-forest)",
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                fontWeight: 700,
                                                fontSize: "0.78rem",
                                                flexShrink: 0,
                                            }}
                                        >
                                            {item.patientName
                                                .split(" ")
                                                .map((s) => s[0])
                                                .join("")
                                                .slice(0, 2)
                                                .toUpperCase()}
                                        </div>
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                            <div
                                                style={{
                                                    fontWeight: 700,
                                                    color: "var(--an-text-strong)",
                                                    fontSize: "0.9rem",
                                                }}
                                            >
                                                {item.patientName}
                                            </div>
                                            <div
                                                style={{
                                                    fontSize: "0.8rem",
                                                    color: "var(--an-text)",
                                                    marginTop: "3px",
                                                    overflow: "hidden",
                                                    textOverflow: "ellipsis",
                                                    whiteSpace: "nowrap",
                                                }}
                                            >
                                                {item.reason || "Clinical consultation"}
                                            </div>
                                            <div
                                                style={{
                                                    fontSize: "0.73rem",
                                                    color: "var(--an-muted)",
                                                    marginTop: "2px",
                                                }}
                                            >
                                                {formatDisplayDate(item.createdAt)}
                                            </div>
                                        </div>
                                    </div>

                                    <Link
                                        href="/doctor/history"
                                        className="an-btn-secondary"
                                        style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                    >
                                        View
                                    </Link>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Patient Quick Lookup */}
                <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                    <div className="card">
                        <div className="card-header">
                            <div className="card-header-left">
                                <div className="card-header-icon terracotta">
                                    <svg
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <circle cx="11" cy="11" r="8" />
                                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                                    </svg>
                                </div>
                                <div>
                                    <div className="card-title">Patient Quick Lookup</div>
                                    <div className="card-subtitle">Search registered patients</div>
                                </div>
                            </div>
                            <Link
                                href="/doctor/patients"
                                style={{
                                    fontSize: "0.82rem",
                                    fontWeight: 700,
                                    color: "var(--an-forest)",
                                    textDecoration: "none",
                                }}
                            >
                                Directory →
                            </Link>
                        </div>

                        <div className="card-body">
                            <div style={{ marginBottom: "14px" }}>
                                <input
                                    type="text"
                                    className="an-input"
                                    value={patientSearch}
                                    onChange={(e) => setPatientSearch(e.target.value)}
                                    placeholder="Search by name, ID, or phone…"
                                    aria-label="Quick search patients"
                                />
                            </div>

                            {loading ? (
                                <div
                                    style={{
                                        textAlign: "center",
                                        padding: "16px",
                                        color: "var(--an-muted)",
                                        fontSize: "0.84rem",
                                    }}
                                >
                                    Loading patients…
                                </div>
                            ) : filteredPatients.length === 0 ? (
                                <div
                                    style={{
                                        textAlign: "center",
                                        padding: "24px 12px",
                                        color: "var(--an-muted)",
                                        fontSize: "0.86rem",
                                    }}
                                >
                                    {patientSearch
                                        ? `No patients match "${patientSearch}".`
                                        : "No registered patients found."}
                                </div>
                            ) : (
                                <div
                                    style={{
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: "10px",
                                    }}
                                >
                                    {filteredPatients.slice(0, 5).map((p) => (
                                        <div
                                            key={p.id}
                                            style={{
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "space-between",
                                                gap: "10px",
                                                padding: "11px 13px",
                                                borderRadius: "var(--an-radius-sm)",
                                                border: "1px solid var(--an-border)",
                                                background: "var(--an-ivory-soft)",
                                                flexWrap: "wrap",
                                            }}
                                        >
                                            <div style={{ minWidth: 0, flex: "1 1 150px" }}>
                                                <div
                                                    style={{
                                                        fontWeight: 700,
                                                        fontSize: "0.88rem",
                                                        color: "var(--an-text-strong)",
                                                    }}
                                                >
                                                    {p.name}
                                                </div>
                                                {p.phone && (
                                                    <div
                                                        style={{
                                                            fontSize: "0.76rem",
                                                            color: "var(--an-muted)",
                                                            marginTop: "2px",
                                                        }}
                                                    >
                                                        {p.phone}
                                                    </div>
                                                )}
                                            </div>

                                            <Link
                                                href={`/doctor/consultation?patient_id=${encodeURIComponent(p.id)}`}
                                                className="an-btn-primary"
                                                style={{ padding: "5px 10px", fontSize: "0.75rem" }}
                                            >
                                                Consult
                                            </Link>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Quick action tip */}
                    <div
                        style={{
                            padding: "16px 18px",
                            borderRadius: "var(--an-radius)",
                            background: "var(--an-sage-pale)",
                            border: "1px solid var(--an-sage)",
                            fontSize: "0.82rem",
                            color: "var(--an-text-strong)",
                            lineHeight: 1.55,
                        }}
                    >
                        <div
                            style={{
                                fontWeight: 700,
                                color: "var(--an-forest)",
                                marginBottom: "4px",
                            }}
                        >
                            Voice-First Documentation
                        </div>
                        Start a voice consultation to capture clinical speech. Reports and transcripts
                        are available immediately after the session ends.
                    </div>
                </div>
            </div>
        </div>
    );
}
