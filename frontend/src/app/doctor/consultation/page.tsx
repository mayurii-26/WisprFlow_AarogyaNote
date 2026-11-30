"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useGnaniVoice } from "@/hooks/useGnaniVoice";
import {
    generateClinicalReport,
    getRegisteredPatients,
    getPatientsByDoctor,
    saveConsultationTranscript,
    saveSessionLocally,
    type RegisteredPatient,
    type SessionRecord,
} from "@/lib/consultationService";

// ─── Types ───────────────────────────────────────────────────────────────────

type Step = "patient" | "recording" | "report";
type VoiceState = "idle" | "connecting" | "recording" | "transcribing" | "done" | "error";

/** Locally-registered patient (not yet in Supabase) */
interface LocalPatient {
    _local: true;
    id: string;
    name: string;
    age: number;
    gender: string;
    phone: string;
}

type AnyPatient = RegisteredPatient | LocalPatient;

const LANGUAGE_OPTIONS = [
    { code: "en-IN", label: "English" },
    { code: "hi-IN", label: "Hindi" },
    { code: "mr-IN", label: "Marathi" },
] as const;

const LOCAL_PATIENTS_KEY = "an_local_patients_v1";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isLocal(p: AnyPatient): p is LocalPatient {
    return (p as LocalPatient)._local === true;
}

