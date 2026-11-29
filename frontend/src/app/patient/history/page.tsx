"use client";

import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/components/AuthProvider";
import { createClient } from "@/lib/supabase";
import {
    getConsultationHistory,
    getClinicalReports,
    translateTranscript,
    SUPPORTED_MULTILINGUAL_LANGUAGES,
    type CompletedConsultation,
    type ClinicalReport,
} from "@/lib/consultationService";
import ClinicalReportModal from "@/components/ClinicalReportModal";

export default function PatientHistoryPage() {
    const { user } = useAuth();
    const [history, setHistory] = useState<CompletedConsultation[]>([]);
    const [reports, setReports] = useState<ClinicalReport[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedConsultation, setSelectedConsultation] = useState<CompletedConsultation | null>(null);
    const [activeReport, setActiveReport] = useState<ClinicalReport | null>(null);
    const [activeDoctorName, setActiveDoctorName] = useState<string>("Doctor");
    const [activePatientName, setActivePatientName] = useState<string>("Patient");
    const [patientProfileName, setPatientProfileName] = useState<string>("Patient");
    const [copySuccess, setCopySuccess] = useState(false);

    const [transcriptLang, setTranscriptLang] = useState<string>("en");
    const [isTranslatingTranscript, setIsTranslatingTranscript] = useState(false);
    const [transcriptTranslations, setTranscriptTranslations] = useState<Record<string, Record<string, string>>>({});
    const [transcriptTransError, setTranscriptTransError] = useState<string | null>(null);

    const handleTranscriptLangChange = async (targetLang: string) => {
        if (!selectedConsultation || !selectedConsultation.transcript) return;
        setTranscriptLang(targetLang);
        setTranscriptTransError(null);
        if (targetLang === "en") return;

        const consultId = selectedConsultation.id || selectedConsultation.roomId;
        if (transcriptTranslations[consultId]?.[targetLang]) {
            return;
        }

        setIsTranslatingTranscript(true);
        try {
            const translated = await translateTranscript(
                selectedConsultation.transcript,
                targetLang,
                consultId,
                "en"
            );
            setTranscriptTranslations((prev) => ({
                ...prev,
                [consultId]: {
                    ...(prev[consultId] || {}),
                    [targetLang]: translated,
                },
            }));
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Translation failed";
            setTranscriptTransError(msg);
        } finally {
            setIsTranslatingTranscript(false);
        }
    };

    const loadHistoryAndReports = useCallback(async () => {
        if (!user?.id) return;
        setLoading(true);
        try {
            const supabase = createClient();
            const { data: prof } = await supabase
                .from("user_profiles")
                .select("name")
                .eq("id", user.id)
                .maybeSingle();

            const resolvedPatientName =
                prof?.name ||
                user.user_metadata?.full_name ||
                user.user_metadata?.name ||
                user.email?.split("@")[0] ||
                "Patient";
            setPatientProfileName(resolvedPatientName);

            const [historyData, reportsData] = await Promise.all([
                getConsultationHistory(user.id, "patient"),
                getClinicalReports(user.id, "patient"),
            ]);
            setHistory(historyData);
            setReports(reportsData.filter((r) => r.status === "approved"));
        } catch (err) {
            console.error("Failed to load patient history and reports:", err);
        } finally {
            setLoading(false);
        }
    }, [user?.id, user?.user_metadata, user?.email]);

    useEffect(() => {
        loadHistoryAndReports();
    }, [loadHistoryAndReports]);

    const formatDuration = (secs: number) => {
        if (!secs || secs <= 0) return "< 1 min";
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}m ${s.toString().padStart(2, "0")}s`;
    };

    const formatDate = (isoString?: string) => {
        if (!isoString) return "Recent";
        try {
            const d = new Date(isoString);
            return d.toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
            });
        } catch {
            return isoString;
        }
    };

    const handleCopyTranscript = (text: string) => {
        navigator.clipboard.writeText(text);
        setCopySuccess(true);
        setTimeout(() => setCopySuccess(false), 2500);
    };

    const getReportForItem = (item: CompletedConsultation): ClinicalReport | undefined => {
        return reports.find((r) => {
            if (item.roomId && r.room_id && r.room_id === item.roomId) return true;
            if (item.transcriptId && r.transcription_id && r.transcription_id === item.transcriptId) return true;
            if (item.id && (r.transcription_id === item.id || r.id === item.id)) return true;
            return false;
        });
    };

    return (
        <div style={{ paddingBottom: "40px" }}>
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Visit Archive</div>
                    <h1>Consultation History</h1>
                    <p>Review past consultations, clinician-approved summaries, diagnoses, and translated transcripts</p>
                </div>
                <button type="button" onClick={loadHistoryAndReports} className="an-btn-secondary">
                    Refresh
                </button>
            </div>

            <div className="card">
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon green">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                                <polyline points="14 2 14 8 20 8" />
                                <line x1="16" y1="13" x2="8" y2="13" />
                                <line x1="16" y1="17" x2="8" y2="17" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">Past Medical Encounters</div>
                            <div className="card-subtitle">
                                {history.length} {history.length === 1 ? "record" : "records"} found in EMR database
                            </div>
                        </div>
                    </div>
                    <span className="status-badge completed">Verified EMR</span>
                </div>

                {/* Multilingual Notice Banner */}
                <div
                    style={{
                        padding: "11px 20px",
                        background: "var(--an-sage-pale)",
                        borderBottom: "1px solid var(--an-border)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: "0.82rem",
                        color: "var(--an-text-strong)",
                        flexWrap: "wrap",
                        gap: "8px",
                    }}
                >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span>🌐</span>
                        <span>
                            <strong>Multilingual Clinical Support:</strong> Open <strong>&quot;🌐 Transcript&quot;</strong> to read your visit dialogue in 9 Indian languages, or <strong>&quot;View Clinical Report&quot;</strong> to export signed medical records.
                        </span>
                    </div>
                    <span className="an-pill forest">Gnani AI Vachana</span>
                </div>

                <div className="card-body" style={{ padding: 0 }}>
                    {loading ? (
                        <div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>
                            Loading your consultation history...
                        </div>
                    ) : history.length === 0 ? (
                        <div style={{ padding: "48px 20px", textAlign: "center", color: "var(--an-muted)" }}>
                            <h3 style={{ margin: "0 0 6px 0", fontSize: "1.08rem", color: "var(--an-forest)" }}>No Past Consultations Yet</h3>
                            <p style={{ margin: 0, fontSize: "0.85rem" }}>
                                Once you finish a consultation with a doctor, your session transcripts and approved clinical summaries will appear here.
                            </p>
                        </div>
                    ) : (
                        <div className="an-table-wrap">
                            <table className="an-table">
                                <thead>
                                    <tr>
                                        <th>Date &amp; Time</th>
                                        <th>Physician</th>
                                        <th>Consultation Reason</th>
                                        <th>Duration</th>
                                        <th>Doctor Report</th>
                                        <th style={{ textAlign: "right" }}>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {history.map((item) => {
                                        const matchedReport = getReportForItem(item);

                                        return (
                                            <tr key={item.id}>
                                                <td style={{ whiteSpace: "nowrap" }}>
                                                    <strong>{formatDate(item.createdAt)}</strong>
                                                </td>
                                                <td>
                                                    <span style={{ fontWeight: 700, color: "var(--an-forest)" }}>{item.doctorName}</span>
                                                </td>
                                                <td style={{ maxWidth: "240px" }}>
                                                    <span style={{ display: "inline-block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "230px" }}>
                                                        {item.reason || "General Medical Consultation"}
                                                    </span>
                                                </td>
                                                <td style={{ whiteSpace: "nowrap" }}>{formatDuration(item.duration)}</td>
                                                <td>
                                                    {matchedReport ? (
                                                        <span className="an-pill green">✓ Approved EMR</span>
                                                    ) : (
                                                        <span className="an-pill slate">In Review</span>
                                                    )}
                                                </td>
                                                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                                    <div style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
                                                        {matchedReport && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setActiveDoctorName(item.doctorName || matchedReport.doctor_name || "Doctor");
                                                                    setActivePatientName(item.patientName || matchedReport.patient_name || patientProfileName || "Patient");
                                                                    setActiveReport(matchedReport);
                                                                }}
                                                                className="an-btn-primary"
                                                                style={{ padding: "6px 12px", fontSize: "0.78rem", background: "var(--an-success)" }}
                                                            >
                                                                View Clinical Report
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedConsultation(item)}
                                                            className="an-btn-secondary"
                                                            style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                                        >
                                                            🌐 Transcript
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {activeReport && user?.id && (
                <ClinicalReportModal
                    report={activeReport}
                    patientName={activePatientName || patientProfileName || "Patient"}
                    doctorName={activeDoctorName || activeReport.doctor_name || "Doctor"}
                    currentUserRole="patient"
                    currentUserId={user.id}
                    onClose={() => setActiveReport(null)}
                />
            )}

            {/* Transcript Modal */}
            {selectedConsultation && (
                <div className="an-modal-backdrop">
                    <div
                        className="card"
                        style={{
                            maxWidth: "700px",
                            width: "100%",
                            maxHeight: "85vh",
                            display: "flex",
                            flexDirection: "column",
                            overflow: "hidden",
                        }}
                    >
                        <div className="card-header" style={{ flexWrap: "wrap", gap: "10px" }}>
                            <div>
                                <h3 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, color: "var(--an-forest)" }}>
                                    Consultation Speech Transcript
                                </h3>
                                <p style={{ margin: "3px 0 0", color: "var(--an-muted)", fontSize: "0.82rem" }}>
                                    Physician: <strong>{selectedConsultation.doctorName}</strong> · {formatDate(selectedConsultation.createdAt)}
                                </p>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                    <label htmlFor="patient-transcript-lang" style={{ fontSize: "0.78rem", color: "var(--an-muted)", fontWeight: 600 }}>
                                        Language:
                                    </label>
                                    <select
                                        id="patient-transcript-lang"
                                        className="an-select"
                                        value={transcriptLang}
                                        onChange={(e) => handleTranscriptLangChange(e.target.value)}
                                        style={{ width: "auto", padding: "5px 10px", fontSize: "0.8rem" }}
                                    >
                                        <option value="en">English (Original)</option>
                                        {SUPPORTED_MULTILINGUAL_LANGUAGES.filter((l) => l.code !== "en").map((l) => (
                                            <option key={l.code} value={l.code}>
                                                {l.native} ({l.label})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedConsultation(null);
                                        setTranscriptLang("en");
                                    }}
                                    style={{ background: "none", border: "none", fontSize: "1.4rem", color: "var(--an-muted)", cursor: "pointer" }}
                                >
                                    ×
                                </button>
                            </div>
                        </div>

                        <div
                            style={{
                                padding: "12px 20px",
                                background: "var(--an-ivory-soft)",
                                borderBottom: "1px solid var(--an-border)",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                gap: "16px",
                                fontSize: "0.82rem",
                                flexWrap: "wrap",
                            }}
                        >
                            <div style={{ display: "flex", gap: "14px", flexWrap: "wrap" }}>
                                <span><span style={{ color: "var(--an-muted)" }}>Duration:</span> <strong>{formatDuration(selectedConsultation.duration)}</strong></span>
                                <span><span style={{ color: "var(--an-muted)" }}>Physician:</span> <strong>{selectedConsultation.doctorName}</strong></span>
                                <span><span style={{ color: "var(--an-muted)" }}>Reason:</span> <strong>{selectedConsultation.reason || "General Consultation"}</strong></span>
                            </div>

                            {transcriptLang !== "en" ? (
                                <span className="an-pill info">
                                    Gnani Translation ({SUPPORTED_MULTILINGUAL_LANGUAGES.find((l) => l.code === transcriptLang)?.label || transcriptLang})
                                </span>
                            ) : (
                                <span className="an-pill slate">Original Speech</span>
                            )}
                        </div>

                        {isTranslatingTranscript && (
                            <div className="an-alert warning" style={{ borderRadius: 0, marginBottom: 0 }}>
                                Translating dialogue log into {SUPPORTED_MULTILINGUAL_LANGUAGES.find((l) => l.code === transcriptLang)?.label}...
                            </div>
                        )}

                        {transcriptTransError && (
                            <div className="an-alert error" style={{ borderRadius: 0, marginBottom: 0 }}>
                                ⚠ Translation failed: {transcriptTransError} (Showing original English transcript)
                            </div>
                        )}

                        <div style={{ padding: "18px 20px", overflowY: "auto", flex: 1, fontSize: "0.88rem", lineHeight: 1.6 }}>
                            {selectedConsultation.transcript ? (
                                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                                    {((transcriptLang !== "en" && transcriptTranslations[selectedConsultation.id || selectedConsultation.roomId]?.[transcriptLang]) || selectedConsultation.transcript)
                                        .split("\n")
                                        .map((line, idx) => {
                                            const isDoctor = line.startsWith("[Dr") || line.startsWith("[Doctor");
                                            return (
                                                <div
                                                    key={idx}
                                                    style={{
                                                        padding: "10px 14px",
                                                        borderRadius: "var(--an-radius-sm)",
                                                        background: isDoctor ? "var(--an-sage-pale)" : "var(--an-terracotta-soft)",
                                                        border: `1px solid ${isDoctor ? "var(--an-sage)" : "rgba(196, 124, 90, 0.35)"}`,
                                                        color: isDoctor ? "var(--an-forest)" : "var(--an-text-strong)",
                                                    }}
                                                >
                                                    {line}
                                                </div>
                                            );
                                        })}
                                </div>
                            ) : (
                                <p style={{ color: "var(--an-muted)", fontStyle: "italic", textAlign: "center", margin: "40px 0" }}>
                                    No speech dialogue was recorded for this session.
                                </p>
                            )}
                        </div>

                        <div
                            style={{
                                padding: "14px 20px",
                                borderTop: "1px solid var(--an-border)",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                background: "var(--an-white)",
                            }}
                        >
                            {selectedConsultation.transcript ? (
                                <button
                                    type="button"
                                    onClick={() => handleCopyTranscript(selectedConsultation.transcript)}
                                    className="an-btn-secondary"
                                    style={{ color: copySuccess ? "var(--an-success)" : undefined }}
                                >
                                    {copySuccess ? "✓ Copied to Clipboard" : "Copy Dialogue Log"}
                                </button>
                            ) : <div />}

                            <button type="button" onClick={() => setSelectedConsultation(null)} className="an-btn-primary">
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
