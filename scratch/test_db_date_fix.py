import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from clinical_ai import generate_contextual_clinical_fallback

def test_db_encounter_date_resolution():
    # Simulate the exact case where:
    # 1. An older approved report exists from Nov 6th
    # 2. A new live video consultation occurred on Nov 8th
    older_nov6_report = {
        "id": "pd_old_6th",
        "doctor_name": "Chinmay Ghag",
        "date": "2026-11-06",
        "timestamp": "2026-11-06T10:00:00Z",
        "summary": "Initial consultation for back stiffness",
        "diagnoses": ["Acute Low Back Pain (ICD-10: M54.5)"],
        "medications": ["Tab Paracetamol 650mg TDS"],
        "recommendations": ["Rest"],
        "follow_up": "Return if pain worsens",
        "chief_complaint": "Back stiffness",
        "room_id": "room_1793965165243_old",
        "call_status": "completed",
        "encounter_type": "Live Video Consultation (Telehealth WebRTC)",
        "duration": "00:15"
    }

    newer_nov8_meeting = {
        "id": "cr_nov8_latest",
        "doctor_name": "Chinmay Ghag",
        "date": "2026-11-08",
        "timestamp": "2026-11-08T11:20:00Z",
        "summary": "Follow-up video consultation for persistent lower back strain",
        "diagnoses": ["Acute Low Back Pain / Lumbago (ICD-10: M54.5)"],
        "medications": ["Tab Paracetamol 650mg TDS", "Tab Aceclofenac 100mg BD"],
        "recommendations": ["Ample bed rest for 48 hours", "Warm compress to lumbar spine"],
        "follow_up": "Follow-up after 5 days if pain persists",
        "chief_complaint": "Persistent back strain",
        "room_id": "room_1794086831487_1n8lm",
        "call_status": "completed",
        "encounter_type": "Live Video Consultation (Telehealth WebRTC)",
        "duration": "00:29"
    }

    # Encounters sorted by timestamp descending, exactly as produced by our updated DB merger
    encounters = [newer_nov8_meeting, older_nov6_report]
    encounters.sort(key=lambda x: str(x.get("timestamp") or x.get("date") or ""), reverse=True)

    print(f"Top encounter date: {encounters[0]['date']} (Expected: 2026-11-08)")
    assert encounters[0]["date"] == "2026-11-08", "Latest meeting date must be 2026-11-08"

    # Test English query
    res_en = generate_contextual_clinical_fallback(
        query="When was my last meeting and which doctor did I talk to?",
        patient_consultations=encounters,
        patient_transcripts=[],
        matched_kb=[],
        target_language="en",
        raw_query="When was my last meeting and which doctor did I talk to?"
    )
    print("\n--- English Response ---")
    print(res_en["reply"])
    assert "2026-11-08" in res_en["reply"], "English response must display 2026-11-08"
    assert "2026-11-06" not in res_en["reply"], "English response must NOT display 2026-11-06"
    assert "room_1794086831487_1n8lm" in res_en["reply"], "Must display Nov 8th room ID"
    assert "00:29" in res_en["reply"], "Must display Nov 8th duration"

    # Test Marathi query
    res_mr = generate_contextual_clinical_fallback(
        query="माझी मागील तपासणी कधी झाली आणि कोणत्या डॉक्टरशी झाली?",
        patient_consultations=encounters,
        patient_transcripts=[],
        matched_kb=[],
        target_language="mr",
        raw_query="माझी मागील तपासणी कधी झाली आणि कोणत्या डॉक्टरशी झाली?"
    )
    print("\n--- Marathi Response ---")
    print(res_mr["reply"])
    assert "2026-11-08" in res_mr["reply"], "Marathi response must display 2026-11-08"
    assert "2026-11-06" not in res_mr["reply"], "Marathi response must NOT display 2026-11-06"
    assert "तपासणीची तारीख:** 2026-11-08" in res_mr["reply"]

    # Test Hindi query
    res_hi = generate_contextual_clinical_fallback(
        query="मेरी पिछली मीटिंग कब थी और किस डॉक्टर से बात हुई?",
        patient_consultations=encounters,
        patient_transcripts=[],
        matched_kb=[],
        target_language="hi",
        raw_query="मेरी पिछली मीटिंग कब थी और किस डॉक्टर से बात हुई?"
    )
    print("\n--- Hindi Response ---")
    print(res_hi["reply"])
    assert "2026-11-08" in res_hi["reply"], "Hindi response must display 2026-11-08"
    assert "2026-11-06" not in res_hi["reply"], "Hindi response must NOT display 2026-11-06"
    assert "परामर्श की तारीख:** 2026-11-08" in res_hi["reply"]

    print("\nALL ASSERTIONS PASSED! Date resolution dynamically reflects present DB data (2026-11-08).")

if __name__ == "__main__":
    test_db_encounter_date_resolution()