function formatDuration(secs: number): string {
    const m = Math.floor(secs / 60).toString().padStart(2, "0");
    const s = (secs % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
}

function downloadText(content: string, filename: string) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function getLocalPatientsKey(docId?: string): string {
    return docId ? `an_local_patients_v2_${docId}` : "an_local_patients_v2";
}

function loadLocalPatients(docId?: string): LocalPatient[] {
    if (typeof window === "undefined" || !docId) return [];
    try {
        const key = getLocalPatientsKey(docId);
        return JSON.parse(localStorage.getItem(key) || "[]");
    } catch { return []; }
}

function saveLocalPatients(list: LocalPatient[], docId?: string) {
    if (typeof window === "undefined" || !docId) return;
    try {
        const key = getLocalPatientsKey(docId);
        localStorage.setItem(key, JSON.stringify(list));
    } catch { }
}

function patientDisplayName(p: AnyPatient): string {
    if (isLocal(p)) return `${p.name} · ${p.age}y ${p.gender}`;
    return p.name;
}

// ─── Main Content ─────────────────────────────────────────────────────────────

function ConsultationContent() {
    const searchParams = useSearchParams();
    const queryPatientId = searchParams.get("patient_id") || "";
    const { user } = useAuth();

    const clinicianName =
        user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Attending Clinician";

    // ── State ─────────────────────────────────────────────────────────────────

    const [step, setStep] = useState<Step>("patient");

    // Patients
    const [dbPatients, setDbPatients] = useState<RegisteredPatient[]>([]);
    const [localPatients, setLocalPatients] = useState<LocalPatient[]>([]);
    const [patientsLoading, setPatientsLoading] = useState(false);
    const [patientsError, setPatientsError] = useState<string | null>(null);
    const [selected, setSelected] = useState<AnyPatient | null>(null);
    const [search, setSearch] = useState("");

    // Recording
    const [lang, setLang] = useState<"en-IN" | "hi-IN" | "mr-IN">("en-IN");
    const [voiceState, setVoiceState] = useState<VoiceState>("idle");
    const [recordingSecs, setRecordingSecs] = useState(0);
    const [transcript, setTranscript] = useState("");
    const [roomId] = useState(() => `AN-${Date.now().toString().slice(-8)}`);
    const timerRef = useRef<NodeJS.Timeout | null>(null);

    // Report
    const [report, setReport] = useState<any>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [genError, setGenError] = useState<string | null>(null);

    // ── Load all registered patients from Supabase ────────────────────────────

    useEffect(() => {
        if (!user?.id) return;
        setPatientsLoading(true);
        setPatientsError(null);
        getRegisteredPatients(user.id)
            .then((data) => {
                setDbPatients(data);
                // If URL carries a patient_id, pre-select if found
                if (queryPatientId) {
                    const found = data.find((p) => p.id === queryPatientId);
                    if (found) setSelected(found);
                }
            })
            .catch(() => setPatientsError("Could not load registered patients. Check connection."))
            .finally(() => setPatientsLoading(false));

        // Load locally-registered patients scoped to this doctor
        const localList = loadLocalPatients(user.id);
        setLocalPatients(localList);
        if (queryPatientId) {
            const foundLocal = localList.find((p) => p.id === queryPatientId);
            if (foundLocal) setSelected(foundLocal);
        }
    }, [user?.id, queryPatientId]);

    // All patients merged and deduplicated by unique ID (database records take priority)
    const allPatients: AnyPatient[] = useMemo(() => {
        const map = new Map<string, AnyPatient>();
        for (const p of localPatients) {
            if (p && p.id) map.set(p.id, p);
        }
        for (const p of dbPatients) {
            if (p && p.id) map.set(p.id, p);
        }
        return Array.from(map.values());
    }, [dbPatients, localPatients]);

    // Filtered by search
    const filteredPatients = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return allPatients;
        return allPatients.filter((p) =>
            p.name.toLowerCase().includes(q) ||
            p.id.toLowerCase().includes(q)
        );
    }, [allPatients, search]);

    // ── Voice recording ───────────────────────────────────────────────────────

    const handleTranscript = useCallback((text: string) => {
        if (!text.trim()) return;
        setTranscript((prev) => {
            const trimmed = text.trim();
            if (!prev) return trimmed;
            if (prev.includes(trimmed)) return prev;
            return `${prev}\n${trimmed}`;
        });
        setVoiceState("done");
    }, []);

    const { isListening, interimText, error: sttError, startListening, stopListening } =
        useGnaniVoice({
            defaultLanguage: lang,
            onTranscript: handleTranscript,
            onError: () => setVoiceState("error"),
        });

    useEffect(() => { if (isListening) setVoiceState("recording"); }, [isListening]);
    useEffect(() => {
        if (interimText === "Transcribing...") setVoiceState("transcribing");
    }, [interimText]);
    useEffect(() => { if (sttError) setVoiceState("error"); }, [sttError]);

    useEffect(() => {
        if (voiceState === "recording") {
            timerRef.current = setInterval(() => setRecordingSecs((s) => s + 1), 1000);
        } else {
            if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        }
        return () => { if (timerRef.current) clearInterval(timerRef.current); };
    }, [voiceState]);

    // ── Handlers ──────────────────────────────────────────────────────────────

    const handleStartRecording = async () => {
        setVoiceState("connecting");
        setTranscript("");
        await startListening(lang);
    };

    const handleStopRecording = () => {
        setVoiceState("transcribing");
        stopListening();
    };

    const handleGenerateReport = async () => {
        if (!selected || !transcript.trim()) return;
        setIsGenerating(true);
        setGenError(null);

        const patientId = isLocal(selected) ? "" : selected.id;
        const sessionRecord: SessionRecord = {
            roomId,
            doctorId: user?.id || "demo",
            patientId: patientId || selected.id,
            patientName: selected.name,
            doctorName: clinicianName,
            transcript,
            durationSecs: recordingSecs,
            createdAt: new Date().toISOString(),
        };

        // Save transcript to Supabase regardless of AI report outcome
        if (user?.id) {
            saveConsultationTranscript(roomId, user.id, selected.id || "", transcript, recordingSecs, selected.name)
                .catch(() => {});
        }

        try {
            const res = await generateClinicalReport({
                roomId,
                doctorId: user?.id || "demo",
                patientId: patientId || selected.id,
                transcript,
                patientName: selected.name,
                doctorName: clinicianName,
            });
            if (res.success && res.report) {
                if (selected.name) res.report.patient_name = selected.name;
                if (clinicianName) res.report.doctor_name = clinicianName;
                sessionRecord.report = res.report;
                saveSessionLocally(sessionRecord);
                setReport(res.report);
                setStep("report");
            } else {
                // Save without report so transcript still appears in history
                saveSessionLocally(sessionRecord);
                setGenError(res.error || "Could not generate report. You can still download the raw transcript.");
            }
        } catch {
            saveSessionLocally(sessionRecord);
            setGenError("Backend unreachable. You can still download the raw transcript.");
        } finally {
            setIsGenerating(false);
        }
    };

    const handleDownloadReport = () => {
        if (!report || !selected) return;
        const html = buildReportHTML(report, selected, clinicianName, recordingSecs);
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const win = window.open(url, "_blank");
        if (win) {
            win.onload = () => { win.print(); URL.revokeObjectURL(url); };
        }
    };

    const handleDownloadTranscript = () => {
        if (!selected) return;
        const date = new Date().toLocaleDateString("en-IN");
        const content = [
            "CONSULTATION TRANSCRIPT",
            "─────────────────────────────────────────",
            `Patient   : ${selected.name} (${selected.id})`,
            `Doctor    : ${clinicianName}`,
            `Date      : ${date}`,
            `Duration  : ${formatDuration(recordingSecs)}`,
            `Language  : ${LANGUAGE_OPTIONS.find((l) => l.code === lang)?.label}`,
            "─────────────────────────────────────────",
            "",
            transcript || "[No transcript captured]",
        ].join("\n");
        downloadText(content, `transcript_${selected.name.replace(/\s+/g, "_")}_${Date.now()}.txt`);
    };

    const resetAll = () => {
        setStep("patient");
        setSelected(null);
        setTranscript("");
        setReport(null);
        setRecordingSecs(0);
        setVoiceState("idle");
        setGenError(null);
        setSearch("");
    };

    // ── Render ────────────────────────────────────────────────────────────────

    return (
        <div style={{ minHeight: "100vh", background: "var(--an-ivory)", padding: "32px 24px", display: "flex", flexDirection: "column", gap: "24px" }}>

            {/* Page header */}
            <div>
                <h1 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700, color: "var(--an-forest)" }}>
                    New Consultation
                </h1>
                <p style={{ margin: "4px 0 0", color: "var(--an-muted)", fontSize: "0.9rem" }}>
                    {step === "patient" && "Select an existing registered patient to begin consultation."}
                    {step === "recording" && `Recording consultation for ${selected?.name}.`}
                    {step === "report" && "Consultation complete — download the report or transcript."}
                </p>
            </div>

            {/* Step indicator */}
            <StepIndicator current={step} />

            {/* ── Step 1: Patient ── */}
            {step === "patient" && (
                <div style={{ maxWidth: "560px" }}>
                    <div style={cardStyle}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "16px", flexWrap: "wrap", gap: "8px" }}>
                            <div>
                                <h2 style={cardTitleStyle}>Select Registered Patient</h2>
                                <p style={{ margin: "3px 0 0", color: "var(--an-muted)", fontSize: "0.82rem" }}>
                                    Patients must be added in the Patient Directory before consultation
                                </p>
                            </div>
                            <Link
                                href="/doctor/patients"
                                style={{
                                    fontSize: "0.82rem",
                                    color: "var(--an-forest)",
                                    textDecoration: "none",
                                    fontWeight: 600,
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "4px",
                                    padding: "5px 10px",
                                    borderRadius: "var(--an-radius-sm)",
                                    border: "1px dashed var(--an-border)",
                                    background: "rgba(26, 77, 46, 0.04)",
                                }}
                            >
                                + Add Patient in Directory →
                            </Link>
                        </div>

                        {patientsLoading ? (
                            <div style={{ color: "var(--an-muted)", fontSize: "0.86rem", padding: "24px 0", textAlign: "center" }}>
                                Loading registered patients…
                            </div>
                        ) : patientsError ? (
                            <div style={{ color: "var(--an-error)", fontSize: "0.84rem", marginBottom: "10px" }}>
                                {patientsError}
                            </div>
                        ) : allPatients.length === 0 ? (
                            <div style={{ textAlign: "center", padding: "28px 16px", color: "var(--an-muted)" }}>
                                <p style={{ margin: "0 0 14px", fontSize: "0.88rem" }}>
                                    No registered patients found. Go to the Patient Directory to add a patient.
                                </p>
                                <Link
                                    href="/doctor/patients"
                                    className="an-btn-primary"
                                    style={{ display: "inline-block", fontSize: "0.82rem", padding: "8px 16px" }}
                                >
                                    Go to Patient Directory →
                                </Link>
                            </div>
                        ) : (
                            <>
                                {/* Search within patients */}
                                <input
                                    className="an-input"
                                    type="text"
                                    placeholder="Search registered patients by name or ID…"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    style={{ marginBottom: "12px" }}
                                />

                                {/* Patient list */}
                                <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "280px", overflowY: "auto" }}>
                                    {filteredPatients.length === 0 ? (
                                        <div style={{ color: "var(--an-muted)", fontSize: "0.84rem", padding: "16px 0", textAlign: "center" }}>
                                            No registered patients match "{search}".
                                        </div>
                                    ) : (
                                        filteredPatients.map((p) => (
                                            <button
                                                key={p.id}
                                                type="button"
                                                onClick={() => setSelected(p)}
                                                style={{
                                                    display: "flex",
                                                    justifyContent: "space-between",
                                                    alignItems: "center",
                                                    padding: "10px 14px",
                                                    border: `1px solid ${selected?.id === p.id ? "var(--an-forest)" : "var(--an-border)"}`,
                                                    borderRadius: "var(--an-radius-sm)",
                                                    background: selected?.id === p.id ? "var(--an-sage-pale)" : "var(--an-white)",
                                                    cursor: "pointer",
                                                    textAlign: "left",
                                                    transition: "all 0.15s",
                                                }}
                                            >
                                                <div>
                                                    <div style={{ fontWeight: 600, color: "var(--an-text-strong)", fontSize: "0.9rem" }}>
                                                        {p.name}
                                                    </div>
                                                    <div style={{ color: "var(--an-muted)", fontSize: "0.76rem", marginTop: "1px" }}>
                                                        {isLocal(p)
                                                            ? `${p.age}y · ${p.gender} · Local session`
                                                            : p.phone ? `Phone: ${p.phone}` : `ID: ${p.id.slice(0, 12)}…`}
                                                    </div>
                                                </div>
                                                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                                    {selected?.id === p.id && (
                                                        <span style={{ color: "var(--an-forest)", fontSize: "1rem", fontWeight: 700 }}>✓</span>
                                                    )}
                                                </div>
                                            </button>
                                        ))
                                    )}
                                </div>

                                {selected && (
                                    <div
                                        style={{
                                            marginTop: "14px",
                                            padding: "10px 14px",
                                            borderRadius: "var(--an-radius-sm)",
                                            background: "rgba(26, 77, 46, 0.06)",
                                            border: "1px solid rgba(26, 77, 46, 0.15)",
                                            fontSize: "0.84rem",
                                            display: "flex",
                                            justifyContent: "space-between",
                                            alignItems: "center",
                                        }}
                                    >
                                        <div>
                                            Selected: <strong>{selected.name}</strong>
                                            {selected.phone && <span style={{ color: "var(--an-muted)", marginLeft: "8px" }}>({selected.phone})</span>}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setSelected(null)}
                                            style={{
                                                background: "none",
                                                border: "none",
                                                color: "var(--an-muted)",
                                                cursor: "pointer",
                                                fontSize: "0.78rem",
                                                textDecoration: "underline",
                                            }}
                                        >
                                            Change
                                        </button>
                                    </div>
                                )}

                                <button
                                    type="button"
                                    className="an-btn-primary"
                                    disabled={!selected}
                                    style={{ marginTop: "16px", width: "100%", opacity: selected ? 1 : 0.45 }}
                                    onClick={() => setStep("recording")}
                                >
                                    Start Consultation →
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* ── Step 2: Recording ── */}
            {step === "recording" && selected && (
                <div style={{ maxWidth: "600px", display: "flex", flexDirection: "column", gap: "16px" }}>
                    {/* Mic card */}
                    <div style={{ ...cardStyle, textAlign: "center" }}>
                        <div style={{ marginBottom: "12px" }}>
                            <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--an-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                                {selected.name}
                            </span>
                        </div>

                        <button
                            type="button"
                            onClick={voiceState === "recording" ? handleStopRecording : handleStartRecording}
                            disabled={voiceState === "connecting" || voiceState === "transcribing"}
                            style={{
                                width: "80px",
                                height: "80px",
                                borderRadius: "50%",
                                border: "none",
                                cursor: (voiceState === "connecting" || voiceState === "transcribing") ? "wait" : "pointer",
                                background: voiceState === "recording" ? "#DC2626" : (voiceState === "transcribing" ? "#D97706" : "var(--an-forest)"),
                                color: "#fff",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                boxShadow: voiceState === "recording"
                                    ? "0 0 0 10px rgba(220,38,38,0.12)"
                                    : (voiceState === "transcribing" ? "0 0 0 8px rgba(217,119,6,0.15)" : "0 4px 16px rgba(23,63,53,0.3)"),
                                transition: "all 0.2s ease",
                            }}
                            aria-label={voiceState === "recording" ? "Stop recording" : "Start recording"}
                        >
                            {voiceState === "transcribing" ? (
                                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: "spin 1s linear infinite" }}>
                                    <line x1="12" y1="2" x2="12" y2="6"></line>
                                    <line x1="12" y1="18" x2="12" y2="22"></line>
                                    <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line>
                                    <line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line>
                                    <line x1="2" y1="12" x2="6" y2="12"></line>
                                    <line x1="18" y1="12" x2="22" y2="12"></line>
                                    <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line>
                                    <line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line>
                                </svg>
                            ) : voiceState === "recording" ? (
                                <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
                                    <rect x="5" y="5" width="14" height="14" rx="2" />
                                </svg>
                            ) : (
                                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                                    <path d="M19 10v2a7 7 0 01-14 0v-2" />
                                    <line x1="12" y1="19" x2="12" y2="23" />
                                    <line x1="8" y1="23" x2="16" y2="23" />
                                </svg>
                            )}
                        </button>

                        <div style={{ marginTop: "14px", fontSize: "0.95rem", fontWeight: 600, color: voiceState === "recording" ? "#DC2626" : (voiceState === "transcribing" ? "#D97706" : "var(--an-forest)") }}>
                            {voiceState === "idle" && "Tap to start recording"}
                            {voiceState === "connecting" && "Connecting…"}
                            {voiceState === "recording" && `Recording · ${formatDuration(recordingSecs)} (Tap to stop)`}
                            {voiceState === "transcribing" && "Transcribing & identifying Doctor/Patient speakers…"}
                            {voiceState === "done" && `Transcript ready · Recorded ${formatDuration(recordingSecs)}`}
                            {voiceState === "error" && (
                                <span style={{ color: "#DC2626" }}>
                                    ⚠️ {sttError || "Recording stopped"}
                                </span>
                            )}
                        </div>

                        {voiceState === "error" && (
                            <div style={{ marginTop: "10px", padding: "8px 14px", borderRadius: "8px", background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#DC2626", fontSize: "0.85rem", textAlign: "center" }}>
                                {sttError?.toLowerCase().includes("key") ? (
                                    <><strong>Key Missing:</strong> {sttError} You can type or paste the consultation dialogue directly below.</>
                                ) : (
                                    <>⚠️ {sttError || "Speech transcription issue. You can type or paste the consultation dialogue directly below."}</>
                                )}
                            </div>
                        )}

                        {voiceState !== "recording" && voiceState !== "transcribing" && (
                            <div style={{ marginTop: "14px", display: "flex", justifyContent: "center", gap: "8px" }}>
                                {LANGUAGE_OPTIONS.map((l) => (
                                    <button
                                        key={l.code}
                                        type="button"
                                        onClick={() => setLang(l.code)}
                                        style={{
                                            padding: "5px 14px",
                                            borderRadius: "20px",
                                            border: `1px solid ${lang === l.code ? "var(--an-forest)" : "var(--an-border)"}`,
                                            background: lang === l.code ? "var(--an-forest)" : "transparent",
                                            color: lang === l.code ? "#fff" : "var(--an-muted)",
                                            fontSize: "0.8rem",
                                            fontWeight: 500,
                                            cursor: "pointer",
                                            transition: "all 0.15s",
                                        }}
                                    >
                                        {l.label}
                                    </button>
                                ))}
                            </div>
                        )}

                        {interimText && voiceState === "recording" && (
                            <div style={{ marginTop: "12px", fontSize: "0.84rem", color: "var(--an-muted)", fontStyle: "italic" }}>
                                {interimText}
                            </div>
                        )}
                    </div>

                    {/* Transcript */}
                    <div style={cardStyle}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <h2 style={cardTitleStyle}>Consultation Transcript</h2>
                                {voiceState === "transcribing" && (
                                    <span style={{ fontSize: "0.72rem", background: "rgba(217,119,6,0.12)", color: "#b45309", padding: "2px 8px", borderRadius: "10px", fontWeight: 600 }}>
                                        ⏳ AI Processing Dialogue…
                                    </span>
                                )}
                                {voiceState === "done" && transcript.trim() && (
                                    <span style={{ fontSize: "0.72rem", background: "rgba(16,185,129,0.12)", color: "#059669", padding: "2px 8px", borderRadius: "10px", fontWeight: 600 }}>
                                        ✓ Diarized by Speaker
                                    </span>
                                )}
                            </div>
                            <span style={{ fontSize: "0.78rem", color: "var(--an-muted)" }}>
                                {transcript.trim().split(/\s+/).filter(Boolean).length} words
                            </span>
                        </div>

                        {voiceState === "transcribing" ? (
                            <div
                                style={{
                                    padding: "36px 20px",
                                    textAlign: "center",
                                    background: "var(--an-ivory-soft)",
                                    borderRadius: "var(--an-radius-sm)",
                                    border: "1px dashed var(--an-border)",
                                    display: "flex",
                                    flexDirection: "column",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    minHeight: "180px",
                                }}
                            >
                                <div
                                    style={{
                                        width: "36px",
                                        height: "36px",
                                        marginBottom: "14px",
                                        border: "3px solid rgba(23,63,53,0.15)",
                                        borderTopColor: "var(--an-forest)",
                                        borderRadius: "50%",
                                        animation: "spin 1s linear infinite",
                                    }}
                                />
                                <div style={{ fontWeight: 700, color: "var(--an-forest)", fontSize: "0.95rem" }}>
                                    Transcribing & Attributing Speakers…
                                </div>
                                <div style={{ fontSize: "0.82rem", color: "var(--an-muted)", marginTop: "6px", maxWidth: "400px", lineHeight: 1.5 }}>
                                    AI is processing the consultation audio and separating dialogue into Doctor and Patient speaker turns.
                                </div>
                            </div>
                        ) : (
                            <textarea
                                className="an-textarea"
                                rows={7}
                                value={transcript}
                                onChange={(e) => setTranscript(e.target.value)}
                                placeholder="Diarized consultation transcript will appear here after recording ([Doctor]: ... / [Patient]: ...), or type manually…"
                                style={{ lineHeight: 1.65, background: "var(--an-ivory-soft)", fontSize: "0.88rem" }}
                            />
                        )}
                    </div>

                    {genError && (
                        <div style={{ padding: "10px 14px", background: "var(--an-error-light)", border: "1px solid var(--an-error-border)", borderRadius: "var(--an-radius-sm)", fontSize: "0.84rem", color: "var(--an-error)" }}>
                            {genError}
                        </div>
                    )}

                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                        <button type="button" style={ghostBtnStyle} onClick={() => { setStep("patient"); setVoiceState("idle"); setRecordingSecs(0); }}>
                            ← Back
                        </button>
                        <button
                            type="button"
                            className="an-btn-secondary"
                            onClick={handleDownloadTranscript}
                            disabled={!transcript.trim()}
                            style={{ opacity: transcript.trim() ? 1 : 0.45 }}
                        >
                            ↓ Save Raw Transcript
                        </button>
                        <button
                            type="button"
                            className="an-btn-primary"
                            onClick={handleGenerateReport}
                            disabled={isGenerating || voiceState === "transcribing" || !transcript.trim()}
                            style={{ opacity: (!transcript.trim() || voiceState === "transcribing") ? 0.45 : 1 }}
                        >
                            {isGenerating ? "Generating…" : "Generate Report →"}
                        </button>
                    </div>
                </div>
            )}

            {/* ── Step 3: Report ── */}
            {step === "report" && report && selected && (
                <ReportView
                    report={report}
                    patient={selected}
                    clinicianName={clinicianName}
                    recordingSecs={recordingSecs}
                    transcript={transcript}
                    onDownloadReport={handleDownloadReport}
                    onDownloadTranscript={handleDownloadTranscript}
                    onNewConsultation={resetAll}
                />
            )}
        </div>
    );
}

