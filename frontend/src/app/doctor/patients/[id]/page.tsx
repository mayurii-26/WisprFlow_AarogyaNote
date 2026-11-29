"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import ClinicalReportModal from "@/components/ClinicalReportModal";
import { createClient } from "@/lib/supabase";
import {
    getClinicalReports,
    getConsultationHistory,
    type ClinicalReport,
    type CompletedConsultation,
} from "@/lib/consultationService";

interface PatientProfile {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    created_at?: string;
    patient_code?: string | null;
    age?: number | null;
    gender?: string | null;
    blood_group?: string | null;
    allergies?: string[] | null;
    chronic_conditions?: string[] | null;
    medical_history?: string | null;
}

export default function PatientProfilePage() {
    const params = useParams<{ id: string }>();
    const { user } = useAuth();
    const patientId = decodeURIComponent(params?.id || "");

    const [patient, setPatient] = useState<PatientProfile | null>(null);
    const [consultations, setConsultations] = useState<CompletedConsultation[]>([]);
    const [reports, setReports] = useState<ClinicalReport[]>([]);
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);
    const [activeReport, setActiveReport] = useState<ClinicalReport | null>(null);

    const clinicianName =
        user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Doctor";

    const loadData = useCallback(async () => {
        if (!patientId) return;
        setLoading(true);
        try {
            const supabase = createClient();

            // 1. Try patients table first (by id or user_profile_id)
            const { data: patientRow } = await supabase
                .from("patients")
                .select("*")
                .or(`id.eq.${patientId},user_profile_id.eq.${patientId}`)
                .maybeSingle();

            // 2. Try user_profiles
            const { data: profileData } = await supabase
                .from("user_profiles")
                .select("id, name, phone, created_at")
                .eq("id", patientId)
                .maybeSingle();

            // Strict doctor isolation: If patient belongs to another doctor, prevent access
            if (patientRow && patientRow.primary_doctor_id && user?.id && patientRow.primary_doctor_id !== user.id) {
                setNotFound(true);
                setLoading(false);
                return;
            }

            if (!patientRow && !profileData) {
                // Check doctor's local session cache as well
                let localFound = null;
                if (typeof window !== "undefined" && user?.id) {
                    try {
                        const raw = JSON.parse(localStorage.getItem(`an_local_patients_v2_${user.id}`) || "[]");
                        localFound = raw.find((p: any) => p.id === patientId);
                    } catch {}
                }
                if (localFound) {
                    setPatient({
                        id: localFound.id,
                        name: localFound.name,
                        phone: localFound.phone || null,
                        created_at: localFound.created_at || new Date().toISOString(),
                    });
                    setLoading(false);
                    return;
                }
                setNotFound(true);
                setLoading(false);
                return;
            }

            const displayName = patientRow?.full_name || profileData?.name || "Unknown Patient";
            const phone = patientRow?.phone || profileData?.phone || null;
            const createdAt = patientRow?.created_at || profileData?.created_at;

            setPatient({
                id: patientId,
                name: displayName,
                phone: phone,
                created_at: createdAt,
                ...(patientRow || {}),
            });

            // 3. Load consultations and reports for this patient
            const [consultationData, reportData] = await Promise.all([
                getConsultationHistory(patientId, "patient"),
                getClinicalReports(patientId, "patient"),
            ]);
            setConsultations(consultationData);
            setReports(reportData);
        } catch (err) {
            console.error("Failed to load patient profile:", err);
        } finally {
            setLoading(false);
        }
    }, [patientId]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    if (loading) {
        return (
            <div
                style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}
            >
                Loading patient profile…
            </div>
        );
    }

    if (notFound || !patient) {
        return (
            <div
                className="card"
                style={{ maxWidth: "600px", margin: "40px auto", textAlign: "center" }}
            >
                <div className="card-body">
                    <h2 style={{ margin: "0 0 8px", color: "var(--an-forest)" }}>
                        Patient Not Found
                    </h2>
                    <p
                        style={{
                            color: "var(--an-muted)",
                            fontSize: "0.88rem",
                            marginBottom: "16px",
                        }}
                    >
                        No patient record found for ID <code>{patientId}</code>.
                    </p>
                    <Link href="/doctor/patients" className="an-btn-primary">
                        ← Back to Patient Directory
                    </Link>
                </div>
            </div>
        );
    }

    const initials = patient.name
        .split(" ")
        .map((s) => s[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

    return (
        <div style={{ paddingBottom: "36px" }}>
            {/* Hero */}
            <section className="an-hero-banner" aria-label="Patient profile summary">
                <div
                    style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "16px",
                        flexWrap: "wrap",
                    }}
                >
                    <div className="patient-avatar">{initials}</div>
                    <div>
                        <div className="an-eyebrow">Patient Chart</div>
                        <h1
                            style={{
                                fontSize: "1.5rem",
                                fontWeight: 700,
                                color: "var(--an-forest)",
                                margin: 0,
                            }}
                        >
                            {patient.name}
                        </h1>
                        <p
                            style={{
                                margin: "4px 0 0",
                                fontSize: "0.85rem",
                                color: "var(--an-muted)",
                            }}
                        >
                            {patient.patient_code && (
                                <>
                                    ID: <strong style={{ color: "var(--an-text-strong)" }}>{patient.patient_code}</strong>{" "}
                                    ·{" "}
                                </>
                            )}
                            {patient.age && `${patient.age} yrs · `}
                            {patient.gender && `${patient.gender} · `}
                            {patient.blood_group && `Blood Group: ${patient.blood_group}`}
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

            {/* Allergy Alert */}
            {Array.isArray(patient.allergies) && patient.allergies.length > 0 && (
                <div
                    style={{
                        padding: "12px 18px",
                        marginBottom: "20px",
                        borderRadius: "var(--an-radius-sm)",
                        border: "1px solid var(--an-error-border)",
                        background: "var(--an-error-light)",
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        flexWrap: "wrap",
                    }}
                >
                    <strong
                        style={{
                            fontSize: "0.8rem",
                            letterSpacing: "0.04em",
                            textTransform: "uppercase",
                            color: "var(--an-error)",
                        }}
                    >
                        Allergy Alert:
                    </strong>
                    {patient.allergies.map((a, idx) => (
                        <span key={idx} className="an-pill red">
                            {a}
                        </span>
                    ))}
                </div>
            )}

            <div className="dashboard-grid">
                {/* Demographics */}
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon forest">
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                >
                                    <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                                    <circle cx="12" cy="7" r="4" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Demographics &amp; Contact</div>
                                <div className="card-subtitle">Patient identifiers</div>
                            </div>
                        </div>
                    </div>
                    <div
                        className="card-body"
                        style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: "12px",
                            fontSize: "0.86rem",
                        }}
                    >
                        {[
                            { label: "Phone", value: patient.phone || "Not provided" },
                            {
                                label: "Registered",
                                value: patient.created_at
                                    ? new Date(patient.created_at).toLocaleDateString("en-IN")
                                    : "—",
                            },
                            { label: "Blood Group", value: patient.blood_group || "Not recorded" },
                            { label: "Gender", value: patient.gender || "Not specified" },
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
                                <div
                                    style={{
                                        color: "var(--an-muted)",
                                        fontSize: "0.71rem",
                                        fontWeight: 700,
                                        textTransform: "uppercase",
                                        letterSpacing: "0.05em",
                                    }}
                                >
                                    {item.label}
                                </div>
                                <div
                                    style={{
                                        fontWeight: 600,
                                        marginTop: "3px",
                                        color: "var(--an-text-strong)",
                                    }}
                                >
                                    {item.value}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Medical history */}
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon terracotta">
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                >
                                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Clinical Context</div>
                                <div className="card-subtitle">Chronic conditions and history</div>
                            </div>
                        </div>
                    </div>
                    <div
                        className="card-body"
                        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
                    >
                        <div>
                            <div
                                style={{
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    color: "var(--an-muted)",
                                    textTransform: "uppercase",
                                    letterSpacing: "0.05em",
                                    marginBottom: "6px",
                                }}
                            >
                                Chronic Conditions
                            </div>
                            {Array.isArray(patient.chronic_conditions) &&
                            patient.chronic_conditions.length > 0 ? (
                                <ul
                                    style={{
                                        margin: 0,
                                        paddingLeft: "18px",
                                        color: "var(--an-text-strong)",
                                        lineHeight: 1.65,
                                        fontSize: "0.86rem",
                                    }}
                                >
                                    {patient.chronic_conditions.map((h, i) => (
                                        <li key={i}>{h}</li>
                                    ))}
                                </ul>
                            ) : (
                                <span
                                    style={{ color: "var(--an-muted)", fontSize: "0.86rem" }}
                                >
                                    None recorded
                                </span>
                            )}
                        </div>
                        {patient.medical_history && (
                            <div
                                style={{
                                    paddingTop: "10px",
                                    borderTop: "1px solid var(--d-border-light)",
                                    fontSize: "0.86rem",
                                    color: "var(--an-text-strong)",
                                }}
                            >
                                {patient.medical_history}
                            </div>
                        )}
                    </div>
                </div>

                {/* Consultation timeline */}
                <div className="card full-width">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon info">
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                >
                                    <circle cx="12" cy="12" r="10" />
                                    <polyline points="12 6 12 12 16 14" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">
                                    Encounter Timeline ({consultations.length})
                                </div>
                                <div className="card-subtitle">
                                    Recorded visits and approved EMR reports
                                </div>
                            </div>
                        </div>
                    </div>
                    <div className="card-body">
                        {consultations.length === 0 && reports.length === 0 ? (
                            <div
                                style={{
                                    textAlign: "center",
                                    padding: "24px",
                                    color: "var(--an-muted)",
                                    fontSize: "0.88rem",
                                }}
                            >
                                No consultations recorded for this patient yet.{" "}
                                <Link
                                    href={`/doctor/consultation?patient_id=${encodeURIComponent(patient.id)}`}
                                    style={{ color: "var(--an-forest)", fontWeight: 700 }}
                                >
                                    Start a voice consultation
                                </Link>
                            </div>
                        ) : (
                            <div
                                style={{
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: "12px",
                                }}
                            >
                                {reports.map((r) => (
                                    <div
                                        key={r.id}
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
                                            <div
                                                style={{
                                                    display: "flex",
                                                    alignItems: "center",
                                                    gap: "8px",
                                                    flexWrap: "wrap",
                                                }}
                                            >
                                                <strong
                                                    style={{
                                                        fontSize: "0.92rem",
                                                        color: "var(--an-text-strong)",
                                                    }}
                                                >
                                                    {r.chief_complaint || "Clinical Encounter"}
                                                </strong>
                                                <span
                                                    className={`an-pill ${
                                                        r.status === "approved"
                                                            ? "green"
                                                            : "amber"
                                                    }`}
                                                >
                                                    {r.status === "approved"
                                                        ? "Approved"
                                                        : "Draft"}
                                                </span>
                                            </div>
                                            <div
                                                style={{
                                                    fontSize: "0.78rem",
                                                    color: "var(--an-muted)",
                                                    marginTop: "4px",
                                                }}
                                            >
                                                {r.consultation_date
                                                    ? new Date(r.consultation_date).toLocaleString(
                                                          "en-IN"
                                                      )
                                                    : ""}
                                                {r.doctor_name && ` · ${r.doctor_name}`}
                                            </div>
                                        </div>

                                        <button
                                            type="button"
                                            className="an-btn-primary"
                                            style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                            onClick={() => setActiveReport(r)}
                                        >
                                            View EMR
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {activeReport && user?.id && (
                <ClinicalReportModal
                    report={activeReport}
                    patientName={patient.name}
                    doctorName={clinicianName}
                    currentUserRole="doctor"
                    currentUserId={user.id}
                    onClose={() => setActiveReport(null)}
                />
            )}
        </div>
    );
}
