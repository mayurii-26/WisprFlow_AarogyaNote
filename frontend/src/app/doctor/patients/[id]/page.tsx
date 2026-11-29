"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import ClinicalReportModal from "@/components/ClinicalReportModal";
import {
    loadDemoConsultations,
    loadDemoPatients,
    toClinicalReport,
    type DemoPatient,
    type StructuredConsultationNote,
} from "@/lib/demoClinicalData";
import type { ClinicalReport } from "@/lib/consultationService";

export default function PatientProfilePage() {
    const params = useParams<{ id: string }>();
    const { user } = useAuth();
    const patientId = decodeURIComponent(params?.id || "");

    const [patient, setPatient] = useState<DemoPatient | null>(null);
    const [consultations, setConsultations] = useState<StructuredConsultationNote[]>([]);
    const [activeModalReport, setActiveModalReport] = useState<ClinicalReport | null>(null);
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        queueMicrotask(() => {
            const allPatients = loadDemoPatients();
            const found = allPatients.find((p) => p.id === patientId) || null;
            setPatient(found);

            const allNotes = loadDemoConsultations();
            setConsultations(allNotes.filter((n) => n.patientId === patientId));
            setLoaded(true);
        });
    }, [patientId]);

    const clinicianName =
        user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Attending Clinician";

    const sortedConsultations = useMemo(
        () => [...consultations].sort((a, b) => b.date.localeCompare(a.date)),
        [consultations]
    );

    if (loaded && !patient) {
        return (
            <div className="card" style={{ maxWidth: "600px", margin: "40px auto", textAlign: "center" }}>
                <div className="card-body">
                    <h2 style={{ margin: "0 0 8px", color: "var(--an-forest)" }}>Patient Not Found</h2>
                    <p style={{ color: "var(--an-muted)", fontSize: "0.88rem", marginBottom: "16px" }}>
                        No demonstration patient record matches ID <code>{patientId}</code>.
                    </p>
                    <Link href="/doctor/patients" className="an-btn-primary">
                        ← Back to Patient Directory
                    </Link>
                </div>
            </div>
        );
    }

    if (!patient) {
        return <div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>Loading patient dossier...</div>;
    }

    return (
        <div style={{ paddingBottom: "36px" }}>
            {/* Integrated Patient Chart Hero Dossier */}
            <section className="an-hero-banner" aria-label="Patient dossier summary">
                <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
                    <div className="patient-avatar">
                        {patient.name
                            .split(" ")
                            .map((s) => s[0])
                            .join("")
                            .slice(0, 2)
                            .toUpperCase()}
                    </div>
                    <div>
                        <div className="an-eyebrow">
                            <span>Patient Chart</span>
                            <span className="an-pill sage" style={{ textTransform: "none", letterSpacing: 0 }}>Demo Profile</span>
                        </div>
                        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, color: "var(--an-forest)", margin: 0 }}>
                            {patient.name}
                        </h1>
                        <p style={{ margin: "4px 0 0", fontSize: "0.85rem", color: "var(--an-muted)" }}>
                            ID: <strong style={{ color: "var(--an-text-strong)" }}>{patient.id}</strong> · {patient.age} yrs · {patient.gender} · Blood Group: {patient.bloodGroup}
                        </p>
                    </div>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                    <Link href="/doctor/patients" className="an-btn-secondary">
                        ← All Patients
                    </Link>
                    <Link
                        href={`/doctor/consultation?patient_id=${encodeURIComponent(patient.id)}`}
                        className="an-btn-primary"
                    >
                        Start Voice Consultation
                    </Link>
                </div>
            </section>

            {/* Allergy Safety Alert Ribbon */}
            <div
                style={{
                    padding: "12px 18px",
                    marginBottom: "20px",
                    borderRadius: "var(--an-radius-sm)",
                    border: `1px solid ${patient.allergies.length > 0 ? "var(--an-error-border)" : "var(--an-warning-border)"}`,
                    background: patient.allergies.length > 0 ? "var(--an-error-light)" : "var(--an-warning-light)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "10px",
                }}
            >
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: "0.8rem", letterSpacing: "0.04em", textTransform: "uppercase", color: patient.allergies.length > 0 ? "var(--an-error)" : "var(--an-warning)" }}>
                        Allergy Safety:
                    </strong>
                    {patient.allergies.length > 0 ? (
                        patient.allergies.map((a, idx) => (
                            <span key={idx} className="an-pill red">{a}</span>
                        ))
                    ) : (
                        <span style={{ fontSize: "0.83rem", color: "var(--an-warning)", fontWeight: 600 }}>
                            Not documented — confirm allergies with patient before prescribing
                        </span>
                    )}
                </div>
            </div>

            <div className="dashboard-grid">
                {/* Demographics Grid */}
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon forest">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                                    <circle cx="12" cy="7" r="4" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Demographics &amp; Contact</div>
                                <div className="card-subtitle">Baseline patient identifiers</div>
                            </div>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", fontSize: "0.86rem" }}>
                        {[
                            { label: "Phone", value: patient.phone },
                            { label: "Location", value: patient.location },
                            { label: "Email", value: patient.email || "Not provided" },
                            { label: "Last Consultation", value: patient.lastConsultation },
                        ].map((item) => (
                            <div
                                key={item.label}
                                style={{
                                    padding: "10px 12px",
                                    borderRadius: "var(--an-radius-sm)",
                                    background: "var(--an-ivory-soft)",
                                    border: "1px solid var(--an-border)",
                                }}
                            >
                                <div style={{ color: "var(--an-muted)", fontSize: "0.71rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                    {item.label}
                                </div>
                                <div style={{ fontWeight: 600, marginTop: "3px", color: "var(--an-text-strong)" }}>
                                    {item.value}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Medical History & Medications */}
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon terracotta">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Chronic Context &amp; Medications</div>
                                <div className="card-subtitle">Prior diagnoses and active regimen</div>
                            </div>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px", fontSize: "0.86rem" }}>
                        <div>
                            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--an-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "6px" }}>
                                Past &amp; Chronic Conditions
                            </div>
                            {patient.medicalHistory.length > 0 ? (
                                <ul style={{ margin: 0, paddingLeft: "18px", color: "var(--an-text-strong)", lineHeight: 1.65 }}>
                                    {patient.medicalHistory.map((h, i) => (
                                        <li key={i}>{h}</li>
                                    ))}
                                </ul>
                            ) : (
                                <span style={{ color: "var(--an-muted)" }}>No medical history recorded.</span>
                            )}
                        </div>

                        <div style={{ paddingTop: "10px", borderTop: "1px solid var(--d-border-light)" }}>
                            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--an-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "6px" }}>
                                Current Medications
                            </div>
                            <div style={{ color: "var(--an-text-strong)", fontWeight: 500 }}>
                                {patient.currentMedications.length > 0 ? patient.currentMedications.join(" · ") : "None reported"}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Consultation History */}
                <div className="card full-width">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon info">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <circle cx="12" cy="12" r="10" />
                                    <polyline points="12 6 12 12 16 14" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Encounter Timeline ({sortedConsultations.length})</div>
                                <div className="card-subtitle">Recorded visits and clinical EMR records</div>
                            </div>
                        </div>
                    </div>
                    <div className="card-body">
                        {sortedConsultations.length === 0 ? (
                            <div style={{ textAlign: "center", padding: "24px", color: "var(--an-muted)", fontSize: "0.88rem" }}>
                                No consultations logged for this patient yet.{" "}
                                <Link href={`/doctor/consultation?patient_id=${encodeURIComponent(patient.id)}`} style={{ color: "var(--an-forest)", fontWeight: 700 }}>
                                    Start a voice consultation
                                </Link>
                            </div>
                        ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                                {sortedConsultations.map((c) => (
                                    <div
                                        key={c.id}
                                        style={{
                                            padding: "14px 16px",
                                            borderRadius: "var(--an-radius-sm)",
                                            border: "1px solid var(--an-border)",
                                            background: "var(--an-ivory-soft)",
                                            display: "flex",
                                            justifyContent: "space-between",
                                            alignItems: "center",
                                            gap: "12px",
                                            flexWrap: "wrap",
                                        }}
                                    >
                                        <div>
                                            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                                <strong style={{ fontSize: "0.92rem", color: "var(--an-text-strong)" }}>
                                                    {c.chiefComplaint || "Clinical Encounter"}
                                                </strong>
                                                <span className={`an-pill ${c.status === "approved" ? "green" : c.status === "pending_review" ? "amber" : "slate"}`}>
                                                    {c.status === "approved" ? "Approved" : c.status === "pending_review" ? "Pending Review" : "Draft"}
                                                </span>
                                            </div>
                                            <div style={{ fontSize: "0.78rem", color: "var(--an-muted)", marginTop: "4px" }}>
                                                {new Date(c.date).toLocaleString("en-IN")} · {c.clinicianName} · ID: {c.id}
                                            </div>
                                        </div>

                                        <div style={{ display: "flex", gap: "8px" }}>
                                            <Link
                                                href={`/doctor/reports?noteId=${encodeURIComponent(c.id)}`}
                                                className="an-btn-secondary"
                                                style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                            >
                                                Review &amp; Edit
                                            </Link>
                                            <button
                                                type="button"
                                                className="an-btn-primary"
                                                style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                                onClick={() => setActiveModalReport(toClinicalReport(c))}
                                            >
                                                View Printable EMR
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {activeModalReport && (
                <ClinicalReportModal
                    report={activeModalReport}
                    patientName={patient.name}
                    doctorName={clinicianName}
                    currentUserRole="doctor"
                    currentUserId={user?.id || "demo-clinician"}
                    onClose={() => setActiveModalReport(null)}
                />
            )}
        </div>
    );
}