// ─── Step Indicator ───────────────────────────────────────────────────────────

function StepIndicator({ current }: { current: Step }) {
    const steps: { id: Step; label: string }[] = [
        { id: "patient", label: "Patient" },
        { id: "recording", label: "Consultation" },
        { id: "report", label: "Report" },
    ];
    const idx = steps.findIndex((s) => s.id === current);
    return (
        <div style={{ display: "flex", alignItems: "center" }}>
            {steps.map((s, i) => (
                <div key={s.id} style={{ display: "flex", alignItems: "center" }}>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
                        <div style={{
                            width: "28px",
                            height: "28px",
                            borderRadius: "50%",
                            background: i <= idx ? "var(--an-forest)" : "var(--an-border)",
                            color: i <= idx ? "#fff" : "var(--an-muted)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "0.78rem",
                            fontWeight: 700,
                            transition: "all 0.2s",
                        }}>
                            {i < idx ? "✓" : i + 1}
                        </div>
                        <span style={{ fontSize: "0.74rem", color: i <= idx ? "var(--an-forest)" : "var(--an-muted)", fontWeight: i === idx ? 600 : 400 }}>
                            {s.label}
                        </span>
                    </div>
                    {i < steps.length - 1 && (
                        <div style={{
                            width: "60px",
                            height: "2px",
                            background: i < idx ? "var(--an-forest)" : "var(--an-border)",
                            margin: "0 4px",
                            marginBottom: "16px",
                            transition: "background 0.2s",
                        }} />
                    )}
                </div>
            ))}
        </div>
    );
}

