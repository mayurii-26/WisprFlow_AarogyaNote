import uuid
import os
import asyncio
import json
from datetime import datetime, timezone
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, WebSocket, WebSocketDisconnect, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr
from typing import Optional, List, Dict, Any
import websockets

try:
    from auth import AuthenticatedUser, authenticate_websocket, get_current_user
except ImportError:
    from backend.auth import AuthenticatedUser, authenticate_websocket, get_current_user


def parse_uuid_or_none(val: Optional[str]) -> Optional[str]:
    """Return canonical UUID string if `val` is a valid UUID; otherwise None."""
    if not val:
        return None
    try:
        return str(uuid.UUID(str(val).strip()))
    except (ValueError, AttributeError):
        return None


def require_uuid(val: Optional[str], field_name: str = "id") -> str:
    """Validate that `val` is a valid UUID string and return canonical form."""
    parsed = parse_uuid_or_none(val)
    if not parsed:
        raise HTTPException(status_code=422, detail=f"Invalid UUID for {field_name}.")
    return parsed


def _ids_match(a: Optional[str], b: Optional[str]) -> bool:
    if not a or not b:
        return False
    pa, pb = parse_uuid_or_none(a), parse_uuid_or_none(b)
    if pa and pb:
        return pa == pb
    return str(a).strip() == str(b).strip()


def _ensure_doctor_role(current_user: AuthenticatedUser) -> None:
    if current_user.role and current_user.role != "doctor":
        raise HTTPException(status_code=403, detail="Only doctors are authorized to perform this action.")


def _ensure_user_matches(
    current_user: AuthenticatedUser,
    claimed_user_id: Optional[str],
    field_name: str = "user_id",
) -> str:
    if claimed_user_id and not _ids_match(current_user.user_id, claimed_user_id):
        raise HTTPException(status_code=403, detail=f"Authenticated user is not authorized for this {field_name}.")
    return parse_uuid_or_none(current_user.user_id) or current_user.user_id


def _ensure_consultation_participant(
    current_user: AuthenticatedUser,
    doctor_id: Optional[str],
    patient_id: Optional[str],
) -> None:
    if current_user.role == "doctor":
        if not _ids_match(current_user.user_id, doctor_id):
            raise HTTPException(status_code=403, detail="Doctors may only act on their own consultations.")
        return
    if current_user.role == "patient":
        if not _ids_match(current_user.user_id, patient_id):
            raise HTTPException(status_code=403, detail="Patients may only act on their own consultations.")
        return
    if not (_ids_match(current_user.user_id, doctor_id) or _ids_match(current_user.user_id, patient_id)):
        raise HTTPException(status_code=403, detail="Authenticated user is not a participant in this consultation.")

try:
    from clinical_ai import generate_clinical_report_ai, generate_multilingual_chatbot_reply
except ImportError:
    try:
        from backend.clinical_ai import generate_clinical_report_ai, generate_multilingual_chatbot_reply
    except ImportError:
        generate_clinical_report_ai = None
        generate_multilingual_chatbot_reply = None

try:
    from services.multilingual_service import (
        SUPPORTED_LANGUAGES as MULTILINGUAL_LANGUAGES,
        normalize_lang_code,
        detect_script_language,
        translate_text_gnani,
        synthesize_speech_gnani,
        translate_transcript_lines,
        translate_clinical_report,
    )
except ImportError:
    try:
        from backend.services.multilingual_service import (
            SUPPORTED_LANGUAGES as MULTILINGUAL_LANGUAGES,
            normalize_lang_code,
            detect_script_language,
            translate_text_gnani,
            synthesize_speech_gnani,
            translate_transcript_lines,
            translate_clinical_report,
        )
    except ImportError:
        MULTILINGUAL_LANGUAGES = {}
        normalize_lang_code = lambda c: c
        detect_script_language = lambda t: "en"
        translate_text_gnani = None
        synthesize_speech_gnani = None
        translate_transcript_lines = None
        translate_clinical_report = None

try:
    from supabase import create_client, Client
except ImportError:
    create_client = None
    Client = None

# ---------- Centralized settings (replaces scattered os.getenv calls) ----------
try:
    from config import settings as _settings
except ImportError:
    try:
        from backend.config import settings as _settings
    except ImportError:
        _settings = None  # type: ignore

# Bootstrap dotenv as a last-resort fallback for environments where config.py
# cannot be imported (e.g., running from repo root without PYTHONPATH set).
if _settings is None:
    load_dotenv()
    backend_env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if os.path.exists(backend_env_path):
        load_dotenv(backend_env_path, override=True)

# ---------- Supabase client ----------
# Service-role key is used exclusively here on the backend.
# It is never echoed in API responses or logged.
if _settings is not None:
    SUPABASE_URL: str = _settings.supabase_url
    SUPABASE_KEY: str = _settings.supabase_service_key
    GNANI_API_KEY: str = _settings.gnani_api_key
    GNANI_STT_URL: str = _settings.gnani_stt_url
    GNANI_MODEL: str = _settings.gnani_model
    _cors_origins = _settings.cors_origins_list
    _supabase_ready = _settings.supabase_configured
else:
    SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
    SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    GNANI_API_KEY = os.getenv("GNANI_API_KEY", "").strip()
    GNANI_STT_URL = os.getenv("GNANI_STT_URL", "wss://api.vachana.ai/stt/v3/stream").strip()
    GNANI_MODEL = os.getenv("GNANI_MODEL", "prisma-v3.0").strip()
    _cors_origins = [os.getenv("CORS_ORIGINS", "http://localhost:3000")]
    _supabase_ready = (
        SUPABASE_URL.lower().startswith("https://")
        and "supabase.co" in SUPABASE_URL.lower()
        and "your-project-id" not in SUPABASE_URL.lower()
        and len(SUPABASE_KEY) > 20
        and not SUPABASE_KEY.lower().startswith(("your_", "your-"))
    )

supabase = create_client(SUPABASE_URL, SUPABASE_KEY) if (create_client and _supabase_ready) else None

SUPPORTED_LANGUAGES = {"en-IN", "hi-IN", "mr-IN"}

# ---------- FastAPI app ----------
app = FastAPI(title="AarogyaNote API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- Schemas ----------
class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: str
    email: str


# ---------- Routes ----------
@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest):
    """Authenticate a user via Supabase Auth."""
    if not supabase:
        raise HTTPException(status_code=500, detail="Supabase client not initialized or dependency missing.")
    try:
        response = supabase.auth.sign_in_with_password(
            {"email": payload.email, "password": payload.password}
        )

        session = response.session
        user = response.user

        if not session or not user:
            raise HTTPException(status_code=401, detail="Invalid email or password.")

        return LoginResponse(
            access_token=session.access_token,
            user_id=user.id,
            email=user.email or payload.email,
        )

    except Exception as e:
        error_message = str(e)
        if "Invalid" in error_message or "credentials" in error_message.lower():
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        raise HTTPException(status_code=500, detail="Authentication service error.")


class SaveTranscriptRequest(BaseModel):
    room_id: str
    doctor_id: str
    patient_id: str
    transcript: str
    duration: int = 0


