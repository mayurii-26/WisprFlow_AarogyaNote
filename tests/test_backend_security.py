"""
Focused security, JWT authentication, authorization, and patient-safety tests
for the AarogyaNote FastAPI backend.

Uses signed test JWTs and an in-memory Supabase table mock so no live
Supabase or DiagnoAssist connection is required.
"""

from __future__ import annotations

import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any, Dict, List, Optional

import jwt
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import backend.auth as auth_module
import backend.config as config_module
import backend.main as main_module
from backend.config import Settings

TEST_JWT_SECRET = "unit-test-only-hmac-secret-at-least-32-bytes"

DOCTOR_A_ID = str(uuid.UUID("11111111-1111-4111-8111-111111111111"))
DOCTOR_B_ID = str(uuid.UUID("22222222-2222-4222-8222-222222222222"))
PATIENT_A_ID = str(uuid.UUID("33333333-3333-4333-8333-333333333333"))
PATIENT_B_ID = str(uuid.UUID("44444444-4444-4444-8444-444444444444"))


def make_test_token(
    user_id: str,
    role: str = "doctor",
    exp_delta: timedelta = timedelta(minutes=30),
    secret: str = TEST_JWT_SECRET,
) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "email": f"{role}@aarogyanote.test",
        "role": "authenticated",
        "user_metadata": {"role": role},
        "iat": int(now.timestamp()),
        "exp": int((now + exp_delta).timestamp()),
    }
    return jwt.encode(payload, secret, algorithm="HS256")


class _MockTableQuery:
    """Minimal fluent Supabase PostgREST mock recording inserts/updates cleanly."""

    def __init__(self, db: "_MockSupabase", table_name: str):
        self._db = db
        self._table = table_name
        self._op = "select"
        self._filters: List[tuple[str, Any]] = []
        self._payload: Any = None
        self._limit: Optional[int] = None

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def insert(self, payload: Dict[str, Any]):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload: Dict[str, Any]):
        self._op = "update"
        self._payload = payload
        return self

    def eq(self, col: str, val: Any):
        self._filters.append((col, val))
        return self

    def or_(self, *_args, **_kwargs):
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, n: int):
        self._limit = n
        return self

    def execute(self):
        self._db.operations.append((self._table, self._op, self._payload, list(self._filters)))
        if self._op == "insert":
            if self._table == "transcriptions" and self._db.fail_null_patient_insert:
                if self._payload.get("patient_id") is None:
                    raise Exception("null value in column patient_id violates not-null constraint")
            row = dict(self._payload)
            row.setdefault("id", str(uuid.uuid4()))
            self._db.tables.setdefault(self._table, []).append(row)
            return SimpleNamespace(data=[row])

        if self._op == "update":
            rows = self._db.tables.get(self._table, [])
            matched = []
            for row in rows:
                if all(row.get(col) == val for col, val in self._filters):
                    row.update(self._payload)
                    matched.append(row)
            return SimpleNamespace(data=matched)

        rows = list(self._db.tables.get(self._table, []))
        for col, val in self._filters:
            rows = [r for r in rows if r.get(col) == val]
        if self._limit is not None:
            rows = rows[: self._limit]
        return SimpleNamespace(data=rows)


class _MockSupabase:
    def __init__(self, fail_null_patient_insert: bool = False):
        self.tables: Dict[str, List[Dict[str, Any]]] = {
            "transcriptions": [],
            "video_calls": [],
            "consultation_requests": [],
            "patient_details": [],
            "patients": [],
        }
        self.operations: List[tuple[str, str, Any, List[tuple[str, Any]]]] = []
        self.fail_null_patient_insert = fail_null_patient_insert

    def table(self, table_name: str) -> _MockTableQuery:
        return _MockTableQuery(self, table_name)


@pytest.fixture
def security_env(monkeypatch):
    """Configure deterministic JWT secret and mock Supabase for tests."""
    monkeypatch.setattr(auth_module._settings, "supabase_jwt_secret", TEST_JWT_SECRET)
    monkeypatch.setattr(auth_module._settings, "supabase_url", "")
    monkeypatch.setattr(auth_module._settings, "supabase_service_key", "")
    mock_db = _MockSupabase()
    monkeypatch.setattr(main_module, "supabase", mock_db)
    client = TestClient(main_module.app)
    return client, mock_db


# ── 1. Missing authentication token ───────────────────────────────────────────