// ─── Report View ──────────────────────────────────────────────────────────────

interface ReportViewProps {
    report: any;
    patient: AnyPatient;
    clinicianName: string;
    recordingSecs: number;
    transcript: string;
    onDownloadReport: () => void;
    onDownloadTranscript: () => void;
    onNewConsultation: () => void;
}

function ReportView({ report, patient, clinicianName, recordingSecs, transcript, onDownloadReport, onDownloadTranscript, onNewConsultation }: ReportViewProps) {
    const date = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

    return (
        <div style={{ maxWidth: "760px", display: "flex", flexDirection: "column", gap: "20px" }}>
            <div style={{ padding: "14px 18px", background: "var(--an-success-light)", border: "1px solid var(--an-success-border)", borderRadius: "var(--an-radius-sm)", display: "flex", alignItems: "center", gap: "10px" }}>
                <span style={{ fontSize: "1.3rem" }}>✓</span>
                <div>
                    <div style={{ fontWeight: 600, color: "var(--an-success)", fontSize: "0.92rem" }}>Report ready</div>
                    <div style={{ color: "var(--an-muted)", fontSize: "0.82rem" }}>
                        {patient.name} · {date} · {formatDuration(recordingSecs)}
                    </div>
                </div>
            </div>

            <div style={cardStyle}>
                <ReportPreview report={report} patient={patient} clinicianName={clinicianName} />
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button type="button" className="an-btn-primary" onClick={onDownloadReport}>
                    ↓ Download Report (PDF)
                </button>
                <button
                    type="button"
                    className="an-btn-secondary"
                    onClick={onDownloadTranscript}
                    disabled={!transcript.trim()}
                >
                    ↓ Download Raw Transcript
                </button>
                <button type="button" style={ghostBtnStyle} onClick={onNewConsultation}>
                    + New Consultation
                </button>
            </div>
        </div>
    );
}

