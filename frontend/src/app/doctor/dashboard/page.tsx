"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import {
    loadDemoConsultations,
    loadDemoPatients,
    loadClinicianPreferences,
    type DemoPatient,
    type StructuredConsultationNote,
} from "@/lib/demoClinicalData";

function formatDisplayDate(iso: string) {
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
    const [patients, setPatients] = useState<DemoPatient[]>([]);
    const [consultations, setConsultations] = useState<StructuredConsultationNote[]>([]);
    const [clinicName, setClinicName] = useState("AarogyaNote Community Health Clinic");
    const [specialty, setSpecialty] = useState("General Medicine & Primary Care");
    const [patientSearch, setPatientSearch] = useState("");

    useEffect(() => {
        queueMicrotask(() => {
            setPatients(loadDemoPatients());
            setConsultations(loadDemoConsultations());
            const prefs = loadClinicianPreferences();
            setClinicName(prefs.clinicName);
            setSpecialty(prefs.specialty);
        });
    }, []);

    const clinicianName =
        user?.user_metadata?.full_name ||
        user?.email?.split("@")[0] ||
        "Attending Clinician";
    const initials = clinicianName.replace(/^Dr\.?\s*/i, "").substring(0, 2).toUpperCase() || "AN";

    const todayPrefix = new Date().toISOString().slice(0, 10);
    const completedTodayCount = consultations.filter(
        (c) => c.date.startsWith(todayPrefix) || c.date.startsWith("2026-11-28")
    ).length;
    const pendingReviewCount = consultations.filter(
        (c) => c.status === "draft" || c.status === "pending_review"
    ).length;
    const approvedCount = consultations.filter((c) => c.status === "approved").length;

    const filteredPatients = useMemo(() => {
        const q = patientSearch.trim().toLowerCase();
        if (!q) return patients.slice(0, 4);
        return patients.filter(
            (p) =>
                p.name.toLowerCase().includes(q) ||
                p.id.toLowerCase().includes(q) ||
                p.primaryCondition.toLowerCase().includes(q) ||
                p.phone.toLowerCase().includes(q)
        );
    }, [patients, patientSearch]);

    const statusBadge = (status: StructuredConsultationNote["status"]) => {
        if (status === "approved") {
            return <span className="an-pill green">Approved</span>;
        }
        if (status === "pending_review") {
            return <span className="an-pill amber">Pending Review</span>;
        }
        return <span className="an-pill slate">Draft</span>;
    };

    return (
        <div style={{ paddingBottom: "36px" }}>
            {/* Clinical Command Hero */}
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
                        <div className="an-eyebrow">
                            <span>PHC / HWC Clinical Command</span>
                            <span className="an-pill sage" style={{ textTransform: "none", letterSpacing: 0 }}>
                                Demo Session Data
                            </span>
                        </div>
                        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "var(--an-forest)", margin: 0, letterSpacing: "-0.02em" }}>
                            Good day, {clinicianName}
                        </h1>
                        <p style={{ margin: "4px 0 0", fontSize: "0.86rem", color: "var(--an-muted)" }}>
                            {specialty} · {clinicName}
                        </p>
                    </div>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                    <Link href="/doctor/patients" className="an-btn-secondary">
                        Patient Directory
                    </Link>
                    <Link href="/doctor/reports" className="an-btn-terracotta">
                        Review Queue ({pendingReviewCount})
                    </Link>
                    <Link href="/doctor/consultation" className="an-btn-primary">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                            <path d="M19 10v2a7 7 0 01-14 0v-2" />
                        </svg>
                        Start Voice Consultation
                    </Link>
                </div>
            </section>

            {/* KPI Summary Grid */}
            <div className="an-kpi-grid">
                <div className="an-kpi-card accent-forest">
                    <div className="an-kpi-top">
                        <span className="an-kpi-label">Registered Patients</span>
                        <span className="an-pill slate">Demo</span>
                    </div>
                    <div className="an-kpi-value">{patients.length}</div>
                    <div className="an-kpi-meta">Active demonstration patient directory</div>
                </div>

                <div className="an-kpi-card accent-forest">
                    <div className="an-kpi-top">
                        <span className="an-kpi-label">Consultations Today</span>
                        <span className="an-pill sage">Voice EMR</span>
                    </div>
                    <div className="an-kpi-value">{completedTodayCount}</div>
                    <div className="an-kpi-meta">Voice-assisted encounters logged</div>
                </div>

                <div className="an-kpi-card accent-terracotta">
                    <div className="an-kpi-top">
                        <span className="an-kpi-label">Awaiting Sign-Off</span>
                        <span className="an-pill terracotta">Action Needed</span>
                    </div>
                    <div className="an-kpi-value" style={{ color: "var(--an-warning)" }}>
                        {pendingReviewCount}
                    </div>
                    <div className="an-kpi-meta">Drafts requiring clinician attestation</div>
                </div>

                <div className="an-kpi-card accent-success">
                    <div className="an-kpi-top">
                        <span className="an-kpi-label">Approved Clinical EMRs</span>
                        <span className="an-pill green">Signed</span>
                    </div>
                    <div className="an-kpi-value" style={{ color: "var(--an-success)" }}>
                        {approvedCount}
                    </div>
                    <div className="an-kpi-meta">Explicitly reviewed &amp; finalized</div>
                </div>
            </div>

            {/* Asymmetric Clinical Command Grid */}
            <div className="an-command-grid">
                {/* Left: Encounter Review & History Queue */}
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon forest">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                                    <polyline points="14 2 14 8 20 8" />
                                    <line x1="16" y1="13" x2="8" y2="13" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Recent Encounter Queue</div>
                                <div className="card-subtitle">Latest synthetic consultations &amp; sign-off states</div>
                            </div>
                        </div>
                        <Link href="/doctor/history" style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--an-forest)", textDecoration: "none" }}>
                            Full Archive →
                        </Link>
                    </div>

                    <div className="card-body" style={{ padding: 0 }}>
                        {consultations.slice(0, 5).map((item, idx) => (
                            <div
                                key={item.id}
                                style={{
                                    padding: "14px 20px",
                                    borderBottom: idx === Math.min(4, consultations.length - 1) ? "none" : "1px solid var(--d-border-light)",
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    gap: "12px",
                                    flexWrap: "wrap",
                                }}
                            >
                                <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", minWidth: 0, flex: "1 1 220px" }}>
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
                                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                            <Link
                                                href={`/doctor/patients/${encodeURIComponent(item.patientId)}`}
                                                style={{ fontWeight: 700, color: "var(--an-text-strong)", textDecoration: "none", fontSize: "0.9rem" }}
                                            >
                                                {item.patientName}
                                            </Link>
                                            {statusBadge(item.status)}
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
                                            {item.chiefComplaint || "Clinical consultation"}
                                        </div>
                                        <div style={{ fontSize: "0.73rem", color: "var(--an-muted)", marginTop: "2px" }}>
                                            {formatDisplayDate(item.date)} · <code>{item.id}</code>
                                        </div>
                                    </div>
                                </div>

                                <Link
                                    href={`/doctor/reports?noteId=${encodeURIComponent(item.id)}`}
                                    className={item.status === "approved" ? "an-btn-secondary" : "an-btn-primary"}
                                    style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                >
                                    {item.status === "approved" ? "View Report" : "Review & Sign"}
                                </Link>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Right: Patient Quick Lookup + PHC Workflow Shortcuts */}
                <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                    <div className="card">
                        <div className="card-header">
                            <div className="card-header-left">
                                <div className="card-header-icon terracotta">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="11" cy="11" r="8" />
                                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                                    </svg>
                                </div>
                                <div>
                                    <div className="card-title">Patient Quick Lookup</div>
                                    <div className="card-subtitle">Start voice documentation directly</div>
                                </div>
                            </div>
                            <Link href="/doctor/patients" style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--an-forest)", textDecoration: "none" }}>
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
                                    placeholder="Search by name, ID (AN-PAT-1001), phone..."
                                    aria-label="Quick search patients"
                                />
                            </div>

                            {filteredPatients.length === 0 ? (
                                <div style={{ textAlign: "center", padding: "24px 12px", color: "var(--an-muted)", fontSize: "0.86rem" }}>
                                    No demonstration patients match &ldquo;{patientSearch}&rdquo;.{" "}
                                    <Link href="/doctor/patients" style={{ color: "var(--an-forest)", fontWeight: 700 }}>
                                        Add a new patient
                                    </Link>
                                </div>
                            ) : (
                                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                                    {filteredPatients.map((p) => (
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
                                                <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--an-text-strong)" }}>
                                                    {p.name}{" "}
                                                    <span style={{ fontSize: "0.75rem", fontWeight: 500, color: "var(--an-muted)" }}>
                                                        ({p.age}y · {p.gender})
                                                    </span>
                                                </div>
                                                <div style={{ fontSize: "0.76rem", color: "var(--an-muted)", marginTop: "2px" }}>
                                                    {p.id} · {p.primaryCondition}
                                                </div>
                                            </div>

                                            <div style={{ display: "flex", gap: "6px" }}>
                                                <Link
                                                    href={`/doctor/patients/${encodeURIComponent(p.id)}`}
                                                    className="an-btn-secondary"
                                                    style={{ padding: "5px 10px", fontSize: "0.75rem" }}
                                                >
                                                    Dossier
                                                </Link>
                                                <Link
                                                    href={`/doctor/consultation?patient_id=${encodeURIComponent(p.id)}`}
                                                    className="an-btn-primary"
                                                    style={{ padding: "5px 10px", fontSize: "0.75rem" }}
                                                >
                                                    Consult
                                                </Link>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Clinical Documentation Safeguard Notice */}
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
                        <div style={{ fontWeight: 700, color: "var(--an-forest)", marginBottom: "4px" }}>
                            Clinician Attestation Standard
                        </div>
                        AI-extracted chief complaints, diagnoses, and medications remain marked as{" "}
                        <strong>Provisional / Unconfirmed</strong> until reviewed and explicitly approved in{" "}
                        <Link href="/doctor/reports" style={{ color: "var(--an-forest)", fontWeight: 700 }}>
                            Clinical Reports
                        </Link>
                        .
                    </div>
                </div>
            </div>
        </div>
    );
}
