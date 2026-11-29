"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { createClient } from "@/lib/supabase";
import {
    getClinicalReports,
    type ClinicalReport,
} from "@/lib/consultationService";
import ClinicalReportModal from "@/components/ClinicalReportModal";

interface PatientSummaryRecord {
    patient_code?: string | null;
    full_name?: string | null;
    age?: number | null;
    gender?: string | null;
    blood_group?: string | null;
    allergies?: string[] | null;
    chronic_conditions?: string[] | null;
    medical_history?: string | null;
    summary?: string | null;
}

function PatientRecordsContent() {
    const { user } = useAuth();
    const searchParams = useSearchParams();
    const initialQuery = searchParams.get("q") || "";

    const [reports, setReports] = useState<ClinicalReport[]>([]);
    const [patientRecord, setPatientRecord] = useState<PatientSummaryRecord | null>(null);
    const [searchQuery, setSearchQuery] = useState(initialQuery);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [selectedReport, setSelectedReport] = useState<ClinicalReport | null>(null);

    useEffect(() => {
        setSearchQuery(initialQuery);
    }, [initialQuery]);

    const loadRecords = useCallback(async () => {
        if (!user?.id) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const supabase = createClient();
            const [approvedReports, patientRes] = await Promise.all([
                getClinicalReports(user.id, "patient"),
                supabase
                    .from("patients")
                    .select("patient_code, full_name, age, gender, blood_group, allergies, chronic_conditions, medical_history, summary")
                    .eq("user_profile_id", user.id)
                    .maybeSingle(),
            ]);

            // Patients must only view approved clinical reports belonging to them
            setReports(approvedReports.filter((r) => r.status === "approved"));
            if (!patientRes.error && patientRes.data) {
                setPatientRecord(patientRes.data as PatientSummaryRecord);
            }
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Failed to load your medical records.");
        } finally {
            setLoading(false);
        }
    }, [user?.id]);

    useEffect(() => {
        loadRecords();
    }, [loadRecords]);

    const filteredReports = reports.filter((r) => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return true;
        const text = [
            r.summary,
            r.chief_complaint,
            r.doctor_name,
            r.document_id,
            ...(r.diagnosis_suggestions || []).map((d) => `${d.diagnosis} ${d.reasoning || d.supporting_evidence || ""}`),
            ...(r.icd_10_codes || []).map((c) => `${c.code} ${c.description}`),
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
        return text.includes(q);
    });

    const patientName =
        patientRecord?.full_name ||
        user?.user_metadata?.full_name ||
        user?.email?.split("@")[0] ||
        "Patient";

    return (
        <div style={{ paddingBottom: "40px" }}>
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Verified Health Documents</div>
                    <h1>Medical Records</h1>
                    <p>Clinician-approved EMR summaries, diagnoses, and treatment instructions for your account</p>
                </div>
                <Link href="/patient/history" className="an-btn-primary">
                    View Consultation History
                </Link>
            </div>

            {/* Patient Health Passport Card */}
            <div className="card" style={{ marginBottom: 20 }}>
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon forest">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                                <circle cx="12" cy="7" r="4" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">{patientName}</div>
                            <div className="card-subtitle">
                                {patientRecord?.patient_code ? `Patient ID: ${patientRecord.patient_code}` : "Personal Health Snapshot"}
                            </div>
                        </div>
                    </div>
                    <Link href="/patient/profile" style={{ fontSize: "0.83rem", fontWeight: 700, color: "var(--an-forest)", textDecoration: "none" }}>
                        Update Profile →
                    </Link>
                </div>
                <div className="card-body">
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                        <div style={{ padding: "12px 14px", borderRadius: "var(--an-radius-sm)", background: "var(--an-ivory-soft)", border: "1px solid var(--an-border)" }}>
                            <div style={{ fontSize: "0.72rem", color: "var(--an-muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>Age / Gender</div>
                            <div style={{ fontSize: "0.92rem", fontWeight: 600, marginTop: 4, color: "var(--an-text-strong)" }}>
                                {patientRecord?.age ? `${patientRecord.age} yrs` : "Not set"} · {patientRecord?.gender || "Unspecified"}
                            </div>
                        </div>
                        <div style={{ padding: "12px 14px", borderRadius: "var(--an-radius-sm)", background: "var(--an-ivory-soft)", border: "1px solid var(--an-border)" }}>
                            <div style={{ fontSize: "0.72rem", color: "var(--an-muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>Blood Group</div>
                            <div style={{ fontSize: "0.92rem", fontWeight: 600, marginTop: 4, color: "var(--an-text-strong)" }}>
                                {patientRecord?.blood_group || "Not recorded"}
                            </div>
                        </div>
                        <div style={{ padding: "12px 14px", borderRadius: "var(--an-radius-sm)", background: "var(--an-ivory-soft)", border: "1px solid var(--an-border)" }}>
                            <div style={{ fontSize: "0.72rem", color: "var(--an-muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>Allergies</div>
                            <div style={{ fontSize: "0.92rem", fontWeight: 600, marginTop: 4, color: "var(--an-text-strong)" }}>
                                {Array.isArray(patientRecord?.allergies) && patientRecord.allergies.length > 0
                                    ? patientRecord.allergies.join(", ")
                                    : "None recorded"}
                            </div>
                        </div>
                        <div style={{ padding: "12px 14px", borderRadius: "var(--an-radius-sm)", background: "var(--an-sage-pale)", border: "1px solid var(--an-border-strong)" }}>
                            <div style={{ fontSize: "0.72rem", color: "var(--an-forest)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>Approved Reports</div>
                            <div style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: 2, color: "var(--an-forest)" }}>
                                {reports.length}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Search & Records List */}
            <div className="card">
                <div className="card-header" style={{ flexWrap: "wrap", gap: 12 }}>
                    <div className="card-header-left">
                        <div className="card-header-icon green">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                                <polyline points="14 2 14 8 20 8" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">Approved Clinical EMR Reports</div>
                            <div className="card-subtitle">Only summaries signed off by your attending doctor are visible here</div>
                        </div>
                    </div>
                    <input
                        type="text"
                        className="an-input"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter by doctor, diagnosis, or ICD-10..."
                        aria-label="Filter approved records"
                        style={{ maxWidth: 280 }}
                    />
                </div>
                <div className="card-body">
                    {loading ? (
                        <div style={{ padding: 32, textAlign: "center", color: "var(--an-muted)" }}>
                            Loading your medical records…
                        </div>
                    ) : error ? (
                        <div className="an-alert error" style={{ marginBottom: 0 }}>
                            <span>{error}</span>
                            <button type="button" onClick={loadRecords} className="an-btn-secondary">
                                Retry
                            </button>
                        </div>
                    ) : filteredReports.length === 0 ? (
                        <div style={{ padding: 36, textAlign: "center", color: "var(--an-muted)" }}>
                            <p style={{ margin: "0 0 12px", fontSize: "0.92rem" }}>
                                {reports.length === 0
                                    ? "No clinician-approved medical records are available for your account yet."
                                    : "No approved records match your filter."}
                            </p>
                            <Link href="/patient/consultation" style={{ color: "var(--an-forest)", fontWeight: 700, fontSize: "0.86rem" }}>
                                Request a New Consultation →
                            </Link>
                        </div>
                    ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                            {filteredReports.map((report) => (
                                <div
                                    key={report.id || report.document_id}
                                    style={{
                                        padding: "16px 18px",
                                        borderRadius: "var(--an-radius-sm)",
                                        border: "1px solid var(--an-border)",
                                        background: "var(--an-ivory-soft)",
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "flex-start",
                                        gap: 16,
                                        flexWrap: "wrap",
                                    }}
                                >
                                    <div style={{ flex: 1, minWidth: 220 }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                            <strong style={{ fontSize: "0.95rem", color: "var(--an-text-strong)" }}>
                                                {report.chief_complaint || "Clinical Consultation Summary"}
                                            </strong>
                                            <span className="an-pill green">✓ Approved</span>
                                        </div>
                                        <div style={{ fontSize: "0.8rem", color: "var(--an-muted)", marginTop: 4 }}>
                                            {report.doctor_name || "Attending Physician"} ·{" "}
                                            {report.approved_at || report.consultation_date || report.created_at
                                                ? new Date(
                                                      report.approved_at || report.consultation_date || report.created_at || ""
                                                  ).toLocaleDateString("en-US", {
                                                      month: "short",
                                                      day: "numeric",
                                                      year: "numeric",
                                                  })
                                                : "Recent"}
                                        </div>
                                        {report.summary && (
                                            <p style={{ fontSize: "0.86rem", color: "var(--an-text)", margin: "8px 0 0", lineHeight: 1.55 }}>
                                                {report.summary}
                                            </p>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedReport(report)}
                                        className="an-btn-primary"
                                    >
                                        Open EMR Report
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {selectedReport && user?.id && (
                <ClinicalReportModal
                    report={selectedReport}
                    currentUserRole="patient"
                    currentUserId={user.id}
                    patientName={patientName}
                    doctorName={selectedReport.doctor_name || "Doctor"}
                    onClose={() => setSelectedReport(null)}
                />
            )}
        </div>
    );
}

export default function PatientRecordsPage() {
    return (
        <Suspense fallback={<div style={{ padding: 32, color: "var(--an-muted)" }}>Loading records…</div>}>
            <PatientRecordsContent />
        </Suspense>
    );
}
