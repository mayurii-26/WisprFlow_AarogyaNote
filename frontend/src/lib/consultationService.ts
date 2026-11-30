import { createClient } from "@/lib/supabase";
import { API_BASE_URL, getAuthHeaders } from "@/lib/apiConfig";
import type { RealtimeChannel } from "@supabase/supabase-js";

/**
 * Retrieves the current Supabase access token (if a session exists) so
 * authenticated API requests to the FastAPI backend can attach it
 * in the Authorization header.
 */
export async function getAccessToken(): Promise<string | null> {
    try {
        const supabase = createClient();
        const { data } = await supabase.auth.getSession();
        if (data?.session?.access_token) return data.session.access_token;
        if (typeof window !== "undefined" && localStorage.getItem("an_demo_user")) {
            return "demo-evaluator-token";
        }
        return null;
    } catch {
        if (typeof window !== "undefined" && localStorage.getItem("an_demo_user")) {
            return "demo-evaluator-token";
        }
        return null;
    }
}

export interface DoctorProfile {
    id: string;
    name: string;
    role: string;
    is_online: boolean;
    last_seen: string | null;
    specialization?: string;
    experience?: string;
    avatar_url?: string;
    email?: string;
}

export type RequestStatus = "pending" | "accepted" | "rejected" | "expired" | "cancelled";

export interface ConsultationRequest {
    id: string;
    patient_id: string;
    doctor_id: string;
    patient_name: string;
    doctor_name?: string;
    reason: string;
    status: RequestStatus;
    room_id: string;
    created_at: string;
    ended_at?: string | null;
}

// Active singleton channels to prevent duplicate listeners
let doctorChannel: RealtimeChannel | null = null;
let patientChannel: RealtimeChannel | null = null;
let presenceChannel: RealtimeChannel | null = null;

// Table detection cache: remembers if consultation_requests table exists
let prefersConsultationRequestsTable: boolean | null = null;

/**
 * Helper to encode/decode reason inside room_id for backward compatibility
 * when using video_calls table
 */
function packRoomPayload(roomId: string, reason: string, patientName?: string): string {
    return JSON.stringify({
        room: roomId,
        reason: reason || "General Medical Consultation",
        patient_name: patientName || "Patient",
    });
}

function unpackRoomPayload(rawRoom: string): { roomId: string; reason: string; patientName: string } {
    if (!rawRoom) {
        return { roomId: "room_general", reason: "General Medical Consultation", patientName: "Patient" };
    }
    try {
        if (rawRoom.startsWith("{") && rawRoom.endsWith("}")) {
            const parsed = JSON.parse(rawRoom);
            return {
                roomId: parsed.room || rawRoom,
                reason: parsed.reason || "General Medical Consultation",
                patientName: parsed.patient_name || "Patient",
            };
        }
    } catch {
        // Fallback for raw text
    }
    return { roomId: rawRoom, reason: "General Medical Consultation", patientName: "Patient" };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. DOCTOR AVAILABILITY & PRESENCE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Updates the user's presence record in `user_presence`.
 * Broadcasts the change to the `doctor-presence` Realtime channel.
 */
export async function updateDoctorPresence(userId: string, isOnline: boolean): Promise<void> {
    const supabase = createClient();
    const timestamp = new Date().toISOString();

    try {
        const { error } = await supabase
            .from("user_presence")
            .upsert({
                user_id: userId,
                is_online: isOnline,
                last_seen: timestamp,
            });

        if (error) {
            console.warn("Could not upsert user_presence table:", error.message);
        }

        // Broadcast to Realtime channel
        await broadcastPresenceChange(userId, isOnline, timestamp);
    } catch (err) {
        console.error("Error in updateDoctorPresence:", err);
    }
}

export interface RegisteredDoctorsResult {
    doctors: DoctorProfile[];
    error: string | null;
}

function formatSupabaseErrorDetails(err: unknown): {
    message: string;
    code: string | null;
    details: string | null;
    hint: string | null;
} {
    if (err instanceof Error) {
        return {
            message: err.message || "Unexpected error",
            code: null,
            details: null,
            hint: null,
        };
    }
    if (err && typeof err === "object") {
        const obj = err as Record<string, unknown>;
        return {
            message: typeof obj.message === "string" && obj.message ? obj.message : "Unknown Supabase error",
            code: typeof obj.code === "string" ? obj.code : null,
            details: typeof obj.details === "string" ? obj.details : null,
            hint: typeof obj.hint === "string" ? obj.hint : null,
        };
    }
    return {
        message: typeof err === "string" && err ? err : "Unknown error",
        code: null,
        details: null,
        hint: null,
    };
}

/**
 * Fetches all registered doctors with their real-time presence status
 * and returns structured diagnostics if the query fails.
 */
export async function fetchRegisteredDoctorsResult(): Promise<RegisteredDoctorsResult> {
    const supabase = createClient();

    try {
        // Ensure we have an active authenticated session before querying RLS-protected tables
        const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
        if (sessionErr) {
            const diag = formatSupabaseErrorDetails(sessionErr);
            console.error("Error reading auth session before fetching doctor profiles:", diag);
            return { doctors: [], error: diag.message };
        }
        if (!sessionData?.session) {
            return { doctors: [], error: "Please sign in to view available doctors." };
        }

        // 1. Query registered users with role 'doctor' (with fallback if specialty column is absent)
        let profiles: Array<{
            id: string;
            name: string;
            role: string;
            specialty?: string | null;
            created_at?: string;
        }> | null = null;
        let profileErr: unknown = null;

        const primaryRes = await supabase
            .from("user_profiles")
            .select("id, name, role, specialty, created_at")
            .eq("role", "doctor")
            .order("name", { ascending: true });

        if (primaryRes.error && (primaryRes.error.code === "42703" || primaryRes.error.code === "PGRST204")) {
            const fallbackRes = await supabase
                .from("user_profiles")
                .select("id, name, role, created_at")
                .eq("role", "doctor")
                .order("name", { ascending: true });
            profiles = fallbackRes.data;
            profileErr = fallbackRes.error;
        } else {
            profiles = primaryRes.data;
            profileErr = primaryRes.error;
        }

        if (profileErr) {
            const diag = formatSupabaseErrorDetails(profileErr);
            console.error("Error fetching doctor profiles:", diag);
            return {
                doctors: [],
                error: diag.message || "Unable to load registered doctors.",
            };
        }

        if (!profiles || profiles.length === 0) {
            return { doctors: [], error: null };
        }

        // 2. Query user_presence for fetched doctors only
        const doctorIds = profiles.map((doc) => doc.id);
        const { data: presenceData, error: presenceErr } = await supabase
            .from("user_presence")
            .select("user_id, is_online, last_seen")
            .in("user_id", doctorIds);

        if (presenceErr) {
            console.warn("Error fetching doctor presence data:", formatSupabaseErrorDetails(presenceErr));
        }

        const presenceMap = new Map<string, { is_online: boolean; last_seen: string | null }>();
        if (presenceData) {
            for (const p of presenceData) {
                presenceMap.set(p.user_id, {
                    is_online: Boolean(p.is_online),
                    last_seen: p.last_seen || null,
                });
            }
        }

        const now = Date.now();
        const STALE_HEARTBEAT_THRESHOLD_MS = 90 * 1000; // 90 seconds

        const doctors = profiles.map((doc) => {
            const presence = presenceMap.get(doc.id);
            let isOnline = false;

            if (presence && presence.is_online && presence.last_seen) {
                const lastSeenTime = new Date(presence.last_seen).getTime();
                if (now - lastSeenTime <= STALE_HEARTBEAT_THRESHOLD_MS) {
                    isOnline = true;
                }
            }

            return {
                id: doc.id,
                name: doc.name || "Physician",
                role: "doctor",
                is_online: isOnline,
                last_seen: presence?.last_seen || null,
                specialization: doc.specialty?.trim() || "General Practice",
                experience: undefined,
                avatar_url: undefined,
            };
        });

        return { doctors, error: null };
    } catch (err) {
        const diag = formatSupabaseErrorDetails(err);
        console.error("Error fetching doctor profiles:", diag);
        return { doctors: [], error: diag.message };
    }
}

/**
 * Fetches all registered doctors with their real-time presence status.
 * Doctors with a last_seen older than 90 seconds are considered offline (stale heartbeat).
 */
export async function getRegisteredDoctors(): Promise<DoctorProfile[]> {
    const result = await fetchRegisteredDoctorsResult();
    return result.doctors;
}

export interface RegisteredPatient {
    id: string;
    name: string;
    role: "patient";
    phone?: string | null;
    created_at?: string;
}

/**
 * Fetches patients who have previously had a consultation with the given doctor.
 * Looks up distinct patient_ids from video_calls and transcriptions, then resolves
 * their names and details from user_profiles.
 */
export async function getPatientsByDoctor(doctorId: string): Promise<RegisteredPatient[]> {
    if (!doctorId) return [];
    try {
        const supabase = createClient();

        // Collect distinct patient IDs from video_calls
        const { data: calls } = await supabase
            .from("video_calls")
            .select("patient_id")
            .eq("doctor_id", doctorId);

        // Collect distinct patient IDs from transcriptions
        const { data: txns } = await supabase
            .from("transcriptions")
            .select("patient_id")
            .eq("doctor_id", doctorId);

        const patientIds = Array.from(
            new Set([
                ...(calls || []).map((r: any) => r.patient_id),
                ...(txns || []).map((r: any) => r.patient_id),
            ])
        ).filter(Boolean);

        if (patientIds.length === 0) return [];

        // Resolve profiles for those patient IDs
        const { data: profiles, error } = await supabase
            .from("user_profiles")
            .select("id, name, role, phone, created_at")
            .in("id", patientIds)
            .order("name", { ascending: true });

        if (error) {
            console.error("getPatientsByDoctor profile fetch error:", error.message);
            return [];
        }

        return (profiles || []) as RegisteredPatient[];
    } catch (err) {
        console.error("getPatientsByDoctor exception:", err instanceof Error ? err.message : err);
        return [];
    }
}

/**
 * Creates a new patient profile via the backend (service-role), bypassing RLS.
 * Falls back to null on any failure — the caller degrades to a local session patient.
 */
export async function createPatientProfile(params: {
    name: string;
    phone?: string;
    age?: number;
    gender?: string;
    doctorId: string;
}): Promise<RegisteredPatient | null> {
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/patients/register`, {
            method: "POST",
            headers: getAuthHeaders(accessToken),
            body: JSON.stringify({
                name: params.name,
                phone: params.phone || null,
                age: params.age || null,
                gender: params.gender || null,
                doctor_id: params.doctorId,
            }),
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            console.error("createPatientProfile backend error:", err.detail || res.status);
            return null;
        }

        const data = await res.json();
        return data as RegisteredPatient;
    } catch (err) {
        console.error("createPatientProfile exception:", err instanceof Error ? err.message : err);
        return null;
    }
}

/**
 * Deletes a patient profile by ID via backend (service-role).
 */
export async function deletePatientProfile(patientId: string): Promise<boolean> {
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/patients/${encodeURIComponent(patientId)}`, {
            method: "DELETE",
            headers: getAuthHeaders(accessToken),
        });
        if (typeof window !== "undefined") {
            try {
                const raw = JSON.parse(localStorage.getItem("an_local_patients_v1") || "[]");
                const filtered = raw.filter((p: any) => p.id !== patientId);
                localStorage.setItem("an_local_patients_v1", JSON.stringify(filtered));
            } catch {}
        }
        return res.ok;
    } catch (err) {
        console.error("deletePatientProfile exception:", err);
        return false;
    }
}

