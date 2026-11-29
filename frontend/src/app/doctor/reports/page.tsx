"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import ClinicalReportModal from "@/components/ClinicalReportModal";
import StructuredNotesEditor from "@/components/StructuredNotesEditor";
import {
    analyzeNoteCompleteness,
    loadDemoConsultations,
    toClinicalReport,
    upsertDemoConsultation,
    type ClinicalNoteStatus,
    type StructuredConsultationNote,
} from "@/lib/demoClinicalData";
import type { ClinicalReport } from "@/lib/consultationService";

function ClinicalReportsContent() {
    const searchParams = useSearchParams();
    const noteIdParam = searchParams.get("noteId");
    const { user } = useAuth();

    const clinicianName =
        user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Attending Clinician";

    const [notes, setNotes] = useState<StructuredConsultationNote[]>([]);
    const [selectedNote, setSelectedNote] = useState<StructuredConsultationNote | null>(null);
    const [statusFilter, setStatusFilter] = useState<"ALL" | ClinicalNoteStatus>("ALL");
    const [isEditing, setIsEditing] = useState(false);
    const [attestConfirmed, setAttestConfirmed] = useState(false);
    const [saveBanner, setSaveBanner] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const [modalReport, setModalReport] = useState<ClinicalReport | null>(null);

    useEffect(() => {
        queueMicrotask(() => {
            const list = loadDemoConsultations();
            setNotes(list);
            if (noteIdParam) {
                const match = list.find((n) => n.id === noteIdParam);
                if (match) {
                    setSelectedNote(match);
                    return;
                }
            }
            if (list.length > 0) {
                setSelectedNote(list[0]);
            }
        });
    }, [noteIdParam]);

    useEffect(() => {
        return () => {
            if (typeof window !== "undefined" && "speechSynthesis" in window) {
                window.speechSynthesis.cancel();
            }
        };
    }, []);

    const filteredNotes = useMemo(() => {
        if (statusFilter === "ALL") return notes;
        return notes.filter((n) => n.status === statusFilter);
    }, [notes, statusFilter]);

    const analysis = useMemo(() => {
        if (!selectedNote) return { missingFields: [], uncertainItems: [] };
        return analyzeNoteCompleteness(selectedNote);
    }, [selectedNote]);

    const handleSelectNote = (note: StructuredConsultationNote) => {
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
            window.speechSynthesis.cancel();
            setIsSpeaking(false);
        }
        setSelectedNote(note);
        setIsEditing(false);
        setAttestConfirmed(false);
        setSaveBanner(null);
    };

    const handleVoiceReadback = () => {
        if (!selectedNote) return;
        if (typeof window === "undefined" || !("speechSynthesis" in window)) {
            setSaveBanner({
                type: "info",
                text: "Browser speech synthesis is unavailable in this environment.",
            });
            return;
        }

        if (isSpeaking) {
            window.speechSynthesis.cancel();
            setIsSpeaking(false);
            return;
        }

        const summarySpeech = [
            `Clinical summary for ${selectedNote.patientName}.`,
            `Status: ${selectedNote.status === "approved" ? "Clinically approved" : "Draft awaiting clinician approval"}.`,
            `Chief complaint: ${selectedNote.chiefComplaint || "Not documented"}.`,
            selectedNote.diagnoses.length > 0
                ? `Diagnoses: ${selectedNote.diagnoses.map((d) => `${d.diagnosis} (${d.source === "clinician_confirmed" ? "confirmed" : "AI suggestion"})`).join(", ")}.`
                : "No diagnoses recorded.",
            `Follow up plan: ${selectedNote.followUpPlan || "Not documented"}.`,
        ].join(" ");

        const utterance = new SpeechSynthesisUtterance(summarySpeech);
        utterance.lang = selectedNote.language || "en-IN";
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
        setIsSpeaking(true);
    };

    const handleSaveChanges = () => {
        if (!selectedNote) return;
        const updatedNote: StructuredConsultationNote = {
            ...selectedNote,
            updatedAt: new Date().toISOString(),
        };
        const updatedList = upsertDemoConsultation(updatedNote);
        setNotes(updatedList);
        setSelectedNote(updatedNote);
        setIsEditing(false);
        setSaveBanner({
            type: "info",
            text: "Changes saved to draft. This report still requires explicit clinician approval before signing.",
        });
    };

    const handleApproveAndSave = () => {
        if (!selectedNote || !attestConfirmed) return;
        const nowIso = new Date().toISOString();
        const approvedNote: StructuredConsultationNote = {
            ...selectedNote,
            status: "approved",
            approvedBy: clinicianName,
            approvedAt: nowIso,
            updatedAt: nowIso,
        };
        const updatedList = upsertDemoConsultation(approvedNote);
        setNotes(updatedList);
        setSelectedNote(approvedNote);
        setIsEditing(false);
        setAttestConfirmed(false);
        setSaveBanner({
            type: "success",
            text: `Report ${approvedNote.id} explicitly approved and signed by ${clinicianName} (local demo session).`,
        });
    };

    const isApproved = selectedNote?.status === "approved";

    return (
        <div style={{ paddingBottom: "40px" }}>
            <div className="an-demo-banner">
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className="an-pill sage">Review &amp; Sign-Off</span>
                    <span>
                        Reports remain unapproved drafts until an authenticated clinician explicitly confirms and signs them.
                    </span>
                </div>
            </div>

            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Clinical Governance</div>
                    <h1>Clinical Reports &amp; Review</h1>
                    <p>Verify structured notes, inspect missing or uncertain fields, and approve finalized EMR documents</p>
                </div>
                <Link href="/doctor/consultation" className="an-btn-primary">
                    + New Consultation
                </Link>
            </div>

            <div className="an-workspace-grid">
                {/* LEFT: Reports Queue */}
                <div className="card">
                    <div className="card-header" style={{ flexDirection: "column", alignItems: "stretch", gap: "10px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <div className="card-title">Reports Queue ({filteredNotes.length})</div>
                            <span className="an-pill slate">Demo</span>
                        </div>
                        <div className="an-chip-group">
                            {[
                                { id: "ALL", label: "All" },
                                { id: "pending_review", label: "Needs Review" },
                                { id: "draft", label: "Drafts" },
                                { id: "approved", label: "Approved" },
                            ].map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setStatusFilter(tab.id as "ALL" | ClinicalNoteStatus)}
                                    className={`an-chip-btn ${statusFilter === tab.id ? "active" : ""}`}
                                    style={{ padding: "4px 10px", fontSize: "0.74rem" }}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="card-body" style={{ padding: "8px" }}>
                        {filteredNotes.length === 0 ? (
                            <div style={{ padding: "24px", textAlign: "center", fontSize: "0.84rem", color: "var(--an-muted)" }}>
                                No clinical reports in this status.
                            </div>
                        ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                {filteredNotes.map((n) => {
                                    const active = selectedNote?.id === n.id;
                                    return (
                                        <button
                                            key={n.id}
                                            type="button"
                                            onClick={() => handleSelectNote(n)}
                                            style={{
                                                textAlign: "left",
                                                padding: "12px",
                                                borderRadius: "var(--an-radius-sm)",
                                                border: `1px solid ${active ? "var(--an-forest)" : "var(--d-border-light)"}`,
                                                borderLeft: `3px solid ${active ? "var(--an-terracotta)" : "transparent"}`,
                                                background: active ? "var(--an-sage-pale)" : "var(--an-white)",
                                                cursor: "pointer",
                                                display: "flex",
                                                flexDirection: "column",
                                                gap: "4px",
                                            }}
                                        >
                                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                                                <strong style={{ fontSize: "0.88rem", color: "var(--an-text-strong)" }}>{n.patientName}</strong>
                                                <span className={`an-pill ${n.status === "approved" ? "green" : n.status === "pending_review" ? "amber" : "slate"}`}>
                                                    {n.status === "approved" ? "Approved" : n.status === "pending_review" ? "Needs Review" : "Draft"}
                                                </span>
                                            </div>
                                            <div style={{ fontSize: "0.78rem", color: "var(--an-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                {n.chiefComplaint || "Untitled consultation"}
                                            </div>
                                            <div style={{ fontSize: "0.72rem", color: "var(--an-muted)" }}>
                                                {new Date(n.date).toLocaleDateString("en-IN")} · {n.id}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* RIGHT: Detailed Review & Approval Sheet */}
                {selectedNote ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                        <div
                            className="card"
                            style={{
                                borderLeft: `4px solid ${isApproved ? "var(--an-success)" : "var(--an-warning)"}`,
                            }}
                        >
                            <div className="card-body">
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
                                    <div>
                                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                            <h2 style={{ margin: 0, fontSize: "1.22rem", fontWeight: 700, color: "var(--an-forest)" }}>
                                                {selectedNote.patientName}
                                            </h2>
                                            {isApproved ? (
                                                <span className="an-pill green">✓ Clinically Approved &amp; Signed</span>
                                            ) : (
                                                <span className="an-pill amber">⚠ NOT CLINICALLY APPROVED — REVIEW REQUIRED</span>
                                            )}
                                        </div>
                                        <p style={{ margin: "5px 0 0", fontSize: "0.81rem", color: "var(--an-muted)" }}>
                                            Report: <code>{selectedNote.id}</code> · Patient: <code>{selectedNote.patientId}</code> · {new Date(selectedNote.date).toLocaleString("en-IN")}
                                        </p>
                                        {isApproved && selectedNote.approvedAt && (
                                            <p style={{ margin: "5px 0 0", fontSize: "0.78rem", color: "var(--an-success)", fontWeight: 600 }}>
                                                Signed by {selectedNote.approvedBy || clinicianName} on {new Date(selectedNote.approvedAt).toLocaleString("en-IN")}
                                            </p>
                                        )}
                                    </div>

                                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                        <button type="button" className="an-btn-secondary" onClick={handleVoiceReadback}>
                                            {isSpeaking ? "⏹ Stop Read-Back" : "🔊 Voice Read-Back"}
                                        </button>
                                        <button
                                            type="button"
                                            className="an-btn-secondary"
                                            onClick={() => setModalReport(toClinicalReport(selectedNote))}
                                        >
                                            🖨 Printable EMR
                                        </button>
                                        {!isApproved && (
                                            <button
                                                type="button"
                                                className="an-btn-terracotta"
                                                onClick={() => setIsEditing((v) => !v)}
                                            >
                                                {isEditing ? "Done Editing" : "✎ Edit Clinical Note"}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {saveBanner && (
                            <div className={`an-alert ${saveBanner.type}`} style={{ marginBottom: 0 }}>
                                <span>{saveBanner.text}</span>
                            </div>
                        )}

                        {/* Missing & Uncertain Information Indicators */}
                        {(analysis.missingFields.length > 0 || analysis.uncertainItems.length > 0) && (
                            <div className="an-two-col">
                                <div className="card" style={{ borderColor: analysis.missingFields.length > 0 ? "var(--an-error-border)" : "var(--an-border)" }}>
                                    <div className="card-header" style={{ padding: "12px 16px", background: analysis.missingFields.length > 0 ? "var(--an-error-light)" : "var(--an-ivory-soft)" }}>
                                        <div className="card-title" style={{ color: analysis.missingFields.length > 0 ? "var(--an-error)" : "var(--an-text-strong)" }}>
                                            Missing Information Indicators ({analysis.missingFields.length})
                                        </div>
                                    </div>
                                    <div className="card-body" style={{ padding: "12px 16px", fontSize: "0.82rem" }}>
                                        {analysis.missingFields.length === 0 ? (
                                            <span style={{ color: "var(--an-success)", fontWeight: 600 }}>All core clinical sections are populated.</span>
                                        ) : (
                                            <ul style={{ margin: 0, paddingLeft: "18px", color: "var(--an-error)", lineHeight: 1.6 }}>
                                                {analysis.missingFields.map((m) => (
                                                    <li key={m}>{m}</li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                </div>

                                <div className="card" style={{ borderColor: analysis.uncertainItems.length > 0 ? "var(--an-warning-border)" : "var(--an-border)" }}>
                                    <div className="card-header" style={{ padding: "12px 16px", background: analysis.uncertainItems.length > 0 ? "var(--an-warning-light)" : "var(--an-ivory-soft)" }}>
                                        <div className="card-title" style={{ color: analysis.uncertainItems.length > 0 ? "var(--an-warning)" : "var(--an-text-strong)" }}>
                                            Uncertain / Unconfirmed Items ({analysis.uncertainItems.length})
                                        </div>
                                    </div>
                                    <div className="card-body" style={{ padding: "12px 16px", fontSize: "0.82rem" }}>
                                        {analysis.uncertainItems.length === 0 ? (
                                            <span style={{ color: "var(--an-success)", fontWeight: 600 }}>All recorded items are clinician-confirmed.</span>
                                        ) : (
                                            <ul style={{ margin: 0, paddingLeft: "18px", color: "var(--an-warning)", lineHeight: 1.6 }}>
                                                {analysis.uncertainItems.map((u, i) => (
                                                    <li key={i}>{u}</li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        <StructuredNotesEditor
                            note={selectedNote}
                            onChange={setSelectedNote}
                            readOnly={!isEditing || isApproved}
                        />

                        {/* Explicit Clinician Approval Bar */}
                        {!isApproved && (
                            <div className="card" style={{ border: "1.5px solid var(--an-forest)", background: "var(--an-sage-pale)" }}>
                                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                                    <label style={{ display: "flex", alignItems: "flex-start", gap: "10px", fontSize: "0.86rem", color: "var(--an-text-strong)", cursor: "pointer" }}>
                                        <input
                                            type="checkbox"
                                            checked={attestConfirmed}
                                            onChange={(e) => setAttestConfirmed(e.target.checked)}
                                            style={{ marginTop: "3px", width: "16px", height: "16px", accentColor: "var(--an-forest)" }}
                                        />
                                        <span>
                                            I confirm that I have reviewed all AI-suggested entries, missing-information flags, diagnoses, and treatment instructions, and take clinical responsibility for approving this record.
                                        </span>
                                    </label>

                                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", flexWrap: "wrap" }}>
                                        <button type="button" className="an-btn-secondary" onClick={handleSaveChanges}>
                                            Save Draft Changes
                                        </button>
                                        <button
                                            type="button"
                                            className="an-btn-primary"
                                            disabled={!attestConfirmed}
                                            onClick={handleApproveAndSave}
                                            style={{ background: attestConfirmed ? "var(--an-success)" : undefined }}
                                        >
                                            ✓ Approve &amp; Save Clinical Report
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="card">
                        <div className="card-body" style={{ textAlign: "center", padding: "40px", color: "var(--an-muted)" }}>
                            Select a report from the queue to inspect and review.
                        </div>
                    </div>
                )}
            </div>

            {modalReport && selectedNote && (
                <ClinicalReportModal
                    report={modalReport}
                    patientName={selectedNote.patientName}
                    doctorName={selectedNote.clinicianName || clinicianName}
                    currentUserRole="doctor"
                    currentUserId={user?.id || "demo-clinician"}
                    onClose={() => setModalReport(null)}
                    onReportApproved={() => {
                        const nowIso = new Date().toISOString();
                        const approved: StructuredConsultationNote = {
                            ...selectedNote,
                            status: "approved",
                            approvedBy: clinicianName,
                            approvedAt: nowIso,
                            updatedAt: nowIso,
                        };
                        const updated = upsertDemoConsultation(approved);
                        setNotes(updated);
                        setSelectedNote(approved);
                    }}
                />
            )}
        </div>
    );
}

export default function ClinicalReportsPage() {
    return (
        <Suspense fallback={<div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>Loading clinical reports...</div>}>
            <ClinicalReportsContent />
        </Suspense>
    );
}
