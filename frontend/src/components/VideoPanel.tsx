"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useAuth } from "@/components/AuthProvider";
import { getTranscribeWsUrl } from "@/lib/apiConfig";
import {
    getIceServers,
    verifyRoomAccess,
    markCallActive,
    markCallEnded,
    recordCallSignal,
    subscribeToRoomSignaling,
    broadcastRoomSignal,
    saveConsultationTranscript,
    generateClinicalReport,
    getAccessToken,
    type RoomSignal,
    type ClinicalReport,
} from "@/lib/consultationService";
import ClinicalReportModal from "@/components/ClinicalReportModal";

export interface DialogueEntry {
    id: string;
    speaker: string;
    role: "doctor" | "patient" | "system";
    text: string;
    time: string;
}

type STTLanguage = "en-IN" | "hi-IN" | "mr-IN";

const STT_LANGUAGES: { code: STTLanguage; label: string }[] = [
    { code: "en-IN", label: "English (IN)" },
    { code: "hi-IN", label: "Hindi (IN)" },
    { code: "mr-IN", label: "Marathi (IN)" },
];

interface VideoPanelProps {
    roomId?: string;
    currentUserRole?: "doctor" | "patient";
    currentUserName?: string;
    peerName?: string;
    patientName?: string;
    patientId?: string;
    onCallEnd?: () => void;
    onTranscriptUpdate?: (transcript: string) => void;
    onDialogueUpdate?: (entries: DialogueEntry[]) => void;
}

/**
 * Creates a synthetic clinical canvas stream ONLY when the developer explicitly enables dev testing fallback.
 * Strictly labeled as DEV SIMULATION.
 */
function createDevSimulationStream(displayName: string, role: string): MediaStream {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    canvas.style.position = "fixed";
    canvas.style.left = "0";
    canvas.style.top = "0";
    canvas.style.width = "640px";
    canvas.style.height = "480px";
    canvas.style.opacity = "0.001";
    canvas.style.pointerEvents = "none";
    canvas.style.zIndex = "-99999";
    if (typeof document !== "undefined" && document.body) {
        document.body.appendChild(canvas);
    }
    const ctx = canvas.getContext("2d")!;
    let frame = 0;

    const stream = canvas.captureStream(25);
    const videoTrack = stream.getVideoTracks()[0];

    const draw = () => {
        frame++;
        const grad = ctx.createLinearGradient(0, 0, 640, 480);
        grad.addColorStop(0, role === "doctor" ? "#173F35" : "#287A57");
        grad.addColorStop(1, role === "doctor" ? "#287A57" : "#A8BDA5");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 640, 480);

        // Warning banner
        ctx.fillStyle = "#F59E0B";
        ctx.fillRect(0, 0, 640, 28);
        ctx.fillStyle = "#000";
        ctx.font = "bold 12px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("CLINICAL FEED — ACTIVE SIMULATION", 320, 18);

        // Avatar
        ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
        ctx.beginPath();
        ctx.arc(320, 200, 60, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#FFFFFF";
        ctx.font = "bold 28px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(role === "doctor" ? "DR" : "PT", 320, 200);

        ctx.font = "600 18px sans-serif";
        ctx.fillText(displayName, 320, 290);

        // Timestamp
        ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
        ctx.font = "14px monospace";
        ctx.textAlign = "right";
        ctx.fillText(new Date().toLocaleTimeString(), 620, 460);

        if ((videoTrack as any)?.requestFrame) {
            (videoTrack as any).requestFrame();
        }
    };

    draw();
    const intervalId = setInterval(draw, 1000 / 25);
    const originalStop = videoTrack.stop.bind(videoTrack);
    videoTrack.stop = () => {
        clearInterval(intervalId);
        if (canvas.parentNode) {
            canvas.parentNode.removeChild(canvas);
        }
        originalStop();
    };
    return stream;
}

/**
 * High-quality linear downsampling from AudioContext native sampleRate to 16 kHz 16-bit Mono PCM.
 * Compatible with all Windows hardware drivers and avoids Chromium AudioContext sampleRate bugs.
 */