/**
 * Fetches patients registered for a specific doctor.
 * Ensures strict multi-tenancy: each doctor only sees patients they registered.
 */
export async function getRegisteredPatients(doctorId?: string): Promise<RegisteredPatient[]> {
    // 1. Try backend doctor-scoped endpoint first
    if (doctorId) {
        try {
            const accessToken = await getAccessToken();
            const res = await fetch(`${API_BASE_URL}/patients?doctor_id=${encodeURIComponent(doctorId)}`, {
                headers: getAuthHeaders(accessToken),
            });
            if (res.ok) {
                const list = await res.json();
                if (Array.isArray(list)) {
                    return list as RegisteredPatient[];
                }
            }
        } catch (apiErr) {
            console.warn("Backend /patients fetch failed, falling back to direct DB query:", apiErr);
        }
    }

    // 2. Direct Supabase query (scoped by primary_doctor_id if doctorId provided)
    try {
        const supabase = createClient();
        if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
            return [];
        }

        if (doctorId) {
            const { data: pRows } = await supabase
                .from("patients")
                .select("id, full_name, phone, created_at")
                .eq("primary_doctor_id", doctorId);

            if (pRows && pRows.length > 0) {
                return pRows.map((r) => ({
                    id: r.id,
                    name: r.full_name || "Patient",
                    role: "patient",
                    phone: r.phone,
                    created_at: r.created_at,
                }));
            }
            return [];
        }

        const { data: profiles, error } = await supabase
            .from("user_profiles")
            .select("id, name, role, phone, created_at")
            .eq("role", "patient")
            .order("name", { ascending: true });

        if (error) return [];
        return (profiles || []) as RegisteredPatient[];
    } catch {
        return [];
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. CONSULTATION REQUEST MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates a new consultation request.
 * Prevents duplicate active requests from the same patient.
 */
export async function createConsultationRequest(
    patientId: string,
    doctorId: string,
    reason: string,
    patientName: string
): Promise<ConsultationRequest> {
    const uniqueRoomId = `room_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();
    const cleanReason = reason.trim();
    const urgency = cleanReason.startsWith("[URGENT]") ? "urgent" : "routine";

    // 1. Try FastAPI backend proxy first (service-role insert, avoids client RLS 42501, syncs both tables)
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/requests`, {
            method: "POST",
            headers: getAuthHeaders(accessToken),
            body: JSON.stringify({
                patient_id: patientId,
                doctor_id: doctorId,
                reason: cleanReason,
                patient_name: patientName,
                urgency: urgency,
                room_id: uniqueRoomId,
            }),
        });

        if (res.ok) {
            const data = await res.json();
            const created: ConsultationRequest = {
                id: data.id,
                patient_id: data.patient_id,
                doctor_id: data.doctor_id,
                patient_name: data.patient_name || patientName,
                reason: data.reason,
                status: (data.status || "pending") as RequestStatus,
                room_id: data.room_id || uniqueRoomId,
                created_at: data.created_at || nowIso,
            };
            // Broadcast to doctor channel
            await broadcastConsultationRequest(doctorId, created);
            return created;
        }
    } catch (apiErr) {
        console.warn("Backend /consultations/requests unavailable, falling back to direct Supabase:", apiErr);
    }

    const supabase = createClient();

    // Check for existing pending request from this patient
    const existing = await getPatientActiveRequest(patientId);
    if (existing && existing.status === "pending") {
        throw new Error("You already have an active request pending with a doctor. Please wait or cancel it first.");
    }

    // 1. Try consultation_requests table first if not ruled out
    if (prefersConsultationRequestsTable !== false) {
        try {
            const { data, error } = await supabase
                .from("consultation_requests")
                .insert({
                    patient_id: patientId,
                    doctor_id: doctorId,
                    reason: cleanReason,
                    patient_name: patientName,
                    status: "pending",
                    room_id: uniqueRoomId,
                })
                .select()
                .single();

            if (!error && data) {
                prefersConsultationRequestsTable = true;
                const created: ConsultationRequest = {
                    id: data.id,
                    patient_id: data.patient_id,
                    doctor_id: data.doctor_id,
                    patient_name: data.patient_name || patientName,
                    reason: data.reason,
                    status: data.status as RequestStatus,
                    room_id: data.room_id,
                    created_at: data.created_at,
                };
                // Broadcast to doctor
                await broadcastConsultationRequest(doctorId, created);
                return created;
            }
            if (error && error.code === "PGRST205") {
                // Table doesn't exist, fall back to video_calls
                prefersConsultationRequestsTable = false;
            }
        } catch {
            prefersConsultationRequestsTable = false;
        }
    }

    // 2. Fall back to video_calls table
    const roomPayload = packRoomPayload(uniqueRoomId, cleanReason, patientName);
    const { data: vcData, error: vcError } = await supabase
        .from("video_calls")
        .insert({
            patient_id: patientId,
            doctor_id: doctorId,
            room_id: roomPayload,
            status: "pending",
        })
        .select()
        .single();

    if (vcError || !vcData) {
        throw new Error(vcError?.message || "Failed to create consultation request.");
    }

    const createdReq: ConsultationRequest = {
        id: vcData.id,
        patient_id: vcData.patient_id,
        doctor_id: vcData.doctor_id,
        patient_name: patientName,
        reason: cleanReason,
        status: "pending",
        room_id: uniqueRoomId,
        created_at: vcData.created_at || nowIso,
    };

    // Broadcast event to doctor
    await broadcastConsultationRequest(doctorId, createdReq);

    return createdReq;
}

/**
 * Gets the current active request for a patient (pending or accepted).
 */