@pytest.mark.parametrize(
    "method,path,body",
    [
        ("GET", f"/consultations/transcripts?user_id={DOCTOR_A_ID}&role=doctor", None),
        (
            "POST",
            "/consultations/transcripts",
            {
                "room_id": "room_1",
                "doctor_id": DOCTOR_A_ID,
                "patient_id": PATIENT_A_ID,
                "transcript": "Test",
            },
        ),
        ("GET", f"/consultations/reports?user_id={DOCTOR_A_ID}&role=doctor", None),
        (
            "POST",
            "/consultations/generate-report",
            {"doctor_id": DOCTOR_A_ID, "patient_id": PATIENT_A_ID, "transcript": "Fever"},
        ),
        (
            "POST",
            "/consultations/approve-report",
            {
                "doctor_id": DOCTOR_A_ID,
                "patient_id": PATIENT_A_ID,
                "summary": "Summary",
                "soap": {},
                "symptoms": [],
                "diagnosis_suggestions": [],
                "icd_10_codes": [],
                "treatment_plan": {},
            },
        ),
        ("GET", f"/consultations/requests?doctor_id={DOCTOR_A_ID}", None),
        ("GET", f"/consultations/rooms/room_1/verify?user_id={DOCTOR_A_ID}", None),
        ("POST", "/consultations/chatbot", {"message": "Headache", "language": "en"}),
    ],
)
def test_missing_token_rejected(security_env, method, path, body):
    client, _ = security_env
    response = client.request(method, path, json=body)
    assert response.status_code == 401


# ── 2. Invalid or expired token ───────────────────────────────────────────────

def test_invalid_and_expired_tokens_rejected(security_env):
    client, _ = security_env
    wrong_secret_token = make_test_token(DOCTOR_A_ID, role="doctor", secret="wrong-secret-000000000000000000")
    expired_token = make_test_token(DOCTOR_A_ID, role="doctor", exp_delta=timedelta(minutes=-5))

    for bad_token in ["not-a-jwt", wrong_secret_token, expired_token]:
        res = client.get(
            f"/consultations/reports?user_id={DOCTOR_A_ID}&role=doctor",
            headers={"Authorization": f"Bearer {bad_token}"},
        )
        assert res.status_code == 401


# ── 3. Unauthorized role / cross-user access ──────────────────────────────────

def test_unauthorized_role_and_cross_user_access_rejected(security_env):
    client, mock_db = security_env
    patient_token = make_test_token(PATIENT_A_ID, role="patient")
    doctor_a_token = make_test_token(DOCTOR_A_ID, role="doctor")
    doctor_b_token = make_test_token(DOCTOR_B_ID, role="doctor")

    # Patient cannot call doctor-only approval endpoint even using own ID
    res_approve = client.post(
        "/consultations/approve-report",
        headers={"Authorization": f"Bearer {patient_token}"},
        json={
            "doctor_id": DOCTOR_A_ID,
            "patient_id": PATIENT_A_ID,
            "summary": "Summary",
            "soap": {},
            "symptoms": [],
            "diagnosis_suggestions": [],
            "icd_10_codes": [],
            "treatment_plan": {},
        },
    )
    assert res_approve.status_code == 403

    # Doctor B cannot read Doctor A's transcripts by forging user_id
    res_tx = client.get(
        f"/consultations/transcripts?user_id={DOCTOR_A_ID}&role=doctor",
        headers={"Authorization": f"Bearer {doctor_b_token}"},
    )
    assert res_tx.status_code == 403

    # Doctor B cannot verify / hijack a consultation room owned by Doctor A & Patient A
    mock_db.tables["video_calls"].append({
        "id": "call-1",
        "room_id": "room_abc",
        "doctor_id": DOCTOR_A_ID,
        "patient_id": PATIENT_A_ID,
        "status": "accepted",
    })
    res_verify = client.get(
        f"/consultations/rooms/room_abc/verify?user_id={DOCTOR_B_ID}",
        headers={"Authorization": f"Bearer {doctor_b_token}"},
    )
    assert res_verify.status_code == 403

    # Doctor A is authorized for that same room
    res_verify_ok = client.get(
        f"/consultations/rooms/room_abc/verify?user_id={DOCTOR_A_ID}",
        headers={"Authorization": f"Bearer {doctor_a_token}"},
    )
    assert res_verify_ok.status_code == 200
    assert res_verify_ok.json()["authorized"] is True


# ── 4. Patient record ownership & visibility rules ────────────────────────────

