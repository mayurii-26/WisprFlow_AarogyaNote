"use client";

import { Suspense, useCallback, useEffect, useRef, useState, FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useGnaniVoice } from "@/hooks/useGnaniVoice";
import { generateClinicalReport } from "@/lib/consultationService";
import StructuredNotesEditor from "@/components/StructuredNotesEditor";
import {
    loadClinicianPreferences,
    loadDemoPatients,
    saveDemoPatients,
    upsertDemoConsultation,
    type DemoPatient,
    type StructuredConsultationNote,
} from "@/lib/demoClinicalData";

type VoiceState = "empty" | "connecting" | "recording" | "paused" | "processing" | "success" | "error";

const LANGUAGE_OPTIONS = [
    { code: "en-IN", label: "English (India)" },
    { code: "hi-IN", label: "Hindi (हिन्दी)" },
    { code: "mr-IN", label: "Marathi (मराठी)" },
] as const;

function createEmptyNote(patient: DemoPatient | null, clinicianName: string, lang: "en-IN" | "hi-IN" | "mr-IN"): StructuredConsultationNote {
    return {
        id: `AN-CON-${Date.now().toString().slice(-6)}`,
        patientId: patient?.id || "",
        patientName: patient?.name || "",
        clinicianName,
        date: new Date().toISOString(),
        language: lang,
        durationSeconds: 0,
        status: "draft",
        transcript: "",
        chiefComplaint: "",
        chiefComplaintConfirmed: false,
        symptomsAndDuration: [],
        medicalHistory: patient?.medicalHistory.join("; ") || "",
        medicalHistoryConfirmed: Boolean(patient?.medicalHistory.length),
        allergies: patient?.allergies.join(", ") || "",
        allergiesConfirmed: Boolean(patient?.allergies.length),
        vitals: {
            bloodPressure: "",
            heartRate: "",
            temperature: "",
            spo2: "",
            respiratoryRate: "",
        },
        examinationFindings: "",
        examinationConfirmed: false,
        diagnoses: [],
        medications: [],
        investigations: "",
        followUpPlan: "",
        redFlagWarnings: "",
        clinicianNotes: "",
        updatedAt: new Date().toISOString(),
    };
}

function NewConsultationContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const queryPatientId = searchParams.get("patient_id") || "";
    const { user } = useAuth();

    const clinicianName =
        user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Attending Clinician";

    const [patients, setPatients] = useState<DemoPatient[]>([]);
    const [selectedPatient, setSelectedPatient] = useState<DemoPatient | null>(null);
    const [showNewPatientForm, setShowNewPatientForm] = useState(false);

    // Inline quick patient registration
    const [regName, setRegName] = useState("");
    const [regAge, setRegAge] = useState("");
    const [regGender, setRegGender] = useState<"Female" | "Male" | "Other">("Female");
    const [regPhone, setRegPhone] = useState("");
    const [regAllergies, setRegAllergies] = useState("");

    const [selectedLang, setSelectedLang] = useState<"en-IN" | "hi-IN" | "mr-IN">("en-IN");
    const [voiceState, setVoiceState] = useState<VoiceState>("empty");
    const [recordingSeconds, setRecordingSeconds] = useState(0);
    const [feedbackMsg, setFeedbackMsg] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
    const [isExtractingAI, setIsExtractingAI] = useState(false);

    const [note, setNote] = useState<StructuredConsultationNote>(() =>
        createEmptyNote(null, clinicianName, "en-IN")
    );

    const timerRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        const list = loadDemoPatients();
        setPatients(list);
        const prefs = loadClinicianPreferences();
        setSelectedLang(prefs.defaultLanguage);

        if (queryPatientId) {
            const found = list.find((p) => p.id === queryPatientId);
            if (found) {
                setSelectedPatient(found);
                setNote((prev) => ({
                    ...createEmptyNote(found, clinicianName, prefs.defaultLanguage),
                    id: prev.id,
                    transcript: prev.transcript,
                }));
            }
        }
    }, [queryPatientId, clinicianName]);

    const {
        isListening,
        interimText,
        error: sttError,
        startListening,
        stopListening,
    } = useGnaniVoice({
        defaultLanguage: selectedLang,
        onTranscript: useCallback((recognized: string) => {
            const clean = recognized.trim();
            if (!clean) return;
            setNote((prev) => ({
                ...prev,
                transcript: prev.transcript ? `${prev.transcript}\n${clean}` : clean,
                updatedAt: new Date().toISOString(),
            }));
        }, []),
        onError: useCallback((err: string) => {
            setVoiceState("error");
            setFeedbackMsg({
                type: "error",
                text: `Legacy Gnani STT unavailable: ${err} You may type or edit clinical speech notes directly below.`,
            });
        }, []),
    });

    useEffect(() => {
        if (isListening) {
            setVoiceState("recording");
        }
    }, [isListening]);

    useEffect(() => {
        if (sttError) {
            setVoiceState("error");
        }
    }, [sttError]);

    useEffect(() => {
        if (voiceState === "recording") {
            timerRef.current = setInterval(() => {
                setRecordingSeconds((s) => s + 1);
            }, 1000);
        } else if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
        return () => {
            if (timerRef.current) clearInterval(timerRef.current);
        };
    }, [voiceState]);

    const formatTimer = (secs: number) => {
        const m = Math.floor(secs / 60).toString().padStart(2, "0");
        const s = (secs % 60).toString().padStart(2, "0");
        return `${m}:${s}`;
    };

    const handleSelectPatient = (patientId: string) => {
        const found = patients.find((p) => p.id === patientId) || null;
        setSelectedPatient(found);
        setNote((prev) => ({
            ...prev,
            patientId: found?.id || "",
            patientName: found?.name || "",
            medicalHistory: found?.medicalHistory.join("; ") || prev.medicalHistory,
            medicalHistoryConfirmed: Boolean(found?.medicalHistory.length),
            allergies: found?.allergies.join(", ") || prev.allergies,
            allergiesConfirmed: Boolean(found?.allergies.length),
            updatedAt: new Date().toISOString(),
        }));
    };

    const handleRegisterQuickPatient = (e: FormEvent) => {
        e.preventDefault();
        const ageNum = Number(regAge);
        if (!regName.trim() || !regAge || Number.isNaN(ageNum) || ageNum <= 0) {
            setFeedbackMsg({ type: "error", text: "Please provide valid name and age for quick patient registration." });
            return;
        }
        const created: DemoPatient = {
            id: `AN-PAT-${1001 + patients.length}`,
            name: regName.trim(),
            age: ageNum,
            gender: regGender,
            phone: regPhone.trim() || "Not provided",
            bloodGroup: "Unknown",
            location: "Outpatient Intake",
            lastConsultation: "Current Session",
            allergies: regAllergies.split(",").map((s) => s.trim()).filter(Boolean),
            medicalHistory: [],
            currentMedications: [],
            primaryCondition: "New Voice Consultation",
        };
        const updated = [created, ...patients];
        setPatients(updated);
        saveDemoPatients(updated);
        setSelectedPatient(created);
        setNote((prev) => ({
            ...prev,
            patientId: created.id,
            patientName: created.name,
            allergies: created.allergies.join(", "),
            allergiesConfirmed: created.allergies.length > 0,
        }));
        setShowNewPatientForm(false);
        setRegName("");
        setRegAge("");
        setRegPhone("");
        setRegAllergies("");
        setFeedbackMsg({ type: "success", text: `Registered and selected ${created.name} (${created.id}) in local demo directory.` });
    };

    const handleStartRecording = async () => {
        if (!selectedPatient) {
            setFeedbackMsg({ type: "error", text: "Please select or register a patient before starting recording." });
            return;
        }
        setFeedbackMsg(null);
        setVoiceState("connecting");
        await startListening(selectedLang);
    };

    const handlePauseRecording = () => {
        stopListening();
        setVoiceState("paused");
        setFeedbackMsg({ type: "info", text: "Recording paused. Click Resume Recording to continue or edit the transcript manually." });
    };

    const handleStopRecording = () => {
        stopListening();
        setVoiceState("processing");
        setTimeout(() => {
            setNote((prev) => ({ ...prev, durationSeconds: recordingSeconds }));
            setVoiceState(note.transcript.trim() ? "success" : "empty");
        }, 450);
    };

    const handleExtractWithBackend = async () => {
        if (!selectedPatient) {
            setFeedbackMsg({ type: "error", text: "Select a patient first." });
            return;
        }
        if (!note.transcript.trim()) {
            setFeedbackMsg({ type: "error", text: "Record or enter consultation transcript text before generating structured suggestions." });
            return;
        }

        setIsExtractingAI(true);
        setFeedbackMsg(null);
        try {
            const res = await generateClinicalReport({
                roomId: note.id,
                doctorId: user?.id || "demo-clinician",
                patientId: selectedPatient.id,
                transcript: note.transcript,
                patientName: selectedPatient.name,
                doctorName: clinicianName,
            });

            if (res.success && res.report) {
                const r = res.report;
                setNote((prev) => ({
                    ...prev,
                    chiefComplaint: r.chief_complaint || prev.chiefComplaint,
                    chiefComplaintConfirmed: false,
                    symptomsAndDuration: (r.symptoms || []).map((s) => ({
                        symptom: s.symptom || s.name || "",
                        duration: s.duration || "Not specified",
                        severity: (s.severity === "Severe" || s.severity === "Mild" ? s.severity : "Moderate"),
                        source: "ai_suggested" as const,
                    })),
                    examinationFindings: r.physical_examination || prev.examinationFindings,
                    examinationConfirmed: false,
                    diagnoses: (r.diagnosis_suggestions || []).map((d, i) => ({
                        id: `ai_dx_${Date.now()}_${i}`,
                        code: r.icd_10_codes?.[i]?.code || "",
                        diagnosis: d.diagnosis,
                        rationale: d.supporting_evidence || d.reasoning || "",
                        source: "ai_suggested" as const,
                        confidence: (d.confidence === "High" || d.confidence === "Low" ? d.confidence : "Moderate"),
                        uncertain: Boolean(d.is_differential || i > 0),
                    })),
                    medications: (r.treatment_plan?.medications_structured || []).map((m, i) => ({
                        id: `ai_rx_${Date.now()}_${i}`,
                        name: m.medication,
                        dosage: m.dosage || "",
                        frequency: m.frequency || "",
                        duration: m.duration || "",
                        instructions: m.instructions || "",
                        source: "ai_suggested" as const,
                    })),
                    investigations: (r.treatment_plan?.investigations || []).join("; "),
                    followUpPlan: r.treatment_plan?.follow_up || prev.followUpPlan,
                    redFlagWarnings: r.treatment_plan?.emergency_warnings || r.treatment_plan?.emergency_warning || prev.redFlagWarnings,
                    updatedAt: new Date().toISOString(),
                }));
                setFeedbackMsg({
                    type: "success",
                    text: "Structured clinical suggestions populated from backend AI. Items remain marked as unconfirmed until you review them.",
                });
            } else {
                setFeedbackMsg({
                    type: "error",
                    text: res.error || "Backend extraction returned an error. Complete the structured clinical sections manually below.",
                });
            }
        } catch {
            setFeedbackMsg({
                type: "error",
                text: "Clinical AI backend (port 8000) is unreachable. Complete the structured sections manually below.",
            });
        } finally {
            setIsExtractingAI(false);
        }
    };

    const handleSaveDraft = () => {
        if (!selectedPatient) {
            setFeedbackMsg({ type: "error", text: "Please select or register a patient before saving a draft." });
            return;
        }
        const draftNote: StructuredConsultationNote = {
            ...note,
            patientId: selectedPatient.id,
            patientName: selectedPatient.name,
            clinicianName,
            language: selectedLang,
            durationSeconds: recordingSeconds,
            status: "draft",
            updatedAt: new Date().toISOString(),
        };
        setNote(draftNote);
        upsertDemoConsultation(draftNote);
        setFeedbackMsg({
            type: "success",
            text: `Draft "${draftNote.id}" saved to local session storage. It has NOT been clinically approved yet.`,
        });
    };

    const handleContinueToReview = () => {
        if (!selectedPatient) {
            setFeedbackMsg({ type: "error", text: "Please select or register a patient before continuing to review." });
            return;
        }
        if (voiceState === "recording") {
            stopListening();
        }
        const reviewNote: StructuredConsultationNote = {
            ...note,
            patientId: selectedPatient.id,
            patientName: selectedPatient.name,
            clinicianName,
            language: selectedLang,
            durationSeconds: recordingSeconds,
            status: "pending_review",
            updatedAt: new Date().toISOString(),
        };
        upsertDemoConsultation(reviewNote);
        router.push(`/doctor/reports?noteId=${encodeURIComponent(reviewNote.id)}`);
    };

    const voiceStatusBadge = () => {
        switch (voiceState) {
            case "connecting":
                return <span className="an-pill info">Connecting to STT...</span>;
            case "recording":
                return <span className="an-pill red">● Recording Live ({formatTimer(recordingSeconds)})</span>;
            case "paused":
                return <span className="an-pill amber">⏸ Paused ({formatTimer(recordingSeconds)})</span>;
            case "processing":
                return <span className="an-pill info">Processing Audio...</span>;
            case "success":
                return <span className="an-pill green">✓ Transcript Captured</span>;
            case "error":
                return <span className="an-pill red">⚠ STT Connection Error</span>;
            default:
                return <span className="an-pill sage">Ready to Dictate</span>;
        }
    };

    return (
        <div style={{ paddingBottom: "44px" }}>
            <div className="an-demo-banner">
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className="an-pill amber">Legacy STT Engine</span>
                    <span>
                        Voice capture uses <strong>Gnani AI Prisma</strong> pending Whisper STT migration. Drafts save to local browser session only.
                    </span>
                </div>
            </div>

            {/* Voice-First Encounter Header */}
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Voice-First Encounter Studio</div>
                    <h1>New Voice Consultation</h1>
                    <p>Capture clinical speech, edit transcripts, distinguish AI suggestions, and route for clinician sign-off</p>
                </div>
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                    <button type="button" className="an-btn-secondary" onClick={handleSaveDraft}>
                        Save Draft
                    </button>
                    <button type="button" className="an-btn-primary" onClick={handleContinueToReview}>
                        Continue to Review →
                    </button>
                </div>
            </div>

            {feedbackMsg && (
                <div className={`an-alert ${feedbackMsg.type}`}>
                    <span>{feedbackMsg.text}</span>
                    <button
                        type="button"
                        onClick={() => setFeedbackMsg(null)}
                        style={{ background: "none", border: "none", cursor: "pointer", fontWeight: 700, color: "inherit" }}
                    >
                        ×
                    </button>
                </div>
            )}

            <div className="an-workspace-grid">
                {/* LEFT COLUMN: Patient Context & Spoken Language */}
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                    <div className="card">
                        <div className="card-header">
                            <div>
                                <div className="card-title">1. Patient Context</div>
                                <div className="card-subtitle">Select or register patient</div>
                            </div>
                            <button
                                type="button"
                                className="an-btn-secondary"
                                style={{ padding: "5px 10px", fontSize: "0.76rem" }}
                                onClick={() => setShowNewPatientForm((v) => !v)}
                            >
                                {showNewPatientForm ? "Cancel" : "+ New Patient"}
                            </button>
                        </div>

                        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                            {showNewPatientForm ? (
                                <form onSubmit={handleRegisterQuickPatient} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                                    <input
                                        type="text"
                                        className="an-input"
                                        placeholder="Patient Full Name *"
                                        value={regName}
                                        onChange={(e) => setRegName(e.target.value)}
                                        required
                                    />
                                    <div className="an-two-col">
                                        <input
                                            type="number"
                                            min={1}
                                            max={125}
                                            className="an-input"
                                            placeholder="Age *"
                                            value={regAge}
                                            onChange={(e) => setRegAge(e.target.value)}
                                            required
                                        />
                                        <select
                                            className="an-select"
                                            value={regGender}
                                            onChange={(e) => setRegGender(e.target.value as "Female" | "Male" | "Other")}
                                        >
                                            <option value="Female">Female</option>
                                            <option value="Male">Male</option>
                                            <option value="Other">Other</option>
                                        </select>
                                    </div>
                                    <input
                                        type="text"
                                        className="an-input"
                                        placeholder="Phone number"
                                        value={regPhone}
                                        onChange={(e) => setRegPhone(e.target.value)}
                                    />
                                    <input
                                        type="text"
                                        className="an-input"
                                        placeholder="Allergies (comma-separated)"
                                        value={regAllergies}
                                        onChange={(e) => setRegAllergies(e.target.value)}
                                    />
                                    <button type="submit" className="an-btn-primary">
                                        Register &amp; Select Patient
                                    </button>
                                </form>
                            ) : (
                                <>
                                    <div>
                                        <label htmlFor="consult-patient-select" style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: "5px" }}>
                                            Active Patient
                                        </label>
                                        <select
                                            id="consult-patient-select"
                                            className="an-select"
                                            value={selectedPatient?.id || ""}
                                            onChange={(e) => handleSelectPatient(e.target.value)}
                                        >
                                            <option value="">-- Choose a patient --</option>
                                            {patients.map((p) => (
                                                <option key={p.id} value={p.id}>
                                                    {p.name} ({p.id} · {p.age}y {p.gender})
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    {selectedPatient ? (
                                        <div
                                            style={{
                                                padding: "13px 14px",
                                                borderRadius: "var(--an-radius-sm)",
                                                background: "var(--an-ivory-soft)",
                                                border: "1px solid var(--an-border)",
                                                fontSize: "0.82rem",
                                                display: "flex",
                                                flexDirection: "column",
                                                gap: "8px",
                                            }}
                                        >
                                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                <strong style={{ fontSize: "0.94rem", color: "var(--an-forest)" }}>{selectedPatient.name}</strong>
                                                <Link href={`/doctor/patients/${encodeURIComponent(selectedPatient.id)}`} style={{ fontSize: "0.76rem", color: "var(--an-forest)", fontWeight: 700 }}>
                                                    Profile →
                                                </Link>
                                            </div>
                                            <div style={{ color: "var(--an-muted)" }}>
                                                {selectedPatient.age} yrs · {selectedPatient.gender} · Blood: {selectedPatient.bloodGroup}
                                            </div>
                                            <div style={{ color: "var(--an-muted)" }}>
                                                Phone: {selectedPatient.phone}
                                            </div>
                                            <div>
                                                <div style={{ fontSize: "0.71rem", fontWeight: 700, color: "var(--an-error)", marginBottom: "4px", letterSpacing: "0.04em" }}>
                                                    ALLERGIES
                                                </div>
                                                {selectedPatient.allergies.length > 0 ? (
                                                    <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                                                        {selectedPatient.allergies.map((a, i) => (
                                                            <span key={i} className="an-pill red">{a}</span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span className="an-pill amber">Unverified / Not documented</span>
                                                )}
                                            </div>
                                            <div>
                                                <div style={{ fontSize: "0.71rem", fontWeight: 700, color: "var(--an-muted)", marginBottom: "4px", letterSpacing: "0.04em" }}>
                                                    CHRONIC HISTORY
                                                </div>
                                                <div style={{ color: "var(--an-text-strong)" }}>
                                                    {selectedPatient.medicalHistory.length > 0
                                                        ? selectedPatient.medicalHistory.join("; ")
                                                        : "No history recorded"}
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div style={{ padding: "14px", borderRadius: "var(--an-radius-sm)", border: "1px dashed var(--an-sage)", textAlign: "center", fontSize: "0.82rem", color: "var(--an-muted)" }}>
                                            Select an existing patient or click <strong>+ New Patient</strong> to begin.
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>

                    {/* Consultation Language & Session Controls */}
                    <div className="card">
                        <div className="card-header">
                            <div>
                                <div className="card-title">2. Language &amp; Audio Engine</div>
                                <div className="card-subtitle">Speech recognition settings</div>
                            </div>
                        </div>
                        <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "0.84rem" }}>
                            <div>
                                <label htmlFor="consult-stt-lang" style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: "5px" }}>
                                    Spoken Consultation Language
                                </label>
                                <select
                                    id="consult-stt-lang"
                                    className="an-select"
                                    value={selectedLang}
                                    disabled={voiceState === "recording"}
                                    onChange={(e) => setSelectedLang(e.target.value as "en-IN" | "hi-IN" | "mr-IN")}
                                >
                                    {LANGUAGE_OPTIONS.map((opt) => (
                                        <option key={opt.code} value={opt.code}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div
                                style={{
                                    padding: "10px 12px",
                                    borderRadius: "var(--an-radius-xs)",
                                    background: "var(--an-sage-pale)",
                                    fontSize: "0.77rem",
                                    color: "var(--an-text-strong)",
                                    lineHeight: 1.5,
                                }}
                            >
                                <strong>Transport:</strong> Gnani AI Prisma STT (legacy). Extracted fields are flagged provisional until reviewed.
                            </div>
                        </div>
                    </div>
                </div>

                {/* RIGHT COLUMN: Voice Recording Studio + Live Editable Transcript + Structured Notes */}
                <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                    {/* Central Voice Recording Studio */}
                    <div className="an-voice-studio">
                        <div className="an-voice-studio-bar">
                            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                                <strong style={{ fontSize: "0.88rem", letterSpacing: "-0.01em" }}>Voice Dictation Console</strong>
                                <span style={{ fontSize: "0.76rem", color: "var(--an-sage)" }}>
                                    {selectedPatient ? `Patient: ${selectedPatient.name}` : "No patient selected"}
                                </span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                {voiceStatusBadge()}
                                <span className="an-pill slate">{LANGUAGE_OPTIONS.find((l) => l.code === selectedLang)?.label}</span>
                            </div>
                        </div>

                        <div className="an-mic-hero">
                            <button
                                type="button"
                                className={`an-mic-btn-lg ${voiceState === "recording" ? "recording" : voiceState === "paused" ? "paused" : ""}`}
                                onClick={() => {
                                    if (voiceState === "recording") {
                                        handlePauseRecording();
                                    } else {
                                        handleStartRecording();
                                    }
                                }}
                                disabled={voiceState === "connecting" || voiceState === "processing"}
                                aria-label={voiceState === "recording" ? "Pause recording" : "Start voice recording"}
                            >
                                {voiceState === "recording" ? (
                                    <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                                        <rect x="6" y="5" width="4" height="14" rx="1" />
                                        <rect x="14" y="5" width="4" height="14" rx="1" />
                                    </svg>
                                ) : (
                                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                                        <path d="M19 10v2a7 7 0 01-14 0v-2" />
                                        <line x1="12" y1="19" x2="12" y2="23" />
                                        <line x1="8" y1="23" x2="16" y2="23" />
                                    </svg>
                                )}
                            </button>

                            <h2 style={{ margin: "14px 0 4px", fontSize: "1.14rem", fontWeight: 700, color: "var(--an-forest)" }}>
                                {voiceState === "recording"
                                    ? "Listening to Consultation..."
                                    : voiceState === "paused"
                                    ? "Recording Paused"
                                    : voiceState === "connecting"
                                    ? "Connecting to Speech Engine..."
                                    : voiceState === "processing"
                                    ? "Finalizing Speech Segment..."
                                    : "Tap Microphone to Begin Clinical Dictation"}
                            </h2>
                            <p style={{ margin: "0 0 16px", fontSize: "0.84rem", color: "var(--an-muted)", maxWidth: "520px" }}>
                                {interimText
                                    ? interimText
                                    : selectedPatient
                                    ? `Documenting encounter for ${selectedPatient.name}. Audio streams over local WebSocket when the STT backend is active.`
                                    : "Select a patient on the left to enable clinical voice capture."}
                            </p>

                            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
                                {voiceState !== "recording" ? (
                                    <button
                                        type="button"
                                        className="an-btn-primary"
                                        onClick={handleStartRecording}
                                        disabled={voiceState === "connecting" || voiceState === "processing"}
                                    >
                                        {voiceState === "paused" ? "▶ Resume Recording" : "🎙 Start Recording"}
                                    </button>
                                ) : (
                                    <>
                                        <button type="button" className="an-btn-secondary" onClick={handlePauseRecording}>
                                            ⏸ Pause
                                        </button>
                                        <button type="button" className="an-btn-danger" onClick={handleStopRecording}>
                                            ■ Stop &amp; Finalize
                                        </button>
                                    </>
                                )}

                                <button
                                    type="button"
                                    className="an-btn-terracotta"
                                    onClick={handleExtractWithBackend}
                                    disabled={isExtractingAI || !note.transcript.trim()}
                                    title="Calls backend /consultations/generate-report if running"
                                >
                                    {isExtractingAI ? "Extracting Clinical Fields..." : "⚡ Populate Structured Suggestions"}
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Live & Editable Transcription Panel */}
                    <div className="card">
                        <div className="card-header">
                            <div>
                                <div className="card-title">3. Live &amp; Editable Consultation Transcript</div>
                                <div className="card-subtitle">
                                    Review live speech segments or type/edit dialogue directly before extracting clinical notes
                                </div>
                            </div>
                            <span className="an-pill slate">{note.transcript.trim() ? `${note.transcript.trim().split(/\s+/).length} words` : "Empty"}</span>
                        </div>
                        <div className="card-body">
                            <textarea
                                className="an-textarea"
                                rows={7}
                                value={note.transcript}
                                onChange={(e) =>
                                    setNote((prev) => ({
                                        ...prev,
                                        transcript: e.target.value,
                                        updatedAt: new Date().toISOString(),
                                    }))
                                }
                                placeholder="Live transcription appears here when connected to the STT backend. You can also type or edit clinical dialogue manually..."
                                style={{ lineHeight: 1.65, background: "var(--an-ivory-soft)" }}
                            />
                        </div>
                    </div>

                    {/* Structured Clinical Notes Editor */}
                    <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "8px" }}>
                            <div>
                                <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, color: "var(--an-forest)" }}>
                                    4. Structured Clinical Notes Preview
                                </h2>
                                <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "var(--an-muted)" }}>
                                    Distinguish provisional AI suggestions from clinician-confirmed entries prior to final sign-off
                                </p>
                            </div>
                        </div>

                        <StructuredNotesEditor note={note} onChange={setNote} />
                    </div>

                    {/* Sticky Bottom Action Bar */}
                    <div
                        className="card"
                        style={{
                            position: "sticky",
                            bottom: "12px",
                            zIndex: 20,
                            border: "1px solid var(--an-forest)",
                            boxShadow: "var(--an-shadow-lg)",
                        }}
                    >
                        <div
                            className="card-body"
                            style={{
                                padding: "14px 18px",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: "12px",
                            }}
                        >
                            <div style={{ fontSize: "0.82rem", color: "var(--an-muted)" }}>
                                Encounter Status:{" "}
                                <span className={`an-pill ${note.status === "approved" ? "green" : "amber"}`}>
                                    {note.status === "approved" ? "Approved" : "Draft — Not Clinically Approved"}
                                </span>
                            </div>
                            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                                <button type="button" className="an-btn-secondary" onClick={handleSaveDraft}>
                                    Save Draft
                                </button>
                                <button type="button" className="an-btn-primary" onClick={handleContinueToReview}>
                                    Continue to Review &amp; Approval →
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function DoctorConsultationPage() {
    return (
        <Suspense fallback={<div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>Loading voice consultation workspace...</div>}>
            <NewConsultationContent />
        </Suspense>
    );
}
