import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from clinical_ai import extract_fallback_clinical_report

# 1. English Back Pain Consultation
en_transcript = (
    "[Doctor]: Hello Chintu, how are you feeling today? What brings you in?\n"
    "[Patient]: Hello Doctor Chinmay, my lower back has been paining severely since 2 days after I lifted heavy boxes. I am unable to bend.\n"
    "[Doctor]: I see. Does the pain radiate down your legs or cause any numbness?\n"
    "[Patient]: No numbness, but bending and sitting is very painful in the lumbar area.\n"
    "[Doctor]: Okay, this is an acute lumbar muscle strain. I am prescribing Aceclofenac with Paracetamol twice a day after food for 4 days, and Pantoprazole in the morning. Also apply warm compress and take ample bed rest.\n"
    "[Patient]: Thank you doctor, I will follow that."
)

rep_en = extract_fallback_clinical_report(en_transcript, patient_name="chintu", doctor_name="Dr. Chinmay Ghag")
print("=== ENGLISH CLINICAL REPORT ===")
print("Chief Complaint:", rep_en["chief_complaint"])
print("Diagnoses:", [d["diagnosis"] for d in rep_en["diagnosis_suggestions"]])
print("ICD-10:", [c["code"] for c in rep_en["icd_10_codes"]])
print("Medications:", rep_en["treatment_plan"]["medications"])
print("Subjective SOAP:", rep_en["soap"]["subjective"][:140])

assert "M54.5" in [c["code"] for c in rep_en["icd_10_codes"]], "Should have M54.5"
assert any("Aceclofenac" in m or "Paracetamol" in m for m in rep_en["treatment_plan"]["medications"]), "Should have Aceclofenac/Paracetamol"

# 2. Marathi Fever & Cough Consultation
mr_transcript = (
    "[Doctor]: नमस्कार चिंटू, आज काय त्रास होतोय?\n"
    "[Patient]: डॉक्टर, मला दोन दिवसांपासून खूप ताप आणि खोकला आहे, घसा खूप दुखत आहे.\n"
    "[Doctor]: ठीक आहे, मी तपासतो. ताप १०१ वाटतोय. मी पॅरासिटामॉल ६५० आणि कफ सिरप लिहून देतोय. गरम पाणी प्या आणि विश्रांती घ्या.\n"
    "[Patient]: हो डॉक्टर, धन्यवाद."
)

rep_mr = extract_fallback_clinical_report(mr_transcript, patient_name="chintu", doctor_name="Dr. Chinmay Ghag")
print("\n=== MARATHI CLINICAL REPORT ===")
print("Chief Complaint:", rep_mr["chief_complaint"])
print("Diagnoses:", [d["diagnosis"] for d in rep_mr["diagnosis_suggestions"]])
print("ICD-10:", [c["code"] for c in rep_mr["icd_10_codes"]])
print("Medications:", rep_mr["treatment_plan"]["medications"])

mr_codes = [c["code"] for c in rep_mr["icd_10_codes"]]
assert any(code in mr_codes for code in ["R50.9", "J06.9", "R05"]), f"Should have fever/cough codes, got {mr_codes}"
assert any("Paracetamol" in m for m in rep_mr["treatment_plan"]["medications"]), "Should have Paracetamol"

print("\nALL CLINICAL REPORT CONTEXT TESTS PASSED!")