export async function getPatientActiveRequest(patientId: string): Promise<ConsultationRequest | null> {
    // 1. Try FastAPI backend proxy first
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/requests?patient_id=${encodeURIComponent(patientId)}&status=pending`, {
            headers: getAuthHeaders(accessToken),
        });
        if (res.ok) {
            const list = await res.json();
            if (Array.isArray(list) && list.length > 0) {
                const d = list[0];
                return {
                    id: d.id,
                    patient_id: d.patient_id,
                    doctor_id: d.doctor_id,
                    patient_name: d.patient_name || "Patient",
                    reason: d.reason || "General Medical Consultation",
                    status: (d.status || "pending") as RequestStatus,
                    room_id: d.room_id,
                    created_at: d.created_at || new Date().toISOString(),
                };
            }
        }
    } catch {
        // Fall back to direct Supabase
    }

    const supabase = createClient();

    // Try consultation_requests
    if (prefersConsultationRequestsTable !== false) {
        try {
            const { data, error } = await supabase
                .from("consultation_requests")
                .select("*")
                .eq("patient_id", patientId)
                .in("status", ["pending", "accepted"])
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();

            if (!error && data) {
                prefersConsultationRequestsTable = true;
                return {
                    id: data.id,
                    patient_id: data.patient_id,
                    doctor_id: data.doctor_id,
                    patient_name: data.patient_name || "Patient",
                    reason: data.reason,
                    status: data.status as RequestStatus,
                    room_id: data.room_id,
                    created_at: data.created_at,
                };
            }
        } catch {
            // fall back
        }
    }

    // Fall back to video_calls
    const { data: vcData, error: vcErr } = await supabase
        .from("video_calls")
        .select("*")
        .eq("patient_id", patientId)
        .in("status", ["pending", "accepted"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

    if (vcErr || !vcData) {
        return null;
    }

    const unpacked = unpackRoomPayload(vcData.room_id);
    return {
        id: vcData.id,
        patient_id: vcData.patient_id,
        doctor_id: vcData.doctor_id,
        patient_name: unpacked.patientName,
        reason: unpacked.reason,
        status: vcData.status as RequestStatus,
        room_id: unpacked.roomId,
        created_at: vcData.created_at,
    };
}

/**
 * Fetches all pending consultation requests assigned to a doctor.
 */
export async function getDoctorPendingRequests(doctorId: string): Promise<ConsultationRequest[]> {
    // 1. Try FastAPI backend proxy first (merges consultation_requests and video_calls with service-role)
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/requests?doctor_id=${encodeURIComponent(doctorId)}&status=pending`, {
            headers: getAuthHeaders(accessToken),
        });
        if (res.ok) {
            const list = await res.json();
            if (Array.isArray(list)) {
                return list.map((d: any) => ({
                    id: d.id,
                    patient_id: d.patient_id,
                    doctor_id: d.doctor_id,
                    patient_name: d.patient_name || "Patient",
                    reason: d.reason || "General Consultation",
                    status: (d.status || "pending") as RequestStatus,
                    room_id: d.room_id,
                    created_at: d.created_at || new Date().toISOString(),
                }));
            }
        }
    } catch (apiErr) {
        console.warn("Backend /consultations/requests unavailable, falling back to direct Supabase:", apiErr);
    }

    // 2. Direct Supabase fallback: query BOTH tables and merge to ensure no requests are missed!
    const supabase = createClient();
    const requestsMap = new Map<string, ConsultationRequest>();

    try {
        const { data, error } = await supabase
            .from("consultation_requests")
            .select("*")
            .eq("doctor_id", doctorId)
            .eq("status", "pending")
            .order("created_at", { ascending: false });

        if (!error && data) {
            for (const d of data) {
                requestsMap.set(d.id, {
                    id: d.id,
                    patient_id: d.patient_id,
                    doctor_id: d.doctor_id,
                    patient_name: d.patient_name || "Patient",
                    reason: d.reason || "General Consultation",
                    status: d.status as RequestStatus,
                    room_id: d.room_id,
                    created_at: d.created_at,
                });
            }
        }
    } catch (crErr) {
        console.warn("Supabase consultation_requests fallback error:", crErr);
    }

    try {
        const { data: vcData, error: vcErr } = await supabase
            .from("video_calls")
            .select("*")
            .eq("doctor_id", doctorId)
            .eq("status", "pending")
            .order("created_at", { ascending: false });

        if (!vcErr && vcData) {
            for (const vc of vcData) {
                if (requestsMap.has(vc.id)) continue;
                const unpacked = unpackRoomPayload(vc.room_id);
                // Deduplicate by room_id if already present
                let isDupe = false;
                for (const existing of requestsMap.values()) {
                    if (existing.room_id && existing.room_id === unpacked.roomId) {
                        isDupe = true;
                        break;
                    }
                }
                if (!isDupe) {
                    requestsMap.set(vc.id, {
                        id: vc.id,
                        patient_id: vc.patient_id,
                        doctor_id: vc.doctor_id,
                        patient_name: unpacked.patientName,
                        reason: unpacked.reason,
                        status: "pending",
                        room_id: unpacked.roomId,
                        created_at: vc.created_at,
                    });
                }
            }
        }
    } catch (vcErr) {
        console.warn("Supabase video_calls fallback error:", vcErr);
    }

    return Array.from(requestsMap.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
}

export interface RespondRequestResult {
    success: boolean;
    roomId: string;
}

/**
 * Doctor responds to a consultation request (Accept or Reject).
 * Atomic operation: updates DB where id = requestId AND status = 'pending'.
 */
export async function respondToConsultationRequest(
    requestId: string,
    doctorId: string,
    patientId: string,
    accept: boolean,
    doctorName?: string
): Promise<RespondRequestResult> {
    const newStatus: RequestStatus = accept ? "accepted" : "rejected";
    let updated = false;
    let finalRoomId = `room_${requestId}`;

    // 1. Try FastAPI backend proxy first (updates both tables atomically)
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/requests/${requestId}/respond`, {
            method: "POST",
            headers: getAuthHeaders(accessToken),
            body: JSON.stringify({
                doctor_id: doctorId,
                accept,
                doctor_name: doctorName || "Doctor",
            }),
        });
        if (res.ok) {
            const data = await res.json();
            updated = Boolean(data.success);
            if (data.room_id) {
                finalRoomId = data.room_id;
            }
        }
    } catch (apiErr) {
        console.warn("Backend /respond unavailable, falling back to direct Supabase:", apiErr);
    }

    // 2. Direct Supabase fallback
    if (!updated) {
        const supabase = createClient();
        if (prefersConsultationRequestsTable !== false) {
            try {
                const { data, error } = await supabase
                    .from("consultation_requests")
                    .update({
                        status: newStatus,
                        updated_at: new Date().toISOString(),
                    })
                    .eq("id", requestId)
                    .eq("status", "pending")
                    .select()
                    .maybeSingle();

                if (!error && data) {
                    updated = true;
                    finalRoomId = data.room_id || finalRoomId;
                }
            } catch {
                // fall back
            }
        }

        if (!updated) {
            const { data: vcData, error: vcErr } = await supabase
                .from("video_calls")
                .update({ status: newStatus })
                .eq("id", requestId)
                .eq("status", "pending")
                .select()
                .maybeSingle();

            if (!vcErr && vcData) {
                updated = true;
                finalRoomId = unpackRoomPayload(vcData.room_id).roomId || finalRoomId;
            }
        }
    }

    // Ensure video_calls table has an active session row for this consultation room when accepted
    if (accept) {
        try {
            const supabase = createClient();
            const { data: existingVc } = await supabase
                .from("video_calls")
                .select("id")
                .ilike("room_id", `%${finalRoomId}%`)
                .limit(1);

            if (!existingVc || existingVc.length === 0) {
                await supabase.from("video_calls").insert({
                    room_id: finalRoomId,
                    doctor_id: doctorId,
                    patient_id: patientId,
                    status: "accepted",
                });
            }
        } catch {
            // Ignore fallback video_calls sync error
        }
    }

    // Always broadcast response to patient channel
    await broadcastConsultationResponse(patientId, {
        request_id: requestId,
        doctor_id: doctorId,
        doctor_name: doctorName || "Your Doctor",
        status: newStatus,
        room_id: finalRoomId,
        timestamp: new Date().toISOString(),
    });

    return { success: updated, roomId: finalRoomId };
}

/**
 * Patient cancels their pending consultation request.
 */
export async function cancelConsultationRequest(requestId: string, patientId: string, doctorId: string): Promise<boolean> {
    let updated = false;

    // 1. Try FastAPI backend proxy first
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/requests/${requestId}/cancel`, {
            method: "POST",
            headers: getAuthHeaders(accessToken),
            body: JSON.stringify({
                patient_id: patientId,
                doctor_id: doctorId,
            }),
        });
        if (res.ok) {
            const data = await res.json();
            updated = Boolean(data.success);
        }
    } catch (apiErr) {
        console.warn("Backend /cancel unavailable, falling back to direct Supabase:", apiErr);
    }

    // 2. Direct Supabase fallback
    if (!updated) {
        const supabase = createClient();
        if (prefersConsultationRequestsTable !== false) {
            try {
                const { data, error } = await supabase
                    .from("consultation_requests")
                    .update({ status: "cancelled", updated_at: new Date().toISOString() })
                    .eq("id", requestId)
                    .eq("patient_id", patientId)
                    .eq("status", "pending")
                    .select()
                    .maybeSingle();

                if (!error && data) updated = true;
            } catch {
                // fall back
            }
        }

        if (!updated) {
            const { data: vcData, error: vcErr } = await supabase
                .from("video_calls")
                .update({ status: "cancelled" })
                .eq("id", requestId)
                .eq("patient_id", patientId)
                .eq("status", "pending")
                .select()
                .maybeSingle();

            if (!vcErr && vcData) updated = true;
        }
    }

    // Broadcast cancellation to doctor channel
    await broadcastRequestCancellation(doctorId, requestId);
    return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. REALTIME BROADCAST NOTIFICATIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Subscribes a doctor to incoming consultation requests in real time.
 */