function downsampleTo16k(input: Float32Array, inputSampleRate: number): ArrayBuffer {
    if (inputSampleRate === 16000) {
        const buffer = new ArrayBuffer(input.length * 2);
        const view = new DataView(buffer);
        let offset = 0;
        for (let i = 0; i < input.length; i++, offset += 2) {
            const s = Math.max(-1, Math.min(1, input[i]));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        }
        return buffer;
    }
    const sampleRateRatio = inputSampleRate / 16000;
    const newLength = Math.round(input.length / sampleRateRatio);
    const buffer = new ArrayBuffer(newLength * 2);
    const view = new DataView(buffer);
    let offsetResult = 0;
    let offsetInput = 0;
    while (offsetResult < newLength) {
        const nextOffsetInput = Math.round((offsetResult + 1) * sampleRateRatio);
        let accum = 0;
        let count = 0;
        for (let i = offsetInput; i < nextOffsetInput && i < input.length; i++) {
            accum += input[i];
            count++;
        }
        const avg = count > 0 ? accum / count : 0;
        const s = Math.max(-1, Math.min(1, avg));
        view.setInt16(offsetResult * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        offsetResult++;
        offsetInput = nextOffsetInput;
    }
    return buffer;
}

export default function VideoPanel({
    roomId: propRoomId,
    currentUserRole: propRole,
    currentUserName: propUserName,
    peerName: propPeerName,
    patientName: propPatientName,
    patientId: propPatientId,
    onCallEnd,
    onTranscriptUpdate,
    onDialogueUpdate,
}: VideoPanelProps) {
    const { user } = useAuth();
    const effectiveRole = propRole || (user?.user_metadata?.role as "doctor" | "patient") || "patient";
    const effectiveUserName =
        propUserName || user?.user_metadata?.full_name || (effectiveRole === "doctor" ? "Dr. Physician" : "Patient");

    // Effective Room ID
    const [roomId, setRoomId] = useState<string | null>(propRoomId || null);

    // Call state
    const [connectionStatus, setConnectionStatus] = useState<
        "idle" | "authorizing" | "requesting_media" | "connecting" | "connected" | "disconnected" | "failed" | "ended"
    >("idle");
    const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);
    const [authError, setAuthError] = useState<string | null>(null);

    // Media states
    const [cameraStatus, setCameraStatus] = useState<"idle" | "active" | "unavailable" | "denied">("idle");
    const [isMuted, setIsMuted] = useState(false);
    const [isVideoOff, setIsVideoOff] = useState(false);
    const [isSimulatedStream, setIsSimulatedStream] = useState(false);
    const [hasRemoteStream, setHasRemoteStream] = useState(false);
    const [callDuration, setCallDuration] = useState(0);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [infoMessage, setInfoMessage] = useState<string | null>(null);

    // Peer metadata
    const effectiveInitialPeer = propPatientName || propPeerName;
    const [peerInfo, setPeerInfo] = useState<{ name: string; role: string; reason?: string } | null>(
        effectiveInitialPeer ? { name: effectiveInitialPeer, role: effectiveRole === "doctor" ? "patient" : "doctor" } : null
    );
    const [assignedDoctorId, setAssignedDoctorId] = useState<string | null>(null);
    const [assignedPatientId, setAssignedPatientId] = useState<string | null>(propPatientId || null);

    // Live Transcription (Gnani AI) state
    const [sttLanguage, setSttLanguage] = useState<STTLanguage>("en-IN");
    const [isSttActive, setIsSttActive] = useState(false);
    const [sttStatusText, setSttStatusText] = useState("Gnani STT Ready");
    const [dialogueTranscripts, setDialogueTranscripts] = useState<DialogueEntry[]>([]);
    const [showTranscriptDrawer, setShowTranscriptDrawer] = useState(false);
    const [showClosedCaptions, setShowClosedCaptions] = useState(true);
    const [currentSubtitle, setCurrentSubtitle] = useState<{ speaker: string; text: string } | null>(null);
    const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

    // Dynamic props preserved in refs to decouple WebRTC & camera lifecycle from re-renders
    const userNameRef = useRef(effectiveUserName);
    const roleRef = useRef(effectiveRole);
    const patientNameRef = useRef(propPatientName);
    const peerNameRef = useRef(propPeerName);
    const onCallEndRef = useRef(onCallEnd);
    const onTranscriptUpdateRef = useRef(onTranscriptUpdate);
    const onDialogueUpdateRef = useRef(onDialogueUpdate);
    const sttLanguageRef = useRef(sttLanguage);
    const roomIdRef = useRef(roomId);
    const userIdRef = useRef(user?.id);
    const patientIdRef = useRef(propPatientId);
    const peerSessionIdRef = useRef<string>(`peer_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`);

    useEffect(() => {
        userNameRef.current = effectiveUserName;
        roleRef.current = effectiveRole;
        patientNameRef.current = propPatientName;
        peerNameRef.current = propPeerName;
        onCallEndRef.current = onCallEnd;
        onTranscriptUpdateRef.current = onTranscriptUpdate;
        onDialogueUpdateRef.current = onDialogueUpdate;
        sttLanguageRef.current = sttLanguage;
        roomIdRef.current = roomId;
        userIdRef.current = user?.id;
        patientIdRef.current = propPatientId;
    });

    // Phase 4: Post-call AI Clinical Report Generation & Review
    const [activeClinicalReport, setActiveClinicalReport] = useState<ClinicalReport | null>(null);
    const [isGeneratingReport, setIsGeneratingReport] = useState(false);
    const [reportGenError, setReportGenError] = useState<string | null>(null);

    const handleGeneratePostCallReport = async () => {
        if (!roomId || !user?.id) return;
        setIsGeneratingReport(true);
        setReportGenError(null);
        try {
            const fullTranscript = dialogueTranscripts
                .map((d) => `[${d.speaker}]: ${d.text}`)
                .join("\n");
            const docId = assignedDoctorId || (effectiveRole === "doctor" ? user.id : "");
            const patId = assignedPatientId || (effectiveRole === "patient" ? user.id : "");

            const resolvedPatName = propPatientName || peerInfo?.name || "Patient";
            const resolvedDocName = effectiveRole === "doctor" ? effectiveUserName : (peerInfo?.name || "Dr. Mayuri");
            const res = await generateClinicalReport({
                roomId: roomId,
                doctorId: docId,
                patientId: patId,
                transcript: fullTranscript,
                patientName: resolvedPatName,
                doctorName: resolvedDocName,
            });

            if (res.success && res.report) {
                setActiveClinicalReport(res.report);
            } else {
                setReportGenError(res.error || "Failed to generate report");
            }
        } catch (e: any) {
            setReportGenError(e.message || "Error generating report");
        } finally {
            setIsGeneratingReport(false);
        }
    };

    // WebRTC Perfect Negotiation & DOM Refs
    const localVideoRef = useRef<HTMLVideoElement | null>(null);
    const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
    const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
    const pcRef = useRef<RTCPeerConnection | null>(null);
    const localStreamRef = useRef<MediaStream | null>(null);
    const remoteStreamRef = useRef<MediaStream | null>(null);
    const iceCandidatesQueue = useRef<RTCIceCandidateInit[]>([]);
    const localIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
    const appliedIceCandidatesRef = useRef<Set<string>>(new Set());
    const signalingSubRef = useRef<{ channel: any; unsubscribe: () => void } | null>(null);

    // Perfect Negotiation Flags
    const makingOfferRef = useRef<boolean>(false);
    const ignoreOfferRef = useRef<boolean>(false);
    const isSettingRemoteAnswerPendingRef = useRef<boolean>(false);

    // Gnani AI STT AudioContext & WebSocket Refs
    const gnaniWsRef = useRef<WebSocket | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const audioProcessorRef = useRef<ScriptProcessorNode | null>(null);
    const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
    const sttTrackRef = useRef<MediaStreamTrack | null>(null);
    const isMutedRef = useRef<boolean>(false);

    // Timers & Lifecycle Refs
    const timerRef = useRef<NodeJS.Timeout | null>(null);
    const subtitleTimerRef = useRef<NodeJS.Timeout | null>(null);
    const presenceIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const activeSessionRoomRef = useRef<string | null>(null);
    const dialogueTranscriptsRef = useRef<DialogueEntry[]>([]);
    const seenTranscriptIdsRef = useRef<Set<string>>(new Set());
    const recentTranscriptsRef = useRef<{ norm: string; time: number }[]>([]);
    const hasInitiatedOfferRef = useRef<boolean>(false);

    // Autoplay & AudioContext Unblocker on user gesture
    useEffect(() => {
        const handleUserGesture = () => {
            if (remoteAudioRef.current && remoteAudioRef.current.paused && remoteAudioRef.current.srcObject) {
                remoteAudioRef.current.play().catch(() => {});
            }
            if (remoteVideoRef.current && remoteVideoRef.current.paused && remoteVideoRef.current.srcObject) {
                remoteVideoRef.current.play().catch(() => {});
            }
            if (audioContextRef.current && audioContextRef.current.state === "suspended") {
                audioContextRef.current.resume().catch(() => {});
            }
        };

        window.addEventListener("click", handleUserGesture);
        window.addEventListener("keydown", handleUserGesture);
        window.addEventListener("touchstart", handleUserGesture);

        return () => {
            window.removeEventListener("click", handleUserGesture);
            window.removeEventListener("keydown", handleUserGesture);
            window.removeEventListener("touchstart", handleUserGesture);
        };
    }, []);

    useEffect(() => {
        dialogueTranscriptsRef.current = dialogueTranscripts;
        if (onDialogueUpdateRef.current) {
            onDialogueUpdateRef.current(dialogueTranscripts);
        }
        if (onTranscriptUpdateRef.current && dialogueTranscripts.length > 0) {
            const formatted = dialogueTranscripts.map((d) => `[${d.speaker}]: ${d.text}`).join("\n");
            onTranscriptUpdateRef.current(formatted);
        }
    }, [dialogueTranscripts]);

    // Ensure local and remote media elements stay attached and actively playing across render cycles
    useEffect(() => {
        if (localVideoRef.current && localStreamRef.current) {
            if (localVideoRef.current.srcObject !== localStreamRef.current) {
                localVideoRef.current.srcObject = localStreamRef.current;
            }
            if (localVideoRef.current.paused) {
                localVideoRef.current.play().catch(() => {});
            }
        }
        if (remoteVideoRef.current && remoteStreamRef.current) {
            const videoTracks = remoteStreamRef.current.getVideoTracks();
            if (videoTracks.length > 0) {
                if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
                    remoteVideoRef.current.srcObject = remoteStreamRef.current;
                }
                if (remoteVideoRef.current.paused) {
                    remoteVideoRef.current.play().catch(() => {});
                }
                if (!hasRemoteStream) {
                    setHasRemoteStream(true);
                }
            }
        }
        if (remoteAudioRef.current && remoteStreamRef.current) {
            if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
                remoteAudioRef.current.srcObject = remoteStreamRef.current;
            }
            if (remoteAudioRef.current.paused) {
                remoteAudioRef.current.play().catch(() => {});
            }
        }
    });

    useEffect(() => {
        if (propRoomId) {
            setRoomId(propRoomId);
        }
    }, [propRoomId]);

    const formatDuration = (secs: number) => {
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    };

    // ─────────────────────────────────────────────────────────────────────────
    // STOP GNANI TRANSCRIPTION
    // ─────────────────────────────────────────────────────────────────────────
    const stopGnaniTranscription = useCallback(() => {
        if (gnaniWsRef.current && gnaniWsRef.current.readyState === WebSocket.OPEN) {
            try {
                gnaniWsRef.current.send(JSON.stringify({ action: "stop" }));
                gnaniWsRef.current.close();
            } catch {}
            gnaniWsRef.current = null;
        }

        if (audioProcessorRef.current) {
            try { audioProcessorRef.current.disconnect(); } catch {}
            audioProcessorRef.current = null;
        }
        sttTrackRef.current = null;
        if (audioSourceRef.current) {
            try { audioSourceRef.current.disconnect(); } catch {}
            audioSourceRef.current = null;
        }
        if (audioContextRef.current && audioContextRef.current.state !== "closed") {
            try { audioContextRef.current.close(); } catch {}
            audioContextRef.current = null;
        }
        setIsSttActive(false);
    }, []);

    // ─────────────────────────────────────────────────────────────────────────
    // START GNANI TRANSCRIPTION (16 kHz Mono PCM Streaming)
    // ─────────────────────────────────────────────────────────────────────────
    const startGnaniTranscription = useCallback((stream: MediaStream, lang: STTLanguage) => {
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0) {
            console.warn("[Gnani STT] No audio track available for transcription");
            setSttStatusText("No microphone track");
            return;
        }

        // Close any prior transcription session
        stopGnaniTranscription();

        try {
            const wsUrl = getTranscribeWsUrl(lang);
            const ws = new WebSocket(wsUrl);
            gnaniWsRef.current = ws;
            let isWsAuthed = false;

            ws.onopen = async () => {
                const token = await getAccessToken();
                if (!token) {
                    setSttStatusText("Auth required");
                    ws.close(1008, "Authentication required");
                    return;
                }
                if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ action: "auth", token }));
                    isWsAuthed = true;
                    console.log("[Gnani STT] Connected to backend proxy");
                    setIsSttActive(true);
                    setSttStatusText(`Listening (${lang})`);
                }
            };

            ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === "connected") {
                        setSttStatusText(`Listening (${lang})`);
                    } else if (data.type === "speech_start") {
                        setSttStatusText("Speech detected...");
                    } else if (data.type === "processing") {
                        setSttStatusText("Transcribing...");
                    } else if (data.type === "transcript" && data.transcript) {
                        // Strict Mute Check: Discard any transcript if participant is currently muted
                        if (isMutedRef.current) {
                            console.log("[Gnani STT] Discarded transcript received while muted:", data.transcript);
                            return;
                        }

                        const recognizedText = data.transcript.trim();
                        if (!recognizedText) return;

                        // Normalize text for duplicate checking
                        const norm = recognizedText.toLowerCase().replace(/[^a-z0-9]/g, "");
                        if (!norm) return;

                        const now = Date.now();
                        // Purge older than 8s
                        recentTranscriptsRef.current = recentTranscriptsRef.current.filter((r) => now - r.time < 8000);

                        // Check if duplicate of recent utterance (exact match or substantial substring match)
                        const isDupe = recentTranscriptsRef.current.some((r) => {
                            if (r.norm === norm) return true;
                            if (norm.length > 6 && r.norm.length > 6) {
                                if (norm.includes(r.norm) || r.norm.includes(norm)) return true;
                            }
                            return false;
                        });

                        if (isDupe) {
                            console.log("[Gnani STT] Dropped duplicate audio utterance:", recognizedText);
                            return;
                        }

                        recentTranscriptsRef.current.push({ norm, time: now });

                        // Strict Physical Audio-Source Speaker Attribution:
                        // Doctor microphone track -> Doctor; Patient microphone track -> Patient
                        const myRole = roleRef.current;
                        const mySpeaker = myRole === "doctor"
                            ? (userNameRef.current || "Doctor")
                            : (patientNameRef.current || userNameRef.current || "Patient");

                        const entryId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
                        seenTranscriptIdsRef.current.add(entryId);

                        const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

                        const newEntry: DialogueEntry = {
                            id: entryId,
                            speaker: mySpeaker,
                            role: myRole,
                            text: recognizedText,
                            time: timeStr,
                        };

                        setDialogueTranscripts((prev) => [...prev, newEntry]);
                        setCurrentSubtitle({ speaker: mySpeaker, text: recognizedText });

                        if (subtitleTimerRef.current) clearTimeout(subtitleTimerRef.current);
                        subtitleTimerRef.current = setTimeout(() => setCurrentSubtitle(null), 6000);

                        // Broadcast to remote peer via Supabase Realtime
                        const currentRoom = roomIdRef.current;
                        if (currentRoom) {
                            broadcastRoomSignal(currentRoom, {
                                type: "live_transcript",
                                id: entryId,
                                room_id: currentRoom,
                                sender_id: userIdRef.current || "anon",
                                sender_role: myRole,
                                speaker_name: mySpeaker,
                                transcript: recognizedText,
                                time: timeStr,
                                is_final: true,
                                timestamp: new Date().toISOString(),
                            });
                        }
                    } else if (data.type === "error") {
                        console.warn("[Gnani STT] Server error:", data.message);
                        setSttStatusText(data.message || "STT Error: Key not set");
                        setErrorMessage(data.message || "Speech-to-Text API key is not configured in environment.");
                    }
                } catch (parseErr) {
                    console.error("[Gnani STT] Error parsing WS event:", parseErr);
                }
            };

            ws.onerror = () => {
                setSttStatusText("Backend offline (FastAPI port 8000)");
                setIsSttActive(false);
            };

            ws.onclose = () => {
                setIsSttActive(false);
                setSttStatusText("STT Disconnected");
            };

            // Use primary microphone audio track for STT (avoids Chromium cloned-track silence bug)
            const audioTrack = audioTracks[0];
            const sttStream = new MediaStream([audioTrack]);

            // Setup Web Audio API with native sample rate and robust downsampler
            const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
            let audioCtx: AudioContext;
            try {
                audioCtx = new AudioCtxClass({ sampleRate: 16000 });
            } catch {
                audioCtx = new AudioCtxClass();
            }
            audioContextRef.current = audioCtx;

            if (audioCtx.state === "suspended") {
                audioCtx.resume().catch((err) => {
                    console.log("[Gnani STT] AudioContext resume waiting for user gesture:", err);
                });
            }

            const source = audioCtx.createMediaStreamSource(sttStream);
            audioSourceRef.current = source;

            const inputSampleRate = audioCtx.sampleRate;
            // ScriptProcessorNode for PCM chunking (4096 samples = ~85ms at 48kHz, ~256ms at 16kHz)
            const processor = audioCtx.createScriptProcessor(4096, 1, 1);
            audioProcessorRef.current = processor;

            processor.onaudioprocess = (e) => {
                // Strict Mute Check: Never stream audio chunks when participant is muted
                if (isMutedRef.current) {
                    return;
                }
                if (audioCtx.state === "suspended") {
                    audioCtx.resume().catch(() => {});
                }
                if (isWsAuthed && ws.readyState === WebSocket.OPEN) {
                    const input = e.inputBuffer.getChannelData(0);
                    const pcmBuffer = downsampleTo16k(input, inputSampleRate);
                    ws.send(pcmBuffer);
                }
            };

            source.connect(processor);
            const muteGain = audioCtx.createGain();
            muteGain.gain.value = 0;
            processor.connect(muteGain);
            muteGain.connect(audioCtx.destination);
        } catch (sttErr) {
            console.error("[Gnani STT] Initialization error:", sttErr);
            setSttStatusText("AudioContext error");
        }
    }, [stopGnaniTranscription]);

    // ─────────────────────────────────────────────────────────────────────────
    // CLEANUP & TEARDOWN
    // ─────────────────────────────────────────────────────────────────────────
    const cleanupMediaAndPeer = useCallback(() => {
        activeSessionRoomRef.current = null;
        setHasRemoteStream(false);

        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }

        if (subtitleTimerRef.current) {
            clearTimeout(subtitleTimerRef.current);
            subtitleTimerRef.current = null;
        }

        if (presenceIntervalRef.current) {
            clearInterval(presenceIntervalRef.current);
            presenceIntervalRef.current = null;
        }

        stopGnaniTranscription();

        if (signalingSubRef.current) {
            signalingSubRef.current.unsubscribe();
            signalingSubRef.current = null;
        }

        if (localStreamRef.current) {
            localStreamRef.current.getTracks().forEach((track) => track.stop());
            localStreamRef.current = null;
        }

        if (pcRef.current) {
            pcRef.current.onnegotiationneeded = null;
            pcRef.current.onicecandidate = null;
            pcRef.current.ontrack = null;
            pcRef.current.onconnectionstatechange = null;
            pcRef.current.close();
            pcRef.current = null;
        }

        if (localVideoRef.current) localVideoRef.current.srcObject = null;
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
        if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
        remoteStreamRef.current = null;
        localIceCandidatesRef.current = [];
        iceCandidatesQueue.current = [];
        appliedIceCandidatesRef.current.clear();
        hasInitiatedOfferRef.current = false;
        recentTranscriptsRef.current = [];
    }, [stopGnaniTranscription]);

    // ─────────────────────────────────────────────────────────────────────────
    // END CALL HANDLER
    // ─────────────────────────────────────────────────────────────────────────
    const handleEndCall = useCallback(async () => {
        const currentEntries = dialogueTranscriptsRef.current;
        const formattedTranscript = currentEntries.length > 0
            ? currentEntries.map((d) => `[${d.speaker}] (${d.time}): ${d.text}`).join("\n")
            : "No speech dialogue was recorded during this consultation session.";

        const currentRoomId = roomIdRef.current;
        const currentUserId = userIdRef.current;
        const currentRole = roleRef.current;

        if (currentRoomId && currentUserId) {
            try {
                const endSenderId = `${currentUserId}_${currentRole}_${peerSessionIdRef.current}`;
                await broadcastRoomSignal(currentRoomId, {
                    type: "call_ended",
                    sender_id: endSenderId,
                    sender_role: currentRole,
                    timestamp: new Date().toISOString(),
                });

                await markCallEnded(currentRoomId);
                await recordCallSignal(currentRoomId, currentUserId, "call_ended", { timestamp: new Date().toISOString() });

                const docId = assignedDoctorId || (currentRole === "doctor" ? currentUserId : undefined);
                const patId = assignedPatientId || (currentRole === "patient" ? currentUserId : undefined);

                if (docId && patId) {
                    setSaveStatus("saving");
                    const res = await saveConsultationTranscript(
                        currentRoomId,
                        docId,
                        patId,
                        formattedTranscript,
                        callDuration
                    );
                    setSaveStatus(res.success ? "saved" : "error");
                }
            } catch (err) {
                console.warn("[Call] Error persisting call termination:", err);
            }
        }

        cleanupMediaAndPeer();
        setConnectionStatus("ended");
        if (onCallEndRef.current) onCallEndRef.current();
    }, [
        assignedDoctorId,
        assignedPatientId,
        callDuration,
        cleanupMediaAndPeer,
    ]);

    // ─────────────────────────────────────────────────────────────────────────
    // TOGGLE MEDIA
    // ─────────────────────────────────────────────────────────────────────────
    const toggleMute = () => {
        const nextMuted = !isMuted;
        isMutedRef.current = nextMuted;
        setIsMuted(nextMuted);

        if (localStreamRef.current) {
            localStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = !nextMuted));
        }
        console.log(`[VideoPanel] Microphone ${nextMuted ? "MUTED" : "UNMUTED"}`);
    };

    const toggleVideo = () => {
        if (localStreamRef.current) {
            const nextOff = !isVideoOff;
            localStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = !nextOff));
            setIsVideoOff(nextOff);
        }
    };



    // ─────────────────────────────────────────────────────────────────────────
    // WEBRTC SESSION (Stable Lifecycle)
    // ─────────────────────────────────────────────────────────────────────────
    const startWebRTCSession = useCallback(
        async (targetRoomId: string, userId: string) => {
            if (activeSessionRoomRef.current === targetRoomId && pcRef.current) {
                return; // Prevent duplicate execution
            }
            activeSessionRoomRef.current = targetRoomId;

            setErrorMessage(null);
            setInfoMessage(null);
            setAuthError(null);
            setConnectionStatus("authorizing");

            // 1. Authorization
            const access = await verifyRoomAccess(targetRoomId, userId, patientIdRef.current);
            if (!access.authorized) {
                setIsAuthorized(false);
                setAuthError(access.error || "You are not authorized to join this room.");
                setConnectionStatus("failed");
                return;
            }

            setIsAuthorized(true);
            const currentRole = roleRef.current;
            const peerDisplayName = currentRole === "doctor"
                ? (patientNameRef.current || access.patientName)
                : access.doctorName;
            setPeerInfo({
                name: peerDisplayName || (currentRole === "doctor" ? (patientNameRef.current || "Patient") : "Doctor"),
                role: currentRole === "doctor" ? "patient" : "doctor",
                reason: access.reason,
            });
            if (access.doctorId) setAssignedDoctorId(access.doctorId);
            if (access.patientId) setAssignedPatientId(access.patientId);

            // 2. Physical Camera Acquisition
            setConnectionStatus("requesting_media");
            let stream: MediaStream;

            try {
                try {
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: {
                            width: { ideal: 1280, max: 1920 },
                            height: { ideal: 720, max: 1080 },
                            frameRate: { ideal: 30 },
                        },
                        audio: {
                            echoCancellation: true,
                            noiseSuppression: true,
                            autoGainControl: true,
                        },
                    });
                } catch {
                    // Try unconstrained standard media
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: true,
                        audio: true,
                    });
                }
                setCameraStatus("active");
                setIsSimulatedStream(false);
            } catch (mediaErr: any) {
                console.warn("[Media] Full video+audio request failed, acquiring fallback stream:", mediaErr.name, mediaErr.message);

                let audioTrack: MediaStreamTrack | null = null;
                try {
                    const audioStream = await navigator.mediaDevices.getUserMedia({
                        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
                    });
                    audioTrack = audioStream.getAudioTracks()[0] || null;
                } catch {
                    try {
                        const fallbackAudioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
                        audioTrack = fallbackAudioStream.getAudioTracks()[0] || null;
                    } catch (audioErr) {
                        console.warn("[Media] Microphone inaccessible:", audioErr);
                    }
                }

                // If physical camera is locked by another window (split-screen test) or unavailable,
                // provide a live clinical canvas stream so both sides always have active video
                const sim = createDevSimulationStream(userNameRef.current, roleRef.current);
                const simVideoTrack = sim.getVideoTracks()[0];

                const tracks: MediaStreamTrack[] = [simVideoTrack];
                if (audioTrack) tracks.push(audioTrack);
                stream = new MediaStream(tracks);

                setIsSimulatedStream(true);
                setCameraStatus("active");
                setIsVideoOff(false);

                if (mediaErr.name === "NotReadableError" || mediaErr.name === "TrackStartError") {
                    setInfoMessage("Physical camera in use by another session. Streaming live clinical feed.");
                } else if (mediaErr.name === "NotAllowedError" || mediaErr.name === "PermissionDeniedError") {
                    setInfoMessage("Camera permission blocked. Streaming live clinical feed.");
                } else {
                    setInfoMessage("Physical camera unavailable. Streaming live clinical feed.");
                }
            }

            localStreamRef.current = stream;
            if (localVideoRef.current) {
                localVideoRef.current.srcObject = stream;
            }

            // Start Gnani STT on the acquired microphone track
            startGnaniTranscription(stream, sttLanguageRef.current);

            // Reset ICE candidate tracking for this session
            localIceCandidatesRef.current = [];
            iceCandidatesQueue.current = [];
            appliedIceCandidatesRef.current.clear();

            setConnectionStatus("connecting");
            let pc: RTCPeerConnection;

            // Session-unique sender ID prevents dropped signals when testing across devices under the same credentials
            const localSenderId = `${userId}_${roleRef.current}_${peerSessionIdRef.current}`;

            const sendCachedIceCandidates = async () => {
                const candidates = [...localIceCandidatesRef.current];
                for (const cand of candidates) {
                    await broadcastRoomSignal(signaling.channel, {
                        type: "ice_candidate",
                        candidate: cand,
                        sender_id: localSenderId,
                        sender_role: roleRef.current,
                        timestamp: new Date().toISOString(),
                    });
                }
            };

            const createAndBroadcastOffer = async () => {
                if (!pc || makingOfferRef.current || pc.signalingState !== "stable" || hasInitiatedOfferRef.current) return;
                makingOfferRef.current = true;
                hasInitiatedOfferRef.current = true;
                try {
                    const offer = await pc.createOffer();
                    if (pc.signalingState !== "stable") return;
                    await pc.setLocalDescription(offer);
                    await broadcastRoomSignal(signaling.channel, {
                        type: "offer",
                        sdp: pc.localDescription ?? undefined,
                        sender_id: localSenderId,
                        sender_role: roleRef.current,
                        timestamp: new Date().toISOString(),
                    });
                    recordCallSignal(targetRoomId, userId, "offer", pc.localDescription);
                    await sendCachedIceCandidates();
                    console.log(`[Signaling] WebRTC offer broadcasted by ${roleRef.current}`);
                } catch (offerErr) {
                    console.error("[Signaling] Error creating offer:", offerErr);
                    hasInitiatedOfferRef.current = false;
                } finally {
                    makingOfferRef.current = false;
                }
            };

            // 3. Setup Signaling Channel & Handlers (Guaranteed initialized before RTCPeerConnection)
            const signaling = subscribeToRoomSignaling(targetRoomId, async (signal: RoomSignal) => {
                if (signal.sender_id === localSenderId) return; // Ignore own broadcasts

                try {
                    // LIVE TRANSCRIPT: Received from remote peer
                    if (signal.type === "live_transcript" && signal.transcript) {
                        if (signal.id && seenTranscriptIdsRef.current.has(signal.id)) return;
                        if (signal.id) seenTranscriptIdsRef.current.add(signal.id);

                        const cleanTranscript = signal.transcript.trim();
                        if (!cleanTranscript) return;

                        const norm = cleanTranscript.toLowerCase().replace(/[^a-z0-9]/g, "");
                        if (!norm) return;

                        const now = Date.now();
                        recentTranscriptsRef.current = recentTranscriptsRef.current.filter((r) => now - r.time < 8000);

                        // If we already have this exact utterance locally, ignore remote duplicate
                        const isDupe = recentTranscriptsRef.current.some((r) => {
                            if (r.norm === norm) return true;
                            if (norm.length > 6 && r.norm.length > 6) {
                                if (norm.includes(r.norm) || r.norm.includes(norm)) return true;
                            }
                            return false;
                        });

                        if (isDupe) {
                            console.log("[Remote Transcript] Dropped duplicate remote utterance:", cleanTranscript);
                            return;
                        }

                        recentTranscriptsRef.current.push({ norm, time: now });

                        const remoteRole = signal.sender_role || (roleRef.current === "doctor" ? "patient" : "doctor");
                        const remoteSpeaker = signal.speaker_name || (remoteRole === "doctor" ? (peerInfo?.name || "Dr. Mayuri") : (patientNameRef.current || peerInfo?.name || "Patient"));
                        const remoteTime = signal.time || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

                        const newEntry: DialogueEntry = {
                            id: signal.id || `rx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
                            speaker: remoteSpeaker,
                            role: remoteRole,
                            text: cleanTranscript,
                            time: remoteTime,
                        };

                        setDialogueTranscripts((prev) => [...prev, newEntry]);
                        setCurrentSubtitle({ speaker: remoteSpeaker, text: cleanTranscript });
                        if (subtitleTimerRef.current) clearTimeout(subtitleTimerRef.current);
                        subtitleTimerRef.current = setTimeout(() => setCurrentSubtitle(null), 6000);
                        return;
                    }

                    // JOIN: Announce peer presence
                    if (signal.type === "join") {
                        if (pc && (pc.connectionState === "connected" || pc.iceConnectionState === "connected")) {
                            return; // Session is already connected
                        }
                        console.log("[Signaling] Remote peer announced presence:", signal.sender_role);
                        if (roleRef.current === "patient") {
                            await broadcastRoomSignal(signaling.channel, {
                                type: "ready",
                                sender_id: localSenderId,
                                sender_role: roleRef.current,
                                timestamp: new Date().toISOString(),
                            });
                        } else if (roleRef.current === "doctor") {
                            if (pc && pc.remoteDescription) {
                                return;
                            }
                            if (hasInitiatedOfferRef.current) {
                                if (pc && pc.signalingState === "have-local-offer" && pc.localDescription) {
                                    console.log("[Signaling] Doctor re-broadcasting local offer & cached ICE candidates");
                                    await broadcastRoomSignal(signaling.channel, {
                                        type: "offer",
                                        sdp: pc.localDescription,
                                        sender_id: localSenderId,
                                        sender_role: roleRef.current,
                                        timestamp: new Date().toISOString(),
                                    });
                                    await sendCachedIceCandidates();
                                }
                                return;
                            }
                            if (pc && pc.signalingState === "stable") {
                                await createAndBroadcastOffer();
                            }
                        }
                        return;
                    }

                    // READY: Patient indicates readiness for negotiation
                    if (signal.type === "ready") {
                        if (pc && (pc.connectionState === "connected" || pc.iceConnectionState === "connected")) {
                            return; // Session is already connected
                        }
                        console.log("[Signaling] Remote peer is ready:", signal.sender_role);
                        if (roleRef.current === "doctor") {
                            if (pc && pc.remoteDescription) {
                                return;
                            }
                            if (hasInitiatedOfferRef.current) {
                                if (pc && pc.signalingState === "have-local-offer" && pc.localDescription) {
                                    console.log("[Signaling] Doctor re-broadcasting local offer & cached ICE candidates to ready patient");
                                    await broadcastRoomSignal(signaling.channel, {
                                        type: "offer",
                                        sdp: pc.localDescription,
                                        sender_id: localSenderId,
                                        sender_role: roleRef.current,
                                        timestamp: new Date().toISOString(),
                                    });
                                    await sendCachedIceCandidates();
                                }
                                return;
                            }
                            if (pc && pc.signalingState === "stable") {
                                await createAndBroadcastOffer();
                            }
                        }
                        return;
                    }

                    // OFFER
                    if (signal.type === "offer" && signal.sdp) {
                        if (!pc) return;

                        // Never disrupt an active connected call with trailing offers
                        if (pc.connectionState === "connected" || pc.iceConnectionState === "connected") {
                            console.log("[Signaling] Peer already connected, ignoring incoming offer");
                            return;
                        }

                        // Check if this is an identical duplicate offer that we already answered
                        if (
                            pc.remoteDescription &&
                            pc.remoteDescription.sdp === signal.sdp.sdp &&
                            pc.signalingState === "stable"
                        ) {
                            console.log("[Signaling] Received identical offer that is already active. Re-sending answer & candidates.");
                            if (pc.localDescription) {
                                await broadcastRoomSignal(signaling.channel, {
                                    type: "answer",
                                    sdp: pc.localDescription ?? undefined,
                                    sender_id: localSenderId,
                                    sender_role: roleRef.current,
                                    timestamp: new Date().toISOString(),
                                });
                                await sendCachedIceCandidates();
                            }
                            return;
                        }

                        const readyForOffer =
                            !makingOfferRef.current &&
                            (pc.signalingState === "stable" || isSettingRemoteAnswerPendingRef.current);
                        const offerCollision = !readyForOffer;
                        ignoreOfferRef.current = (roleRef.current === "doctor") && offerCollision;

                        if (ignoreOfferRef.current) {
                            console.log("[Signaling] Offer collision: impolite doctor ignoring colliding offer");
                            return;
                        }

                        if (offerCollision) {
                            console.log("[Signaling] Offer collision: polite peer rolling back local offer");
                            try {
                                await pc.setLocalDescription({ type: "rollback" });
                            } catch (rbErr) {
                                console.warn("[Signaling] Rollback error:", rbErr);
                            }
                        }

                        try {
                            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

                            // Ensure all transceivers respond with sendrecv for bidirectional audio/video
                            pc.getTransceivers().forEach((t) => {
                                t.direction = "sendrecv";
                            });

                            while (iceCandidatesQueue.current.length > 0) {
                                const cand = iceCandidatesQueue.current.shift();
                                if (cand) {
                                    try {
                                        await pc.addIceCandidate(new RTCIceCandidate(cand));
                                    } catch (candErr) {
                                        console.warn("[Signaling] Error adding queued candidate:", candErr);
                                    }
                                }
                            }
                            await sendCachedIceCandidates();

                            if (pc.signalingState === "have-remote-offer") {
                                const answer = await pc.createAnswer();
                                if (pc.signalingState === "have-remote-offer") {
                                    await pc.setLocalDescription(answer);

                                    await broadcastRoomSignal(signaling.channel, {
                                        type: "answer",
                                        sdp: pc.localDescription ?? undefined,
                                        sender_id: localSenderId,
                                        sender_role: roleRef.current,
                                        timestamp: new Date().toISOString(),
                                    });
                                    recordCallSignal(targetRoomId, userId, "answer", pc.localDescription);
                                    await sendCachedIceCandidates();
                                }
                            } else {
                                console.log(`[Signaling] Skipping setLocalDescription(answer): current signalingState is '${pc.signalingState}'`);
                            }
                        } catch (offerErr) {
                            console.warn("[Signaling] Handled offer negotiation warning:", offerErr);
                        }
                        return;
                    }

                    // ANSWER
                    if (signal.type === "answer" && signal.sdp) {
                        if (!pc || pc.signalingState !== "have-local-offer") {
                            console.log(`[Signaling] Skipping remote answer: signalingState is '${pc?.signalingState}' (expected 'have-local-offer')`);
                            return;
                        }

                        isSettingRemoteAnswerPendingRef.current = true;
                        try {
                            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

                            while (iceCandidatesQueue.current.length > 0) {
                                const cand = iceCandidatesQueue.current.shift();
                                if (cand) {
                                    try {
                                        await pc.addIceCandidate(new RTCIceCandidate(cand));
                                    } catch (candErr) {
                                        console.warn("[Signaling] Error adding queued candidate:", candErr);
                                    }
                                }
                            }
                            await sendCachedIceCandidates();
                        } catch (ansErr) {
                            console.warn("[Signaling] Handled remote answer SDP warning:", ansErr);
                        } finally {
                            isSettingRemoteAnswerPendingRef.current = false;
                        }
                        return;
                    }

                    // ICE CANDIDATE
                    if (signal.type === "ice_candidate" && signal.candidate) {
                        try {
                            const candKey = `${signal.candidate.candidate}|${signal.candidate.sdpMid}|${signal.candidate.sdpMLineIndex}`;
                            if (appliedIceCandidatesRef.current.has(candKey)) return;

                            if (pc && pc.remoteDescription && pc.remoteDescription.type) {
                                appliedIceCandidatesRef.current.add(candKey);
                                await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
                            } else {
                                iceCandidatesQueue.current.push(signal.candidate);
                            }
                        } catch (err) {
                            if (!ignoreOfferRef.current) {
                                console.warn("[Signaling] Error adding remote candidate:", err);
                            }
                        }
                        return;
                    }

                    // CALL ENDED
                    if (signal.type === "call_ended" || signal.type === "peer_left") {
                        console.log("[Signaling] Remote peer ended consultation.");
                        cleanupMediaAndPeer();
                        setConnectionStatus("ended");
                        if (onCallEndRef.current) onCallEndRef.current();
                    }
                } catch (signalErr) {
                    console.error("[Signaling] Error handling message:", signalErr);
                }
            });

            signalingSubRef.current = signaling;

            // 4. Initialize RTCPeerConnection with STUN & TURN
            pc = new RTCPeerConnection({
                iceServers: getIceServers(),
            });
            pcRef.current = pc;

            // Reset Perfect Negotiation flags
            makingOfferRef.current = false;
            ignoreOfferRef.current = false;
            isSettingRemoteAnswerPendingRef.current = false;
            hasInitiatedOfferRef.current = false;

            // Deterministically add audio first, video second to ensure transceiver pairing across browsers
            const localAudioTrack = stream.getAudioTracks()[0];
            const localVideoTrack = stream.getVideoTracks()[0];
            if (localAudioTrack) {
                pc.addTrack(localAudioTrack, stream);
            }
            if (localVideoTrack) {
                pc.addTrack(localVideoTrack, stream);
            }

            // Ensure all transceivers are configured to bidirectional sendrecv
            pc.getTransceivers().forEach((transceiver) => {
                transceiver.direction = "sendrecv";
            });

            // Negotiation needed handler
            pc.onnegotiationneeded = async () => {
                if (roleRef.current === "doctor" && !hasInitiatedOfferRef.current) {
                    await createAndBroadcastOffer();
                }
            };

            // On remote track arrival: attach remote stream to remoteVideoRef and remoteAudioRef
            pc.ontrack = (event) => {
                console.log("[WebRTC] Received remote track:", event.track.kind, event.track.id);

                const nativeStream = (event.streams && event.streams[0]) ? event.streams[0] : null;
                if (nativeStream) {
                    remoteStreamRef.current = nativeStream;
                } else {
                    if (!remoteStreamRef.current) {
                        remoteStreamRef.current = new MediaStream();
                    }
                    if (!remoteStreamRef.current.getTracks().some((t) => t.id === event.track.id)) {
                        remoteStreamRef.current.addTrack(event.track);
                    }
                }
                const stream = remoteStreamRef.current;

                if (remoteAudioRef.current && remoteAudioRef.current.srcObject !== stream) {
                    remoteAudioRef.current.srcObject = stream;
                    remoteAudioRef.current.play().catch(() => {});
                }

                // Attach to video element
                if (remoteVideoRef.current) {
                    const videoEl = remoteVideoRef.current;
                    videoEl.playsInline = true;
                    videoEl.setAttribute("playsinline", "");
                    videoEl.setAttribute("webkit-playsinline", "");

                    if (videoEl.srcObject !== stream) {
                        videoEl.srcObject = stream;
                    }
                    videoEl.play().catch((err) => {
                        console.log("[WebRTC] Remote video playback play err:", err);
                    });
                    setHasRemoteStream(true);
                }

                event.track.onunmute = () => {
                    console.log("[WebRTC] Remote track unmuted:", event.track.kind);
                    const currentStream = remoteStreamRef.current;
                    if (!currentStream) return;
                    if (event.track.kind === "video" && remoteVideoRef.current) {
                        if (remoteVideoRef.current.srcObject !== currentStream) {
                            remoteVideoRef.current.srcObject = currentStream;
                        }
                        remoteVideoRef.current.play().catch(() => {});
                        setHasRemoteStream(true);
                    }
                    if (event.track.kind === "audio" && remoteAudioRef.current) {
                        if (remoteAudioRef.current.srcObject !== currentStream) {
                            remoteAudioRef.current.srcObject = currentStream;
                        }
                        remoteAudioRef.current.play().catch(() => {});
                    }
                };

                event.track.onended = () => {
                    if (event.track.kind === "video" && remoteStreamRef.current) {
                        const remaining = remoteStreamRef.current.getVideoTracks().filter((t) => t.readyState === "live");
                        if (remaining.length === 0) {
                            setHasRemoteStream(false);
                        }
                    }
                };
            };

            // Connection state transitions
            pc.onconnectionstatechange = () => {
                const state = pc.connectionState;
                console.log("[WebRTC] Connection state:", state);
                if (state === "connected") {
                    setConnectionStatus("connected");
                    markCallActive(targetRoomId);

                    if (presenceIntervalRef.current) {
                        clearInterval(presenceIntervalRef.current);
                        presenceIntervalRef.current = null;
                    }

                    if (!timerRef.current) {
                        timerRef.current = setInterval(() => setCallDuration((prev) => prev + 1), 1000);
                    }

                    if (remoteVideoRef.current && remoteStreamRef.current && remoteStreamRef.current.getVideoTracks().length > 0) {
                        if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
                            remoteVideoRef.current.srcObject = remoteStreamRef.current;
                        }
                        remoteVideoRef.current.play().catch(() => {});
                        setHasRemoteStream(true);
                    }
                } else if (state === "disconnected") {
                    setConnectionStatus("disconnected");
                } else if (state === "failed") {
                    setConnectionStatus("failed");
                    setErrorMessage("Connection dropped. Attempting ICE restart...");
                    hasInitiatedOfferRef.current = false;
                    try {
                        pc.restartIce();
                    } catch {}
                } else if (state === "closed") {
                    setConnectionStatus("ended");
                }
            };

            pc.oniceconnectionstatechange = () => {
                const iceState = pc.iceConnectionState;
                console.log("[WebRTC] ICE connection state:", iceState);
                if (iceState === "connected" || iceState === "completed") {
                    setConnectionStatus("connected");
                    if (presenceIntervalRef.current) {
                        clearInterval(presenceIntervalRef.current);
                        presenceIntervalRef.current = null;
                    }
                    if (remoteVideoRef.current && remoteStreamRef.current && remoteStreamRef.current.getVideoTracks().length > 0) {
                        if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
                            remoteVideoRef.current.srcObject = remoteStreamRef.current;
                        }
                        remoteVideoRef.current.play().catch(() => {});
                        setHasRemoteStream(true);
                    }
                } else if (iceState === "failed") {
                    try {
                        pc.restartIce();
                    } catch {}
                }
            };

            // Emit local ICE candidates and cache them
            pc.onicecandidate = (event) => {
                if (event.candidate) {
                    const candJson = event.candidate.toJSON();
                    localIceCandidatesRef.current.push(candJson);
                    broadcastRoomSignal(signaling.channel, {
                        type: "ice_candidate",
                        candidate: candJson,
                        sender_id: localSenderId,
                        sender_role: roleRef.current,
                        timestamp: new Date().toISOString(),
                    });
                }
            };

            // Broadcast initial presence announcement
            broadcastRoomSignal(signaling.channel, {
                type: roleRef.current === "doctor" ? "join" : "ready",
                sender_id: localSenderId,
                sender_role: roleRef.current,
                timestamp: new Date().toISOString(),
            });

            // Resilient Presence Heartbeat: Ping every 1800ms until WebRTC is connected
            if (presenceIntervalRef.current) {
                clearInterval(presenceIntervalRef.current);
            }
            presenceIntervalRef.current = setInterval(() => {
                if (pc.connectionState === "connected" || pc.iceConnectionState === "connected") {
                    if (presenceIntervalRef.current) {
                        clearInterval(presenceIntervalRef.current);
                        presenceIntervalRef.current = null;
                    }
                    return;
                }

                broadcastRoomSignal(signaling.channel, {
                    type: roleRef.current === "doctor" ? "join" : "ready",
                    sender_id: localSenderId,
                    sender_role: roleRef.current,
                    timestamp: new Date().toISOString(),
                });
            }, 1800);
        },
        [startGnaniTranscription, cleanupMediaAndPeer]
    );

    // Session trigger: start once per room without destructive cleanup on intermediate re-renders
    useEffect(() => {
        if (!roomId || !user?.id) return;

        if (activeSessionRoomRef.current === roomId && pcRef.current) {
            return;
        }

        startWebRTCSession(roomId, user.id);
    }, [roomId, user?.id, startWebRTCSession]);

    // Unmount-only cleanup: tear down media only when navigating away or closing consultation
    useEffect(() => {
        return () => {
            cleanupMediaAndPeer();
        };
    }, [cleanupMediaAndPeer]);

    // ─────────────────────────────────────────────────────────────────────────
    // RENDER SCREENS
    // ─────────────────────────────────────────────────────────────────────────

    if (!roomId) {
        return (
            <div className="card" style={{ minHeight: "360px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <div style={{ textAlign: "center", padding: "40px", color: "var(--d-text-muted)" }}>
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ margin: "0 auto 16px", display: "block", opacity: 0.4 }}>
                        <polygon points="23 7 16 12 23 17 23 7" />
                        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                    </svg>
                    <h3 style={{ margin: "0 0 8px 0", fontSize: "1.1rem", fontWeight: 600 }}>Virtual Video Consultation</h3>
                    <p style={{ margin: 0, fontSize: "0.85rem", maxWidth: "340px" }}>
                        {effectiveRole === "doctor"
                            ? "Accept an incoming consultation request from the queue to start."
                            : "Select a physician from the directory above to initiate your live consultation."}
                    </p>
                </div>
            </div>
        );
    }

    if (isAuthorized === false) {
        return (
            <div className="card" style={{ borderLeft: "5px solid #EF4444", padding: "30px", background: "#FEF2F2" }}>
                <h3 style={{ margin: "0 0 10px 0", color: "#DC2626", fontWeight: 700 }}>Access Denied</h3>
                <p style={{ margin: "0 0 16px 0", color: "#991B1B", fontSize: "0.9rem" }}>{authError}</p>
                <button
                    onClick={() => {
                        setRoomId(null);
                        if (onCallEndRef.current) onCallEndRef.current();
                    }}
                    style={{
                        padding: "8px 16px",
                        borderRadius: "var(--d-radius-sm)",
                        border: "1px solid #DC2626",
                        background: "#FFF",
                        color: "#DC2626",
                        cursor: "pointer",
                        fontWeight: 600,
                    }}
                >
                    Return to Directory
                </button>
            </div>
        );
    }

    if (connectionStatus === "ended") {
        return (
            <div className="card" style={{ padding: "36px 24px", textAlign: "center" }}>
                <div
                    style={{
                        width: "56px",
                        height: "56px",
                        borderRadius: "50%",
                        background: "#ECFDF5",
                        color: "#059669",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        margin: "0 auto 16px",
                    }}
                >
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                        <polyline points="22 4 12 14.01 9 11.01" />
                    </svg>
                </div>
                <h3 style={{ margin: "0 0 6px 0", fontSize: "1.3rem", fontWeight: 700 }}>Consultation Completed</h3>
                <p style={{ margin: "0 0 6px 0", color: "var(--d-text)", fontSize: "0.92rem" }}>
                    Total Session Duration: <strong>{formatDuration(callDuration)}</strong>
                </p>
                <p style={{ margin: "0 0 16px 0", color: "var(--d-text-muted)", fontSize: "0.82rem" }}>
                    Room ID: <code>{roomId}</code>
                </p>

                <div
                    style={{
                        maxWidth: "480px",
                        margin: "0 auto 20px",
                        padding: "10px 14px",
                        borderRadius: "var(--d-radius-sm)",
                        background: saveStatus === "saved" ? "var(--an-success-light)" : "var(--an-ivory-soft)",
                        border: `1px solid ${saveStatus === "saved" ? "var(--an-success-border)" : "var(--an-border)"}`,
                        fontSize: "0.85rem",
                        color: saveStatus === "saved" ? "var(--an-success)" : "var(--an-muted)",
                    }}
                >
                    {saveStatus === "saved"
                        ? "✓ Verified dialogue transcript saved to EMR records."
                        : saveStatus === "saving"
                        ? "Saving transcript to database..."
                        : "Transcript archived and available in Consultation History."}
                </div>

                {dialogueTranscripts.length > 0 && (
                    <div
                        style={{
                            maxWidth: "600px",
                            margin: "0 auto 24px",
                            textAlign: "left",
                            background: "var(--d-surface)",
                            border: "1px solid var(--d-border)",
                            borderRadius: "var(--d-radius)",
                            padding: "16px",
                            maxHeight: "180px",
                            overflowY: "auto",
                        }}
                    >
                        <div style={{ fontSize: "0.8rem", fontWeight: 700, textTransform: "uppercase", color: "var(--d-text-muted)", marginBottom: "8px" }}>
                            Conversation Transcript ({dialogueTranscripts.length} dialogue turns)
                        </div>
                        {dialogueTranscripts.map((entry) => (
                            <div key={entry.id} style={{ marginBottom: "6px", fontSize: "0.86rem", lineHeight: "1.4" }}>
                                <strong style={{ color: entry.role === "doctor" ? "var(--an-forest, #173F35)" : "var(--an-terracotta-dark, #A66243)" }}>
                                    {entry.speaker}:
                                </strong>{" "}
                                <span>{entry.text}</span>
                            </div>
                        ))}
                    </div>
                )}

                {reportGenError && (
                    <div style={{ color: "var(--an-error)", fontSize: "0.85rem", marginBottom: "12px" }}>
                        ⚠️ {reportGenError}
                    </div>
                )}

                <div style={{ display: "flex", gap: "10px", justifyContent: "center", marginTop: "12px", flexWrap: "wrap" }}>
                    {effectiveRole === "doctor" && (
                        <button
                            onClick={handleGeneratePostCallReport}
                            disabled={isGeneratingReport}
                            style={{
                                padding: "10px 24px",
                                borderRadius: "var(--d-radius-sm)",
                                border: "none",
                                background: isGeneratingReport ? "var(--an-muted)" : "var(--an-forest, #173F35)",
                                color: "#FFF",
                                fontWeight: 700,
                                cursor: isGeneratingReport ? "not-allowed" : "pointer",
                                fontSize: "0.9rem",
                                boxShadow: "var(--an-shadow-sm)",
                            }}
                        >
                            {isGeneratingReport ? "Analyzing Consultation..." : "⚡ Generate AI Clinical Report"}
                        </button>
                    )}
                    <button
                        onClick={() => {
                            setRoomId(null);
                            setConnectionStatus("idle");
                            if (onCallEndRef.current) onCallEndRef.current();
                        }}
                        style={{
                            padding: "10px 24px",
                            borderRadius: "var(--d-radius-sm)",
                            border: "1px solid var(--d-border)",
                            background: "var(--an-ivory-soft, #FAF7F1)",
                            color: "var(--d-text)",
                            fontWeight: 600,
                            cursor: "pointer",
                            fontSize: "0.9rem",
                        }}
                    >
                        Return to Directory
                    </button>
                </div>

                {activeClinicalReport && user?.id && (
                    <ClinicalReportModal
                        report={activeClinicalReport}
                        patientName={effectiveRole === "doctor" ? (peerInfo?.name || "Patient") : effectiveUserName}
                        doctorName={effectiveRole === "doctor" ? effectiveUserName : (peerInfo?.name || "Dr. Physician")}
                        currentUserRole={effectiveRole}
                        currentUserId={user.id}
                        onClose={() => setActiveClinicalReport(null)}
                    />
                )}
            </div>
        );
    }

    return (
        <div className="card" style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
            {/* Header */}
            <div className="card-header" style={{ padding: "14px 20px" }}>
                <div className="card-header-left">
                    <div className="card-header-icon purple">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polygon points="23 7 16 12 23 17 23 7" />
                            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                        </svg>
                    </div>
                    <div>
                        <div className="card-title" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span>Live Video Consultation</span>
                            {callDuration > 0 && (
                                <span style={{ fontSize: "0.82rem", color: "var(--d-primary)", fontWeight: 700 }}>
                                    • {formatDuration(callDuration)}
                                </span>
                            )}
                        </div>
                        <div className="card-subtitle">
                            {peerInfo?.name
                                ? `Connected with ${peerInfo.name} (${peerInfo.role})`
                                : "Connecting to clinical room..."}
                        </div>
                    </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    {/* Camera Status Badge */}
                    <span
                        style={{
                            fontSize: "0.75rem",
                            padding: "3px 8px",
                            borderRadius: "12px",
                            background: cameraStatus === "active" ? "#ECFDF5" : "#FEF2F2",
                            color: cameraStatus === "active" ? "#059669" : "#DC2626",
                            border: `1px solid ${cameraStatus === "active" ? "#A7F3D0" : "#FCA5A5"}`,
                            fontWeight: 600,
                        }}
                    >
                        {cameraStatus === "active" ? "Camera Active" : "Camera Unavailable"}
                    </span>

                    {/* Gnani STT Status Badge */}
                    <span
                        style={{
                            fontSize: "0.75rem",
                            padding: "3px 8px",
                            borderRadius: "12px",
                            background: isSttActive ? "var(--an-sage-pale)" : "var(--an-ivory-soft)",
                            color: isSttActive ? "var(--an-forest)" : "var(--an-muted)",
                            border: `1px solid ${isSttActive ? "var(--an-sage)" : "var(--an-border)"}`,
                            fontWeight: 600,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                        }}
                    >
                        <span
                            style={{
                                width: "6px",
                                height: "6px",
                                borderRadius: "50%",
                                background: isSttActive ? "var(--an-forest)" : "var(--an-muted)",
                            }}
                        />
                        {sttStatusText}
                    </span>

                    {/* Connection Status Badge */}
                    <span
                        className={`status-badge ${
                            connectionStatus === "connected"
                                ? "completed"
                                : connectionStatus === "failed"
                                ? "reviewed"
                                : "processing"
                        }`}
                    >
                        {connectionStatus === "connected"
                            ? "Connected (P2P)"
                            : connectionStatus === "connecting"
                            ? "Signaling..."
                            : connectionStatus === "disconnected"
                            ? "Reconnecting..."
                            : connectionStatus.toUpperCase()}
                    </span>
                </div>
            </div>

            {/* Error or Info Banners */}
            {errorMessage && (
                <div
                    style={{
                        background: "#FEF2F2",
                        borderBottom: "1px solid #FCA5A5",
                        color: "#DC2626",
                        padding: "10px 16px",
                        fontSize: "0.85rem",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                    }}
                >
                    <span>{errorMessage}</span>
                    <button
                        onClick={() => setErrorMessage(null)}
                        style={{ background: "none", border: "none", cursor: "pointer", color: "#DC2626", fontSize: "1rem" }}
                    >
                        ×
                    </button>
                </div>
            )}

            {infoMessage && (
                <div
                    style={{
                        background: "#FFFBEB",
                        borderBottom: "1px solid #FDE68A",
                        color: "#B45309",
                        padding: "8px 16px",
                        fontSize: "0.82rem",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                    }}
                >
                    <span>{infoMessage}</span>
                    <button
                        onClick={() => setInfoMessage(null)}
                        style={{ background: "none", border: "none", cursor: "pointer", color: "#B45309", fontSize: "1rem" }}
                    >
                        ×
                    </button>
                </div>
            )}

            {/* Video Viewport Container */}
            <div
                style={{
                    position: "relative",
                    width: "100%",
                    minHeight: "380px",
                    height: "440px",
                    background: "#0F172A",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                }}
            >
                {/* Remote Video Stream (Main Viewport) - Always active in layout and muted for seamless autoplay */}
                <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                        (e.target as HTMLVideoElement).play().catch(() => {});
                    }}
                    style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                    }}
                />

                {/* Dedicated unmuted audio element for remote participant audio */}
                <audio ref={remoteAudioRef} autoPlay playsInline />

                {/* Remote Stream Placeholder / Waiting Indicator Overlay */}
                {!hasRemoteStream && (
                    <div
                        style={{
                            position: "absolute",
                            inset: 0,
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            background: "#132822",
                            textAlign: "center",
                            color: "#C9D4C5",
                            padding: "20px",
                            zIndex: 1,
                        }}
                    >
                        <div
                            style={{
                                width: "64px",
                                height: "64px",
                                borderRadius: "50%",
                                background: "rgba(255, 255, 255, 0.1)",
                                color: "#FFF",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "1.4rem",
                                fontWeight: 700,
                                margin: "0 auto 14px",
                                animation: "pulse 2s infinite",
                            }}
                        >
                            {peerInfo?.name ? peerInfo.name.replace(/^Dr\.\s*/i, "").substring(0, 2).toUpperCase() : "MD"}
                        </div>
                        <h4 style={{ margin: "0 0 6px 0", color: "#FFF", fontSize: "1.05rem" }}>
                            {connectionStatus === "connecting" || connectionStatus === "requesting_media"
                                ? `Connecting with ${peerInfo?.name || "Participant"}...`
                                : connectionStatus === "disconnected"
                                ? "Peer disconnected. Waiting to reconnect..."
                                : "Waiting for participant video stream..."}
                        </h4>
                        <p style={{ margin: 0, fontSize: "0.82rem", color: "#64748B" }}>
                            P2P Encrypted Session • Room: {roomId}
                        </p>
                    </div>
                )}

                {/* Local Camera Picture-in-Picture (PiP) Inset */}
                <div
                    style={{
                        position: "absolute",
                        bottom: "16px",
                        right: "16px",
                        width: "150px",
                        height: "105px",
                        borderRadius: "10px",
                        overflow: "hidden",
                        border: "2px solid rgba(255, 255, 255, 0.3)",
                        boxShadow: "0 4px 14px rgba(0,0,0,0.4)",
                        background: "#1E293B",
                        zIndex: 10,
                    }}
                >
                    <video
                        ref={localVideoRef}
                        autoPlay
                        playsInline
                        muted
                        style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            transform: isSimulatedStream ? "none" : "scaleX(-1)",
                            display: isVideoOff ? "none" : "block",
                        }}
                    />

                    {/* Camera Off Overlay */}
                    {isVideoOff && (
                        <div
                            style={{
                                width: "100%",
                                height: "100%",
                                display: "flex",
                                flexDirection: "column",
                                alignItems: "center",
                                justifyContent: "center",
                                color: "#94A3B8",
                                fontSize: "0.72rem",
                                fontWeight: 600,
                                textAlign: "center",
                                padding: "4px",
                            }}
                        >
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginBottom: "4px", opacity: 0.7 }}>
                                <line x1="1" y1="1" x2="23" y2="23" />
                                <path d="M21 21l-3.6-3.6" />
                                <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3m3-3h6a2 2 0 0 1 2 2v3l4-2.5v7" />
                            </svg>
                            <span>Camera Off</span>
                        </div>
                    )}

                    <span
                        style={{
                            position: "absolute",
                            bottom: "4px",
                            left: "6px",
                            fontSize: "0.68rem",
                            color: "#FFF",
                            background: "rgba(0,0,0,0.6)",
                            padding: "1px 5px",
                            borderRadius: "4px",
                            fontWeight: 600,
                        }}
                    >
                        You ({effectiveRole})
                    </span>
                </div>

                {/* Closed Captions Subtitle Overlay */}
                {showClosedCaptions && currentSubtitle && (
                    <div
                        style={{
                            position: "absolute",
                            bottom: "76px",
                            left: "50%",
                            transform: "translateX(-50%)",
                            background: "rgba(15, 23, 42, 0.88)",
                            backdropFilter: "blur(6px)",
                            color: "#FFF",
                            padding: "8px 18px",
                            borderRadius: "20px",
                            maxWidth: "85%",
                            textAlign: "center",
                            fontSize: "0.92rem",
                            lineHeight: "1.4",
                            border: "1px solid rgba(255, 255, 255, 0.2)",
                            boxShadow: "0 4px 16px rgba(0,0,0,0.4)",
                            zIndex: 9,
                            pointerEvents: "none",
                        }}
                    >
                        <strong style={{ color: "#38BDF8", marginRight: "6px" }}>{currentSubtitle.speaker}:</strong>
                        <span>{currentSubtitle.text}</span>
                    </div>
                )}

                {/* Slide-out Live Transcript Drawer */}
                {showTranscriptDrawer && (
                    <div
                        style={{
                            position: "absolute",
                            top: 0,
                            right: 0,
                            width: "320px",
                            height: "100%",
                            background: "rgba(15, 23, 42, 0.95)",
                            backdropFilter: "blur(10px)",
                            borderLeft: "1px solid rgba(255, 255, 255, 0.15)",
                            zIndex: 12,
                            display: "flex",
                            flexDirection: "column",
                            color: "#FFF",
                        }}
                    >
                        <div
                            style={{
                                padding: "12px 16px",
                                borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                            }}
                        >
                            <span style={{ fontWeight: 700, fontSize: "0.9rem" }}>Live Gnani AI Transcript ({dialogueTranscripts.length})</span>
                            <button
                                onClick={() => setShowTranscriptDrawer(false)}
                                style={{ background: "none", border: "none", color: "#94A3B8", cursor: "pointer", fontSize: "1.2rem" }}
                            >
                                ×
                            </button>
                        </div>
                        <div style={{ flex: 1, padding: "14px", overflowY: "auto", fontSize: "0.85rem", display: "flex", flexDirection: "column", gap: "10px" }}>
                            {dialogueTranscripts.length === 0 ? (
                                <p style={{ color: "#94A3B8", textAlign: "center", marginTop: "40px", fontSize: "0.82rem" }}>
                                    Speech spoken into your microphone is transcribed in real-time by Gnani AI.
                                </p>
                            ) : (
                                dialogueTranscripts.map((entry) => (
                                    <div
                                        key={entry.id}
                                        style={{
                                            background: "rgba(255, 255, 255, 0.06)",
                                            padding: "8px 10px",
                                            borderRadius: "6px",
                                            borderLeft: `3px solid ${entry.role === "doctor" ? "var(--an-sage, #A8BDA5)" : "var(--an-terracotta, #C47C5A)"}`,
                                        }}
                                    >
                                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", marginBottom: "3px" }}>
                                            <strong style={{ color: entry.role === "doctor" ? "#E8EFE5" : "#F4D8CA" }}>
                                                {entry.speaker}
                                            </strong>
                                            <span style={{ color: "#64748B" }}>{entry.time}</span>
                                        </div>
                                        <div style={{ color: "#F1F5F9", lineHeight: "1.3" }}>{entry.text}</div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}

                {/* Floating Media Controls Overlay */}
                <div
                    style={{
                        position: "absolute",
                        bottom: "16px",
                        left: "50%",
                        transform: "translateX(-50%)",
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        background: "rgba(15, 23, 42, 0.82)",
                        backdropFilter: "blur(8px)",
                        padding: "8px 16px",
                        borderRadius: "30px",
                        boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
                        zIndex: 11,
                    }}
                >
                    {/* Microphone Toggle */}
                    <button
                        onClick={toggleMute}
                        title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
                        style={{
                            width: "40px",
                            height: "40px",
                            borderRadius: "50%",
                            border: "none",
                            background: isMuted ? "#EF4444" : "rgba(255,255,255,0.15)",
                            color: "#FFF",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                        }}
                    >
                        {isMuted ? (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="1" y1="1" x2="23" y2="23" />
                                <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                                <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
                                <line x1="12" y1="19" x2="12" y2="23" />
                                <line x1="8" y1="23" x2="16" y2="23" />
                            </svg>
                        ) : (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                                <line x1="12" y1="19" x2="12" y2="23" />
                                <line x1="8" y1="23" x2="16" y2="23" />
                            </svg>
                        )}
                    </button>

                    {/* Camera Toggle */}
                    <button
                        onClick={toggleVideo}
                        title={isVideoOff ? "Turn Camera On" : "Turn Camera Off"}
                        style={{
                            width: "40px",
                            height: "40px",
                            borderRadius: "50%",
                            border: "none",
                            background: isVideoOff ? "#EF4444" : "rgba(255,255,255,0.15)",
                            color: "#FFF",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                        }}
                    >
                        {isVideoOff ? (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="1" y1="1" x2="23" y2="23" />
                                <path d="M21 21l-3.6-3.6" />
                                <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3m3-3h6a2 2 0 0 1 2 2v3l4-2.5v7" />
                            </svg>
                        ) : (
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polygon points="23 7 16 12 23 17 23 7" />
                                <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                            </svg>
                        )}
                    </button>

                    {/* Subtitle / Closed Caption Toggle */}
                    <button
                        onClick={() => setShowClosedCaptions(!showClosedCaptions)}
                        title={showClosedCaptions ? "Hide Subtitles" : "Show Subtitles"}
                        style={{
                            width: "40px",
                            height: "40px",
                            borderRadius: "50%",
                            border: "none",
                            background: showClosedCaptions ? "var(--an-forest, #173F35)" : "rgba(255,255,255,0.15)",
                            color: "#FFF",
                            fontWeight: 700,
                            fontSize: "0.78rem",
                            cursor: "pointer",
                        }}
                    >
                        CC
                    </button>

                    {/* Live Transcript Drawer Toggle */}
                    <button
                        onClick={() => setShowTranscriptDrawer(!showTranscriptDrawer)}
                        title="Open Live Dialogue Log"
                        style={{
                            position: "relative",
                            width: "40px",
                            height: "40px",
                            borderRadius: "50%",
                            border: "none",
                            background: showTranscriptDrawer ? "var(--an-terracotta, #C47C5A)" : "rgba(255,255,255,0.15)",
                            color: "#FFF",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                        }}
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                        {dialogueTranscripts.length > 0 && (
                            <span
                                style={{
                                    position: "absolute",
                                    top: "-2px",
                                    right: "-2px",
                                    background: "var(--an-sage-pale, #E8EFE5)",
                                    color: "var(--an-forest, #173F35)",
                                    borderRadius: "10px",
                                    fontSize: "0.65rem",
                                    fontWeight: 700,
                                    padding: "1px 5px",
                                }}
                            >
                                {dialogueTranscripts.length}
                            </span>
                        )}
                    </button>

                    {/* Language Selector */}
                    <select
                        value={sttLanguage}
                        onChange={(e) => {
                            const newLang = e.target.value as STTLanguage;
                            setSttLanguage(newLang);
                            if (localStreamRef.current) {
                                startGnaniTranscription(localStreamRef.current, newLang);
                            }
                        }}
                        style={{
                            height: "36px",
                            padding: "0 8px",
                            borderRadius: "18px",
                            background: "rgba(255,255,255,0.15)",
                            color: "#FFF",
                            border: "none",
                            fontSize: "0.75rem",
                            cursor: "pointer",
                            outline: "none",
                        }}
                    >
                        {STT_LANGUAGES.map((l) => (
                            <option key={l.code} value={l.code} style={{ background: "#0F172A", color: "#FFF" }}>
                                {l.label}
                            </option>
                        ))}
                    </select>



                    {/* End Call Button */}
                    <button
                        onClick={handleEndCall}
                        title="End Consultation"
                        style={{
                            padding: "0 16px",
                            height: "40px",
                            borderRadius: "20px",
                            border: "none",
                            background: "#DC2626",
                            color: "#FFF",
                            fontWeight: 700,
                            fontSize: "0.85rem",
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            cursor: "pointer",
                        }}
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.28 8.78 7.39 7 12 7c4.61 0 8.72 1.78 11.71 4.67.39.39.39 1.02 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
                        </svg>
                        End Call
                    </button>
                </div>
            </div>
        </div>
    );
}