def test_patient_record_ownership_and_report_visibility(security_env):
    client, mock_db = security_env
    mock_db.tables["patient_details"] = [
        {
            "id": "rep-draft-pa",
            "patient_id": PATIENT_A_ID,
            "doctor_id": DOCTOR_A_ID,
            "summary": "Draft for Patient A",
            "status": "draft",
            "structured_diagnosis": {
                "status": "draft",
                "doctor_id": DOCTOR_A_ID,
                "patient_id": PATIENT_A_ID,
                "room_id": "room_a",
            },
            "created_at": "2026-11-28T10:00:00Z",
        },
        {
            "id": "rep-approved-pa",
            "patient_id": PATIENT_A_ID,
            "doctor_id": DOCTOR_A_ID,
            "summary": "Approved for Patient A",
            "status": "approved",
            "structured_diagnosis": {
                "status": "approved",
                "doctor_id": DOCTOR_A_ID,
                "patient_id": PATIENT_A_ID,
                "room_id": "room_a",
            },
            "created_at": "2026-11-28T10:05:00Z",
        },
        {
            "id": "rep-approved-pb",
            "patient_id": PATIENT_B_ID,
            "doctor_id": DOCTOR_B_ID,
            "summary": "Approved for Patient B",
            "status": "approved",
            "structured_diagnosis": {
                "status": "approved",
                "doctor_id": DOCTOR_B_ID,
                "patient_id": PATIENT_B_ID,
                "room_id": "room_b",
            },
            "created_at": "2026-11-28T10:10:00Z",
        },
    ]

    patient_a_token = make_test_token(PATIENT_A_ID, role="patient")
    doctor_a_token = make_test_token(DOCTOR_A_ID, role="doctor")
    doctor_b_token = make_test_token(DOCTOR_B_ID, role="doctor")

    # Patient A cannot request Patient B's reports
    res_cross = client.get(
        f"/consultations/reports?user_id={PATIENT_B_ID}&role=patient",
        headers={"Authorization": f"Bearer {patient_a_token}"},
    )
    assert res_cross.status_code == 403

    # Patient A only sees own approved report (not drafts, not Patient B's)
    res_pa = client.get(
        f"/consultations/reports?user_id={PATIENT_A_ID}&role=patient",
        headers={"Authorization": f"Bearer {patient_a_token}"},
    )
    assert res_pa.status_code == 200
    assert [r["id"] for r in res_pa.json()] == ["rep-approved-pa"]

    # Doctor A only sees own reports (both draft & approved, never Doctor B's)
    res_da = client.get(
        f"/consultations/reports?user_id={DOCTOR_A_ID}&role=doctor",
        headers={"Authorization": f"Bearer {doctor_a_token}"},
    )
    assert res_da.status_code == 200
    assert {r["id"] for r in res_da.json()} == {"rep-draft-pa", "rep-approved-pa"}

    # Doctor B cannot approve Doctor A's report
    res_hijack = client.post(
        "/consultations/approve-report",
        headers={"Authorization": f"Bearer {doctor_b_token}"},
        json={
            "report_id": "rep-draft-pa",
            "doctor_id": DOCTOR_B_ID,
            "patient_id": PATIENT_A_ID,
            "summary": "Tampered",
            "soap": {},
            "symptoms": [],
            "diagnosis_suggestions": [],
            "icd_10_codes": [],
            "treatment_plan": {},
        },
    )
    assert res_hijack.status_code == 403


# ── 5. Unsafe patient-ID fallback & walk-in consultation safety ───────────────

def test_walkin_transcript_never_assigns_doctor_id_as_patient_id(security_env):
    client, mock_db = security_env
    doctor_token = make_test_token(DOCTOR_A_ID, role="doctor")

    res = client.post(
        "/consultations/transcripts",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "room_id": "walkin_room_1",
            "doctor_id": DOCTOR_A_ID,
            "patient_id": "walkin_999",
            "transcript": "[Doctor]: How are you feeling today?",
            "duration": 45,
        },
    )
    assert res.status_code == 200
    assert res.json()["walkin"] is True

    tx_rows = mock_db.tables["transcriptions"]
    assert len(tx_rows) == 1
    assert tx_rows[0]["doctor_id"] == DOCTOR_A_ID
    assert tx_rows[0]["patient_id"] is None
    assert tx_rows[0]["patient_id"] != DOCTOR_A_ID
    assert tx_rows[0]["named_entities"]["walkin"] is True
    assert tx_rows[0]["named_entities"]["walkin_patient_ref"] == "walkin_999"