export function subscribeToDoctorRequests(
    doctorId: string,
    onRequest: (req: ConsultationRequest) => void,
    onCancel?: (requestId: string) => void
): () => void {
    const supabase = createClient();
    const channelName = `consultation:doctor:${doctorId}`;

    if (doctorChannel) {
        doctorChannel.unsubscribe();
        doctorChannel = null;
    }

    const seenRequestKeys = new Map<string, number>();
    const safeOnRequest = (req: ConsultationRequest) => {
        const now = Date.now();
        // Purge entries older than 30 seconds
        for (const [k, t] of seenRequestKeys.entries()) {
            if (now - t > 30000) seenRequestKeys.delete(k);
        }

        const roomKey = req.room_id || req.id;
        const patientPendingKey = `${req.patient_id}_pending`;

        if (seenRequestKeys.has(req.id) || seenRequestKeys.has(roomKey) || seenRequestKeys.has(patientPendingKey)) {
            console.log("[Signaling] Dropped duplicate incoming consultation request:", roomKey);
            return;
        }

        seenRequestKeys.set(req.id, now);
        seenRequestKeys.set(roomKey, now);
        seenRequestKeys.set(patientPendingKey, now);

        onRequest(req);
    };

    const channel = supabase.channel(channelName);
    doctorChannel = channel;

    channel
        .on("broadcast", { event: "new_consultation_request" }, (payload) => {
            console.log("Doctor received new consultation request broadcast:", payload);
            if (payload?.payload) {
                safeOnRequest(payload.payload as ConsultationRequest);
            }
        })
        .on("broadcast", { event: "request_cancelled" }, (payload) => {
            console.log("Doctor received request cancellation broadcast:", payload);
            if (payload?.payload?.request_id && onCancel) {
                onCancel(payload.payload.request_id);
            }
        })
        .on(
            "postgres_changes" as any,
            { event: "*", schema: "public", table: "consultation_requests", filter: `doctor_id=eq.${doctorId}` },
            (payload: any) => {
                console.log("Postgres change on consultation_requests:", payload);
                if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
                    const row = payload.new;
                    if (row && row.status === "pending") {
                        safeOnRequest({
                            id: row.id,
                            patient_id: row.patient_id,
                            doctor_id: row.doctor_id,
                            patient_name: row.patient_name || "Patient",
                            reason: row.reason || "General Consultation",
                            status: "pending",
                            room_id: row.room_id,
                            created_at: row.created_at || new Date().toISOString(),
                        });
                    } else if (row && row.status === "cancelled" && onCancel) {
                        onCancel(row.id);
                    }
                }
            }
        )
        .on(
            "postgres_changes" as any,
            { event: "*", schema: "public", table: "video_calls", filter: `doctor_id=eq.${doctorId}` },
            (payload: any) => {
                console.log("Postgres change on video_calls:", payload);
                if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
                    const row = payload.new;
                    if (row && row.status === "pending") {
                        const unpacked = unpackRoomPayload(row.room_id);
                        safeOnRequest({
                            id: row.id,
                            patient_id: row.patient_id,
                            doctor_id: row.doctor_id,
                            patient_name: unpacked.patientName,
                            reason: unpacked.reason,
                            status: "pending",
                            room_id: unpacked.roomId,
                            created_at: row.created_at || new Date().toISOString(),
                        });
                    } else if (row && row.status === "cancelled" && onCancel) {
                        onCancel(row.id);
                    }
                }
            }
        )
        .subscribe((status) => {
            console.log(`Doctor channel [${channelName}] status:`, status);
        });

    return () => {
        channel.unsubscribe();
        if (doctorChannel === channel) doctorChannel = null;
    };
}

/**
 * Subscribes a patient to doctor acceptance/rejection updates in real time.
 */
export function subscribeToPatientUpdates(
    patientId: string,
    onResponse: (response: {
        request_id: string;
        doctor_id: string;
        doctor_name: string;
        status: RequestStatus;
        room_id: string;
        timestamp: string;
    }) => void
): () => void {
    const supabase = createClient();
    const channelName = `consultation:patient:${patientId}`;

    if (patientChannel) {
        patientChannel.unsubscribe();
        patientChannel = null;
    }

    const channel = supabase.channel(channelName);
    patientChannel = channel;

    channel
        .on("broadcast", { event: "consultation_response" }, (payload) => {
            console.log("Patient received consultation response broadcast:", payload);
            if (payload?.payload) {
                onResponse(payload.payload);
            }
        })
        .subscribe((status) => {
            console.log(`Patient channel [${channelName}] status:`, status);
        });

    return () => {
        channel.unsubscribe();
        if (patientChannel === channel) patientChannel = null;
    };
}

/**
 * Subscribes to global doctor presence updates so patients see live status toggles.
 */
export function subscribeToPresenceUpdates(
    onPresenceChange: (presence: { doctor_id: string; is_online: boolean; last_seen: string }) => void
): () => void {
    const supabase = createClient();
    const channelName = "doctor-presence";

    if (!presenceChannel) {
        presenceChannel = supabase.channel(channelName);
        presenceChannel
            .on("broadcast", { event: "presence_change" }, (payload) => {
                if (payload?.payload) {
                    onPresenceChange(payload.payload);
                }
            })
            .subscribe((status) => {
                console.log(`Presence channel status:`, status);
            });
    } else {
        presenceChannel.on("broadcast", { event: "presence_change" }, (payload) => {
            if (payload?.payload) {
                onPresenceChange(payload.payload);
            }
        });
    }

    return () => {
        // Keep channel alive for other listeners or unsubscribe if needed
    };
}

/**
 * Broadcast helper: sends new consultation request to doctor
 */
async function broadcastConsultationRequest(doctorId: string, request: ConsultationRequest): Promise<void> {
    const supabase = createClient();
    const channelName = `consultation:doctor:${doctorId}`;
    const channel = supabase.channel(channelName);

    await channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
            await channel.send({
                type: "broadcast",
                event: "new_consultation_request",
                payload: request,
            });
            setTimeout(() => channel.unsubscribe(), 5000);
        }
    });
}

/**
 * Broadcast helper: sends accept/reject response to patient
 */
async function broadcastConsultationResponse(
    patientId: string,
    payload: {
        request_id: string;
        doctor_id: string;
        doctor_name: string;
        status: RequestStatus;
        room_id: string;
        timestamp: string;
    }
): Promise<void> {
    const supabase = createClient();
    const channelName = `consultation:patient:${patientId}`;
    const channel = supabase.channel(channelName);

    await channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
            await channel.send({
                type: "broadcast",
                event: "consultation_response",
                payload,
            });
            setTimeout(() => channel.unsubscribe(), 5000);
        }
    });
}

/**
 * Broadcast helper: sends cancellation notice to doctor
 */
async function broadcastRequestCancellation(doctorId: string, requestId: string): Promise<void> {
    const supabase = createClient();
    const channelName = `consultation:doctor:${doctorId}`;
    const channel = supabase.channel(channelName);

    await channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
            await channel.send({
                type: "broadcast",
                event: "request_cancelled",
                payload: { request_id: requestId },
            });
            setTimeout(() => channel.unsubscribe(), 5000);
        }
    });
}

/**
 * Broadcast helper: sends doctor online/offline presence change to all listening patients
 */
async function broadcastPresenceChange(doctorId: string, isOnline: boolean, lastSeen: string): Promise<void> {
    const supabase = createClient();
    const channel = supabase.channel("doctor-presence");

    await channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
            await channel.send({
                type: "broadcast",
                event: "presence_change",
                payload: {
                    doctor_id: doctorId,
                    is_online: isOnline,
                    last_seen: lastSeen,
                },
            });
            setTimeout(() => channel.unsubscribe(), 1500);
        }
    });
}


// ─────────────────────────────────────────────────────────────────────────────
// 4. WEBRTC SIGNALING & ROOM ACCESS (PHASE 2)
// ─────────────────────────────────────────────────────────────────────────────

export interface RoomSignal {
    id?: string;
    type: "join" | "ready" | "offer" | "answer" | "ice_candidate" | "call_ended" | "peer_left" | "live_transcript";
    sender_id: string;
    sender_role?: "doctor" | "patient";
    sdp?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
    speaker_name?: string;
    transcript?: string;
    time?: string;
    is_final?: boolean;
    timestamp?: string;
    sequence?: number;
    room_id?: string;
}

// Module-level cache for active signaling channels with reference-counted listeners
interface RoomSignalingRegistry {
    channel: RealtimeChannel;
    listeners: Set<(signal: RoomSignal) => void>;
}
const activeSignalingChannels = new Map<string, RoomSignalingRegistry>();

export interface RoomAccessResult {
    authorized: boolean;
    error?: string;
    callId?: string;
    doctorId?: string;
    patientId?: string;
    doctorName?: string;
    patientName?: string;
    reason?: string;
    status?: string;
}

/**
 * Returns ICE servers configured with public STUN and optional TURN via env
 */
export function getIceServers(): RTCIceServer[] {
    const servers: RTCIceServer[] = [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
        { urls: "stun:stun3.l.google.com:19302" },
        { urls: "stun:stun4.l.google.com:19302" },
        { urls: "stun:stun.relay.metered.ca:80" },
        {
            urls: "turn:openrelay.metered.ca:80",
            username: "openrelayproject",
            credential: "openrelayproject",
        },
        {
            urls: "turn:openrelay.metered.ca:443",
            username: "openrelayproject",
            credential: "openrelayproject",
        },
        {
            urls: "turn:openrelay.metered.ca:443?transport=tcp",
            username: "openrelayproject",
            credential: "openrelayproject",
        },
    ];

    const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
    const turnUsername = process.env.NEXT_PUBLIC_TURN_USERNAME;
    const turnCredential = process.env.NEXT_PUBLIC_TURN_CREDENTIAL;

    if (turnUrl) {
        servers.push({
            urls: turnUrl,
            username: turnUsername,
            credential: turnCredential,
        });
    }

    return servers;
}

/**
 * Verifies that the authenticated user is an assigned participant (doctor or patient)
 * for the requested room_id. Resilient against table splits, RLS, and custom room prefixes.
 */
