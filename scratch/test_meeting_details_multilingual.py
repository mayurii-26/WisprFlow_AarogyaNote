import sys
import os

# Add backend to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from clinical_ai import generate_contextual_clinical_fallback, MULTILINGUAL_CLINICAL_LEXICON

def test_meeting_responses():
    sample_consultations = [
        {
            "doctor_name": "Chinmay Ghag",
            "date": "2026-11-08",
            "summary": "Patient presented with acute low back strain following heavy lifting. Prescribed rest and analgesics.",
            "diagnoses": ["Acute Low Back Pain / Lumbago (ICD-10: M54.5)"],
            "medications": ["Tab Paracetamol 650mg TDS", "Tab Aceclofenac 100mg BD"],
            "recommendations": ["Ample bed rest for 48 hours", "Warm compress to lumbar spine", "Avoid heavy lifting"],
            "follow_up": "Follow-up after 5 days if pain persists",
            "chief_complaint": "Acute lower back pain and stiffness for 2 days",
            "room_id": "room_1794087638236_sjnmm",
            "call_status": "completed",
            "encounter_type": "Live Video Consultation (Telehealth WebRTC)",
            "duration": "00:29"
        }
    ]

    test_queries = [
        ("en", "Which doctor did I talk to and when was my meeting?", "English: Which doctor & when"),
        ("en", "Can you tell me my call details and session summary?", "English: Call details"),
        ("mr", "मी कोणत्या डॉक्टरशी बोललो आणि माझी तपासणी कधी झाली?", "Marathi: Which doctor & date"),
        ("mr", "कॉलची माहिती आणि डॉक्टरांचा सल्ला काय आहे?", "Marathi: Call details & advice"),
        ("hi", "मेरी किस डॉक्टर से बात हुई थी और मीटिंग की तारीख क्या थी?", "Hindi: Which doctor & date"),
        ("hi", "कॉल विवरण और डॉक्टर की सलाह बताओ", "Hindi: Call details"),
        ("ta", "நான் எந்த மருத்துவரிடம் பேசினேன் மற்றும் ஆலோசனை தேதி என்ன?", "Tamil: Which doctor & date"),
        ("te", "నేను ఏ డాక్టర్‌తో మాట్లాడాను మరియు సంప్రదింపు తేదీ ఏమిటి?", "Telugu: Which doctor & date"),
        ("bn", "আমি কোন ডাক্তারের সাথে কথা বলেছিলাম এবং পরামর্শের তারিখ কী ছিল?", "Bengali: Which doctor & date"),
        ("gu", "હું કયા ડૉક્ટર સાથે વાત કરી અને મુલાકાતની તારીખ શું હતી?", "Gujarati: Which doctor & date"),
        ("kn", "ನಾನು ಯಾವ ವೈದ್ಯರೊಂದಿಗೆ ಮಾತನಾಡಿದ್ದೇನೆ ಮತ್ತು ಸಮಾಲೋಚನೆಯ ದಿನಾಂಕವೇನು?", "Kannada: Which doctor & date"),
        ("ml", "ഞാൻ ഏത് ഡോക്ടറോട് സംസാരിച്ചു, കൺസൾട്ടേഷൻ തീയതി എപ്പോഴായിരുന്നു?", "Malayalam: Which doctor & date"),
        ("pa", "ਮੈਂ ਕਿਹੜੇ ਡਾਕਟਰ ਨਾਲ ਗੱਲ ਕੀਤੀ ਸੀ ਅਤੇ ਸਲਾਹ ਦੀ ਮਿਤੀ ਕੀ ਸੀ?", "Punjabi: Which doctor & date"),
    ]

    print("================ MULTILINGUAL MEETING INQUIRY TESTS ================\n")
    all_passed = True
    for lang, query, desc in test_queries:
        res = generate_contextual_clinical_fallback(
            query=query,
            patient_consultations=sample_consultations,
            patient_transcripts=[],
            matched_kb=[],
            target_language=lang,
            raw_query=query
        )
        reply = res["reply"]
        print(f"--- [{lang.upper()}] {desc} ---")
        print(f"Query: {query}")
        print(f"Response:\n{reply}\n")

        # Assertions
        lex = MULTILINGUAL_CLINICAL_LEXICON.get(lang, MULTILINGUAL_CLINICAL_LEXICON["en"])
        has_date = ("2026-11-08" in reply) or (lex["lbl_meeting_date"] in reply)
        has_doctor = ("Chinmay Ghag" in reply) and (lex["lbl_meeting_doctor"] in reply)
        has_call_details = (lex["lbl_call_details"] in reply)
        has_room_or_duration = ("room_1794087638236_sjnmm" in reply) or ("00:29" in reply)

        if not (has_date and has_doctor and has_call_details):
            print(f"FAILED for {lang}: has_date={has_date}, has_doctor={has_doctor}, has_call_details={has_call_details}")
            all_passed = False
        else:
            print(f"PASSED for {lang}")
        print("="*60 + "\n")

    if all_passed:
        print("ALL 13 TEST CASES PASSED SUCCESSFULLY!")
    else:
        print("SOME TESTS FAILED")
        sys.exit(1)

if __name__ == "__main__":
    test_meeting_responses()

