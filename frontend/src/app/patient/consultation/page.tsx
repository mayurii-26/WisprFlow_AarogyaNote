"use client";

import { useEffect, useState, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import VideoPanel, { type DialogueEntry } from "@/components/VideoPanel";
import VoicePanel from "@/components/VoicePanel";
import { useGnaniVoice } from "@/hooks/useGnaniVoice";
import {
    fetchRegisteredDoctorsResult,
    getPatientActiveRequest,
    createConsultationRequest,
    cancelConsultationRequest,
    subscribeToPatientUpdates,
    subscribeToPresenceUpdates,
    SUPPORTED_MULTILINGUAL_LANGUAGES,
    type DoctorProfile,
    type ConsultationRequest,
} from "@/lib/consultationService";

function PatientConsultationContent() {
    const searchParams = useSearchParams();
    const queryRoomId = searchParams.get("room_id");

    const { user } = useAuth();
    const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
    const [loadingDoctors, setLoadingDoctors] = useState(true);
    const [doctorsError, setDoctorsError] = useState<string | null>(null);
    const [activeRequest, setActiveRequest] = useState<ConsultationRequest | null>(null);
    const [inCallRoomId, setInCallRoomId] = useState<string | null>(queryRoomId || null);
    const [synchronizedDialogue, setSynchronizedDialogue] = useState<DialogueEntry[]>([]);
    const [statusMessage, setStatusMessage] = useState<{ type: "success" | "info" | "error"; text: string } | null>(null);

    const [selectedDoctor, setSelectedDoctor] = useState<DoctorProfile | null>(null);
    const [reason, setReason] = useState("");
    const [urgency, setUrgency] = useState<"routine" | "urgent">("routine");
    const [submitting, setSubmitting] = useState(false);
    const [cancelling, setCancelling] = useState(false);

    const [intakeLang, setIntakeLang] = useState("hi-IN");
    const {
        isListening: isIntakeListening,
        interimText: intakeInterim,
        error: intakeError,
        startListening: startIntakeVoice,
        stopListening: stopIntakeVoice,
    } = useGnaniVoice({
        defaultLanguage: intakeLang,
        onTranscript: (spoken) => {
            const trimmed = spoken.trim();
            if (!trimmed) return;
            setReason((prev) => {
                if (!prev) return trimmed;
                const prevTrimmed = prev.trim();
                if (prevTrimmed === trimmed || prevTrimmed.endsWith(trimmed)) {
                    return prevTrimmed;
                }
                return `${prevTrimmed} ${trimmed}`;
            });
        },
    });

    const patientName = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Patient";

    const refreshDoctors = useCallback(async () => {
        if (!user?.id) {
            setLoadingDoctors(false);
            return;
        }
        setLoadingDoctors(true);
        setDoctorsError(null);
        try {
            const { doctors: list, error } = await fetchRegisteredDoctorsResult();
            setDoctors(list);
            setDoctorsError(error);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Unable to load doctor profiles.";
            setDoctorsError(msg);
        } finally {
            setLoadingDoctors(false);
        }
    }, [user?.id]);

    const checkActiveRequest = useCallback(async () => {
        if (!user?.id) return;
        try {
            const req = await getPatientActiveRequest(user.id);
            setActiveRequest(req);
        } catch (err) {
            console.error("Failed to check active request:", err);
        }
    }, [user?.id]);

    useEffect(() => {
        if (!user?.id) return;
        refreshDoctors();
        checkActiveRequest();
    }, [user?.id, refreshDoctors, checkActiveRequest]);

    useEffect(() => {
        if (!user?.id) return;

        const unsubscribeUpdates = subscribeToPatientUpdates(user.id, (response) => {
            console.log("Realtime response received by patient:", response);

            setActiveRequest((prev) => {
                if (!prev) return null;
                return {
                    ...prev,
                    status: response.status,
                    doctor_name: response.doctor_name,
                    room_id: response.room_id || prev.room_id,
                };
            });

            if (response.status === "accepted") {
                setStatusMessage({
                    type: "success",
                    text: `${response.doctor_name} has accepted your consultation request! Entering video consultation...`,
                });
                setInCallRoomId(response.room_id);
            } else if (response.status === "rejected") {
                setStatusMessage({
                    type: "info",
                    text: `${response.doctor_name} is currently unavailable. Please request another physician.`,
                });
            }
        });

        const unsubscribePresence = subscribeToPresenceUpdates((presence) => {
            console.log("Realtime doctor presence update:", presence);
            setDoctors((prev) =>
                prev.map((d) =>
                    d.id === presence.doctor_id
                        ? { ...d, is_online: presence.is_online, last_seen: presence.last_seen }
                        : d
                )
            );
        });

        return () => {
            unsubscribeUpdates();
            unsubscribePresence();
        };
    }, [user?.id]);

    const handleSendRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedDoctor || !user?.id) return;
        if (!reason.trim()) {
            setStatusMessage({ type: "error", text: "Please enter your symptoms or reason for consultation." });
            return;
        }

        setSubmitting(true);
        setStatusMessage(null);

        try {
            const formattedReason = urgency === "urgent" ? `[URGENT] ${reason.trim()}` : reason.trim();
            const created = await createConsultationRequest(
                user.id,
                selectedDoctor.id,
                formattedReason,
                patientName
            );

            setActiveRequest({
                ...created,
                doctor_name: selectedDoctor.name,
            });

            setSelectedDoctor(null);
            setReason("");
            setStatusMessage({
                type: "info",
                text: `Consultation request sent to ${selectedDoctor.name}. Waiting for doctor response...`,
            });
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to send consultation request.";
            setStatusMessage({ type: "error", text: msg });
        } finally {
            setSubmitting(false);
        }
    };

    const handleCancelRequest = async () => {
        if (!activeRequest || !user?.id) return;
        setCancelling(true);
        try {
            await cancelConsultationRequest(activeRequest.id, user.id, activeRequest.doctor_id);
            setActiveRequest(null);
            setStatusMessage({ type: "info", text: "Consultation request cancelled." });
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Failed to cancel request.";
            setStatusMessage({ type: "error", text: msg });
        } finally {
            setCancelling(false);
        }
    };

    const onlineDoctorsCount = doctors.filter((d) => d.is_online).length;

    return (
        <div style={{ paddingBottom: "40px" }}>
            {/* Header */}
            <div className="an-page-header" style={{ marginBottom: "22px" }}>
                <div>
                    <div className="an-eyebrow">Patient Care Intake</div>
                    <h1>Doctor Directory &amp; Live Consultation</h1>
                    <p>Browse verified physicians and request real-time clinical consultations</p>
                </div>
                <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                    <span className={`an-pill ${onlineDoctorsCount > 0 ? "green" : "slate"}`}>
                        <span
                            style={{
                                width: "7px",
                                height: "7px",
                                borderRadius: "50%",
                                background: onlineDoctorsCount > 0 ? "var(--an-success)" : "var(--an-muted)",
                            }}
                        />
                        {onlineDoctorsCount} {onlineDoctorsCount === 1 ? "Doctor" : "Doctors"} Available Now
                    </span>
                    <button type="button" onClick={refreshDoctors} className="an-btn-secondary">
                        Refresh Directory
                    </button>
                </div>
            </div>

            {statusMessage && (
                <div className={`an-alert ${statusMessage.type}`}>
                    <span>{statusMessage.text}</span>
                    <button
                        type="button"
                        onClick={() => setStatusMessage(null)}
                        style={{ background: "none", border: "none", cursor: "pointer", fontSize: "1.1rem", color: "inherit" }}
                    >
                        ×
                    </button>
                </div>
            )}

            {/* Live Video Consultation Viewport */}
            {inCallRoomId && (
                <div style={{ marginBottom: "28px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                        <h2 style={{ margin: 0, fontSize: "1.22rem", fontWeight: 700, color: "var(--an-forest)" }}>
                            Active Video Consultation
                        </h2>
                        <button type="button" onClick={() => setInCallRoomId(null)} className="an-btn-secondary">
                            Minimize Video
                        </button>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "20px" }}>
                        <VideoPanel
                            roomId={inCallRoomId}
                            currentUserRole="patient"
                            currentUserName={patientName}
                            peerName={activeRequest?.doctor_name}
                            onDialogueUpdate={setSynchronizedDialogue}
                            onCallEnd={() => {
                                setInCallRoomId(null);
                                setActiveRequest(null);
                            }}
                        />
                        <VoicePanel
                            roomId={inCallRoomId}
                            currentUserRole="patient"
                            currentUserName={patientName}
                            synchronizedDialogue={synchronizedDialogue}
                        />
                    </div>
                </div>
            )}

            {/* Active Request Status Card */}
            {activeRequest && !inCallRoomId && (
                <div
                    className="card"
                    style={{
                        marginBottom: "26px",
                        borderLeft: `4px solid ${
                            activeRequest.status === "accepted"
                                ? "var(--an-success)"
                                : activeRequest.status === "rejected"
                                ? "var(--an-error)"
                                : "var(--an-warning)"
                        }`,
                        background:
                            activeRequest.status === "accepted"
                                ? "var(--an-success-light)"
                                : activeRequest.status === "rejected"
                                ? "var(--an-error-light)"
                                : "var(--an-warning-light)",
                    }}
                >
                    <div style={{ padding: "20px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
                            <div>
                                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px", flexWrap: "wrap" }}>
                                    <h3 style={{ margin: 0, fontSize: "1.12rem", fontWeight: 700, color: "var(--an-text-strong)" }}>
                                        {activeRequest.status === "pending" && "Waiting for Doctor Acceptance..."}
                                        {activeRequest.status === "accepted" && "Consultation Request Accepted!"}
                                        {activeRequest.status === "rejected" && "Consultation Request Declined"}
                                    </h3>
                                    <span
                                        className={`an-pill ${
                                            activeRequest.status === "accepted"
                                                ? "green"
                                                : activeRequest.status === "rejected"
                                                ? "red"
                                                : "amber"
                                        }`}
                                    >
                                        {activeRequest.status.toUpperCase()}
                                    </span>
                                </div>
                                <p style={{ margin: "4px 0", color: "var(--an-text)", fontSize: "0.9rem" }}>
                                    <strong>Physician:</strong> {activeRequest.doctor_name || "Assigned Doctor"}
                                </p>
                                <p style={{ margin: "4px 0", color: "var(--an-text)", fontSize: "0.9rem" }}>
                                    <strong>Reason:</strong> {activeRequest.reason}
                                </p>
                                <p style={{ margin: "4px 0", color: "var(--an-muted)", fontSize: "0.8rem" }}>
                                    Session Reference ID: <code>{activeRequest.room_id}</code>
                                </p>
                            </div>

                            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                                {activeRequest.status === "pending" && (
                                    <button
                                        type="button"
                                        onClick={handleCancelRequest}
                                        disabled={cancelling}
                                        className="an-btn-danger"
                                    >
                                        {cancelling ? "Cancelling..." : "Cancel Request"}
                                    </button>
                                )}

                                {activeRequest.status === "accepted" && (
                                    <div style={{ display: "flex", gap: "8px" }}>
                                        <button
                                            type="button"
                                            onClick={() => setInCallRoomId(activeRequest.room_id)}
                                            className="an-btn-primary"
                                            style={{ background: "var(--an-success)" }}
                                        >
                                            Join Video Consultation
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setActiveRequest(null)}
                                            className="an-btn-secondary"
                                        >
                                            Dismiss
                                        </button>
                                    </div>
                                )}

                                {activeRequest.status === "rejected" && (
                                    <button
                                        type="button"
                                        onClick={() => setActiveRequest(null)}
                                        className="an-btn-secondary"
                                    >
                                        Select Another Doctor
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Available Registered Physicians */}
            <div style={{ marginBottom: "16px" }}>
                <h2 style={{ fontSize: "1.18rem", fontWeight: 700, margin: "0 0 14px 0", color: "var(--an-forest)" }}>
                    Available Registered Physicians
                </h2>

                {loadingDoctors ? (
                    <div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>
                        Loading doctor availability...
                    </div>
                ) : doctorsError ? (
                    <div className="an-alert error" style={{ padding: "18px 20px" }}>
                        <div>
                            <div style={{ fontWeight: 700, fontSize: "0.94rem" }}>Unable to load registered doctors</div>
                            <div style={{ fontSize: "0.84rem", marginTop: "4px" }}>{doctorsError}</div>
                        </div>
                        <button type="button" onClick={refreshDoctors} className="an-btn-secondary">
                            Retry
                        </button>
                    </div>
                ) : doctors.length === 0 ? (
                    <div className="card" style={{ padding: "32px", textAlign: "center", color: "var(--an-muted)" }}>
                        <div style={{ fontWeight: 700, color: "var(--an-forest)", marginBottom: "6px" }}>
                            No registered doctors available right now
                        </div>
                        <div style={{ fontSize: "0.86rem" }}>
                            Registered physicians will appear here as soon as a doctor account is set up.
                        </div>
                    </div>
                ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))", gap: "18px" }}>
                        {doctors.map((doc) => {
                            const isPendingWithThisDoc = activeRequest?.doctor_id === doc.id && activeRequest.status === "pending";

                            return (
                                <div
                                    key={doc.id}
                                    className="card"
                                    style={{
                                        display: "flex",
                                        flexDirection: "column",
                                        justifyContent: "space-between",
                                        border: doc.is_online ? "1.5px solid var(--an-success-border)" : "1px solid var(--an-border)",
                                    }}
                                >
                                    <div style={{ padding: "20px" }}>
                                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px", marginBottom: "14px" }}>
                                            <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                                                <div
                                                    style={{
                                                        width: "48px",
                                                        height: "48px",
                                                        borderRadius: "12px",
                                                        background: doc.is_online ? "var(--an-forest)" : "var(--an-sage-pale)",
                                                        color: doc.is_online ? "var(--an-ivory)" : "var(--an-muted)",
                                                        display: "flex",
                                                        alignItems: "center",
                                                        justifyContent: "center",
                                                        fontWeight: 700,
                                                        fontSize: "1.05rem",
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {doc.name.replace(/^Dr\.\s*/i, "").substring(0, 2).toUpperCase()}
                                                </div>
                                                <div>
                                                    <h3 style={{ margin: 0, fontSize: "1.02rem", fontWeight: 700, color: "var(--an-text-strong)" }}>
                                                        {doc.name.startsWith("Dr") ? doc.name : `Dr. ${doc.name}`}
                                                    </h3>
                                                    <div style={{ fontSize: "0.82rem", color: "var(--an-forest)", fontWeight: 600, marginTop: "2px" }}>
                                                        {doc.specialization}
                                                    </div>
                                                </div>
                                            </div>

                                            <span className={`an-pill ${doc.is_online ? "green" : "slate"}`}>
                                                {doc.is_online ? "● Available" : "Offline"}
                                            </span>
                                        </div>

                                        <div
                                            style={{
                                                padding: "10px 12px",
                                                borderRadius: "var(--an-radius-xs)",
                                                background: "var(--an-ivory-soft)",
                                                border: "1px solid var(--an-border)",
                                                fontSize: "0.82rem",
                                                color: "var(--an-text)",
                                                lineHeight: 1.5,
                                            }}
                                        >
                                            {doc.experience && <div><strong>Experience:</strong> {doc.experience}</div>}
                                            <div>
                                                <strong>Availability:</strong>{" "}
                                                {doc.is_online ? (
                                                    <span style={{ color: "var(--an-success)", fontWeight: 600 }}>Active &amp; ready for live consultation</span>
                                                ) : (
                                                    <span style={{ color: "var(--an-muted)" }}>Currently offline</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ padding: "14px 20px", borderTop: "1px solid var(--an-border)", background: "var(--an-ivory-soft)" }}>
                                        <button
                                            type="button"
                                            onClick={() => setSelectedDoctor(doc)}
                                            disabled={!doc.is_online || activeRequest?.status === "pending"}
                                            className="an-btn-primary"
                                            style={{
                                                width: "100%",
                                                background: isPendingWithThisDoc
                                                    ? "var(--an-warning)"
                                                    : doc.is_online
                                                    ? "var(--an-forest)"
                                                    : "var(--an-muted)",
                                            }}
                                        >
                                            {isPendingWithThisDoc
                                                ? "Request Pending..."
                                                : doc.is_online
                                                ? "Request Live Consultation"
                                                : "Physician Offline"}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Request Consultation Modal */}
            {selectedDoctor && (
                <div
                    className="an-modal-backdrop"
                    onClick={(e) => {
                        if (e.target === e.currentTarget && !submitting) {
                            setSelectedDoctor(null);
                        }
                    }}
                >
                    <div
                        className="card"
                        style={{
                            maxWidth: "540px",
                            width: "100%",
                            overflow: "hidden",
                            color: "var(--an-text)",
                        }}
                    >
                        <div className="card-header">
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                <div className="card-header-icon forest" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                                        <path d="M19 10v2a7 7 0 01-14 0v-2" />
                                    </svg>
                                </div>
                                <div>
                                    <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, color: "var(--an-forest)" }}>
                                        Request Consultation
                                    </h2>
                                    <p style={{ margin: "2px 0 0", fontSize: "0.78rem", color: "var(--an-muted)" }}>
                                        Share your symptoms by voice or text before connecting
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedDoctor(null)}
                                style={{
                                    width: "32px",
                                    height: "32px",
                                    borderRadius: "50%",
                                    background: "var(--an-ivory-soft)",
                                    border: "1px solid var(--an-border)",
                                    fontSize: "1.2rem",
                                    cursor: "pointer",
                                    color: "var(--an-muted)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    lineHeight: 1,
                                }}
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleSendRequest} style={{ padding: "20px 22px" }}>
                            {/* Selected Doctor Summary */}
                            <div
                                style={{
                                    padding: "13px 15px",
                                    background: "var(--an-sage-pale)",
                                    border: "1px solid var(--an-sage)",
                                    borderRadius: "var(--an-radius)",
                                    marginBottom: "18px",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: "12px",
                                    flexWrap: "wrap",
                                }}
                            >
                                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                                    <div
                                        style={{
                                            width: "42px",
                                            height: "42px",
                                            borderRadius: "10px",
                                            background: "var(--an-forest)",
                                            color: "var(--an-ivory)",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            fontWeight: 700,
                                            fontSize: "0.95rem",
                                            flexShrink: 0,
                                        }}
                                    >
                                        {selectedDoctor.name.replace(/^Dr\.?\s*/i, "").charAt(0).toUpperCase()}
                                    </div>
                                    <div>
                                        <div style={{ fontWeight: 700, color: "var(--an-text-strong)", fontSize: "0.95rem" }}>
                                            {selectedDoctor.name.startsWith("Dr") ? selectedDoctor.name : `Dr. ${selectedDoctor.name}`}
                                        </div>
                                        <div style={{ fontSize: "0.8rem", color: "var(--an-muted)", marginTop: "2px" }}>
                                            {selectedDoctor.specialization} {selectedDoctor.experience ? `· ${selectedDoctor.experience}` : ""}
                                        </div>
                                    </div>
                                </div>

                                <span className="an-pill green">● Available Now</span>
                            </div>

                            {/* Reason + Multilingual Voice Intake */}
                            <div style={{ marginBottom: "18px" }}>
                                <div
                                    style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        marginBottom: "8px",
                                        flexWrap: "wrap",
                                        gap: "8px",
                                    }}
                                >
                                    <label
                                        htmlFor="consultation-reason"
                                        style={{ fontSize: "0.86rem", fontWeight: 600, color: "var(--an-text-strong)", margin: 0 }}
                                    >
                                        Chief Complaint / Symptoms <span style={{ color: "var(--an-error)" }}>*</span>
                                    </label>

                                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                        <select
                                            className="an-select"
                                            value={intakeLang}
                                            onChange={(e) => {
                                                const newLang = e.target.value;
                                                setIntakeLang(newLang);
                                                if (isIntakeListening) {
                                                    stopIntakeVoice();
                                                    startIntakeVoice(newLang);
                                                }
                                            }}
                                            style={{ width: "auto", padding: "5px 10px", fontSize: "0.8rem" }}
                                            title="Choose spoken language for speech recognition"
                                        >
                                            {SUPPORTED_MULTILINGUAL_LANGUAGES.map((l) => (
                                                <option key={l.code} value={l.bcp47}>
                                                    {l.native} ({l.label})
                                                </option>
                                            ))}
                                        </select>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (isIntakeListening) {
                                                    stopIntakeVoice();
                                                } else {
                                                    startIntakeVoice(intakeLang);
                                                }
                                            }}
                                            className={isIntakeListening ? "an-btn-danger" : "an-btn-primary"}
                                            style={{ padding: "6px 14px", borderRadius: "999px", fontSize: "0.8rem" }}
                                        >
                                            {isIntakeListening ? "Listening (Tap to Stop)" : "🎙 Voice Speak"}
                                        </button>
                                    </div>
                                </div>

                                <textarea
                                    id="consultation-reason"
                                    rows={4}
                                    className="an-textarea"
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value)}
                                    placeholder="Describe your symptoms or tap 'Voice Speak' to dictate in your preferred Indian language..."
                                    required
                                    style={{
                                        borderColor: isIntakeListening ? "var(--an-forest)" : undefined,
                                        lineHeight: 1.55,
                                    }}
                                />

                                {isIntakeListening && (
                                    <div className="an-alert warning" style={{ marginTop: "8px", marginBottom: 0 }}>
                                        <span>
                                            🎙️ <strong>Live Speech:</strong> {intakeInterim || "Listening... Speak your symptoms clearly."}
                                        </span>
                                    </div>
                                )}

                                {intakeError && (
                                    <div style={{ marginTop: "8px", fontSize: "0.82rem", color: "var(--an-error)" }}>
                                        ⚠ {intakeError}
                                    </div>
                                )}

                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "6px" }}>
                                    <span style={{ fontSize: "0.76rem", color: "var(--an-muted)" }}>
                                        Recognized speech is editable. Review before sending.
                                    </span>
                                    {reason && (
                                        <button
                                            type="button"
                                            onClick={() => setReason("")}
                                            style={{
                                                background: "none",
                                                border: "none",
                                                fontSize: "0.78rem",
                                                color: "var(--an-muted)",
                                                textDecoration: "underline",
                                                cursor: "pointer",
                                                padding: 0,
                                            }}
                                        >
                                            Clear text
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Priority */}
                            <div style={{ marginBottom: "22px" }}>
                                <label style={{ display: "block", fontSize: "0.86rem", fontWeight: 600, color: "var(--an-text-strong)", marginBottom: "8px" }}>
                                    Consultation Priority
                                </label>
                                <div className="an-two-col">
                                    <label
                                        style={{
                                            padding: "12px 14px",
                                            borderRadius: "var(--an-radius-sm)",
                                            border: `1.5px solid ${urgency === "routine" ? "var(--an-forest)" : "var(--an-border)"}`,
                                            background: urgency === "routine" ? "var(--an-sage-pale)" : "var(--an-white)",
                                            cursor: "pointer",
                                            display: "flex",
                                            alignItems: "flex-start",
                                            gap: "10px",
                                        }}
                                    >
                                        <input
                                            type="radio"
                                            name="urgency"
                                            value="routine"
                                            checked={urgency === "routine"}
                                            onChange={() => setUrgency("routine")}
                                            style={{ marginTop: "3px", accentColor: "var(--an-forest)" }}
                                        />
                                        <div>
                                            <div style={{ fontWeight: 700, fontSize: "0.86rem", color: urgency === "routine" ? "var(--an-forest)" : "var(--an-text-strong)" }}>
                                                Standard Routine
                                            </div>
                                            <div style={{ fontSize: "0.75rem", color: "var(--an-muted)", marginTop: "1px" }}>
                                                Standard medical review
                                            </div>
                                        </div>
                                    </label>

                                    <label
                                        style={{
                                            padding: "12px 14px",
                                            borderRadius: "var(--an-radius-sm)",
                                            border: `1.5px solid ${urgency === "urgent" ? "var(--an-error)" : "var(--an-border)"}`,
                                            background: urgency === "urgent" ? "var(--an-error-light)" : "var(--an-white)",
                                            cursor: "pointer",
                                            display: "flex",
                                            alignItems: "flex-start",
                                            gap: "10px",
                                        }}
                                    >
                                        <input
                                            type="radio"
                                            name="urgency"
                                            value="urgent"
                                            checked={urgency === "urgent"}
                                            onChange={() => setUrgency("urgent")}
                                            style={{ marginTop: "3px", accentColor: "var(--an-error)" }}
                                        />
                                        <div>
                                            <div style={{ fontWeight: 700, fontSize: "0.86rem", color: urgency === "urgent" ? "var(--an-error)" : "var(--an-text-strong)" }}>
                                                High Priority
                                            </div>
                                            <div style={{ fontSize: "0.75rem", color: "var(--an-muted)", marginTop: "1px" }}>
                                                Urgent medical triage
                                            </div>
                                        </div>
                                    </label>
                                </div>
                            </div>

                            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", paddingTop: "12px", borderTop: "1px solid var(--an-border)" }}>
                                <button
                                    type="button"
                                    onClick={() => setSelectedDoctor(null)}
                                    disabled={submitting}
                                    className="an-btn-secondary"
                                >
                                    Cancel
                                </button>
                                <button type="submit" disabled={submitting} className="an-btn-primary">
                                    {submitting ? "Sending Request..." : "Send Request Now"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function PatientConsultationPage() {
    return (
        <Suspense fallback={<div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>Loading consultation directory...</div>}>
            <PatientConsultationContent />
        </Suspense>
    );
}
