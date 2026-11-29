"""
Structural & security validation tests for the AarogyaNote Supabase schema
and backend DB alignment (runs strictly offline without connecting to live Supabase).
"""

from __future__ import annotations

import os
import re
import sys
import uuid
from pathlib import Path

import pytest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from tests.test_backend_security import (
    DOCTOR_A_ID,
    PATIENT_A_ID,
    make_test_token,
    security_env,  # noqa: F401
)

REPO_ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS_DIR = REPO_ROOT / "supabase" / "migrations"
BASE_SCHEMA_PATH = MIGRATIONS_DIR / "0000_base_schema.sql"


def _read_base_schema() -> str:
    return BASE_SCHEMA_PATH.read_text(encoding="utf-8")


def test_base_migration_exists_and_defines_required_tables():
    assert BASE_SCHEMA_PATH.exists(), "Missing 0000_base_schema.sql initial migration"
    sql = _read_base_schema()

    expected_tables = [
        "user_profiles",
        "user_presence",
        "patients",
        "consultation_requests",
        "video_calls",
        "call_signals",
        "transcriptions",
        "patient_details",
        "consultation_corrections",
        "consultation_approvals",
        "prescriptions",
        "clinical_translations",
    ]
    for table in expected_tables:
        assert re.search(rf"CREATE TABLE IF NOT EXISTS public\.{table}\b", sql), (
            f"0000_base_schema.sql must define public.{table}"
        )
        assert re.search(rf"ALTER TABLE public\.{table} ENABLE ROW LEVEL SECURITY;", sql), (
            f"0000_base_schema.sql must enable RLS on public.{table}"
        )


def _strip_sql_comments(sql: str) -> str:
    return "\n".join(
        line for line in sql.splitlines() if not line.lstrip().startswith("--")
    )


def test_no_unrestricted_public_or_wildcard_rls_policies():
    for sql_file in sorted(MIGRATIONS_DIR.glob("*.sql")):
        sql = _strip_sql_comments(sql_file.read_text(encoding="utf-8"))
        assert "USING (true)" not in sql, f"Unrestricted USING (true) found in {sql_file.name}"
        assert "WITH CHECK (true)" not in sql, f"Unrestricted WITH CHECK (true) found in {sql_file.name}"
        assert "TO anon" not in sql, f"Anonymous RLS grant found in {sql_file.name}"


def test_walkin_nullability_and_doctor_not_patient_constraints():
    sql = _read_base_schema()
    assert "chk_transcriptions_patient_not_doctor" in sql
    assert "chk_patient_details_patient_not_doctor" in sql
    assert "chk_video_calls_patient_not_doctor" in sql
    assert "chk_prescriptions_patient_not_doctor" in sql

    # Confirm transcriptions.patient_id and patient_details.patient_id are NOT marked NOT NULL
    tx_block = re.search(
        r"CREATE TABLE IF NOT EXISTS public\.transcriptions\s*\((.*?)\);",
        sql,
        re.DOTALL,
    )
    assert tx_block is not None
    assert not re.search(r"patient_id\s+UUID\s+NOT NULL", tx_block.group(1))

    pd_block = re.search(
        r"CREATE TABLE IF NOT EXISTS public\.patient_details\s*\((.*?)\);",
        sql,
        re.DOTALL,
    )
    assert pd_block is not None
    assert not re.search(r"patient_id\s+UUID\s+NOT NULL", pd_block.group(1))


def test_transcript_and_report_approval_audit_fields_persisted(security_env):  # noqa: F811
    client, mock_db = security_env
    doctor_token = make_test_token(DOCTOR_A_ID, role="doctor")
    draft_id = str(uuid.uuid4())
    tx_id = str(uuid.uuid4())

    mock_db.tables["patient_details"].append({
        "id": draft_id,
        "patient_id": PATIENT_A_ID,
        "doctor_id": DOCTOR_A_ID,
        "room_id": "room_audit_1",
        "transcription_id": tx_id,
        "status": "draft",
        "summary": "Initial AI summary",
        "structured_diagnosis": {"status": "draft", "doctor_id": DOCTOR_A_ID},
    })

    # Approve existing draft -> must update top-level status/approved_by/approved_at and log consultation_approvals
    res = client.post(
        "/consultations/approve-report",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "report_id": draft_id,
            "transcription_id": tx_id,
            "room_id": "room_audit_1",
            "doctor_id": DOCTOR_A_ID,
            "patient_id": PATIENT_A_ID,
            "summary": "Clinician reviewed summary",
            "soap": {"subjective": "Fever", "objective": "Temp 100F", "assessment": "Viral", "plan": "Rest"},
            "symptoms": [],
            "diagnosis_suggestions": [],
            "icd_10_codes": [{"code": "R50.9", "description": "Fever, unspecified"}],
            "treatment_plan": {"follow_up": "3 days"},
            "doctor_notes": "Confirmed vitals and diagnosis",
        },
    )
    assert res.status_code == 200
    assert res.json()["status"] == "approved"

    updated_pd = mock_db.tables["patient_details"][0]
    assert updated_pd["status"] == "approved"
    assert updated_pd["approved_by"] == DOCTOR_A_ID
    assert updated_pd["approved_at"] is not None
    assert updated_pd["approved_content"]["status"] == "approved"

    approvals = mock_db.tables["consultation_approvals"]
    assert len(approvals) == 1
    assert approvals[0]["clinical_report_id"] == draft_id
    assert approvals[0]["doctor_id"] == DOCTOR_A_ID
    assert approvals[0]["attestation_confirmed"] is True
    assert approvals[0]["approval_status"] == "approved"