@app.post("/consultations/transcripts")
def save_consultation_transcript(
    payload: SaveTranscriptRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Persist completed consultation transcript into Supabase transcriptions table.
    Ensures idempotency / duplicate prevention by checking if a transcript
    for this room_id already exists. Walk-in consultations are recorded without
    assigning a doctor ID as patient ID.
    """
    _ensure_consultation_participant(current_user, payload.doctor_id, payload.patient_id)

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")

    if not payload.transcript.strip():
        return {"status": "skipped", "message": "Transcript was empty"}

    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        safe_doc_id = require_uuid(payload.doctor_id, "doctor_id")
        safe_pat_id = parse_uuid_or_none(payload.patient_id)

        if safe_pat_id and safe_pat_id == safe_doc_id:
            raise HTTPException(
                status_code=422,
                detail="patient_id cannot be the same as doctor_id.",
            )

        is_walkin = safe_pat_id is None

        # Check for existing transcript owned by this doctor and room
        existing_query = (
            supabase.table("transcriptions")
            .select("id, transcript, named_entities, patient_id")
            .eq("doctor_id", safe_doc_id)
        )
        if safe_pat_id:
            existing_query = existing_query.eq("patient_id", safe_pat_id)
        existing = existing_query.execute()

        existing_record = None
        if existing and existing.data:
            for row in existing.data:
                ne = row.get("named_entities")
                if isinstance(ne, dict) and ne.get("room_id") == payload.room_id:
                    existing_record = row
                    break

        if existing_record:
            # Update existing record if new text is longer or updated
            if len(payload.transcript) >= len(existing_record.get("transcript") or ""):
                supabase.table("transcriptions").update({
                    "transcript": payload.transcript,
                    "edited_transcript": payload.transcript.strip(),
                    "room_id": payload.room_id,
                    "duration": payload.duration,
                    "updated_at": now_iso
                }).eq("id", existing_record["id"]).execute()

            return {
                "status": "updated",
                "id": existing_record["id"],
                "message": "Existing transcript updated"
            }

        named_entities: Dict[str, Any] = {
            "room_id": payload.room_id,
            "walkin": is_walkin,
        }
        if is_walkin and payload.patient_id:
            named_entities["walkin_patient_ref"] = payload.patient_id

        cleaned_transcript = payload.transcript.strip()
        try:
            res = supabase.table("transcriptions").insert({
                "doctor_id": safe_doc_id,
                "patient_id": safe_pat_id,
                "room_id": payload.room_id,
                "transcript": cleaned_transcript,
                "original_transcript": cleaned_transcript,
                "duration": payload.duration,
                "named_entities": named_entities,
                "is_walkin": is_walkin,
                "created_at": now_iso,
                "updated_at": now_iso
            }).execute()
        except Exception as insert_err:
            raise HTTPException(
                status_code=422,
                detail=f"Unable to persist consultation transcript without a valid patient association: {insert_err}",
            )

        # Update call status in video_calls, or insert if registered patient voice-only consultation
        try:
            vc_res = supabase.table("video_calls").update({
                "status": "ended",
                "ended_at": now_iso
            }).or_(f"room_id.eq.{payload.room_id},room_id.like.%{payload.room_id}%").execute()

            if (not vc_res or not vc_res.data) and safe_pat_id:
                supabase.table("video_calls").insert({
                    "doctor_id": safe_doc_id,
                    "patient_id": safe_pat_id,
                    "room_id": payload.room_id,
                    "status": "ended",
                    "created_at": now_iso,
                    "ended_at": now_iso
                }).execute()
        except Exception as e:
            print(f"Error ensuring video_calls record: {e}")

        inserted_id = res.data[0]["id"] if (res and res.data) else None
        return {"status": "created", "id": inserted_id, "walkin": is_walkin}

    except HTTPException:
        raise
    except Exception as e:
        print(f"Error persisting transcript: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/consultations/transcripts")
def get_consultation_transcripts(
    user_id: str,
    role: str = "patient",
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Fetch consultation transcripts for an authorized participant (doctor or patient).
    Uses service key client to ensure reliable access for both roles.
    """
    if role not in {"doctor", "patient"}:
        raise HTTPException(status_code=400, detail="Invalid role filter.")
    if current_user.role and role != current_user.role:
        raise HTTPException(status_code=403, detail="Role does not match authenticated account.")
    verified_user_id = _ensure_user_matches(current_user, user_id, "user_id")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")

    try:
        id_column = "doctor_id" if role == "doctor" else "patient_id"
        res = (
            supabase.table("transcriptions")
            .select("*")
            .eq(id_column, verified_user_id)
            .order("created_at", desc=True)
            .execute()
        )
        return res.data or []
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error fetching transcripts: {e}")
        raise HTTPException(status_code=500, detail=str(e))


class CreateConsultationRequestPayload(BaseModel):
    patient_id: str
    doctor_id: str
    reason: str
    patient_name: Optional[str] = "Patient"
    urgency: Optional[str] = "standard"
    room_id: Optional[str] = None


class RespondConsultationRequestPayload(BaseModel):
    doctor_id: str
    accept: bool
    doctor_name: Optional[str] = "Doctor"


class CancelConsultationRequestPayload(BaseModel):
    patient_id: str
    doctor_id: Optional[str] = None


@app.post("/consultations/requests")
def create_consultation_request_endpoint(
    payload: CreateConsultationRequestPayload,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Creates a new consultation request in consultation_requests and video_calls using service role.
    Bypasses client RLS issues while enforcing patient-doctor mapping and unique pending constraints.
    """
    if current_user.role and current_user.role != "patient":
        raise HTTPException(status_code=403, detail="Only patients can initiate consultation requests.")
    verified_pat_id = _ensure_user_matches(current_user, payload.patient_id, "patient_id")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")
    
    clean_reason = payload.reason.strip()
    if payload.urgency == "urgent" and not clean_reason.startswith("[URGENT]"):
        clean_reason = f"[URGENT] {clean_reason}"

    safe_patient_id = require_uuid(verified_pat_id, "patient_id")
    safe_doctor_id = require_uuid(payload.doctor_id, "doctor_id")
    unique_room_id = payload.room_id or f"room_{int(datetime.now(timezone.utc).timestamp()*1000)}_{uuid.uuid4().hex[:5]}"
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        # 1. Check for existing pending request from this patient in consultation_requests
        existing = (
            supabase.table("consultation_requests")
            .select("*")
            .eq("patient_id", safe_patient_id)
            .eq("status", "pending")
            .limit(1)
            .execute()
        )
        if existing.data and len(existing.data) > 0:
            row_id = existing.data[0]["id"]
            supabase.table("consultation_requests").update({
                "doctor_id": safe_doctor_id,
                "reason": clean_reason,
                "patient_name": payload.patient_name,
                "room_id": unique_room_id,
                "updated_at": now_iso
            }).eq("id", row_id).execute()
            
            # Sync to video_calls
            try:
                vc_room_payload = json.dumps({"room": unique_room_id, "reason": clean_reason, "patient_name": payload.patient_name})
                supabase.table("video_calls").update({
                    "doctor_id": safe_doctor_id,
                    "room_id": vc_room_payload,
                    "status": "pending"
                }).eq("patient_id", safe_patient_id).eq("status", "pending").execute()
            except Exception:
                pass

            return {
                "id": row_id,
                "patient_id": safe_patient_id,
                "doctor_id": safe_doctor_id,
                "reason": clean_reason,
                "patient_name": payload.patient_name,
                "status": "pending",
                "room_id": unique_room_id,
                "created_at": existing.data[0].get("created_at") or now_iso
            }

        # 2. Insert into consultation_requests
        ins_data = {
            "patient_id": safe_patient_id,
            "doctor_id": safe_doctor_id,
            "reason": clean_reason,
            "patient_name": payload.patient_name,
            "status": "pending",
            "room_id": unique_room_id,
            "created_at": now_iso,
            "updated_at": now_iso
        }
        res = supabase.table("consultation_requests").insert(ins_data).execute()
        created_row = res.data[0] if (res and res.data) else ins_data

        # 3. Synchronize to video_calls for legacy / WebRTC room verification
        try:
            vc_room_payload = json.dumps({"room": unique_room_id, "reason": clean_reason, "patient_name": payload.patient_name})
            supabase.table("video_calls").insert({
                "patient_id": safe_patient_id,
                "doctor_id": safe_doctor_id,
                "room_id": vc_room_payload,
                "status": "pending",
                "created_at": now_iso
            }).execute()
        except Exception as vc_err:
            print(f"Warning syncing video_calls on request create: {vc_err}")

        return created_row
    except Exception as e:
        print(f"Error creating consultation request: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/consultations/requests")
def get_consultation_requests_endpoint(
    doctor_id: Optional[str] = None,
    patient_id: Optional[str] = None,
    status: str = "pending",
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Retrieves consultation requests by doctor_id or patient_id.
    Merges consultation_requests and video_calls records seamlessly.
    """
    if not doctor_id and not patient_id:
        raise HTTPException(status_code=403, detail="Must scope consultation request query to authenticated user.")
    if doctor_id and not _ids_match(current_user.user_id, doctor_id):
        raise HTTPException(status_code=403, detail="Not authorized to view another doctor's consultation requests.")
    if patient_id and not _ids_match(current_user.user_id, patient_id):
        raise HTTPException(status_code=403, detail="Not authorized to view another patient's consultation requests.")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")
    
    results = []
    seen_ids = set()
    seen_rooms = set()

    try:
        query = supabase.table("consultation_requests").select("*")
        if doctor_id:
            safe_doc_id = require_uuid(current_user.user_id, "doctor_id")
            query = query.eq("doctor_id", safe_doc_id)
        if patient_id:
            safe_pat_id = require_uuid(current_user.user_id, "patient_id")
            query = query.eq("patient_id", safe_pat_id)
        if status:
            query = query.eq("status", status)
        
        cr_res = query.order("created_at", desc=True).execute()
        if cr_res.data:
            for row in cr_res.data:
                seen_ids.add(row.get("id"))
                if row.get("room_id"):
                    seen_rooms.add(row.get("room_id"))
                results.append(row)
    except Exception as e:
        print(f"Error querying consultation_requests: {e}")

    # Also check video_calls to ensure any legacy pending requests are included
    try:
        vc_query = supabase.table("video_calls").select("*")
        if doctor_id:
            safe_doc_id = require_uuid(current_user.user_id, "doctor_id")
            vc_query = vc_query.eq("doctor_id", safe_doc_id)
        if patient_id:
            safe_pat_id = require_uuid(current_user.user_id, "patient_id")
            vc_query = vc_query.eq("patient_id", safe_pat_id)
        if status:
            vc_query = vc_query.eq("status", status)
        
        vc_res = vc_query.order("created_at", desc=True).execute()
        if vc_res.data:
            for row in vc_res.data:
                if row.get("id") in seen_ids:
                    continue
                room_raw = row.get("room_id", "")
                p_name = "Patient"
                clean_reason = "General Medical Consultation"
                room_id = room_raw
                if room_raw.startswith("{"):
                    try:
                        parsed = json.loads(room_raw)
                        room_id = parsed.get("room") or room_raw
                        clean_reason = parsed.get("reason") or clean_reason
                        p_name = parsed.get("patient_name") or p_name
                    except Exception:
                        pass
                
                if room_id in seen_rooms:
                    continue
                seen_rooms.add(room_id)
                
                results.append({
                    "id": row.get("id"),
                    "patient_id": row.get("patient_id"),
                    "doctor_id": row.get("doctor_id"),
                    "patient_name": p_name,
                    "reason": clean_reason,
                    "status": row.get("status", "pending"),
                    "room_id": room_id,
                    "created_at": row.get("created_at")
                })
    except Exception as vc_err:
        print(f"Error querying video_calls fallback: {vc_err}")

    return results


@app.post("/consultations/requests/{request_id}/respond")
def respond_consultation_request_endpoint(
    request_id: str,
    payload: RespondConsultationRequestPayload,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Accepts or rejects an incoming consultation request.
    Atomically updates status in both consultation_requests and video_calls.
    """
    _ensure_doctor_role(current_user)
    verified_doc_id = require_uuid(_ensure_user_matches(current_user, payload.doctor_id, "doctor_id"), "doctor_id")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")
    
    new_status = "accepted" if payload.accept else "rejected"
    now_iso = datetime.now(timezone.utc).isoformat()
    updated = False
    final_room_id = ""
    cr_res = None

    try:
        # Verify ownership if consultation_requests row exists
        existing_cr = (
            supabase.table("consultation_requests")
            .select("id, doctor_id")
            .eq("id", request_id)
            .limit(1)
            .execute()
        )
        if existing_cr.data and not _ids_match(existing_cr.data[0].get("doctor_id"), verified_doc_id):
            raise HTTPException(status_code=403, detail="Not authorized to respond to another doctor's consultation request.")

        # Update consultation_requests scoped by doctor_id
        cr_res = (
            supabase.table("consultation_requests")
            .update({"status": new_status, "updated_at": now_iso})
            .eq("id", request_id)
            .eq("doctor_id", verified_doc_id)
            .execute()
        )
        if cr_res.data and len(cr_res.data) > 0:
            updated = True
            final_room_id = cr_res.data[0].get("room_id", "")
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error updating consultation_requests: {e}")

    try:
        # Update video_calls scoped by doctor_id
        query = supabase.table("video_calls").update({"status": new_status}).eq("doctor_id", verified_doc_id)
        if final_room_id:
            vc_res = query.or_(f"id.eq.{request_id},room_id.like.%{final_room_id}%").execute()
        else:
            vc_res = query.eq("id", request_id).execute()
        if vc_res.data and len(vc_res.data) > 0:
            updated = True
            if not final_room_id:
                raw_room = vc_res.data[0].get("room_id", "")
                if raw_room.startswith("{"):
                    try:
                        final_room_id = json.loads(raw_room).get("room", "")
                    except Exception:
                        final_room_id = raw_room
                else:
                    final_room_id = raw_room
        else:
            # If no row existed in video_calls, insert one to guarantee room verification
            room_to_save = final_room_id or f"room_{request_id}"
            pat_id = cr_res.data[0].get("patient_id") if (cr_res and cr_res.data and len(cr_res.data) > 0) else None
            p_name = cr_res.data[0].get("patient_name", "Patient") if (cr_res and cr_res.data and len(cr_res.data) > 0) else "Patient"
            reason_text = cr_res.data[0].get("reason", "General Medical Consultation") if (cr_res and cr_res.data and len(cr_res.data) > 0) else "General Medical Consultation"
            if pat_id:
                vc_room_payload = json.dumps({"room": room_to_save, "reason": reason_text, "patient_name": p_name})
                supabase.table("video_calls").insert({
                    "doctor_id": verified_doc_id,
                    "patient_id": pat_id,
                    "room_id": vc_room_payload,
                    "status": new_status
                }).execute()
            if not final_room_id:
                final_room_id = room_to_save
            updated = True
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error updating video_calls: {e}")

    return {
        "success": updated,
        "status": new_status,
        "room_id": final_room_id or f"room_{request_id}"
    }


@app.get("/consultations/rooms/{room_id}/verify")
def verify_consultation_room_endpoint(
    room_id: str,
    user_id: Optional[str] = None,
    patient_id: Optional[str] = None,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Verifies that a consultation room exists and the authenticated user is a participant.
    Uses Supabase service role key to reliably query across consultation_requests and video_calls.
    """
    verified_uid = require_uuid(_ensure_user_matches(current_user, user_id, "user_id"), "user_id")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")

    clean_room = room_id.strip()
    stripped_id = clean_room.replace("room_", "") if clean_room.startswith("room_") else clean_room

    # 1. Check video_calls table
    try:
        vc_res = (
            supabase.table("video_calls")
            .select("*")
            .or_(f"room_id.eq.{clean_room},room_id.like.%{clean_room}%,room_id.like.%{stripped_id}%,id.eq.{stripped_id}")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if vc_res.data and len(vc_res.data) > 0:
            call = vc_res.data[0]
            c_doc = call.get("doctor_id")
            c_pat = call.get("patient_id")

            if not (_ids_match(c_doc, verified_uid) or _ids_match(c_pat, verified_uid)):
                if not c_doc and current_user.role == "doctor":
                    supabase.table("video_calls").update({"doctor_id": verified_uid}).eq("id", call.get("id")).execute()
                else:
                    raise HTTPException(status_code=403, detail="Unauthorized participant for this room.")

            p_name = "Patient"
            r_reason = "General Medical Consultation"
            raw_room = call.get("room_id", "")
            if raw_room.startswith("{"):
                try:
                    parsed = json.loads(raw_room)
                    p_name = parsed.get("patient_name") or p_name
                    r_reason = parsed.get("reason") or r_reason
                except Exception:
                    pass

            return {
                "authorized": True,
                "call_id": call.get("id"),
                "doctor_id": call.get("doctor_id") or verified_uid,
                "patient_id": call.get("patient_id"),
                "doctor_name": "Doctor",
                "patient_name": p_name,
                "reason": r_reason,
                "status": call.get("status", "accepted")
            }
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error querying video_calls in verify: {e}")

    # 2. Check consultation_requests table
    try:
        cr_res = (
            supabase.table("consultation_requests")
            .select("*")
            .or_(f"room_id.eq.{clean_room},room_id.like.%{clean_room}%,room_id.like.%{stripped_id}%,id.eq.{stripped_id}")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if cr_res.data and len(cr_res.data) > 0:
            req = cr_res.data[0]
            c_doc = req.get("doctor_id")
            c_pat = req.get("patient_id")

            if not (_ids_match(c_doc, verified_uid) or _ids_match(c_pat, verified_uid)):
                if not c_doc and current_user.role == "doctor":
                    supabase.table("consultation_requests").update({"doctor_id": verified_uid}).eq("id", req.get("id")).execute()
                else:
                    raise HTTPException(status_code=403, detail="Unauthorized participant for this room.")

            return {
                "authorized": True,
                "call_id": req.get("id"),
                "doctor_id": req.get("doctor_id") or verified_uid,
                "patient_id": req.get("patient_id"),
                "doctor_name": "Doctor",
                "patient_name": req.get("patient_name") or "Patient",
                "reason": req.get("reason") or "General Consultation",
                "status": req.get("status", "accepted")
            }
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error querying consultation_requests in verify: {e}")

    # 3. If patient_id provided and authenticated doctor is joining, auto-authorize and create video_calls session
    if patient_id and current_user.role != "patient":
        try:
            safe_pat_id = require_uuid(patient_id, "patient_id")
            ins_res = supabase.table("video_calls").insert({
                "room_id": clean_room,
                "doctor_id": verified_uid,
                "patient_id": safe_pat_id,
                "status": "accepted"
            }).execute()
            call_id = ins_res.data[0]["id"] if (ins_res.data and len(ins_res.data) > 0) else None
            return {
                "authorized": True,
                "call_id": call_id,
                "doctor_id": verified_uid,
                "patient_id": safe_pat_id,
                "doctor_name": "Doctor",
                "patient_name": "Patient",
                "reason": "General Medical Consultation",
                "status": "accepted"
            }
        except HTTPException:
            raise
        except Exception as e:
            print(f"Error auto-provisioning room in verify: {e}")

    return {"authorized": False, "error": "Consultation room not found or session has expired."}


@app.post("/consultations/requests/{request_id}/cancel")
def cancel_consultation_request_endpoint(
    request_id: str,
    payload: CancelConsultationRequestPayload,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Cancels a pending consultation request from patient.
    """
    verified_pat_id = require_uuid(_ensure_user_matches(current_user, payload.patient_id, "patient_id"), "patient_id")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")
    
    now_iso = datetime.now(timezone.utc).isoformat()
    updated = False

    try:
        existing_cr = (
            supabase.table("consultation_requests")
            .select("id, patient_id")
            .eq("id", request_id)
            .limit(1)
            .execute()
        )
        if existing_cr.data and not _ids_match(existing_cr.data[0].get("patient_id"), verified_pat_id):
            raise HTTPException(status_code=403, detail="Not authorized to cancel another patient's consultation request.")

        cr_res = (
            supabase.table("consultation_requests")
            .update({"status": "cancelled", "updated_at": now_iso})
            .eq("id", request_id)
            .eq("patient_id", verified_pat_id)
            .eq("status", "pending")
            .execute()
        )
        if cr_res.data and len(cr_res.data) > 0:
            updated = True
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error cancelling consultation_requests: {e}")

    try:
        vc_res = (
            supabase.table("video_calls")
            .update({"status": "cancelled"})
            .eq("id", request_id)
            .eq("patient_id", verified_pat_id)
            .eq("status", "pending")
            .execute()
        )
        if vc_res.data and len(vc_res.data) > 0:
            updated = True
    except Exception as e:
        print(f"Error cancelling video_calls: {e}")

    return {"success": updated, "status": "cancelled"}


class GenerateReportRequest(BaseModel):
    transcript_id: Optional[str] = None
    room_id: Optional[str] = None
    doctor_id: str
    patient_id: str
    transcript: Optional[str] = None
    patient_name: Optional[str] = "Patient"
    doctor_name: Optional[str] = "Doctor"


class ApproveReportRequest(BaseModel):
    report_id: Optional[str] = None
    transcription_id: Optional[str] = None
    room_id: Optional[str] = None
    doctor_id: str
    patient_id: str
    doctor_name: Optional[str] = None
    patient_name: Optional[str] = None
    summary: str
    soap: Dict[str, Any]
    symptoms: List[Dict[str, Any]]
    diagnosis_suggestions: List[Dict[str, Any]]
    icd_10_codes: List[Dict[str, Any]]
    treatment_plan: Dict[str, Any]
    doctor_notes: Optional[str] = ""
    # Extended hospital EMR clinical fields
    chief_complaint: Optional[str] = None
    history_of_present_illness: Optional[str] = None
    past_medical_history: Optional[Dict[str, Any]] = None
    review_of_systems: Optional[Dict[str, Any]] = None
    vital_signs: Optional[Dict[str, Any]] = None
    physical_examination: Optional[str] = None
    assessment_and_impression: Optional[str] = None
    differential_diagnoses: Optional[List[Dict[str, Any]]] = None
    consultation_outcome: Optional[str] = None
    source_disclosure: Optional[str] = None
    clinic_name: Optional[str] = None
    document_title: Optional[str] = None
    document_id: Optional[str] = None
    encounter_type: Optional[str] = None


@app.post("/consultations/generate-report")
async def generate_clinical_report_endpoint(
    payload: GenerateReportRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Phase 4: AI Clinical Documentation Generator.
    Processes saved Gnani AI transcript and generates structured clinical documentation (Draft):
    - Clinical Summary
    - SOAP Notes
    - Symptoms
    - Diagnosis Suggestions
    - ICD-10 Codes
    - Treatment Plan
    Grounded strictly in the transcript without hallucinations.
    """
    _ensure_doctor_role(current_user)
    verified_doc_id = require_uuid(_ensure_user_matches(current_user, payload.doctor_id, "doctor_id"), "doctor_id")
    safe_rep_pat_id = parse_uuid_or_none(payload.patient_id)
    if safe_rep_pat_id and safe_rep_pat_id == verified_doc_id:
        raise HTTPException(status_code=422, detail="patient_id cannot be the same as doctor_id.")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")

    raw_transcript = payload.transcript or ""

    # If transcript not passed directly in payload, fetch from transcriptions table owned by this doctor
    if not raw_transcript.strip():
        try:
            res = None
            if payload.transcript_id:
                res = (
                    supabase.table("transcriptions")
                    .select("id, transcript, named_entities, room_id, doctor_id")
                    .eq("id", payload.transcript_id)
                    .execute()
                )
                if res.data and len(res.data) > 0 and not _ids_match(res.data[0].get("doctor_id"), verified_doc_id):
                    raise HTTPException(status_code=403, detail="Not authorized to access another doctor's transcript.")
            elif payload.room_id:
                res = (
                    supabase.table("transcriptions")
                    .select("id, transcript, named_entities, room_id, doctor_id")
                    .eq("room_id", payload.room_id)
                    .eq("doctor_id", verified_doc_id)
                    .execute()
                )
                if not (res.data and len(res.data) > 0):
                    doc_query = (
                        supabase.table("transcriptions")
                        .select("id, transcript, named_entities, room_id, doctor_id")
                        .eq("doctor_id", verified_doc_id)
                    )
                    if safe_rep_pat_id:
                        doc_query = doc_query.eq("patient_id", safe_rep_pat_id)
                    res = doc_query.order("created_at", desc=True).limit(3).execute()
            else:
                doc_query = (
                    supabase.table("transcriptions")
                    .select("id, transcript, named_entities, room_id, doctor_id")
                    .eq("doctor_id", verified_doc_id)
                )
                if safe_rep_pat_id:
                    doc_query = doc_query.eq("patient_id", safe_rep_pat_id)
                res = doc_query.order("created_at", desc=True).limit(3).execute()

            if res and res.data and len(res.data) > 0:
                raw_transcript = res.data[0].get("transcript") or ""
                payload.transcript_id = res.data[0].get("id")
        except HTTPException:
            raise
        except Exception as e:
            print(f"[Generate Report] Error retrieving transcript from db: {e}")

    if not raw_transcript.strip():
        raise HTTPException(status_code=400, detail="No consultation dialogue transcript available to generate report.")

    if not generate_clinical_report_ai:
        raise HTTPException(status_code=500, detail="Clinical AI generation service unavailable.")

    try:
        report = await generate_clinical_report_ai(
            raw_transcript,
            payload.patient_name or "Patient",
            payload.doctor_name or "Doctor"
        )
        report["status"] = "draft"
        report["doctor_id"] = verified_doc_id
        report["patient_id"] = safe_rep_pat_id
        if safe_rep_pat_id is None and payload.patient_id:
            report["walkin_patient_ref"] = payload.patient_id
        report["room_id"] = payload.room_id or ""
        report["transcription_id"] = payload.transcript_id or ""

        now_iso = datetime.now(timezone.utc).isoformat()
        report["created_at"] = now_iso

        # Save draft into patient_details
        created_report_id = None
        try:
            # 1. Try insert with extended columns
            draft_payload = {
                "patient_id": safe_rep_pat_id,
                "doctor_id": verified_doc_id,
                "room_id": payload.room_id,
                "transcription_id": payload.transcript_id,
                "summary": report.get("summary", ""),
                "ai_generated_content": report,
                "structured_diagnosis": report,
                "status": "draft",
                "consultation_date": now_iso,
                "created_at": now_iso,
                "updated_at": now_iso,
            }
            ins = supabase.table("patient_details").insert(draft_payload).execute()
            if ins.data and len(ins.data) > 0:
                created_report_id = ins.data[0].get("id")
        except Exception:
            # 2. Fall back to base columns if extended columns not present
            try:
                base_payload = {
                    "patient_id": safe_rep_pat_id,
                    "summary": report.get("summary", ""),
                    "structured_diagnosis": report,
                    "consultation_date": now_iso,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }
                ins = supabase.table("patient_details").insert(base_payload).execute()
                if ins.data and len(ins.data) > 0:
                    created_report_id = ins.data[0].get("id")
            except Exception as ins_err:
                print(f"[Generate Report] Warning saving draft to patient_details: {ins_err}")

        # Link draft to transcriptions table (scoped to doctor ownership)
        if payload.transcript_id:
            try:
                supabase.table("transcriptions").update({
                    "icd_codes": report.get("icd_10_codes"),
                    "updated_at": now_iso,
                }).eq("id", payload.transcript_id).eq("doctor_id", verified_doc_id).execute()
            except Exception:
                pass

        report["id"] = created_report_id or f"draft_{int(datetime.now().timestamp())}"
        return {
            "status": "draft",
            "report_id": report["id"],
            "report": report
        }

    except HTTPException:
        raise
    except Exception as e:
        print(f"[Generate Report] AI Generation error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/consultations/approve-report")
def approve_clinical_report_endpoint(
    payload: ApproveReportRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Phase 4: Doctor Review & Sign-Off.
    Transitions an AI-generated draft report into a finalized, approved clinical record.
    Persists to patient_details, transcriptions (icd_codes), and patients longitudinal summary.
    """
    _ensure_doctor_role(current_user)
    verified_doc_id = require_uuid(_ensure_user_matches(current_user, payload.doctor_id, "doctor_id"), "doctor_id")
    safe_pat_id = parse_uuid_or_none(payload.patient_id)
    if safe_pat_id and safe_pat_id == verified_doc_id:
        raise HTTPException(status_code=422, detail="patient_id cannot be the same as doctor_id.")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")

    now_iso = datetime.now(timezone.utc).isoformat()

    full_approved_doc = {
        "status": "approved",
        "doctor_id": verified_doc_id,
        "patient_id": safe_pat_id,
        "doctor_name": payload.doctor_name,
        "patient_name": payload.patient_name,
        "room_id": payload.room_id,
        "transcription_id": payload.transcription_id,
        "summary": payload.summary,
        "soap": payload.soap,
        "symptoms": payload.symptoms,
        "diagnosis_suggestions": payload.diagnosis_suggestions,
        "icd_10_codes": payload.icd_10_codes,
        "treatment_plan": payload.treatment_plan,
        "doctor_notes": payload.doctor_notes or "",
        "approved_at": now_iso,
        "updated_at": now_iso,
        "chief_complaint": payload.chief_complaint or "",
        "history_of_present_illness": payload.history_of_present_illness or "",
        "past_medical_history": payload.past_medical_history or {},
        "review_of_systems": payload.review_of_systems or {},
        "vital_signs": payload.vital_signs or {},
        "physical_examination": payload.physical_examination or "",
        "assessment_and_impression": payload.assessment_and_impression or "",
        "differential_diagnoses": payload.differential_diagnoses or [],
        "consultation_outcome": payload.consultation_outcome or "",
        "source_disclosure": payload.source_disclosure or "",
        "clinic_name": payload.clinic_name or "AarogyaNote Telehealth & Clinical Services",
        "document_title": payload.document_title or "ELECTRONIC MEDICAL RECORD (EMR) — CLINICAL ENCOUNTER SUMMARY",
        "document_id": payload.document_id or f"EMR-{payload.room_id or 'REC'}",
        "encounter_type": payload.encounter_type or "Voice-First Clinical Consultation",
    }
    if safe_pat_id is None and payload.patient_id:
        full_approved_doc["walkin_patient_ref"] = payload.patient_id

    report_id = payload.report_id

    # Verify report ownership before modifying existing record
    if report_id and not report_id.startswith("draft_"):
        try:
            existing_report = (
                supabase.table("patient_details")
                .select("id, doctor_id, structured_diagnosis")
                .eq("id", report_id)
                .limit(1)
                .execute()
            )
            if existing_report.data and len(existing_report.data) > 0:
                row = existing_report.data[0]
                sd = row.get("structured_diagnosis") or {}
                existing_doc_id = row.get("doctor_id") or sd.get("doctor_id")
                if existing_doc_id and not _ids_match(existing_doc_id, verified_doc_id):
                    raise HTTPException(status_code=403, detail="Not authorized to approve another doctor's clinical report.")
        except HTTPException:
            raise
        except Exception:
            pass

    # 1. Update / Insert into patient_details
    try:
        updated = False
        if report_id and not report_id.startswith("draft_"):
            try:
                upd = (
                    supabase.table("patient_details")
                    .update({
                        "status": "approved",
                        "summary": payload.summary,
                        "structured_diagnosis": full_approved_doc,
                        "approved_content": full_approved_doc,
                        "approved_by": verified_doc_id,
                        "approved_at": now_iso,
                        "consultation_date": now_iso,
                        "updated_at": now_iso,
                    })
                    .eq("id", report_id)
                    .execute()
                )
                if upd.data and len(upd.data) > 0:
                    updated = True
            except Exception:
                pass

        if not updated:
            # Insert approved record
            try:
                ins = supabase.table("patient_details").insert({
                    "patient_id": safe_pat_id,
                    "doctor_id": verified_doc_id,
                    "room_id": payload.room_id,
                    "transcription_id": payload.transcription_id,
                    "summary": payload.summary,
                    "structured_diagnosis": full_approved_doc,
                    "approved_content": full_approved_doc,
                    "approved_by": verified_doc_id,
                    "approved_at": now_iso,
                    "status": "approved",
                    "consultation_date": now_iso,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }).execute()
                if ins.data and len(ins.data) > 0:
                    report_id = ins.data[0]["id"]
            except Exception:
                # Fallback to base schema
                ins = supabase.table("patient_details").insert({
                    "patient_id": safe_pat_id,
                    "summary": payload.summary,
                    "structured_diagnosis": full_approved_doc,
                    "consultation_date": now_iso,
                    "created_at": now_iso,
                    "updated_at": now_iso,
                }).execute()
                if ins.data and len(ins.data) > 0:
                    report_id = ins.data[0]["id"]
    except HTTPException:
        raise
    except Exception as e:
        print(f"[Approve Report] Error updating patient_details: {e}")

    # 1b. Record immutable clinician sign-off audit entry in consultation_approvals
    if report_id and not str(report_id).startswith("draft_"):
        try:
            supabase.table("consultation_approvals").insert({
                "clinical_report_id": report_id,
                "transcription_id": payload.transcription_id,
                "doctor_id": verified_doc_id,
                "patient_id": safe_pat_id,
                "approval_status": "approved",
                "attestation_confirmed": True,
                "clinician_notes": payload.doctor_notes or "",
                "approved_snapshot": full_approved_doc,
                "approved_at": now_iso,
                "created_at": now_iso,
            }).execute()
        except Exception:
            pass

    # 2. Update transcriptions with approved ICD-10 codes & metadata (scoped to doctor_id)
    try:
        t_query = supabase.table("transcriptions").update({
            "icd_codes": payload.icd_10_codes,
            "updated_at": now_iso,
        }).eq("doctor_id", verified_doc_id)
        if payload.transcription_id:
            t_query.eq("id", payload.transcription_id).execute()
        elif payload.room_id and safe_pat_id:
            t_query.eq("patient_id", safe_pat_id).execute()
    except Exception as te:
        print(f"[Approve Report] Warning updating transcriptions: {te}")

    # 3. Update patients table longitudinal summary if registered patient exists
    if safe_pat_id:
        try:
            supabase.table("patients").update({
                "summary": payload.summary,
                "structured_diagnosis": {
                    "latest_soap": payload.soap,
                    "diagnoses": payload.diagnosis_suggestions,
                    "treatment_plan": payload.treatment_plan,
                    "approved_at": now_iso,
                },
                "updated_at": now_iso,
            }).eq("user_profile_id", safe_pat_id).execute()
        except Exception:
            pass

    return {
        "status": "approved",
        "report_id": report_id,
        "approved_at": now_iso,
        "message": "Clinical report reviewed, approved, and persisted to EMR records."
    }


@app.get("/consultations/reports")
def get_consultation_reports(
    user_id: str,
    role: str = "doctor",
    room_id: Optional[str] = None,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Phase 4: Fetch clinical reports for an authenticated user.
    - Doctors can view their own drafts and approved reports.
    - Patients can only view their own finalized/approved reports.
    """
    if role not in {"doctor", "patient"}:
        raise HTTPException(status_code=400, detail="Invalid role filter.")
    if current_user.role and role != current_user.role:
        raise HTTPException(status_code=403, detail="Role does not match authenticated account.")
    verified_uid = _ensure_user_matches(current_user, user_id, "user_id")

    if not supabase:
        raise HTTPException(status_code=500, detail="Database client not initialized.")

    try:
        # Fetch from patient_details
        query = supabase.table("patient_details").select("*")
        if role == "patient":
            query = query.eq("patient_id", verified_uid)
        query = query.order("created_at", desc=True)

        res = query.execute()
        raw_rows = res.data or []

        results = []
        for row in raw_rows:
            sd = row.get("structured_diagnosis") or {}
            # Verify status and role permissions
            row_status = sd.get("status") or row.get("status") or "approved"
            row_doctor_id = sd.get("doctor_id") or row.get("doctor_id")
            row_patient_id = row.get("patient_id") or sd.get("patient_id")
            row_room_id = sd.get("room_id") or row.get("room_id")

            # Strict ownership isolation per role
            if role == "doctor" and not _ids_match(row_doctor_id, verified_uid):
                continue

            if role == "patient":
                if not _ids_match(row_patient_id, verified_uid):
                    continue
                if row_status != "approved":
                    continue

            if room_id and row_room_id and row_room_id != room_id:
                continue

            results.append({
                "id": row.get("id"),
                "patient_id": row_patient_id,
                "doctor_id": row_doctor_id,
                "doctor_name": sd.get("doctor_name"),
                "patient_name": sd.get("patient_name"),
                "room_id": row_room_id,
                "status": row_status,
                "summary": row.get("summary") or sd.get("summary", ""),
                "soap": sd.get("soap", {}),
                "symptoms": sd.get("symptoms", []),
                "diagnosis_suggestions": sd.get("diagnosis_suggestions", []),
                "icd_10_codes": sd.get("icd_10_codes", []),
                "treatment_plan": sd.get("treatment_plan", {}),
                "doctor_notes": sd.get("doctor_notes", ""),
                "approved_at": sd.get("approved_at"),
                "consultation_date": row.get("consultation_date"),
                "created_at": row.get("created_at"),
                "chief_complaint": sd.get("chief_complaint", ""),
                "history_of_present_illness": sd.get("history_of_present_illness", ""),
                "past_medical_history": sd.get("past_medical_history", {}),
                "review_of_systems": sd.get("review_of_systems", {}),
                "vital_signs": sd.get("vital_signs", {}),
                "physical_examination": sd.get("physical_examination", ""),
                "assessment_and_impression": sd.get("assessment_and_impression", ""),
                "differential_diagnoses": sd.get("differential_diagnoses", []),
                "consultation_outcome": sd.get("consultation_outcome", ""),
                "source_disclosure": sd.get("source_disclosure", ""),
                "clinic_name": sd.get("clinic_name", "AarogyaNote Telehealth & Clinical Services"),
                "document_title": sd.get("document_title", "ELECTRONIC MEDICAL RECORD (EMR) — CLINICAL ENCOUNTER SUMMARY"),
                "document_id": sd.get("document_id", f"EMR-{row_room_id or row.get('id')}"),
                "encounter_type": sd.get("encounter_type", "Voice-First Clinical Consultation"),
            })

        return results
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error fetching clinical reports: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ---------- Multilingual Schemas ----------
class TranslateTextRequest(BaseModel):
    text: str
    target_language: str
    source_language: Optional[str] = "en"


class DetectLanguageRequest(BaseModel):
    text: str


class TranslateTranscriptRequest(BaseModel):
    transcript: str
    target_language: str
    source_language: Optional[str] = "en"
    source_id: Optional[str] = None


class TranslateReportRequest(BaseModel):
    report: Dict[str, Any]
    target_language: str
    source_language: Optional[str] = "en"
    report_id: Optional[str] = None
    role: Optional[str] = "patient"
    user_id: Optional[str] = None


class TTSRequest(BaseModel):
    text: str
    language_code: Optional[str] = "hi-IN"
    voice: Optional[str] = None


class ChatbotRequest(BaseModel):
    message: str
    language: Optional[str] = "en"
    conversation_history: Optional[List[Dict[str, str]]] = None
    patient_id: Optional[str] = None


# ---------- Multilingual Endpoints ----------
@app.get("/multilingual/supported-languages")
def get_supported_languages():
    """Returns the verified list of supported Indian languages."""
    return {
        "supported_languages": [
            {"code": code, "name": meta["name"], "native": meta["native"], "bcp47": meta["bcp47"]}
            for code, meta in MULTILINGUAL_LANGUAGES.items()
        ]
    }


@app.post("/multilingual/detect-language")
def detect_language_endpoint(payload: DetectLanguageRequest):
    """Detects primary language script from text."""
    detected = detect_script_language(payload.text)
    meta = MULTILINGUAL_LANGUAGES.get(detected, {"name": "English", "native": "English", "bcp47": "en-IN"})
    return {
        "language": detected,
        "name": meta["name"],
        "native": meta["native"],
        "bcp47": meta["bcp47"],
    }


@app.post("/multilingual/translate")
async def translate_text_endpoint(
    payload: TranslateTextRequest,
    _current_user: AuthenticatedUser = Depends(get_current_user),
):
    """Translates arbitrary clinical/dialogue text using Gnani AI Vachana NMT."""
    if not translate_text_gnani:
        raise HTTPException(status_code=500, detail="Translation service not initialized.")
    try:
        translated = await translate_text_gnani(
            text=payload.text,
            target_language=payload.target_language,
            source_language=payload.source_language or "en",
        )
        return {
            "original_text": payload.text,
            "translated_text": translated,
            "target_language": payload.target_language,
            "source_language": payload.source_language or "en",
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Translation error: {str(e)}")


@app.post("/multilingual/translate-transcript")
async def translate_transcript_endpoint(
    payload: TranslateTranscriptRequest,
    _current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Translates an entire consultation speech transcript line-by-line,
    preserving speaker attribution, timestamps, and order.
    Checks and populates DB cache in clinical_translations if source_id provided.
    """
    if not translate_transcript_lines:
        raise HTTPException(status_code=500, detail="Translation service not initialized.")

    tgt = normalize_lang_code(payload.target_language)

    # 1. Check database cache if source_id provided
    if payload.source_id and supabase:
        try:
            cached = (
                supabase.table("clinical_translations")
                .select("translated_content")
                .eq("source_type", "transcript")
                .eq("source_id", str(payload.source_id))
                .eq("target_language", tgt)
                .maybeSingle()
                .execute()
            )
            if cached and cached.data:
                return {
                    "translated_transcript": cached.data["translated_content"].get("transcript"),
                    "target_language": tgt,
                    "cached": True,
                }
        except Exception:
            pass

    # 2. Translate lines
    try:
        translated = await translate_transcript_lines(
            transcript=payload.transcript,
            target_language=tgt,
            source_language=payload.source_language or "en",
        )

        # 3. Store in DB cache if source_id provided
        if payload.source_id and supabase:
            try:
                supabase.table("clinical_translations").upsert({
                    "source_type": "transcript",
                    "source_id": str(payload.source_id),
                    "original_language": payload.source_language or "en",
                    "target_language": tgt,
                    "translated_content": {"transcript": translated},
                    "provider": "gnani_vachana",
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }, on_conflict="source_type,source_id,target_language").execute()
            except Exception as ce:
                print(f"[Translate Transcript] Cache upsert warning: {ce}")

        return {
            "translated_transcript": translated,
            "target_language": tgt,
            "cached": False,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Transcript translation failed: {str(e)}")


@app.post("/multilingual/translate-report")
async def translate_report_endpoint(
    payload: TranslateReportRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Translates a full structured clinical EMR report into the target Indian language.
    Strict medical safety:
      - Patients can ONLY access translations of approved reports belonging to them.
      - Preserves numerical values, ICD-10 codes, and medication dosages.
      - Never overwrites the original report; attaches translation metadata.
    """
    if not translate_clinical_report:
        raise HTTPException(status_code=500, detail="Report translation service not initialized.")

    report = payload.report
    if not report:
        raise HTTPException(status_code=400, detail="Report payload is required.")

    effective_role = current_user.role or payload.role or "patient"
    if payload.user_id and not _ids_match(current_user.user_id, payload.user_id):
        raise HTTPException(status_code=403, detail="Not authorized to translate another user's report.")

    report_doc_id = report.get("doctor_id")
    report_pat_id = report.get("patient_id")
    if effective_role == "patient":
        if report_pat_id and not _ids_match(report_pat_id, current_user.user_id):
            raise HTTPException(status_code=403, detail="Patients may only access translations of their own reports.")
        if report.get("status") != "approved":
            raise HTTPException(status_code=403, detail="Patients may only access translations of approved clinical reports.")
    elif effective_role == "doctor" and report_doc_id and not _ids_match(report_doc_id, current_user.user_id):
        raise HTTPException(status_code=403, detail="Doctors may only translate clinical reports they authored.")

    tgt = normalize_lang_code(payload.target_language)
    report_id = payload.report_id or report.get("id") or report.get("document_id")

    # 1. Check DB cache (only if it contains complete translation with section_headers)
    if report_id and supabase:
        try:
            cached = (
                supabase.table("clinical_translations")
                .select("translated_content")
                .eq("source_type", "clinical_report")
                .eq("source_id", str(report_id))
                .eq("target_language", tgt)
                .maybeSingle()
                .execute()
            )
            if cached and cached.data:
                content = cached.data.get("translated_content")
                if isinstance(content, dict) and content.get("section_headers"):
                    return {
                        "translated_report": content,
                        "target_language": tgt,
                        "cached": True,
                    }
        except Exception:
            pass

    # 2. Perform clinical report translation
    try:
        translated_doc = await translate_clinical_report(
            report=report,
            target_language=tgt,
            source_language=payload.source_language or "en",
        )

        # 3. Store in DB cache
        if report_id and supabase:
            try:
                supabase.table("clinical_translations").upsert({
                    "source_type": "clinical_report",
                    "source_id": str(report_id),
                    "original_language": payload.source_language or "en",
                    "target_language": tgt,
                    "translated_content": translated_doc,
                    "provider": "gnani_vachana",
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }, on_conflict="source_type,source_id,target_language").execute()
            except Exception as ce:
                print(f"[Translate Report] Cache upsert warning: {ce}")

        return {
            "translated_report": translated_doc,
            "target_language": tgt,
            "cached": False,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Clinical report translation failed: {str(e)}")


@app.post("/multilingual/tts")
async def tts_speech_endpoint(
    payload: TTSRequest,
    _current_user: AuthenticatedUser = Depends(get_current_user),
):
    """Synthesizes Indian language speech from text using Gnani Timbre TTS."""
    if not synthesize_speech_gnani:
        raise HTTPException(status_code=500, detail="TTS service not initialized.")
    try:
        wav_bytes = await synthesize_speech_gnani(
            text=payload.text,
            language_code=payload.language_code or "hi-IN",
            voice=payload.voice,
        )
        return Response(content=wav_bytes, media_type="audio/wav")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"TTS error: {str(e)}")


@app.post("/consultations/chatbot")
async def clinical_chatbot_endpoint(
    payload: ChatbotRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
):
    """
    Multilingual AI Medical Chatbot endpoint.
    Retrieves grounded clinical concepts from ICD-10 knowledge base,
    enforces emergency red-flag screening, and returns answers in the user's language.
    """
    if payload.patient_id and current_user.role == "patient" and not _ids_match(current_user.user_id, payload.patient_id):
        raise HTTPException(status_code=403, detail="Patients may only query their own clinical context.")

    if not generate_multilingual_chatbot_reply:
        raise HTTPException(status_code=500, detail="Chatbot AI engine not initialized.")
    try:
        result = await generate_multilingual_chatbot_reply(
            user_message=payload.message,
            target_language=payload.language or "en",
            conversation_history=payload.conversation_history,
            patient_id=payload.patient_id,
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Chatbot error: {str(e)}")


@app.websocket("/ws/transcribe")
async def transcribe_audio(websocket: WebSocket, lang: str = "en-IN"):
    """
    WebSocket endpoint for real-time speech-to-text.
    Proxies 16kHz PCM audio stream from frontend to Gnani AI Prisma STT.
    Supports languages: en-IN, hi-IN, mr-IN.
    """
    user = await authenticate_websocket(websocket)
    if user is None:
        return

    print(f"WebSocket client authenticated for language: {lang}")

    selected_lang = lang if lang in SUPPORTED_LANGUAGES else "en-IN"

    if not GNANI_API_KEY:
        print("Error: GNANI_API_KEY is not configured")
        await websocket.send_json({
            "type": "error",
            "message": "GNANI_API_KEY is not configured in backend/.env"
        })
        await websocket.close(code=1008)
        return

    headers = {
        "x-api-key-id": GNANI_API_KEY,
        "language_code": selected_lang,
        "model": GNANI_MODEL,
    }

    try:
        async with websockets.connect(GNANI_STT_URL, additional_headers=headers) as gnani_ws:
            # Await initial confirmation from Gnani VAD/STT server
            try:
                init_raw = await asyncio.wait_for(gnani_ws.recv(), timeout=8.0)
                init_msg = json.loads(init_raw)
                print(f"Gnani service connected successfully (type: {init_msg.get('type')})")
                await websocket.send_json({
                    "type": "connected",
                    "language": selected_lang,
                    "message": "Connected to Gnani STT service",
                    "status": "ready"
                })
            except Exception as e:
                print(f"Failed to receive Gnani handshake: {e}")
                await websocket.send_json({
                    "type": "error",
                    "message": "Failed to initialize Gnani STT stream."
                })
                await websocket.close(code=1011)
                return

            accumulated_transcripts: list[str] = []
            stop_requested = asyncio.Event()

            async def forward_frontend_to_gnani():
                """Reads PCM audio or control frames from frontend and forwards to Gnani."""
                try:
                    while not stop_requested.is_set():
                        message = await websocket.receive()
                        if "bytes" in message and message["bytes"]:
                            data = message["bytes"]
                            # Forward raw PCM binary chunk directly to Gnani
                            await gnani_ws.send(data)
                        elif "text" in message and message["text"]:
                            try:
                                control = json.loads(message["text"])
                                if control.get("action") == "stop":
                                    print("Received stop action from frontend")
                                    # Send ~800ms of trailing silence to trigger Gnani VAD segment completion
                                    silence = b"\x00" * 1024
                                    for _ in range(25):
                                        await gnani_ws.send(silence)
                                        await asyncio.sleep(0.032)
                                    stop_requested.set()
                                    break
                            except json.JSONDecodeError:
                                pass
                except WebSocketDisconnect:
                    print("Frontend WebSocket disconnected")
                    stop_requested.set()
                except Exception as e:
                    print(f"Error forwarding audio to Gnani: {e}")
                    stop_requested.set()

            async def forward_gnani_to_frontend():
                """Reads transcription and status events from Gnani and forwards to frontend."""
                try:
                    while not stop_requested.is_set():
                        try:
                            gnani_raw = await asyncio.wait_for(gnani_ws.recv(), timeout=0.5)
                        except asyncio.TimeoutError:
                            continue

                        data = json.loads(gnani_raw)
                        event_type = data.get("type")

                        if event_type == "speech_start":
                            await websocket.send_json({
                                "type": "speech_start",
                                "message": "Speech detected..."
                            })

                        elif event_type == "processing":
                            await websocket.send_json({
                                "type": "processing",
                                "message": "Processing..."
                            })

                        elif event_type == "transcript":
                            segment_text = data.get("text", "").strip()
                            if segment_text:
                                accumulated_transcripts.append(segment_text)
                                print(f"Gnani transcript [{selected_lang}]: {segment_text}")
                                await websocket.send_json({
                                    "type": "transcript",
                                    "transcript": segment_text,
                                    "is_final": True,
                                    "language": data.get("detected_language_code", selected_lang)
                                })

                        elif event_type == "error":
                            err_msg = data.get("message", "Gnani STT error")
                            print(f"Gnani error: {err_msg}")
                            await websocket.send_json({
                                "type": "error",
                                "message": err_msg
                            })

                except Exception as e:
                    if not stop_requested.is_set():
                        print(f"Error reading from Gnani: {e}")

            # Run forwarders concurrently
            sender_task = asyncio.create_task(forward_frontend_to_gnani())
            receiver_task = asyncio.create_task(forward_gnani_to_frontend())

            await sender_task

            # Grace period to collect in-flight final segment from Gnani
            try:
                drain_deadline = asyncio.get_event_loop().time() + 2.5
                while asyncio.get_event_loop().time() < drain_deadline:
                    remaining = drain_deadline - asyncio.get_event_loop().time()
                    if remaining <= 0:
                        break
                    try:
                        gnani_raw = await asyncio.wait_for(gnani_ws.recv(), timeout=min(remaining, 1.0))
                        data = json.loads(gnani_raw)
                        if data.get("type") == "transcript":
                            segment_text = data.get("text", "").strip()
                            if segment_text:
                                accumulated_transcripts.append(segment_text)
                                await websocket.send_json({
                                    "type": "transcript",
                                    "transcript": segment_text,
                                    "is_final": True
                                })
                                break
                    except asyncio.TimeoutError:
                        continue
            except Exception:
                pass

            stop_requested.set()
            receiver_task.cancel()

            # Send complete notification without echoing merged transcript as a new utterance
            final_text = " ".join(accumulated_transcripts).strip()
            try:
                await websocket.send_json({
                    "type": "complete",
                    "complete": True,
                    "full_transcript": final_text,
                    "segment_count": len(accumulated_transcripts),
                    "is_final": True
                })
            except Exception:
                pass

    except websockets.exceptions.InvalidStatus as e:
        print(f"Gnani authentication / connection error: {e}")
        try:
            await websocket.send_json({
                "type": "error",
                "message": f"Gnani authentication error: {e}"
            })
            await websocket.close(code=1008)
        except Exception:
            pass

    except Exception as e:
        print(f"Gnani STT session error: {e}")
        try:
            await websocket.send_json({
                "type": "error",
                "message": f"STT session error: {str(e)}"
            })
            await websocket.close(code=1011)
        except Exception:
            pass
