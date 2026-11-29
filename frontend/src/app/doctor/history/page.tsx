"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import ClinicalReportModal from "@/components/ClinicalReportModal";
import {
    loadDemoConsultations,
    toClinicalReport,
    upsertDemoConsultation,
    type ClinicalNoteStatus,
    type StructuredConsultationNote,
} from "@/lib/demoClinicalData";
import type { ClinicalReport } from "@/lib/consultationService";

export default function DoctorHistoryPage() {
    const { user } = useAuth();
    const [consultations, setConsultations] = useState<StructuredConsultationNote[]>([]);
    const [search, setSearch] = useState("");
    const [dateFilter, setDateFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState<"ALL" | ClinicalNoteStatus>("ALL");

    const [transcriptModalNote, setTranscriptModalNote] = useState<StructuredConsultationNote | null>(null);
    const [activeModalReport, setActiveModalReport] = useState<{ report: ClinicalReport; note: StructuredConsultationNote } | null>(null);
    const [copied, setCopied] = useState(false);

    const clinicianName =
        user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Attending Clinician";

    useEffect(() => {
        queueMicrotask(() => {
            setConsultations(loadDemoConsultations());
        });
    }, []);

    const filteredConsultations = useMemo(() => {
        const q = search.trim().toLowerCase();
        return consultations.filter((c) => {
            if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
            if (dateFilter && !c.date.startsWith(dateFilter)) return false;
            if (!q) return true;
            return (
                c.patientName.toLowerCase().includes(q) ||
                c.patientId.toLowerCase().includes(q) ||
                c.id.toLowerCase().includes(q) ||
                c.chiefComplaint.toLowerCase().includes(q)
            );
        });
    }, [consultations, search, dateFilter, statusFilter]);

    const formatDuration = (secs: number) => {
        if (!secs || secs <= 0) return "< 1 min";
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}m ${s.toString().padStart(2, "0")}s`;
    };

    const handleCopy = (text: string) => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div style={{ paddingBottom: "40px" }}>
            <div className="an-demo-banner">
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className="an-pill sage">Encounter Archive</span>
                    <span>
                        Displaying demonstration consultation logs and session-saved drafts. Live database sync connects in subsequent deployment.
                    </span>
                </div>
            </div>

            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Encounter Log</div>
                    <h1>Consultation History</h1>
                    <p>Search past clinical encounters, inspect transcripts, and access printable EMR reports</p>
                </div>
                <Link href="/doctor/consultation" className="an-btn-primary">
                    + New Consultation
                </Link>
            </div>

            {/* Search & Filters */}
            <div className="card" style={{ marginBottom: "20px" }}>
                <div className="card-body" style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" }}>
                    <div style={{ flex: "1 1 240px" }}>
                        <input
                            type="text"
                            className="an-input"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search by patient name, patient ID, encounter ID, or complaint..."
                            aria-label="Search consultation history"
                        />
                    </div>
                    <div style={{ width: "170px" }}>
                        <input
                            type="date"
                            className="an-input"
                            value={dateFilter}
                            onChange={(e) => setDateFilter(e.target.value)}
                            aria-label="Filter by consultation date"
                        />
                    </div>
                    <div className="an-chip-group" role="group" aria-label="Filter by status">
                        {[
                            { id: "ALL", label: "All" },
                            { id: "approved", label: "Approved" },
                            { id: "pending_review", label: "Pending Review" },
                            { id: "draft", label: "Draft" },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                className={`an-chip-btn ${statusFilter === tab.id ? "active" : ""}`}
                                onClick={() => setStatusFilter(tab.id as "ALL" | ClinicalNoteStatus)}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                    {(search || dateFilter || statusFilter !== "ALL") && (
                        <button
                            type="button"
                            className="an-btn-secondary"
                            style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                            onClick={() => {
                                setSearch("");
                                setDateFilter("");
                                setStatusFilter("ALL");
                            }}
                        >
                            Reset
                        </button>
                    )}
                </div>
            </div>

            {/* History Table */}
            <div className="card">
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon info">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <circle cx="12" cy="12" r="10" />
                                <polyline points="12 6 12 12 16 14" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">Encounters ({filteredConsultations.length})</div>
                            <div className="card-subtitle">Inspect dialogue transcripts, sign clinical notes, or export printable EMRs</div>
                        </div>
                    </div>
                </div>

                <div className="card-body" style={{ padding: 0 }}>
                    {filteredConsultations.length === 0 ? (
                        <div style={{ padding: "40px 20px", textAlign: "center", color: "var(--an-muted)" }}>
                            No consultation records match your search criteria.
                        </div>
                    ) : (
                        <div className="an-table-wrap">
                            <table className="an-table">
                                <thead>
                                    <tr>
                                        <th>Date &amp; Time</th>
                                        <th>Patient</th>
                                        <th>Chief Complaint</th>
                                        <th>Duration</th>
                                        <th>Status</th>
                                        <th style={{ textAlign: "right" }}>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredConsultations.map((c) => (
                                        <tr key={c.id}>
                                            <td style={{ whiteSpace: "nowrap" }}>
                                                <strong>{new Date(c.date).toLocaleDateString("en-IN")}</strong>
                                                <div style={{ fontSize: "0.74rem", color: "var(--an-muted)" }}>
                                                    {new Date(c.date).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                                                </div>
                                            </td>
                                            <td>
                                                <Link
                                                    href={`/doctor/patients/${encodeURIComponent(c.patientId)}`}
                                                    style={{ fontWeight: 700, color: "var(--an-text-strong)", textDecoration: "none" }}
                                                >
                                                    {c.patientName}
                                                </Link>
                                                <div style={{ fontSize: "0.74rem", color: "var(--an-muted)" }}>{c.patientId}</div>
                                            </td>
                                            <td style={{ maxWidth: "280px" }}>
                                                <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                    {c.chiefComplaint || "Untitled clinical encounter"}
                                                </div>
                                            </td>
                                            <td style={{ whiteSpace: "nowrap" }}>{formatDuration(c.durationSeconds)}</td>
                                            <td>
                                                <span className={`an-pill ${c.status === "approved" ? "green" : c.status === "pending_review" ? "amber" : "slate"}`}>
                                                    {c.status === "approved" ? "Approved" : c.status === "pending_review" ? "Pending Review" : "Draft"}
                                                </span>
                                            </td>
                                            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                                <div style={{ display: "inline-flex", gap: "8px" }}>
                                                    <button
                                                        type="button"
                                                        className="an-btn-secondary"
                                                        style={{ padding: "6px 10px", fontSize: "0.76rem" }}
                                                        onClick={() => setTranscriptModalNote(c)}
                                                    >
                                                        Transcript
                                                    </button>
                                                    <Link
                                                        href={`/doctor/reports?noteId=${encodeURIComponent(c.id)}`}
                                                        className="an-btn-secondary"
                                                        style={{ padding: "6px 10px", fontSize: "0.76rem" }}
                                                    >
                                                        {c.status === "approved" ? "Open Review" : "Review & Approve"}
                                                    </Link>
                                                    <button
                                                        type="button"
                                                        className="an-btn-primary"
                                                        style={{ padding: "6px 10px", fontSize: "0.76rem" }}
                                                        onClick={() => setActiveModalReport({ report: toClinicalReport(c), note: c })}
                                                    >
                                                        EMR / PDF
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* Transcript Viewer Modal */}
            {transcriptModalNote && (
                <div
                    className="an-modal-backdrop"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setTranscriptModalNote(null);
                    }}
                >
                    <div className="card" style={{ width: "100%", maxWidth: "680px", maxHeight: "85vh", display: "flex", flexDirection: "column" }}>
                        <div className="card-header">
                            <div>
                                <div className="card-title">Consultation Transcript — {transcriptModalNote.patientName}</div>
                                <div className="card-subtitle">
                                    {new Date(transcriptModalNote.date).toLocaleString("en-IN")} · Language: {transcriptModalNote.language}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setTranscriptModalNote(null)}
                                style={{ background: "none", border: "none", fontSize: "1.4rem", cursor: "pointer", color: "var(--an-muted)" }}
                            >
                                ×
                            </button>
                        </div>
                        <div className="card-body" style={{ overflowY: "auto", flex: 1 }}>
                            {transcriptModalNote.transcript ? (
                                <pre
                                    style={{
                                        margin: 0,
                                        whiteSpace: "pre-wrap",
                                        fontFamily: "inherit",
                                        fontSize: "0.88rem",
                                        lineHeight: 1.7,
                                        color: "var(--an-text-strong)",
                                        background: "var(--an-ivory-soft)",
                                        padding: "16px",
                                        borderRadius: "var(--an-radius-sm)",
                                        border: "1px solid var(--an-border)",
                                    }}
                                >
                                    {transcriptModalNote.transcript}
                                </pre>
                            ) : (
                                <p style={{ color: "var(--an-muted)", fontStyle: "italic" }}>No speech transcript recorded for this encounter.</p>
                            )}
                        </div>
                        <div style={{ padding: "14px 20px", borderTop: "1px solid var(--an-border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            {transcriptModalNote.transcript ? (
                                <button type="button" className="an-btn-secondary" onClick={() => handleCopy(transcriptModalNote.transcript)}>
                                    {copied ? "✓ Copied" : "Copy Transcript"}
                                </button>
                            ) : <div />}
                            <button type="button" className="an-btn-primary" onClick={() => setTranscriptModalNote(null)}>
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {activeModalReport && (
                <ClinicalReportModal
                    report={activeModalReport.report}
                    patientName={activeModalReport.note.patientName}
                    doctorName={activeModalReport.note.clinicianName || clinicianName}
                    currentUserRole="doctor"
                    currentUserId={user?.id || "demo-clinician"}
                    onClose={() => setActiveModalReport(null)}
                    onReportApproved={() => {
                        const nowIso = new Date().toISOString();
                        const approved: StructuredConsultationNote = {
                            ...activeModalReport.note,
                            status: "approved",
                            approvedBy: clinicianName,
                            approvedAt: nowIso,
                            updatedAt: nowIso,
                        };
                        const updated = upsertDemoConsultation(approved);
                        setConsultations(updated);
                    }}
                />
            )}
        </div>
    );
}