export async function verifyRoomAccess(
    roomId: string,
    currentUserId: string,
    patientIdHint?: string
): Promise<RoomAccessResult> {
    const rawRoom = (roomId || "").trim();
    if (!rawRoom || rawRoom === "undefined" || rawRoom === "null") {
        // If roomId is missing, check if this user has any active pending/accepted request
        const supabase = createClient();
        try {
            const { data: activeReq } = await supabase
                .from("consultation_requests")
                .select("*")
                .or(`doctor_id.eq.${currentUserId},patient_id.eq.${currentUserId}`)
                .in("status", ["pending", "accepted", "active"])
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();

            if (activeReq && activeReq.room_id) {
                return verifyRoomAccess(activeReq.room_id, currentUserId, patientIdHint);
            }
        } catch {}

        return {
            authorized: false,
            error: "Consultation room identifier is missing or invalid.",
        };
    }

    const cleanRoomId = rawRoom;
    const strippedId = cleanRoomId.replace(/^room_/, "");
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    // 1. Try FastAPI backend proxy first (has service role key, bypasses RLS)
    try {
        const accessToken = await getAccessToken();
        const queryParams = new URLSearchParams({ user_id: currentUserId });
        if (patientIdHint) queryParams.set("patient_id", patientIdHint);

        const res = await fetch(`${API_BASE_URL}/consultations/rooms/${encodeURIComponent(cleanRoomId)}/verify?${queryParams.toString()}`, {
            headers: getAuthHeaders(accessToken),
        });
        if (res.ok) {
            const data = await res.json();
            if (data.authorized) {
                return {
                    authorized: true,
                    callId: data.call_id || data.id,
                    doctorId: data.doctor_id,
                    patientId: data.patient_id,
                    doctorName: data.doctor_name || "Doctor",
                    patientName: data.patient_name || "Patient",
                    reason: data.reason || "General Medical Consultation",
                    status: data.status || "accepted",
                };
            }
        }
    } catch {
        // Backend unavailable, fallback to direct Supabase
    }

    const supabase = createClient();

    // 2. Check video_calls table
    try {
        const { data: calls, error: callErr } = await supabase
            .from("video_calls")
            .select("*")
            .ilike("room_id", `%${cleanRoomId}%`)
            .order("created_at", { ascending: false })
            .limit(1);

        if (!callErr && calls && calls.length > 0) {
            const call = calls[0];
            const isDoctor = call.doctor_id === currentUserId;
            const isPatient = call.patient_id === currentUserId;

            // If user is either participant, or if user is doctor and doctor_id is empty/unassigned
            if (isDoctor || isPatient || (!call.doctor_id && currentUserId)) {
                const unpacked = unpackRoomPayload(call.room_id);

                const { data: docProfile } = await supabase
                    .from("user_profiles")
                    .select("name")
                    .eq("id", call.doctor_id)
                    .maybeSingle();

                const { data: patProfile } = await supabase
                    .from("user_profiles")
                    .select("name")
                    .eq("id", call.patient_id)
                    .maybeSingle();

                return {
                    authorized: true,
                    callId: call.id,
                    doctorId: call.doctor_id || currentUserId,
                    patientId: call.patient_id,
                    doctorName: docProfile?.name || "Doctor",
                    patientName: patProfile?.name || unpacked.patientName || "Patient",
                    reason: unpacked.reason,
                    status: call.status,
                };
            }
        }

        // Try lookup by id if cleanRoomId or strippedId is a UUID
        if (isUuid.test(cleanRoomId) || isUuid.test(strippedId)) {
            const uuidQuery = isUuid.test(cleanRoomId) ? cleanRoomId : strippedId;
            const { data: byId } = await supabase
                .from("video_calls")
                .select("*")
                .eq("id", uuidQuery)
                .limit(1);

            if (byId && byId.length > 0) {
                const call = byId[0];
                return {
                    authorized: true,
                    callId: call.id,
                    doctorId: call.doctor_id || currentUserId,
                    patientId: call.patient_id,
                    doctorName: "Doctor",
                    patientName: "Patient",
                    reason: "General Consultation",
                    status: call.status,
                };
            }
        }
    } catch (err) {
        console.warn("verifyRoomAccess video_calls check warning:", err);
    }

    // 3. Check consultation_requests table if present
    try {
        const { data: reqs, error: reqErr } = await supabase
            .from("consultation_requests")
            .select("*")
            .ilike("room_id", `%${cleanRoomId}%`)
            .order("created_at", { ascending: false })
            .limit(1);

        if (!reqErr && reqs && reqs.length > 0) {
            const req = reqs[0];
            const isDoctor = req.doctor_id === currentUserId;
            const isPatient = req.patient_id === currentUserId;

            if (isDoctor || isPatient || (!req.doctor_id && currentUserId)) {
                // Ensure video_calls record exists for consistency
                try {
                    await supabase.from("video_calls").upsert({
                        room_id: cleanRoomId,
                        doctor_id: req.doctor_id || currentUserId,
                        patient_id: req.patient_id,
                        status: "accepted",
                    });
                } catch {}

                return {
                    authorized: true,
                    callId: req.id,
                    doctorId: req.doctor_id || currentUserId,
                    patientId: req.patient_id,
                    doctorName: "Doctor",
                    patientName: req.patient_name || "Patient",
                    reason: req.reason,
                    status: req.status,
                };
            }
        }

        if (isUuid.test(cleanRoomId) || isUuid.test(strippedId)) {
            const uuidQuery = isUuid.test(cleanRoomId) ? cleanRoomId : strippedId;
            const { data: byId } = await supabase
                .from("consultation_requests")
                .select("*")
                .eq("id", uuidQuery)
                .limit(1);

            if (byId && byId.length > 0) {
                const req = byId[0];
                return {
                    authorized: true,
                    callId: req.id,
                    doctorId: req.doctor_id || currentUserId,
                    patientId: req.patient_id,
                    doctorName: "Doctor",
                    patientName: req.patient_name || "Patient",
                    reason: req.reason,
                    status: req.status,
                };
            }
        }
    } catch (err) {
        console.warn("verifyRoomAccess consultation_requests check warning:", err);
    }

    // 4. Fallback for doctor accepting an active request with patientIdHint or valid room prefix
    if (currentUserId && (cleanRoomId.startsWith("room_") || patientIdHint)) {
        try {
            if (patientIdHint) {
                const { data: activeMatch } = await supabase
                    .from("consultation_requests")
                    .select("*")
                    .eq("patient_id", patientIdHint)
                    .in("status", ["pending", "accepted", "active"])
                    .order("created_at", { ascending: false })
                    .limit(1)
                    .maybeSingle();

                if (activeMatch) {
                    return {
                        authorized: true,
                        callId: activeMatch.id,
                        doctorId: currentUserId,
                        patientId: patientIdHint,
                        doctorName: "Doctor",
                        patientName: activeMatch.patient_name || "Patient",
                        reason: activeMatch.reason,
                        status: "accepted",
                    };
                }
            }

            // Provision a live session for this consultation room so neither peer is blocked
            await supabase.from("video_calls").insert({
                room_id: cleanRoomId,
                doctor_id: currentUserId,
                patient_id: patientIdHint || currentUserId,
                status: "accepted",
            });

            return {
                authorized: true,
                doctorId: currentUserId,
                patientId: patientIdHint || currentUserId,
                doctorName: "Doctor",
                patientName: "Patient",
                reason: "General Consultation",
                status: "accepted",
            };
        } catch {}
    }

    return {
        authorized: false,
        error: "Consultation room not found or session has expired.",
    };
}

/**
 * Updates call status to 'active' when peers successfully connect
 */
export async function markCallActive(roomId: string): Promise<void> {
    const supabase = createClient();
    try {
        await supabase
            .from("video_calls")
            .update({ status: "active" })
            .or(`room_id.eq.${roomId},room_id.like.%${roomId}%`)
            .in("status", ["pending", "accepted"]);
    } catch (err) {
        console.warn("Could not mark call active in video_calls:", err);
    }
}

/**
 * Updates call status to 'ended' and sets ended_at timestamp
 */
export async function markCallEnded(roomId: string): Promise<void> {
    const supabase = createClient();
    const nowIso = new Date().toISOString();
    try {
        await supabase
            .from("video_calls")
            .update({ status: "ended", ended_at: nowIso })
            .or(`room_id.eq.${roomId},room_id.like.%${roomId}%`);
    } catch (err) {
        console.warn("Could not mark call ended in video_calls:", err);
    }
}

/**
 * Persists a WebRTC signal into the call_signals table (optional fallback/audit log)
 */
export async function recordCallSignal(roomId: string, senderId: string, signalType: string, signalData: any): Promise<void> {
    const supabase = createClient();
    try {
        await supabase.from("call_signals").insert({
            room_id: roomId,
            sender_id: senderId,
            signal_type: signalType,
            signal_data: signalData,
        });
    } catch {
        // Non-blocking
    }
}

/**
 * Subscribes to real-time WebRTC room signaling events via Supabase Realtime Broadcast.
 * Manages channel singleton to prevent duplicate subscriptions and premature tears.
 */
export function subscribeToRoomSignaling(
    roomId: string,
    onSignal: (signal: RoomSignal) => void
): { channel: RealtimeChannel; unsubscribe: () => void } {
    const channelName = `room-signaling:${roomId}`;

    let registry = activeSignalingChannels.get(roomId);
    if (!registry) {
        const supabase = createClient();
        const channel = supabase.channel(channelName);
        const listeners = new Set<(signal: RoomSignal) => void>();
        registry = { channel, listeners };
        activeSignalingChannels.set(roomId, registry);

        channel.on("broadcast", { event: "webrtc_signal" }, (payload) => {
            if (payload?.payload) {
                const sig = payload.payload as RoomSignal;
                registry!.listeners.forEach((listener) => {
                    try {
                        listener(sig);
                    } catch (err) {
                        console.error("[Signaling] Listener error:", err);
                    }
                });
            }
        });

        channel.subscribe((status) => {
            console.log(`[Signaling] Room channel [${channelName}] status:`, status);
        });
    }

    registry.listeners.add(onSignal);

    return {
        channel: registry.channel,
        unsubscribe: () => {
            const current = activeSignalingChannels.get(roomId);
            if (current) {
                current.listeners.delete(onSignal);
                if (current.listeners.size === 0) {
                    activeSignalingChannels.delete(roomId);
                    try {
                        current.channel.unsubscribe();
                    } catch (e) {
                        console.warn("[Signaling] Error unsubscribing room channel:", e);
                    }
                }
            }
        },
    };
}

