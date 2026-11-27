import sys
import os
import asyncio

print("Step 1: Imports done")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

print("Step 2: Importing clinical_ai")
from clinical_ai import generate_clinical_report_ai
print("Step 3: clinical_ai imported")

async def test_report_generation_from_dialogue():
    print("Step 4: Starting test")
    en_transcript = (
        "[Doctor]: Hello Chintu, how are you feeling today? What brings you in?\n"
        "[Patient]: Hello Doctor Chinmay, my lower back has been paining severely since 2 days after I lifted heavy boxes. I am unable to bend.\n"
        "[Doctor]: I see. Does the pain radiate down your legs or cause any numbness?\n"
        "[Patient]: No numbness, but bending and sitting is very painful in the lumbar area.\n"
        "[Doctor]: Okay, this is an acute lumbar muscle strain. I am prescribing Aceclofenac with Paracetamol twice a day after food for 4 days, and Pantoprazole in the morning. Also apply warm compress and take ample bed rest.\n"
        "[Patient]: Thank you doctor, I will follow that."
    )

    print("Step 5: Calling generate_clinical_report_ai")
    report_en = await generate_clinical_report_ai(en_transcript, patient_name="chintu", doctor_name="Dr. Chinmay Ghag")
    print("Step 6: generate_clinical_report_ai returned")
    print("Chief Complaint:", report_en["chief_complaint"])
    print("Diagnoses:", [d["diagnosis"] for d in report_en["diagnosis_suggestions"]])
    print("ICD-10:", [c["code"] for c in report_en["icd_10_codes"]])
    print("Medications:", report_en["treatment_plan"]["medications"])

if __name__ == "__main__":
    print("Step 0: Main")
    asyncio.run(test_report_generation_from_dialogue())
    print("Step 7: Finished")
