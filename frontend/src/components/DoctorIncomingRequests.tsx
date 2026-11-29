"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
    getDoctorPendingRequests,
    respondToConsultationRequest,
    subscribeToDoctorRequests,
    type ConsultationRequest,
} from "@/lib/consultationService";

export default function DoctorIncomingRequests() {
    const { user } = useAuth();
    const [pendingRequests, setPendingRequests] = useState<ConsultationRequest[]>([]);
    const [recentActions, setRecentActions] = useState<{ id: string; name: string; action: "accepted" | "rejected"; room_id: string }[]>([]);
    const [loading, setLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [activeNotification, setActiveNotification] = useState<ConsultationRequest | null>(null);
    const [actionLoading, setActionLoading] = useState<string | null>(null);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    const router = useRouter();
    const doctorId = user?.id;
    const doctorName = user?.user_metadata?.full_name || "Doctor";
    const audioContextRef = useRef<AudioContext | null>(null);
    const seenRequestIdsRef = useRef<Set<string>>(new Set());

    // Play a gentle alert tone using Web Audio API synthesis
    const playNotificationChime = useCallback(() => {
        try {
            const ctx = audioContextRef.current || new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
            audioContextRef.current = ctx;

            const now = ctx.currentTime;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();

            osc.type = "sine";
            osc.frequency.setValueAtTime(587.33, now); // D5
            osc.frequency.setValueAtTime(880, now + 0.15); // A5

            gain.gain.setValueAtTime(0.15, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.start(now);
            osc.stop(now + 0.5);
        } catch {
            // Audio synthesis not allowed before user interaction
        }
    }, []);

    // Load initial pending requests
    const loadRequests = useCallback(async () => {
        if (!doctorId) return;
        setIsRefreshing(true);
        try {
            const list = await getDoctorPendingRequests(doctorId);
            // Strict deduplication by ID, room_id, and patient_id
            const deduped: ConsultationRequest[] = [];
            const seenRooms = new Set<string>();
            const seenPatients = new Set<string>();

            for (const r of list) {
                const roomKey = r.room_id || r.id;
                if (seenRooms.has(roomKey) || seenPatients.has(r.patient_id)) {
                    continue;
                }
                seenRooms.add(roomKey);
                seenPatients.add(r.patient_id);
                seenRequestIdsRef.current.add(r.id);
                if (r.room_id) seenRequestIdsRef.current.add(r.room_id);
                deduped.push(r);
            }

            setPendingRequests(deduped);
        } catch (err) {
            console.error("Failed to load doctor requests:", err);
        } finally {
            setLoading(false);
            setIsRefreshing(false);
        }
    }, [doctorId]);

    useEffect(() => {
        loadRequests();
    }, [loadRequests]);

    // Realtime: Listen for incoming consultation requests & cancellations
    useEffect(() => {
        if (!doctorId) return;

        const unsubscribe = subscribeToDoctorRequests(
            doctorId,
            (newReq) => {
                console.log("Realtime incoming request received by doctor:", newReq);
                const reqKey = newReq.room_id || newReq.id;
                const isNew = !seenRequestIdsRef.current.has(newReq.id) && !seenRequestIdsRef.current.has(reqKey);
                seenRequestIdsRef.current.add(newReq.id);
                if (newReq.room_id) seenRequestIdsRef.current.add(newReq.room_id);

                if (isNew) {
                    playNotificationChime();
                    setActiveNotification(newReq);
                }

                setPendingRequests((prev) => {
                    // Prevent duplicate entries by ID, room_id, or active patient
                    if (
                        prev.some(
                            (r) =>
                                r.id === newReq.id ||
                                (r.room_id && newReq.room_id && r.room_id === newReq.room_id) ||
                                (r.patient_id === newReq.patient_id && r.status === "pending")
                        )
                    ) {
                        return prev;
                    }
                    return [newReq, ...prev];
                });
            },
            (cancelledId) => {
                console.log("Realtime cancellation received:", cancelledId);
                setPendingRequests((prev) => prev.filter((r) => r.id !== cancelledId && r.room_id !== cancelledId));
                setActiveNotification((prev) => (prev?.id === cancelledId || prev?.room_id === cancelledId ? null : prev));
            }
        );

        return () => {
            unsubscribe();
        };
    }, [doctorId, playNotificationChime]);

    // Handle Doctor Accept
    const handleAccept = async (req: ConsultationRequest) => {
        if (!doctorId) return;
        setActionLoading(req.id);
        setErrorMsg(null);

        try {
            const resp = await respondToConsultationRequest(
                req.id,
                doctorId,
                req.patient_id,
                true,
                doctorName
            );

            const isSuccess = typeof resp === "object" ? resp.success : Boolean(resp);
            const targetRoom = (typeof resp === "object" && resp.roomId)
                ? resp.roomId
                : (req.room_id || `room_${req.id}`);

            if (isSuccess) {
                setActiveNotification(null);
                setPendingRequests((prev) => prev.filter((r) => r.id !== req.id));
                setRecentActions((prev) => [
                    { id: req.id, name: req.patient_name, action: "accepted", room_id: targetRoom },
                    ...prev.slice(0, 4),
                ]);
                // Automatically redirect doctor to the live consultation room with patient identity
                router.push(`/doctor/consultation?room_id=${encodeURIComponent(targetRoom)}&patient_id=${encodeURIComponent(req.patient_id)}&patient_name=${encodeURIComponent(req.patient_name)}`);
            } else {
                setErrorMsg(`Could not accept request from ${req.patient_name}. It may have been cancelled or expired.`);
                loadRequests();
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Error accepting request";
            setErrorMsg(msg);
        } finally {
            setActionLoading(null);
        }
    };

    // Handle Doctor Reject
    const handleReject = async (req: ConsultationRequest) => {
        if (!doctorId) return;
        setActionLoading(req.id);
        setErrorMsg(null);

        try {
            const resp = await respondToConsultationRequest(
                req.id,
                doctorId,
                req.patient_id,
                false,
                doctorName
            );

            const isSuccess = typeof resp === "object" ? resp.success : Boolean(resp);

            if (isSuccess) {
                setActiveNotification(null);
                setPendingRequests((prev) => prev.filter((r) => r.id !== req.id));
                setRecentActions((prev) => [
                    { id: req.id, name: req.patient_name, action: "rejected", room_id: req.room_id },
                    ...prev.slice(0, 4),
                ]);
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "Error declining request";
            setErrorMsg(msg);
        } finally {
            setActionLoading(null);
        }
    };

    return (
        <>
            {/* Realtime Urgent / Incoming Consultation Popup Notification */}
            {activeNotification && (
                <div
                    style={{
                        position: "fixed",
                        bottom: "28px",
                        right: "28px",
                        zIndex: 99999,
                        maxWidth: "420px",
                        width: "calc(100vw - 40px)",
                        background: "var(--an-white, #FFFFFF)",
                        borderRadius: "16px",
                        boxShadow: "var(--an-shadow-lg)",
                        border: "2px solid var(--an-forest, #173F35)",
                        overflow: "hidden",
                    }}
                >
                    {/* Header banner */}
                    <div
                        style={{
                            background: "var(--an-forest, #173F35)",
                            padding: "12px 16px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            color: "#ffffff",
                        }}
                    >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span
                                style={{
                                    width: "10px",
                                    height: "10px",
                                    borderRadius: "50%",
                                    backgroundColor: "#22C55E",
                                    boxShadow: "0 0 0 3px rgba(34, 197, 94, 0.4)",
                                    display: "inline-block",
                                }}
                            />
                            <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>Incoming Consultation Request</span>
                        </div>
                        <button
                            onClick={() => setActiveNotification(null)}
                            style={{
                                background: "transparent",
                                border: "none",
                                color: "#ffffff",
                                fontSize: "1.2rem",
                                lineHeight: 1,
                                cursor: "pointer",
                                opacity: 0.85,
                                padding: "2px",
                            }}
                            title="Dismiss popup (request stays in queue)"
                        >
                            ×
                        </button>
                    </div>

                    {/* Body */}
                    <div style={{ padding: "16px" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                            <div style={{ fontSize: "1.05rem", fontWeight: 700, color: "#111827" }}>
                                {activeNotification.patient_name}
                            </div>
                            <span
                                style={{
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    textTransform: "uppercase",
                                    padding: "3px 8px",
                                    borderRadius: "999px",
                                    background: activeNotification.reason.startsWith("[URGENT]") ? "var(--an-error-light)" : "var(--an-sage-pale)",
                                    color: activeNotification.reason.startsWith("[URGENT]") ? "var(--an-error)" : "var(--an-forest)",
                                    border: `1px solid ${activeNotification.reason.startsWith("[URGENT]") ? "var(--an-error-border)" : "var(--an-sage)"}`,
                                }}
                            >
                                {activeNotification.reason.startsWith("[URGENT]") ? "🚨 Urgent" : "Routine"}
                            </span>
                        </div>

                        <p
                            style={{
                                fontSize: "0.85rem",
                                color: "#4B5563",
                                margin: "0 0 14px 0",
                                lineHeight: 1.45,
                                background: "#F9FAFB",
                                padding: "10px 12px",
                                borderRadius: "8px",
                                border: "1px solid #E5E7EB",
                            }}
                        >
                            <strong style={{ color: "#111827" }}>Reason:</strong>{" "}
                            {activeNotification.reason.replace("[URGENT]", "").trim() || "General medical consultation"}
                        </p>

                        {/* Action buttons */}
                        <div style={{ display: "flex", gap: "10px" }}>
                            <button
                                onClick={() => handleAccept(activeNotification)}
                                disabled={actionLoading === activeNotification.id}
                                style={{
                                    flex: 1,
                                    background: "#16A34A",
                                    color: "#ffffff",
                                    border: "none",
                                    borderRadius: "8px",
                                    padding: "10px 14px",
                                    fontWeight: 600,
                                    fontSize: "0.88rem",
                                    cursor: actionLoading === activeNotification.id ? "not-allowed" : "pointer",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: "6px",
                                    boxShadow: "0 2px 4px rgba(22, 163, 74, 0.2)",
                                }}
                            >
                                {actionLoading === activeNotification.id ? "Connecting..." : "📹 Accept & Start"}
                            </button>
                            <button
                                onClick={() => handleReject(activeNotification)}
                                disabled={actionLoading === activeNotification.id}
                                style={{
                                    background: "#F3F4F6",
                                    color: "#4B5563",
                                    border: "1px solid #D1D5DB",
                                    borderRadius: "8px",
                                    padding: "10px 14px",
                                    fontWeight: 500,
                                    fontSize: "0.85rem",
                                    cursor: actionLoading === activeNotification.id ? "not-allowed" : "pointer",
                                }}
                            >
                                Decline
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <div className="card" style={{ marginBottom: "24px" }}>
            <div className="card-header">
                <div className="card-header-left">
                    <div className="card-header-icon blue">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polygon points="23 7 16 12 23 17 23 7" />
                            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                        </svg>
                    </div>
                    <div>
                        <div className="card-title">Live Consultation Requests</div>
                        <div className="card-subtitle">Real-time patient triage &amp; queue</div>
                    </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span
                        className={`status-badge ${pendingRequests.length > 0 ? "processing" : "completed"}`}
                    >
                        {pendingRequests.length} {pendingRequests.length === 1 ? "Pending Request" : "Pending Requests"}
                    </span>
                    <button
                        onClick={loadRequests}
                        disabled={isRefreshing}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            background: isRefreshing ? "var(--d-surface-hover)" : "var(--d-surface)",
                            border: "1px solid var(--d-border)",
                            borderRadius: "var(--d-radius-sm)",
                            padding: "5px 10px",
                            cursor: isRefreshing ? "not-allowed" : "pointer",
                            fontSize: "0.78rem",
                            fontWeight: 500,
                            color: "var(--d-text)",
                            transition: "all 0.15s ease",
                        }}
                        title="Reload pending consultation requests"
                    >
                        <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                                animation: isRefreshing ? "spin 0.8s linear infinite" : "none",
                            }}
                        >
                            <polyline points="23 4 23 10 17 10" />
                            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                        </svg>
                        {isRefreshing ? "Refreshing..." : "Refresh"}
                    </button>
                </div>
            </div>

            <div className="card-body">
                {errorMsg && (
                    <div
                        style={{
                            padding: "10px 14px",
                            borderRadius: "var(--d-radius-sm)",
                            background: "#FEF2F2",
                            border: "1px solid #FCA5A5",
                            color: "#DC2626",
                            fontSize: "0.85rem",
                            marginBottom: "14px",
                        }}
                    >
                        {errorMsg}
                    </div>
                )}

                {loading ? (
                    <p style={{ color: "var(--d-text-muted)", fontSize: "0.9rem", margin: 0 }}>
                        Checking for incoming consultation requests...
                    </p>
                ) : pendingRequests.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "24px 0", color: "var(--d-text-muted)" }}>
                        <svg
                            width="40"
                            height="40"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            style={{ margin: "0 auto 10px", display: "block", opacity: 0.5 }}
                        >
                            <circle cx="12" cy="12" r="10" />
                            <polyline points="12 6 12 12 14 14" />
                        </svg>
                        <p style={{ margin: 0, fontSize: "0.92rem", fontWeight: 500 }}>No pending consultation requests</p>
                        <p style={{ margin: "4px 0 0", fontSize: "0.82rem" }}>
                            You are marked as <strong>Available</strong>. New patient requests will chime here instantly.
                        </p>
                    </div>
                ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                        {pendingRequests.map((req) => {
                            const isUrgent = req.reason.startsWith("[URGENT]");
                            const cleanReason = isUrgent ? req.reason.replace("[URGENT]", "").trim() : req.reason;

                            return (
                                <div
                                    key={req.id}
                                    style={{
                                        padding: "16px 20px",
                                        borderRadius: "var(--d-radius)",
                                        border: `1px solid ${isUrgent ? "#FCA5A5" : "var(--d-border)"}`,
                                        background: isUrgent ? "#FFF5F5" : "var(--d-surface-hover)",
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        flexWrap: "wrap",
                                        gap: "14px",
                                    }}
                                >
                                    <div style={{ flex: 1, minWidth: "240px" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                                            <span style={{ fontWeight: 700, fontSize: "0.98rem", color: "var(--d-text)" }}>
                                                {req.patient_name}
                                            </span>
                                            {isUrgent && (
                                                <span
                                                    style={{
                                                        background: "#EF4444",
                                                        color: "#FFF",
                                                        fontSize: "0.7rem",
                                                        fontWeight: 700,
                                                        padding: "2px 6px",
                                                        borderRadius: "4px",
                                                    }}
                                                >
                                                    HIGH PRIORITY
                                                </span>
                                            )}
                                            <span style={{ fontSize: "0.78rem", color: "var(--d-text-muted)" }}>
                                                {new Date(req.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                            </span>
                                        </div>

                                        <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--d-text)" }}>
                                            <strong>Chief Complaint:</strong> {cleanReason}
                                        </p>
                                    </div>

                                    {/* Action buttons */}
                                    <div style={{ display: "flex", gap: "10px" }}>
                                        <button
                                            onClick={() => handleReject(req)}
                                            disabled={actionLoading === req.id}
                                            style={{
                                                padding: "8px 16px",
                                                borderRadius: "var(--d-radius-sm)",
                                                border: "1px solid var(--d-border)",
                                                background: "var(--d-surface)",
                                                color: "var(--d-text)",
                                                fontWeight: 600,
                                                fontSize: "0.85rem",
                                                cursor: "pointer",
                                            }}
                                        >
                                            Decline
                                        </button>
                                        <button
                                            onClick={() => handleAccept(req)}
                                            disabled={actionLoading === req.id}
                                            style={{
                                                padding: "8px 20px",
                                                borderRadius: "var(--d-radius-sm)",
                                                border: "none",
                                                background: "var(--d-primary)",
                                                color: "#FFF",
                                                fontWeight: 600,
                                                fontSize: "0.85rem",
                                                cursor: "pointer",
                                            }}
                                        >
                                            {actionLoading === req.id ? "Connecting..." : "Accept Request"}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Handled / Accepted list for today */}
                {recentActions.length > 0 && (
                    <div style={{ marginTop: "20px", paddingTop: "14px", borderTop: "1px solid var(--d-border)" }}>
                        <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--d-text-muted)", marginBottom: "8px" }}>
                            Recently Handled Requests:
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                            {recentActions.map((item, idx) => (
                                <div
                                    key={idx}
                                    style={{
                                        fontSize: "0.82rem",
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        color: item.action === "accepted" ? "#059669" : "#6B7280",
                                    }}
                                >
                                    <span>
                                        • {item.action === "accepted" ? "Accepted call from " : "Declined call from "}
                                        <strong>{item.name}</strong>
                                    </span>
                                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                        <span>Room: <code>{item.room_id}</code></span>
                                        {item.action === "accepted" && (
                                            <button
                                                onClick={() => router.push(`/doctor/consultation?room_id=${item.room_id}`)}
                                                style={{
                                                    padding: "3px 8px",
                                                    borderRadius: "4px",
                                                    border: "none",
                                                    background: "var(--d-primary)",
                                                    color: "#FFF",
                                                    fontSize: "0.75rem",
                                                    fontWeight: 600,
                                                    cursor: "pointer",
                                                }}
                                            >
                                                Enter Room
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
        </>
    );
}