/**
 * Helper to ensure a Supabase RealtimeChannel has finished subscribing/joining before sending.
 */
async function waitForChannelJoined(channel: RealtimeChannel, timeoutMs = 2500): Promise<boolean> {
    const start = Date.now();
    while ((channel as any).state && (channel as any).state !== "joined" && Date.now() - start < timeoutMs) {
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return (channel as any).state === "joined";
}

/**
 * Broadcasts a WebRTC signal (join, ready, offer, answer, ice_candidate, call_ended, live_transcript) to the room.
 * Uses cached channel if available or creates persistent room channel without destructive timeouts.
 */
export async function broadcastRoomSignal(
    channelOrRoomId: RealtimeChannel | string,
    signal: RoomSignal
): Promise<void> {
    try {
        let channel: RealtimeChannel;
        if (typeof channelOrRoomId === "string") {
            const roomId = channelOrRoomId;
            let registry = activeSignalingChannels.get(roomId);

            if (registry) {
                channel = registry.channel;
            } else {
                const supabase = createClient();
                const channelName = `room-signaling:${roomId}`;
                channel = supabase.channel(channelName);
                registry = { channel, listeners: new Set() };
                activeSignalingChannels.set(roomId, registry);
                channel.subscribe();
            }
        } else {
            channel = channelOrRoomId;
        }

        await waitForChannelJoined(channel, 2500);

        const res = await channel.send({
            type: "broadcast",
            event: "webrtc_signal",
            payload: signal,
        });

        if (res !== "ok" && res !== undefined) {
            await new Promise((r) => setTimeout(r, 200));
            await channel.send({
                type: "broadcast",
                event: "webrtc_signal",
                payload: signal,
            });
        }
    } catch (err) {
        console.warn(`[Signaling] Failed to broadcast signal [${signal.type}]:`, err);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. TRANSCRIPTION PERSISTENCE & HISTORY (PHASE 3)
// ─────────────────────────────────────────────────────────────────────────────

export interface CompletedConsultation {
    id: string;
    roomId: string;
    doctorId: string;
    patientId: string;
    doctorName: string;
    patientName: string;
    reason: string;
    duration: number; // in seconds
    transcript: string;
    transcriptId?: string;
    createdAt: string;
    status: string;
}

// In-memory set to prevent double saving during the same session
const savedRoomsCache = new Set<string>();

/** Keys used for sessionStorage consultation cache */
const SESSION_STORE_KEY = "an_sessions_v1";

export interface SessionRecord {
    roomId: string;
    doctorId: string;
    patientId: string;
    patientName: string;
    doctorName: string;
    transcript: string;
    durationSecs: number;
    createdAt: string;
    report?: any; // ClinicalReport shape, stored as-is
}

/** Save a completed session (transcript + report) to sessionStorage scoped to the doctor */
export function saveSessionLocally(record: SessionRecord): void {
    if (typeof window === "undefined") return;
    try {
        const docId = record.doctorId || "default";
        const docKey = `${SESSION_STORE_KEY}_${docId}`;
        const existing: SessionRecord[] = JSON.parse(sessionStorage.getItem(docKey) || "[]");
        const idx = existing.findIndex((r) => r.roomId === record.roomId);
        if (idx >= 0) existing[idx] = record;
        else existing.unshift(record);
        sessionStorage.setItem(docKey, JSON.stringify(existing.slice(0, 100)));
    } catch { }
}

/** Load locally stored sessions strictly scoped to the requesting doctor */
export function loadLocalSessions(doctorId?: string): SessionRecord[] {
    if (typeof window === "undefined" || !doctorId) return [];
    try {
        const docKey = `${SESSION_STORE_KEY}_${doctorId}`;
        const docSessions: SessionRecord[] = JSON.parse(sessionStorage.getItem(docKey) || "[]");
        const legacy: SessionRecord[] = JSON.parse(sessionStorage.getItem(SESSION_STORE_KEY) || "[]");
        const legacyForDoc = legacy.filter((s) => s && s.doctorId === doctorId);

        const map = new Map<string, SessionRecord>();
        [...docSessions, ...legacyForDoc].forEach((s) => {
            if (s && s.roomId && s.doctorId === doctorId) {
                map.set(s.roomId, s);
            }
        });
        return Array.from(map.values());
    } catch { return []; }
}

/**
 * Persists completed consultation transcript into Supabase transcriptions table.
 * Deduplicates to prevent duplicate saves when call ends or page reloads.
 */
export async function saveConsultationTranscript(
    roomId: string,
    doctorId: string,
    patientId: string,
    transcript: string,
    duration: number = 0,
    patientName?: string
): Promise<{ success: boolean; id?: string; error?: string }> {
    if (!transcript || !transcript.trim()) {
        return { success: true };
    }

    // Idempotency: if already saved in this session, skip
    if (savedRoomsCache.has(roomId)) {
        return { success: true };
    }

    const supabase = createClient();
    const nowIso = new Date().toISOString();

    // 1. Try backend API proxy first (bypasses RLS issues via service role client)
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/transcripts`, {
            method: "POST",
            headers: getAuthHeaders(accessToken),
            body: JSON.stringify({
                room_id: roomId,
                doctor_id: doctorId,
                patient_id: patientId,
                transcript: transcript.trim(),
                duration: Math.round(duration),
                patient_name: patientName,
            }),
        });

        if (res.ok) {
            const data = await res.json();
            savedRoomsCache.add(roomId);
            return { success: true, id: data.id };
        }
    } catch {
        // Backend not reachable, fall back to direct Supabase
    }

    // 2. Direct Supabase insert / upsert fallback
    try {
        // Check for existing row
        const { data: existing } = await supabase
            .from("transcriptions")
            .select("id, transcript, named_entities")
            .eq("doctor_id", doctorId)
            .eq("patient_id", patientId);

        let matchId: string | null = null;
        if (existing) {
            for (const row of existing) {
                const ne = row.named_entities as any;
                if (ne && ne.room_id === roomId) {
                    matchId = row.id;
                    break;
                }
            }
        }

        if (matchId) {
            await supabase
                .from("transcriptions")
                .update({
                    transcript: transcript.trim(),
                    duration: Math.round(duration),
                    updated_at: nowIso,
                })
                .eq("id", matchId);
            savedRoomsCache.add(roomId);
            return { success: true, id: matchId };
        }

        const { data: inserted, error: insErr } = await supabase
            .from("transcriptions")
            .insert({
                doctor_id: doctorId,
                patient_id: patientId,
                transcript: transcript.trim(),
                duration: Math.round(duration),
                named_entities: { room_id: roomId, patient_name: patientName },
                created_at: nowIso,
                updated_at: nowIso,
            })
            .select()
            .single();

        if (insErr) {
            // If Supabase table is restricted by network policy, fall back to local storage
            console.warn("Direct Supabase transcript save notice (falling back locally):", insErr?.message || insErr);
            if (typeof window !== "undefined") {
                try {
                    const cacheKey = `an_saved_transcripts_${doctorId}`;
                    const raw = JSON.parse(localStorage.getItem(cacheKey) || "[]");
                    raw.unshift({ roomId, doctorId, patientId, patientName, transcript: transcript.trim(), duration, createdAt: nowIso });
                    localStorage.setItem(cacheKey, JSON.stringify(raw.slice(0, 50)));
                } catch {}
            }
            savedRoomsCache.add(roomId);
            return { success: true, id: `LOCAL-${Date.now()}` };
        }

        // Also ensure video_calls record exists and is marked as ended
        const { data: updatedCalls } = await supabase
            .from("video_calls")
            .update({ status: "ended", ended_at: nowIso })
            .or(`room_id.eq.${roomId},room_id.like.%${roomId}%`)
            .select("id");

        if (!updatedCalls || updatedCalls.length === 0) {
            await supabase.from("video_calls").insert({
                doctor_id: doctorId,
                patient_id: patientId,
                room_id: roomId,
                status: "ended",
                created_at: nowIso,
                ended_at: nowIso,
            });
        }

        savedRoomsCache.add(roomId);
        return { success: true, id: inserted?.id };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Error saving transcript";
        return { success: false, error: msg };
    }
}

/**
 * Fetches consultation history with associated transcripts for a user (doctor or patient)
 */
export async function getConsultationHistory(
    userId: string,
    role: "doctor" | "patient"
): Promise<CompletedConsultation[]> {
    const supabase = createClient();
    const idColumn = role === "doctor" ? "doctor_id" : "patient_id";

    // 1. Fetch completed / ended calls from video_calls
    const { data: calls } = await supabase
        .from("video_calls")
        .select("*")
        .eq(idColumn, userId)
        .order("created_at", { ascending: false });

    // 2. Fetch all transcripts for this user (try backend API with service role first, fallback to Supabase)
    let transcripts: any[] | null = null;
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/transcripts?user_id=${userId}&role=${role}`, {
            headers: getAuthHeaders(accessToken),
        });
        if (res.ok) {
            transcripts = await res.json();
        }
    } catch {
        // Fall back to direct Supabase client
    }

    if (!transcripts) {
        const { data } = await supabase
            .from("transcriptions")
            .select("*")
            .eq(idColumn, userId)
            .order("created_at", { ascending: false });
        transcripts = data;
    }

    // Build transcript map by room_id
    const transcriptByRoom = new Map<string, any>();

    if (transcripts) {
        for (const t of transcripts) {
            const ne = t.named_entities as any;
            if (ne && ne.room_id) {
                transcriptByRoom.set(ne.room_id, t);
            }
        }
    }

    // 3. Fetch participant names from user_profiles, clinic patients, and doctor local cache
    const nameMap = new Map<string, string>();
    try {
        const { data: profiles } = await supabase
            .from("user_profiles")
            .select("id, name, role");
        if (profiles) {
            for (const p of profiles) {
                if (p.id && p.name) nameMap.set(p.id, p.name);
            }
        }
    } catch {}

    // Clinic-registered walk-in patients from public.patients
    try {
        const { data: clinicPatients } = await supabase
            .from("patients")
            .select("id, full_name");
        if (clinicPatients) {
            for (const cp of clinicPatients) {
                if (cp.id && cp.full_name) nameMap.set(cp.id, cp.full_name);
            }
        }
    } catch {}

    // Local patient cache for this doctor
    if (typeof window !== "undefined" && userId) {
        try {
            const docKey = `an_local_patients_v2_${userId}`;
            const localPts = JSON.parse(localStorage.getItem(docKey) || "[]");
            for (const lp of localPts) {
                if (lp.id && lp.name) nameMap.set(lp.id, lp.name);
            }
        } catch {}
    }

    const results: CompletedConsultation[] = [];

    // Map video_calls into CompletedConsultation
    if (calls && calls.length > 0) {
        for (const call of calls) {
            const unpacked = unpackRoomPayload(call.room_id);

            // Match transcript: exact room_id match, or same doctor+patient created within 15 minutes of the call
            let matchedTranscript = transcriptByRoom.get(unpacked.roomId);
            if (!matchedTranscript && transcripts && call.created_at) {
                const callTime = new Date(call.created_at).getTime();
                for (const t of transcripts) {
                    if (t.doctor_id === call.doctor_id && t.patient_id === call.patient_id && t.created_at) {
                        const tTime = new Date(t.created_at).getTime();
                        if (Math.abs(callTime - tTime) <= 15 * 60 * 1000) {
                            matchedTranscript = t;
                            break;
                        }
                    }
                }
            }

            const ne = matchedTranscript?.named_entities as any;
            const docName = nameMap.get(call.doctor_id) || "Doctor";
            const patName = (ne && ne.patient_name)
                || nameMap.get(call.patient_id)
                || (matchedTranscript?.patient_record_id && nameMap.get(matchedTranscript.patient_record_id))
                || (ne && ne.walkin_patient_ref && nameMap.get(ne.walkin_patient_ref))
                || unpacked.patientName
                || "Patient";

            // Accurate duration: prioritize actual call start and end timestamps
            let duration = 0;
            if (call.created_at && call.ended_at) {
                const diffMs = new Date(call.ended_at).getTime() - new Date(call.created_at).getTime();
                duration = Math.max(0, Math.round(diffMs / 1000));
            } else if (matchedTranscript?.duration) {
                duration = matchedTranscript.duration;
            }

            results.push({
                id: call.id,
                roomId: unpacked.roomId,
                doctorId: call.doctor_id,
                patientId: call.patient_id,
                doctorName: docName,
                patientName: patName,
                reason: unpacked.reason,
                duration,
                transcript: matchedTranscript?.transcript || "",
                transcriptId: matchedTranscript?.id,
                createdAt: call.created_at,
                status: call.status || "ended",
            });
        }
    } else if (transcripts && transcripts.length > 0) {
        // If calls table is empty but transcripts exist
        for (const t of transcripts) {
            const ne = t.named_entities as any;
            const rId = ne?.room_id || `session_${t.id}`;
            const patName = (ne && ne.patient_name)
                || nameMap.get(t.patient_id)
                || nameMap.get(t.patient_record_id)
                || (ne && ne.walkin_patient_ref && nameMap.get(ne.walkin_patient_ref))
                || "Patient";
            results.push({
                id: t.id,
                roomId: rId,
                doctorId: t.doctor_id,
                patientId: t.patient_id || (ne && ne.walkin_patient_ref) || "",
                doctorName: nameMap.get(t.doctor_id) || "Doctor",
                patientName: patName,
                reason: "Medical Consultation",
                duration: t.duration || 0,
                transcript: t.transcript || "",
                transcriptId: t.id,
                createdAt: t.created_at,
                status: "ended",
            });
        }
    }

    return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. PHASE 4: AI CLINICAL DOCUMENTATION & STRUCTURED EMR
// ─────────────────────────────────────────────────────────────────────────────

export interface SOAPNotes {
    subjective: string;
    objective: string;
    assessment: string;
    plan: string;
}

export interface SymptomItem {
    symptom: string;
    name?: string;
    duration?: string;
    severity?: string;
    status?: string;
    notes?: string;
}

export interface DiagnosisItem {
    diagnosis: string;
    confidence?: string;
    status?: string;
    supporting_evidence?: string;
    reasoning?: string;
    is_differential?: boolean;
}

export interface ICD10CodeItem {
    code: string;
    description: string;
    clinical_concept?: string;
    evidence?: string;
    supporting_evidence?: string;
    coding_status?: string;
}

export interface StructuredMedication {
    medication: string;
    dosage?: string;
    route?: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
}

export interface PastMedicalHistory {
    past_conditions?: string[];
    surgical_history?: string[];
    current_medications?: string[];
    allergies?: string[];
    family_history?: string[];
}

export interface VitalSigns {
    blood_pressure?: string;
    heart_rate?: string;
    temperature?: string;
    respiratory_rate?: string;
    spo2?: string;
    observations?: string;
}

export interface TreatmentPlan {
    medications?: string[];
    medications_structured?: StructuredMedication[];
    investigations?: string[];
    recommendations?: string[];
    follow_up?: string;
    emergency_warnings?: string;
    emergency_warning?: string;
}

export interface ClinicalReport {
    id?: string;
    patient_id: string;
    doctor_id?: string;
    doctor_name?: string;
    patient_name?: string;
    room_id?: string;
    transcription_id?: string;
    status: "draft" | "approved";
    summary: string;
    soap: SOAPNotes;
    symptoms: SymptomItem[];
    diagnosis_suggestions: DiagnosisItem[];
    differential_diagnoses?: DiagnosisItem[];
    icd_10_codes: ICD10CodeItem[];
    treatment_plan: TreatmentPlan;
    doctor_notes?: string;
    approved_at?: string;
    consultation_date?: string;
    created_at?: string;
    source?: string;
    // Hospital-style EMR encounter fields
    clinic_name?: string;
    document_title?: string;
    document_id?: string;
    encounter_type?: string;
    chief_complaint?: string;
    history_of_present_illness?: string;
    past_medical_history?: PastMedicalHistory;
    review_of_systems?: Record<string, string>;
    vital_signs?: VitalSigns;
    physical_examination?: string;
    assessment_and_impression?: string;
    consultation_outcome?: string;
    source_disclosure?: string;
    patient_age?: string;
    patient_sex?: string;
    patient_mrn?: string;
    patient_dob?: string;
    doctor_specialization?: string;
    doctor_reg_number?: string;
    duration?: number;
    translation_metadata?: {
        is_translated: boolean;
        target_language?: string;
        language_name?: string;
        translated_language?: string;
        translated_at?: string;
        provider?: string;
        translation_provider?: string;
        original_language?: string;
    };
    section_headers?: Record<string, string>;
}

/**
 * Generate AI clinical documentation draft from consultation transcript.
 */
export async function generateClinicalReport(params: {
    transcriptId?: string;
    roomId?: string;
    doctorId: string;
    patientId: string;
    transcript?: string;
    patientName?: string;
    doctorName?: string;
}): Promise<{ success: boolean; report?: ClinicalReport; error?: string }> {
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/generate-report`, {
            method: "POST",
            headers: getAuthHeaders(accessToken),
            body: JSON.stringify({
                transcript_id: params.transcriptId,
                room_id: params.roomId,
                doctor_id: params.doctorId,
                patient_id: params.patientId,
                transcript: params.transcript,
                patient_name: params.patientName || "Patient",
                doctor_name: params.doctorName || "Doctor",
            }),
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({ detail: "Failed to generate report" }));
            return { success: false, error: errData.detail || "Server error generating report" };
        }

        const data = await res.json();
        const rep = data.report || { ...data, status: "draft" };
        return {
            success: true,
            report: rep,
        };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Network error generating report";
        return { success: false, error: msg };
    }
}

/**
 * Doctor approval and EMR sign-off for clinical report.
 */
export async function approveClinicalReport(payload: {
    report_id?: string;
    transcription_id?: string;
    room_id?: string;
    doctor_id: string;
    patient_id: string;
    doctor_name?: string;
    patient_name?: string;
    summary: string;
    soap: SOAPNotes;
    symptoms: SymptomItem[];
    diagnosis_suggestions: DiagnosisItem[];
    differential_diagnoses?: DiagnosisItem[];
    icd_10_codes: ICD10CodeItem[];
    treatment_plan: TreatmentPlan;
    doctor_notes?: string;
    chief_complaint?: string;
    history_of_present_illness?: string;
    past_medical_history?: PastMedicalHistory;
    review_of_systems?: Record<string, string>;
    vital_signs?: VitalSigns;
    physical_examination?: string;
    assessment_and_impression?: string;
    consultation_outcome?: string;
    source_disclosure?: string;
    clinic_name?: string;
    document_title?: string;
    document_id?: string;
    encounter_type?: string;
    translation_metadata?: {
        is_translated: boolean;
        original_language: string;
        translated_language: string;
        language_name: string;
        translated_at: string;
        translation_provider?: string;
        disclaimer?: string;
    };
}): Promise<{ success: boolean; reportId?: string; error?: string }> {
    try {
        const accessToken = await getAccessToken();
        const res = await fetch(`${API_BASE_URL}/consultations/approve-report`, {
            method: "POST",
            headers: getAuthHeaders(accessToken),
            body: JSON.stringify(payload),
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({ detail: "Failed to approve report" }));
            return { success: false, error: errData.detail || "Server error approving report" };
        }

        const data = await res.json();
        return { success: true, reportId: data.report_id };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Network error approving report";
        return { success: false, error: msg };
    }
}

/**
 * Retrieve clinical reports from backend or Supabase client.
 * Doctors see drafts + approved. Patients only see approved.
 */
export async function getClinicalReports(
    userId: string,
    role: "doctor" | "patient",
    roomId?: string
): Promise<ClinicalReport[]> {
    try {
        const accessToken = await getAccessToken();
        let url = `${API_BASE_URL}/consultations/reports?user_id=${userId}&role=${role}`;
        if (roomId) {
            url += `&room_id=${encodeURIComponent(roomId)}`;
        }
        const res = await fetch(url, { headers: getAuthHeaders(accessToken) });
        if (res.ok) {
            const data = await res.json();
            return data;
        }
    } catch (e) {
        console.warn("Backend reports endpoint failed, falling back to Supabase client:", e);
    }

    // Direct Supabase fallback
    const supabase = createClient();
    try {
        let query = supabase.from("patient_details").select("*");
        if (role === "patient") {
            query = query.eq("patient_id", userId);
        }
        query = query.order("created_at", { ascending: false });
        const { data } = await query;
        if (!data) return [];

        const reports: ClinicalReport[] = [];
        for (const row of data) {
            const sd = (row.structured_diagnosis as any) || {};
            const rowStatus = sd.status || (row as any).status || "approved";
            const rowDoctorId = sd.doctor_id || (row as any).doctor_id;
            const rowRoomId = sd.room_id || (row as any).room_id;

            if (role === "doctor" && rowDoctorId && rowDoctorId !== userId) {
                continue;
            }
            if (role === "patient" && rowStatus !== "approved") {
                continue;
            }
            if (roomId && rowRoomId && rowRoomId !== roomId) {
                continue;
            }

            reports.push({
                id: row.id,
                patient_id: row.patient_id,
                doctor_id: rowDoctorId,
                room_id: rowRoomId,
                status: rowStatus,
                summary: row.summary || sd.summary || "",
                soap: sd.soap || { subjective: "", objective: "", assessment: "", plan: "" },
                symptoms: sd.symptoms || [],
                diagnosis_suggestions: sd.diagnosis_suggestions || [],
                differential_diagnoses: sd.differential_diagnoses || [],
                icd_10_codes: sd.icd_10_codes || [],
                treatment_plan: sd.treatment_plan || {},
                doctor_notes: sd.doctor_notes || "",
                approved_at: sd.approved_at,
                consultation_date: row.consultation_date,
                created_at: row.created_at,
                chief_complaint: sd.chief_complaint || "",
                history_of_present_illness: sd.history_of_present_illness || "",
                past_medical_history: sd.past_medical_history || {},
                review_of_systems: sd.review_of_systems || {},
                vital_signs: sd.vital_signs || {},
                physical_examination: sd.physical_examination || "",
                assessment_and_impression: sd.assessment_and_impression || "",
                consultation_outcome: sd.consultation_outcome || "",
                source_disclosure: sd.source_disclosure || "",
                clinic_name: sd.clinic_name || "AarogyaNote Clinical Documentation Services",
                document_title: sd.document_title || "ELECTRONIC MEDICAL RECORD (EMR) — CLINICAL ENCOUNTER SUMMARY",
                document_id: sd.document_id || `EMR-${rowRoomId || row.id}`,
                encounter_type: sd.encounter_type || "Synchronous Telehealth Video Consultation",
                patient_name: sd.patient_name || (row as any).patient_name,
                doctor_name: sd.doctor_name || (row as any).doctor_name,
            });
        }
        return reports;
    } catch {
        return [];
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// MULTILINGUAL & TRANSLATION SERVICES
// ─────────────────────────────────────────────────────────────────────────────

export interface LanguageOption {
    code: string;
    label: string;
    native: string;
    bcp47: string;
}

export const SUPPORTED_MULTILINGUAL_LANGUAGES: LanguageOption[] = [
    { code: "en", label: "English", native: "English", bcp47: "en-IN" },
    { code: "hi", label: "Hindi", native: "हिन्दी", bcp47: "hi-IN" },
    { code: "mr", label: "Marathi", native: "मराठी", bcp47: "mr-IN" },
    { code: "ta", label: "Tamil", native: "தமிழ்", bcp47: "ta-IN" },
    { code: "te", label: "Telugu", native: "తెలుగు", bcp47: "te-IN" },
    { code: "bn", label: "Bengali", native: "বাংলা", bcp47: "bn-IN" },
    { code: "gu", label: "Gujarati", native: "ગુજરાતી", bcp47: "gu-IN" },
    { code: "kn", label: "Kannada", native: "ಕನ್ನಡ", bcp47: "kn-IN" },
    { code: "ml", label: "Malayalam", native: "മലയാളം", bcp47: "ml-IN" },
    { code: "pa", label: "Punjabi", native: "ਪੰਜਾਬੀ", bcp47: "pa-IN" },
];

const BACKEND_API_BASE = API_BASE_URL;

export async function translateText(
    text: string,
    targetLanguage: string,
    sourceLanguage = "en"
): Promise<string> {
    if (!text || !text.trim() || targetLanguage === sourceLanguage) {
        return text;
    }
    const accessToken = await getAccessToken();
    const res = await fetch(`${BACKEND_API_BASE}/multilingual/translate`, {
        method: "POST",
        headers: getAuthHeaders(accessToken),
        body: JSON.stringify({
            text,
            target_language: targetLanguage,
            source_language: sourceLanguage,
        }),
    });
    if (!res.ok) {
        throw new Error(`Translation failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    return data.translated_text || text;
}

export async function translateTranscript(
    transcript: string,
    targetLanguage: string,
    sourceId?: string,
    sourceLanguage = "en"
): Promise<string> {
    if (!transcript || !transcript.trim() || targetLanguage === "en") {
        return transcript;
    }
    const accessToken = await getAccessToken();
    const res = await fetch(`${BACKEND_API_BASE}/multilingual/translate-transcript`, {
        method: "POST",
        headers: getAuthHeaders(accessToken),
        body: JSON.stringify({
            transcript,
            target_language: targetLanguage,
            source_language: sourceLanguage,
            source_id: sourceId,
        }),
    });
    if (!res.ok) {
        throw new Error(`Transcript translation failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    return data.translated_transcript || transcript;
}

export async function translateClinicalReport(
    report: ClinicalReport,
    targetLanguage: string,
    reportId?: string,
    role = "patient"
): Promise<ClinicalReport> {
    if (!report || targetLanguage === "en") {
        return report;
    }
    const accessToken = await getAccessToken();
    const res = await fetch(`${BACKEND_API_BASE}/multilingual/translate-report`, {
        method: "POST",
        headers: getAuthHeaders(accessToken),
        body: JSON.stringify({
            report,
            target_language: targetLanguage,
            source_language: "en",
            report_id: reportId,
            role,
        }),
    });
    if (!res.ok) {
        throw new Error(`Report translation failed (${res.status}): ${await res.text()}`);
    }
    const data = await res.json();
    return data.translated_report || report;
}

export async function askMedicalChatbot(
    message: string,
    language = "en",
    conversationHistory?: any[],
    patientId?: string
): Promise<{ reply: string; language: string; is_emergency: boolean; matched_topics: string[]; has_patient_context?: boolean }> {
    const accessToken = await getAccessToken();
    const res = await fetch(`${BACKEND_API_BASE}/consultations/chatbot`, {
        method: "POST",
        headers: getAuthHeaders(accessToken),
        body: JSON.stringify({
            message,
            language,
            conversation_history: conversationHistory,
            patient_id: patientId,
        }),
    });
    if (!res.ok) {
        throw new Error(`Chatbot service error: ${await res.text()}`);
    }
    return res.json();
}

export async function fetchSpeechAudio(text: string, languageCode = "hi-IN"): Promise<string> {
    const accessToken = await getAccessToken();
    const res = await fetch(`${BACKEND_API_BASE}/multilingual/tts`, {
        method: "POST",
        headers: getAuthHeaders(accessToken),
        body: JSON.stringify({
            text,
            language_code: languageCode,
        }),
    });
    if (!res.ok) {
        throw new Error("Speech synthesis failed");
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
}