def test_db_failure_does_not_fallback_to_doctor_id_as_patient_id(security_env):
    client, mock_db = security_env
    mock_db.fail_null_patient_insert = True
    doctor_token = make_test_token(DOCTOR_A_ID, role="doctor")

    res = client.post(
        "/consultations/transcripts",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "room_id": "walkin_room_strict",
            "doctor_id": DOCTOR_A_ID,
            "patient_id": "walkin_strict_1",
            "transcript": "Persistent cough for 4 days.",
            "duration": 30,
        },
    )
    assert res.status_code == 422

    # Ensure NO second insert ever attempted with patient_id == doctor_id
    tx_inserts = [
        payload
        for table, op, payload, _ in mock_db.operations
        if table == "transcriptions" and op == "insert"
    ]
    assert len(tx_inserts) == 1
    assert tx_inserts[0]["patient_id"] is None
    assert len(mock_db.tables["transcriptions"]) == 0


def test_explicit_doctor_id_as_patient_id_rejected(security_env):
    client, _ = security_env
    doctor_token = make_test_token(DOCTOR_A_ID, role="doctor")

    res = client.post(
        "/consultations/transcripts",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "room_id": "room_self",
            "doctor_id": DOCTOR_A_ID,
            "patient_id": DOCTOR_A_ID,
            "transcript": "Self consultation attempt",
        },
    )
    assert res.status_code == 422


# ── 6. Protected WebSocket /ws/transcribe authentication ──────────────────────

def test_websocket_rejects_missing_and_invalid_auth(security_env):
    client, _ = security_env

    # 1. Sending binary audio without authenticating first must be rejected (1008)
    with client.websocket_connect("/ws/transcribe?lang=en-IN") as ws:
        ws.send_bytes(b"\x00\x00" * 64)
        msg = ws.receive_json()
        assert msg["type"] == "error"
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_text()
        assert exc.value.code == 1008

    # 2. Expired token in auth frame must be rejected (1008)
    expired_token = make_test_token(DOCTOR_A_ID, role="doctor", exp_delta=timedelta(minutes=-2))
    with client.websocket_connect("/ws/transcribe?lang=en-IN") as ws:
        ws.send_json({"action": "auth", "token": expired_token})
        msg = ws.receive_json()
        assert msg["type"] == "error"
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_text()
        assert exc.value.code == 1008

    # 3. Invalid Authorization header must be rejected (1008)
    with client.websocket_connect(
        "/ws/transcribe?lang=en-IN",
        headers={"Authorization": "Bearer invalid.jwt.token"},
    ) as ws:
        msg = ws.receive_json()
        assert msg["type"] == "error"
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_text()
        assert exc.value.code == 1008


def test_websocket_accepts_valid_auth_frame(security_env, monkeypatch):
    client, _ = security_env
    # Disable Gnani upstream network dial; verified auth should reach GNANI_API_KEY check
    monkeypatch.setattr(main_module, "GNANI_API_KEY", "")
    doctor_token = make_test_token(DOCTOR_A_ID, role="doctor")

    with client.websocket_connect("/ws/transcribe?lang=en-IN") as ws:
        ws.send_json({"action": "auth", "token": doctor_token})
        msg = ws.receive_json()
        assert msg["type"] == "error"
        assert "GNANI_API_KEY" in msg["message"]


# ── 7. Placeholder configuration safety ───────────────────────────────────────

def test_placeholder_supabase_config_does_not_enable_connection():
    placeholder = Settings(
        _env_file=None,
        supabase_url="https://your-project-id.supabase.co",
        supabase_service_key="your-supabase-service-role-key-here",
    )
    assert placeholder.supabase_configured is False


def test_supabase_issuer_verification_enforced_when_url_configured(security_env, monkeypatch):
    client, _ = security_env
    monkeypatch.setattr(auth_module._settings, "supabase_url", "https://aarogyanote-test.supabase.co")
    now = datetime.now(timezone.utc)

    valid_iss_token = jwt.encode(
        {
            "sub": DOCTOR_A_ID,
            "iss": "https://aarogyanote-test.supabase.co/auth/v1",
            "user_metadata": {"role": "doctor"},
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=30)).timestamp()),
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )
    wrong_iss_token = jwt.encode(
        {
            "sub": DOCTOR_A_ID,
            "iss": "https://legacy-diagnoassist.supabase.co/auth/v1",
            "user_metadata": {"role": "doctor"},
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=30)).timestamp()),
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )
    missing_iss_token = make_test_token(DOCTOR_A_ID, role="doctor")

    res_ok = client.get(
        f"/consultations/reports?user_id={DOCTOR_A_ID}&role=doctor",
        headers={"Authorization": f"Bearer {valid_iss_token}"},
    )
    assert res_ok.status_code == 200

    for bad_token in (wrong_iss_token, missing_iss_token):
        res_bad = client.get(
            f"/consultations/reports?user_id={DOCTOR_A_ID}&role=doctor",
            headers={"Authorization": f"Bearer {bad_token}"},
        )
        assert res_bad.status_code == 401