// ─── Report Preview ───────────────────────────────────────────────────────────

function ReportPreview({ report, patient, clinicianName }: { report: any; patient: AnyPatient; clinicianName: string }) {
    const date = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

    const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
        <div style={{ marginBottom: "18px" }}>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--an-forest)", borderBottom: "1px solid var(--an-border)", paddingBottom: "4px", marginBottom: "8px" }}>
                {title}
            </div>
            <div style={{ fontSize: "0.88rem", color: "var(--an-text)", lineHeight: 1.6 }}>
                {children}
            </div>
        </div>
    );

    const symptoms: any[] = report.symptoms || [];
    const diagnoses: any[] = report.diagnosis_suggestions || [];
    const icd: any[] = report.icd_10_codes || [];
    const meds: any[] = report.treatment_plan?.medications_structured ||
        (report.treatment_plan?.medications || []).map((m: any) => ({ medication: typeof m === "string" ? m : m.medication }));
    const investigations: string[] = report.treatment_plan?.investigations || [];

    const ageGender = isLocal(patient)
        ? `${(patient as LocalPatient).age} yrs · ${(patient as LocalPatient).gender}`
        : (patient as RegisteredPatient).phone || "—";

    return (
        <div style={{ padding: "4px 2px" }}>
            <div style={{ marginBottom: "20px", paddingBottom: "14px", borderBottom: "2px solid var(--an-forest)" }}>
                <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--an-muted)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "4px" }}>AarogyaNote</div>
                <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--an-forest)" }}>Clinical Consultation Report</div>
                <div style={{ fontSize: "0.82rem", color: "var(--an-muted)", marginTop: "4px" }}>
                    {patient.name} · Dr. {clinicianName} · {date}
                </div>
            </div>

            <Section title="Patient">
                <div style={{ fontSize: "0.86rem" }}>
                    <div><span style={{ color: "var(--an-muted)", minWidth: "120px", display: "inline-block" }}>Name</span> <strong>{patient.name}</strong></div>
                    <div><span style={{ color: "var(--an-muted)", minWidth: "120px", display: "inline-block" }}>ID</span> {patient.id}</div>
                    <div><span style={{ color: "var(--an-muted)", minWidth: "120px", display: "inline-block" }}>{isLocal(patient) ? "Age / Gender" : "Phone"}</span> {ageGender}</div>
                </div>
            </Section>

            {report.chief_complaint && (
                <Section title="Chief Complaint">
                    <p style={{ margin: 0 }}>{report.chief_complaint}</p>
                </Section>
            )}

            {report.summary && (
                <Section title="Summary">
                    <p style={{ margin: 0 }}>{report.summary}</p>
                </Section>
            )}

            {symptoms.length > 0 && (
                <Section title="Symptoms">
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
                        <thead>
                            <tr>
                                {["Symptom", "Duration", "Severity"].map((h) => (
                                    <th key={h} style={{ textAlign: "left", padding: "5px 8px", background: "var(--an-sage-pale)", color: "var(--an-forest)", fontWeight: 600, borderBottom: "1px solid var(--an-border)", fontSize: "0.76rem" }}>
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {symptoms.map((s, i) => (
                                <tr key={i} style={{ borderBottom: "1px solid var(--an-border)" }}>
                                    <td style={{ padding: "5px 8px" }}>{s.symptom || s.name}</td>
                                    <td style={{ padding: "5px 8px", color: "var(--an-muted)" }}>{s.duration || "—"}</td>
                                    <td style={{ padding: "5px 8px", color: "var(--an-muted)" }}>{s.severity || "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </Section>
            )}

            {diagnoses.length > 0 && (
                <Section title="Diagnosis">
                    {diagnoses.map((d, i) => (
                        <div key={i} style={{ marginBottom: "6px" }}>
                            <span style={{ fontWeight: 600 }}>{d.diagnosis}</span>
                            {icd[i] && <span style={{ marginLeft: "8px", fontSize: "0.78rem", color: "var(--an-muted)", fontFamily: "monospace" }}>ICD-10: {icd[i].code}</span>}
                            {d.supporting_evidence && <div style={{ color: "var(--an-muted)", fontSize: "0.82rem", marginTop: "2px" }}>{d.supporting_evidence}</div>}
                        </div>
                    ))}
                </Section>
            )}

            {meds.length > 0 && (
                <Section title="Medications">
                    {meds.map((m: any, i: number) => (
                        <div key={i} style={{ marginBottom: "4px" }}>
                            <span style={{ fontWeight: 600 }}>{m.medication}</span>
                            {(m.dosage || m.frequency) && (
                                <span style={{ color: "var(--an-muted)", fontSize: "0.82rem", marginLeft: "8px" }}>
                                    {[m.dosage, m.frequency, m.duration].filter(Boolean).join(" · ")}
                                </span>
                            )}
                        </div>
                    ))}
                </Section>
            )}

            {investigations.length > 0 && (
                <Section title="Investigations">
                    <ul style={{ margin: 0, paddingLeft: "18px" }}>
                        {investigations.map((inv, i) => <li key={i}>{inv}</li>)}
                    </ul>
                </Section>
            )}

            {report.treatment_plan?.follow_up && (
                <Section title="Follow-up">
                    <p style={{ margin: 0 }}>{report.treatment_plan.follow_up}</p>
                </Section>
            )}

            {report.treatment_plan?.emergency_warnings && (
                <Section title="⚠ Red Flags">
                    <p style={{ margin: 0, color: "var(--an-error)", fontWeight: 500 }}>
                        {report.treatment_plan.emergency_warnings}
                    </p>
                </Section>
            )}
        </div>
    );
}

// ─── Shared Styles ────────────────────────────────────────────────────────────

const cardStyle: React.CSSProperties = {
    background: "var(--an-white)",
    borderRadius: "var(--an-radius)",
    border: "1px solid var(--an-border)",
    padding: "20px 22px",
    boxShadow: "var(--an-shadow-sm)",
};

const cardTitleStyle: React.CSSProperties = {
    margin: 0,
    fontSize: "1rem",
    fontWeight: 700,
    color: "var(--an-forest)",
};

const ghostBtnStyle: React.CSSProperties = {
    padding: "8px 16px",
    borderRadius: "var(--an-radius-sm)",
    border: "1px solid var(--an-border)",
    background: "transparent",
    color: "var(--an-text)",
    fontSize: "0.86rem",
    fontWeight: 500,
    cursor: "pointer",
};

// ─── PDF Report HTML ──────────────────────────────────────────────────────────

function buildReportHTML(report: any, patient: AnyPatient, clinicianName: string, durationSecs: number): string {
    const date = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
    const time = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    const duration = formatDuration(durationSecs);
    const docId = `AN-${Date.now().toString().slice(-8)}`;

    const ageGender = isLocal(patient)
        ? `${(patient as LocalPatient).age} yrs · ${(patient as LocalPatient).gender}`
        : "—";
    const phone = isLocal(patient)
        ? (patient as LocalPatient).phone
        : (patient as RegisteredPatient).phone || "—";

    const symptoms: any[] = report.symptoms || [];
    const diagnoses: any[] = report.diagnosis_suggestions || [];
    const icd: any[] = report.icd_10_codes || [];
    const meds: any[] = report.treatment_plan?.medications_structured ||
        (report.treatment_plan?.medications || []).map((m: any) =>
            typeof m === "string" ? { medication: m } : m
        );
    const investigations: string[] = report.treatment_plan?.investigations || [];
    const recommendations: string[] = report.treatment_plan?.recommendations || [];

    const thead = (cols: string[]) =>
        `<thead><tr>${cols.map((c) => `<th style="padding:7px 10px;text-align:left;background:#EEF3EC;color:#173F35;font-size:8pt;font-weight:700;letter-spacing:0.04em;border-bottom:2px solid #C9D4C5;">${c}</th>`).join("")}</tr></thead>`;

    const trow = (cells: string[]) =>
        `<tr>${cells.map((c) => `<td style="padding:7px 10px;border-bottom:1px solid #E5E7EB;">${c}</td>`).join("")}</tr>`;

    const section = (title: string, content: string) =>
        `<div style="margin-bottom:18px;">
            <div style="font-size:8.5pt;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#173F35;border-bottom:1px solid #DFE6DC;padding-bottom:4px;margin-bottom:10px;">${title}</div>
            ${content}
        </div>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Consultation Report — ${patient.name} — ${date}</title>
<style>
    @page { size: A4 portrait; margin: 15mm 15mm 18mm 15mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #1F2D26; background: #fff; font-size: 9.5pt; line-height: 1.5; margin: 0; padding: 20px; }
    table { width: 100%; border-collapse: collapse; font-size: 9pt; }
    p { margin: 0 0 4px; }
    ul { margin: 0; padding-left: 18px; }
    li { margin-bottom: 3px; }
    @media print { body { padding: 0; } }
</style>
</head>
<body>
<div style="max-width:780px;margin:0 auto;">

    <div style="border-bottom:2.5px solid #173F35;padding-bottom:14px;margin-bottom:18px;display:flex;justify-content:space-between;align-items:flex-start;">
        <div>
            <div style="font-size:15pt;font-weight:800;color:#173F35;">AarogyaNote</div>
            <div style="font-size:8.5pt;color:#77847B;text-transform:uppercase;letter-spacing:0.5px;margin-top:2px;">Clinical Documentation System</div>
            <div style="font-size:11pt;font-weight:700;color:#1F2D26;margin-top:6px;">Consultation Report</div>
        </div>
        <div style="text-align:right;">
            <div style="font-size:8pt;color:#77847B;">Doc ID: <strong style="color:#1F2D26;">${docId}</strong></div>
            <div style="font-size:8pt;color:#77847B;margin-top:3px;">Date: <strong style="color:#1F2D26;">${date}</strong></div>
            <div style="font-size:8pt;color:#77847B;margin-top:3px;">Time: <strong style="color:#1F2D26;">${time}</strong></div>
            <div style="margin-top:8px;display:inline-block;padding:4px 10px;border-radius:4px;font-size:7.5pt;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;background:#FEF3C7;color:#B45309;border:1px solid #FDE68A;">
                Draft — Physician Review Required
            </div>
        </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:18px;">
        <div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:6px;padding:12px 14px;">
            <div style="font-size:8pt;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:#173F35;margin-bottom:8px;">Patient</div>
            ${[["Name", patient.name], ["Patient ID", patient.id], ["Age / Gender", ageGender], ["Phone", phone]]
                .map(([l, v]) => `<div style="display:flex;margin-bottom:4px;font-size:8.5pt;"><span style="color:#77847B;min-width:90px;">${l}</span><strong>${v}</strong></div>`)
                .join("")}
        </div>
        <div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:6px;padding:12px 14px;">
            <div style="font-size:8pt;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:#173F35;margin-bottom:8px;">Encounter</div>
            ${[["Clinician", `Dr. ${clinicianName}`], ["Type", "Outpatient Consultation"], ["Duration", duration]]
                .map(([l, v]) => `<div style="display:flex;margin-bottom:4px;font-size:8.5pt;"><span style="color:#77847B;min-width:90px;">${l}</span><strong>${v}</strong></div>`)
                .join("")}
        </div>
    </div>

    ${report.chief_complaint ? section("Chief Complaint", `<p>${report.chief_complaint}</p>`) : ""}
    ${report.summary ? section("Clinical Summary", `<p style="line-height:1.6;">${report.summary}</p>`) : ""}
    ${report.history_of_present_illness ? section("History of Present Illness", `<p style="line-height:1.6;">${report.history_of_present_illness}</p>`) : ""}

    ${symptoms.length > 0 ? section("Symptoms",
        `<table>${thead(["Symptom", "Duration", "Severity", "Notes"])}
        <tbody>${symptoms.map((s) => trow([
            `<strong>${s.symptom || s.name || "—"}</strong>`,
            s.duration || "—", s.severity || "—", s.notes || "—",
        ])).join("")}</tbody></table>`
    ) : ""}

    ${diagnoses.length > 0 ? section("Diagnosis",
        `<table>${thead(["Diagnosis", "ICD-10", "Confidence", "Supporting Evidence"])}
        <tbody>${diagnoses.map((d, i) => trow([
            `<strong>${d.diagnosis}</strong>`,
            icd[i] ? `<code style="font-family:monospace;color:#173F35;">${icd[i].code}</code>` : "—",
            d.confidence || "Moderate",
            d.supporting_evidence || d.reasoning || "—",
        ])).join("")}</tbody></table>`
    ) : ""}

    ${meds.length > 0 ? section("Medications",
        `<table>${thead(["Medication", "Dosage", "Route", "Frequency", "Duration", "Instructions"])}
        <tbody>${meds.map((m: any) => trow([
            `<strong>${m.medication || "—"}</strong>`,
            m.dosage || "As directed", m.route || "Oral",
            m.frequency || "As directed", m.duration || "—", m.instructions || "—",
        ])).join("")}</tbody></table>`
    ) : ""}

    ${investigations.length > 0 ? section("Investigations", `<ul>${investigations.map((i) => `<li>${i}</li>`).join("")}</ul>`) : ""}
    ${recommendations.length > 0 ? section("Recommendations", `<ul>${recommendations.map((r) => `<li>${r}</li>`).join("")}</ul>`) : ""}
    ${report.treatment_plan?.follow_up ? section("Follow-up", `<p>${report.treatment_plan.follow_up}</p>`) : ""}
    ${report.treatment_plan?.emergency_warnings ? section("⚠ Red-Flag Advice", `<p style="color:#B94A48;font-weight:500;">${report.treatment_plan.emergency_warnings}</p>`) : ""}

    ${report.soap?.assessment ? section("SOAP Notes", `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            ${[["S — Subjective", report.soap?.subjective], ["O — Objective", report.soap?.objective], ["A — Assessment", report.soap?.assessment], ["P — Plan", report.soap?.plan]]
                .filter(([, v]) => v)
                .map(([l, v]) => `<div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:4px;padding:10px;"><div style="font-size:8pt;font-weight:700;color:#173F35;margin-bottom:5px;">${l}</div><p style="font-size:8.5pt;color:#374151;">${v}</p></div>`)
                .join("")}
        </div>
    `) : ""}

    <div style="margin-top:28px;padding-top:14px;border-top:1px solid #DFE6DC;display:flex;justify-content:space-between;align-items:flex-end;">
        <div style="font-size:8pt;color:#77847B;">
            <div>Generated by AarogyaNote · ${date} ${time}</div>
            <div style="margin-top:2px;">AI-assisted draft. Physician review and sign-off required before clinical use.</div>
        </div>
        <div style="text-align:center;">
            <div style="width:160px;border-top:1px solid #374151;padding-top:5px;font-size:8pt;color:#374151;">
                <div style="font-weight:600;">Dr. ${clinicianName}</div>
                <div style="color:#77847B;">Attending Physician</div>
            </div>
        </div>
    </div>

</div>
<script>window.addEventListener('load',function(){setTimeout(function(){window.print();},300);});</script>
</body>
</html>`;
}

// ─── Export ───────────────────────────────────────────────────────────────────

export default function DoctorConsultationPage() {
    return (
        <Suspense fallback={<div style={{ padding: "60px", textAlign: "center", color: "var(--an-muted)" }}>Loading…</div>}>
            <ConsultationContent />
        </Suspense>
    );
}
