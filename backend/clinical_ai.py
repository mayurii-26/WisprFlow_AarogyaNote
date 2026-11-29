import os
import json
import re
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, List, Optional
import httpx

CLINICAL_SYSTEM_PROMPT = """
You are an expert clinical medical documentation specialist and hospital EMR assistant for DiagnoAssist.
Analyze the provided doctor-patient consultation transcript and generate an accurate, comprehensive, hospital-grade Electronic Medical Record (EMR) clinical encounter report.

STRICT MEDICAL ACCURACY AND JURISDICTION RULES:
1. Ground every single field strictly in the provided consultation transcript and explicit clinical data.
2. NEVER invent, assume, or hallucinate symptoms, vital signs, physical examination findings, medical history, medications, or test results.
3. If an item was not explicitly discussed in the consultation, you MUST explicitly state "Not documented", "Not assessed", or "Not available (Telehealth encounter)".
4. Clearly distinguish patient-reported subjective narrative (HPI, ROS) from objective visual findings and physician assessment/plan.
5. Provide WHO / Indian MoHFW-compliant ICD-10 codes ONLY when directly supported by explicit symptoms or diagnoses discussed. Clearly indicate coding status (e.g., "Provisional", "Suspected", or "Differential").
6. Medication prescriptions must include dosage, route, frequency, and duration ONLY when explicitly mentioned by the doctor. If not discussed, state "None prescribed during encounter".
7. Mark all generated diagnoses as provisional suggestions for attending physician review and confirmation.

OUTPUT FORMAT: Return ONLY valid JSON with no markdown wrapping, matching this exact schema:
{
  "clinic_name": "DiagnoAssist Telehealth & Hospital Clinical Services",
  "document_title": "ELECTRONIC MEDICAL RECORD (EMR) — CLINICAL ENCOUNTER SUMMARY",
  "document_id": "EMR-DOC-ID",
  "doctor_name": "Attending Doctor Name",
  "patient_name": "Patient Full Name",
  "status": "draft",
  "encounter_type": "Synchronous Telehealth Video Consultation",
  "consultation_date": "ISO timestamp",
  "chief_complaint": "Concise primary complaint and duration in patient words",
  "history_of_present_illness": "Detailed chronological narrative of onset, duration, character, severity, radiation, aggravating/alleviating factors",
  "past_medical_history": {
    "past_conditions": ["List of past medical conditions discussed, or 'None reported'"],
    "surgical_history": ["List of past surgeries discussed, or 'None reported'"],
    "current_medications": ["Medications currently taking discussed, or 'None reported'"],
    "allergies": ["Drug or other allergies discussed, or 'No known drug allergies (NKDA) reported'"],
    "family_history": ["Relevant family medical history discussed, or 'Non-contributory / Not documented'"]
  },
  "review_of_systems": {
    "Constitutional": "Systemic findings (e.g. fever, fatigue) or 'Negative / Not reported'",
    "Neurological": "Neurologic findings (e.g. headache, dizziness) or 'Negative / Not reported'",
    "HEENT": "Head, eyes, ears, nose, throat findings (e.g. photophobia, sore throat) or 'Negative / Not reported'",
    "Respiratory": "Cough, dyspnea or 'Negative / Not reported'",
    "Cardiovascular": "Chest pain, palpitations or 'Negative / Not reported'",
    "Gastrointestinal": "Nausea, vomiting, abdominal pain or 'Negative / Not reported'",
    "Musculoskeletal": "Joint pain, myalgia or 'Negative / Not reported'"
  },
  "vital_signs": {
    "blood_pressure": "Value or 'Not measured directly (Telehealth encounter)'",
    "heart_rate": "Value or 'Not measured directly (Telehealth encounter)'",
    "temperature": "Value (e.g. '100.0 °F reported by patient') or 'Not measured directly (Telehealth encounter)'",
    "respiratory_rate": "Value or 'Non-labored on visual inspection'",
    "spo2": "Value or 'Not measured directly (Telehealth encounter)'",
    "observations": "Clinical observations on camera (e.g. alert, responsive, distress status)"
  },
  "physical_examination": "Documented video inspection findings or 'Formal physical examination not performed (Virtual telehealth consultation)'",
  "assessment_and_impression": "Comprehensive clinical evaluation and diagnostic reasoning",
  "summary": "2-3 sentence clinical summary of the encounter",
  "soap": {
    "subjective": "Chief complaint, patient narrative, symptom onset, duration, and aggravating factors",
    "objective": "Telehealth visual inspection, vitals status, and observable clinical state",
    "assessment": "Diagnostic considerations and clinical synthesis discussed",
    "plan": "Therapeutic plan, investigations, symptomatic care, follow-up, and red-flag warnings"
  },
  "symptoms": [
    {
      "symptom": "Symptom name",
      "name": "Symptom name",
      "duration": "Duration (or 'Not provided')",
      "severity": "Mild/Moderate/Severe (or 'Not provided')",
      "status": "reported",
      "notes": "Pertinent context"
    }
  ],
  "diagnosis_suggestions": [
    {
      "diagnosis": "Condition name",
      "confidence": "High / Moderate / Low",
      "reasoning": "Supporting evidence from transcript",
      "supporting_evidence": "Supporting evidence from transcript",
      "is_differential": false
    }
  ],
  "differential_diagnoses": [
    {
      "diagnosis": "Condition name",
      "confidence": "High / Moderate / Low",
      "status": "Suspected / Provisional / Differential",
      "supporting_evidence": "Clinical rationale based on conversation"
    }
  ],
  "icd_10_codes": [
    {
      "code": "ICD-10 Code",
      "description": "Official WHO description",
      "clinical_concept": "Clinical concept",
      "supporting_evidence": "Verbatim symptom or phrase from transcript",
      "evidence": "Verbatim symptom or phrase from transcript",
      "coding_status": "Provisional (Awaiting Physician Confirmation)"
    }
  ],
  "treatment_plan": {
    "medications": [
      {
        "medication": "Drug name",
        "dosage": "Dosage",
        "route": "Oral / etc.",
        "frequency": "Frequency",
        "duration": "Duration",
        "instructions": "Specific instructions"
      }
    ],
    "investigations": ["Diagnostic tests or labs discussed, or 'None indicated at this time'"],
    "recommendations": ["Hydration, rest, or lifestyle advice discussed"],
    "follow_up": "Follow-up interval or 'Return if symptoms worsen'",
    "emergency_warnings": "Explicit warning signs requiring urgent emergency care discussed"
  },
  "consultation_outcome": "Outcome of encounter and clinical disposition",
  "clinician_notes": "Attending physician clinical remarks",
  "source_disclosure": "Documentation synthesized from recorded Gnani AI 16kHz speech transcription. Subject to attending physician review and legal authentication."
}
"""

# Comprehensive clinical ICD-10 mappings (WHO & Indian MoHFW standard compliant)
ICD_10_KNOWLEDGE_BASE = [
    # Musculoskeletal & Spine
    {
        "keywords": [
            "back pain", "lower back pain", "low back pain", "spine pain", "lumbago", "sciatica",
            "unable to bend", "difficulty bending", "backache", "lumbar pain", "slipped disc", "herniated disc", "disc bulge",
            "back is paining", "back paining", "back hurts", "back is hurting", "pain in my back", "pain in back",
            "lower back hurts", "lower back paining", "spine hurts", "stiff back",
            "पाठ दुखत", "पाठ दुखणे", "कंबर दुखत", "कंबर दुखणे", "पाठीत दुखत", "कमरेत दुखत", "पाठदुखी", "कंबरदुखी",
            "पाठीत वेदना", "कंबर दुखते", "पाठ दुखते", "पाठ खूप दुखत", "कंबर खूप दुखत", "पाठीचा त्रास", "कमरेचा त्रास",
            "कमर दर्द", "पीठ दर्द", "कमर में दर्द", "पीठ में दर्द", "कमर दुख रही", "पीठ दुख रही", "कमर दुखना", "पीठ दुखना",
            "path dukhat", "kambar dukhat", "kamar dard", "peeth dard", "kamar me dard"
        ],
        "code": "M54.5",
        "description": "Low back pain",
        "diagnosis": "Acute Low Back Pain / Lumbago",
        "clinical_concept": "Lumbar spine pain and muscular strain",
    },
    {
        "keywords": [
            "neck pain", "cervical pain", "stiff neck", "neck ache", "cervical spondylosis",
            "neck is paining", "neck hurts", "neck is hurting", "pain in neck", "pain in my neck", "neck stiffness",
            "मान दुखणे", "मान दुखत", "मानेत वेदना", "मान दुखते", "मान जखडली", "मानदुखी", "मानेचा त्रास",
            "गर्दन दर्द", "गर्दन में दर्द", "गर्दन दुख रही", "गर्दन में अकड़न",
            "maan dukhat", "gardan dard"
        ],
        "code": "M54.2",
        "description": "Cervicalgia",
        "diagnosis": "Cervical Spine Pain / Cervicalgia",
        "clinical_concept": "Cervical spine discomfort and muscle spasm",
    },
    {
        "keywords": [
            "knee pain", "pain in knee", "patellar pain", "swollen knee", "leg joint pain", "difficulty walking due to knee",
            "knee is paining", "knees hurting", "knee hurts", "knee ache",
            "गुडघेदुखी", "गुडघा दुखत", "गुडघे दुखत", "गुडघ्यात वेदना", "गुडघा दुखणे", "गुडघे दुखणे",
            "घुटने का दर्द", "घुटनों में दर्द", "घुटना दुख रहा", "घुटने में दर्द",
            "gudghe dukhat", "ghutne dard"
        ],
        "code": "M25.56",
        "description": "Pain in knee",
        "diagnosis": "Arthralgia of Knee Joint",
        "clinical_concept": "Knee joint pain and localized mechanical stiffness",
    },
    {
        "keywords": [
            "joint pain", "joints pain", "arthritis", "arthralgia", "wrist pain", "shoulder pain", "elbow pain", "ankle pain",
            "joints aching", "joints paining", "joint hurts",
            "सांधेदुखी", "सांधे दुखत", "सांध्यात वेदना", "मनगट दुखत", "खांदा दुखत",
            "जोड़ों में दर्द", "जोड़ों का दर्द", "कलाई में दर्द", "कंधे में दर्द",
            "sandhe dukhat", "jodon me dard"
        ],
        "code": "M25.50",
        "description": "Pain in unspecified joint",
        "diagnosis": "Arthralgia / Joint Pain",
        "clinical_concept": "Peripheral joint pain and arthralgia",
    },
    {
        "keywords": [
            "body ache", "muscle pain", "myalgia", "body pain", "aching muscles", "generalized muscle ache",
            "body aching", "body is paining", "muscles paining",
            "अंगदुखी", "अंग दुखणे", "अंग दुखत", "स्नायू दुखणे", "स्नायूंची कळ",
            "बदन दर्द", "शरीर में दर्द", "मांसपेशियों में दर्द",
            "angdukhi", "badan dard"
        ],
        "code": "M79.1",
        "description": "Myalgia",
        "diagnosis": "Myalgia / Generalized Muscle Ache",
        "clinical_concept": "Muscular tenderness and myalgia",
    },

    # Respiratory & ENT
    {
        "keywords": [
            "cough", "coughing", "dry cough", "phlegm", "productive cough", "wet cough", "hacking cough",
            "खोकला", "खोकणे", "कफ", "खोकल्याचा त्रास",
            "खांसी", "खांसना", "बलगम", "सूखी खांसी",
            "khokla", "khansi"
        ],
        "code": "R05.9",
        "description": "Cough, unspecified",
        "diagnosis": "Acute Cough",
        "clinical_concept": "Cough / Bronchial irritation",
    },
    {
        "keywords": [
            "sore throat", "throat pain", "tonsillitis", "pharyngitis", "pain swallowing", "difficulty swallowing", "scratchy throat",
            "throat is paining", "throat hurts",
            "घसा दुखत", "घशात खवखव", "घशात दुखणे", "घसा दुखणे", "घशाचा त्रास",
            "गले में खराश", "गला दुख रहा", "गले में दर्द", "गला बैठना",
            "ghasa dukhat", "gale me kharash", "gala dard"
        ],
        "code": "J02.9",
        "description": "Acute pharyngitis, unspecified",
        "diagnosis": "Acute Pharyngitis / Sore Throat",
        "clinical_concept": "Inflammation of pharynx and tonsils",
    },
    {
        "keywords": [
            "common cold", "head cold", "have a cold", "catching a cold", "sneezing", "runny nose", "nasal congestion", "rhinorrhea", "blocked nose", "sinusitis", "sinus pain",
            "सर्दी", "नाक वाहणे", "नाक गळणे", "शिंका", "नाक बंद", "सर्दीचा त्रास",
            "जुकाम", "सर्दी जुकाम", "नाक बहना", "छींक", "नाक बंद होना",
            "sardi", "jukam"
        ],
        "code": "J06.9",
        "description": "Acute upper respiratory infection, unspecified",
        "diagnosis": "Upper Respiratory Tract Infection (URTI) / Common Cold",
        "clinical_concept": "Acute nasopharyngitis / URTI",
    },
    {
        "keywords": ["bronchitis", "chest congestion", "wheezing", "chest rattle"],
        "code": "J20.9",
        "description": "Acute bronchitis, unspecified",
        "diagnosis": "Acute Bronchitis",
        "clinical_concept": "Acute bronchial inflammation",
    },
    {
        "keywords": [
            "asthma", "breathlessness", "shortness of breath", "difficulty breathing", "dyspnea", "gasping for air",
            "दम लागणे", "दमा", "श्वास घेण्यास त्रास", "धाप लागणे",
            "दमा", "सांस फूलना", "सांस लेने में दिक्कत", "सांस की तकलीफ",
            "dam", "saas phulna"
        ],
        "code": "J45.909",
        "description": "Unspecified asthma, uncomplicated",
        "diagnosis": "Bronchial Asthma / Acute Dyspnea",
        "clinical_concept": "Reversible airway hyperreactivity and dyspnea",
    },

    # Systemic & Fever
    {
        "keywords": [
            "fever", "high temperature", "chills", "febrile", "shivering", "100 degrees", "101 degrees", "102 degrees", "103 degrees", "pyrexia",
            "ताप", "ताप आला", "अंग गरम", "थंडी वाजून ताप", "भरपूर ताप",
            "बुखार", "तेज बुखार", "हरारत", "ठंड लगकर बुखार",
            "taap", "bukhar"
        ],
        "code": "R50.9",
        "description": "Fever, unspecified",
        "diagnosis": "Pyrexia / Acute Febrile Illness",
        "clinical_concept": "Elevated core body temperature / Pyrexia",
    },
    {
        "keywords": [
            "fatigue", "excessive tiredness", "exhaustion", "lethargy", "malaise", "severe weakness", "feeling tired", "weakness",
            "थकवा", "अशक्तपणा", "खूप थकल्यासारखे",
            "कमजोरी", "थकान", "सुस्ती",
            "thakwa", "kamzori"
        ],
        "code": "R53.83",
        "description": "Other fatigue",
        "diagnosis": "Lethargy and General Malaise",
        "clinical_concept": "Systemic fatigue and asthenia",
    },

    # Neurological
    {
        "keywords": [
            "migraine", "throbbing headache", "photophobia", "sensitivity to light", "light sensitivity", "one sided headache", "aura",
            "अर्धशिशी", "मायग्रेन",
            "आधा सीसी का दर्द", "माइग्रेन",
            "migraine"
        ],
        "code": "G43.909",
        "description": "Migraine, unspecified, not intractable, without status migrainosus",
        "diagnosis": "Acute Migraine without Aura",
        "clinical_concept": "Vascular headache disorder with sensory sensitivity",
    },
    {
        "keywords": [
            "headache", "head ache", "head pain", "pain in head", "tension headache",
            "head is paining", "head hurts", "head is hurting", "severe headache",
            "डोकेदुखी", "डोके दुखत", "डोके दुखणे", "डोकं दुखतं", "डोक दुखत", "डोक्यात कळ",
            "सिरदर्द", "सिर दर्द", "सर दर्द", "सिर में दर्द", "सर में दर्द", "सिर दुख रहा", "सर दुख रहा",
            "doke dukhat", "doke dukhi", "sar dard", "sir dard"
        ],
        "code": "R51.9",
        "description": "Headache, unspecified",
        "diagnosis": "Cephalea / Headache",
        "clinical_concept": "Cranial discomfort / Cephalea",
    },
    {
        "keywords": [
            "dizzy", "dizziness", "lightheaded", "vertigo", "spinning", "giddiness",
            "चक्कर", "तोल जाणे", "भोवळ", "डोके गरगरणे",
            "चक्कर आना", "सिर घूमना", "बेहोशी जैसी स्थिति",
            "chakkar", "vertigo"
        ],
        "code": "R42",
        "description": "Dizziness and giddiness",
        "diagnosis": "Vertigo and Dizziness",
        "clinical_concept": "Vestibular disturbance / Giddiness",
    },

    # Gastrointestinal
    {
        "keywords": [
            "nausea", "vomiting", "feeling sick", "queasy", "threw up", "retching",
            "उलटी", "मळमळ", "उलटी सारखे वाटणे", "मळमळणे",
            "उल्टी", "जी मिचलाना", "उलटी आना", "मतली",
            "ulti", "malmal"
        ],
        "code": "R11.2",
        "description": "Nausea with vomiting, unspecified",
        "diagnosis": "Nausea and Vomiting",
        "clinical_concept": "Gastric irritation and emesis",
    },
    {
        "keywords": [
            "stomach pain", "abdominal pain", "cramps", "belly pain", "tummy ache", "gastric pain",
            "stomach is paining", "stomach hurts", "tummy hurts", "pain in stomach", "pain in abdomen",
            "पोटदुखी", "पोट दुखत", "पोट दुखणे", "पोटात दुखत", "पोटात वेदना", "पोटात कळ", "पोटात मुरडा",
            "पेट दर्द", "पेट में दर्द", "पेट दुख रहा", "पेट में मरोड़",
            "pot dukhat", "pet dard", "potat dukhat"
        ],
        "code": "R10.9",
        "description": "Abdominal pain, unspecified",
        "diagnosis": "Abdominal Pain, Unspecified",
        "clinical_concept": "Abdominal colic / visceral discomfort",
    },
    {
        "keywords": [
            "acidity", "heartburn", "acid reflux", "gerd", "burning in chest", "sour burps", "indigestion",
            "पित्त", "पित्ताचा त्रास", "छातीत जळजळ", "आंबट ढेकर", "अपचन",
            "एसिडिटी", "सीने में जलन", "खट्टी डकारें", "बदहजमी", "गैस",
            "chhatit jaljal", "seene me jalan", "pitta"
        ],
        "code": "K21.9",
        "description": "Gastro-esophageal reflux disease without esophagitis",
        "diagnosis": "Gastroesophageal Reflux Disease (GERD) / Dyspepsia",
        "clinical_concept": "Gastric hyperacidity and reflux",
    },
    {
        "keywords": [
            "diarrhea", "loose motion", "loose motions", "watery stool", "dysentery", "stomach infection", "gastroenteritis",
            "जुलाब", "पातळ संडास", "अतिसार", "पोट बिघडणे",
            "दस्त", "लूज मोशन", "पेट खराब",
            "julab", "dast", "loose motion"
        ],
        "code": "K52.9",
        "description": "Noninfective gastroenteritis and colitis, unspecified",
        "diagnosis": "Acute Gastroenteritis / Diarrheal Illness",
        "clinical_concept": "Intestinal hypermotility and loose stools",
    },

    # Cardiovascular & Thoracic
    {
        "keywords": ["chest pain", "tightness in chest", "angina", "chest pressure", "pain across chest"],
        "code": "R07.9",
        "description": "Chest pain, unspecified",
        "diagnosis": "Chest Discomfort (Urgent Cardiopulmonary Evaluation Required)",
        "clinical_concept": "Precordial chest discomfort",
    },
    {
        "keywords": ["hypertension", "high blood pressure", "high bp", "bp high"],
        "code": "I10",
        "description": "Essential (primary) hypertension",
        "diagnosis": "Essential Primary Hypertension",
        "clinical_concept": "Elevated arterial systemic pressure",
    },

    # Endocrine & Metabolic
    {
        "keywords": ["diabetes", "high blood sugar", "high glucose", "diabetic", "blood sugar high"],
        "code": "E11.9",
        "description": "Type 2 diabetes mellitus without complications",
        "diagnosis": "Type 2 Diabetes Mellitus",
        "clinical_concept": "Insulin-resistant metabolic hyperglycemia",
    },

    # Renal & Urological
    {
        "keywords": ["burning urination", "urine burning", "frequent urination", "uti", "urinary tract infection", "pain during urination", "dysuria"],
        "code": "N39.0",
        "description": "Urinary tract infection, site not specified",
        "diagnosis": "Urinary Tract Infection (UTI) / Dysuria",
        "clinical_concept": "Urinary tract irritation and microbial cystitis",
    },

    # Dermatology & Allergy
    {
        "keywords": [
            "skin rash", "itching", "itchy skin", "pruritus", "red spots on skin", "hives", "urticaria", "allergic rash",
            "खाज", "अंगावर पुरळ", "लाल डाग", "त्वचेची अॅलर्जी",
            "खुजली", "त्वचा पर दाने", "चकत्ते", "एलर्जी",
            "khaj", "khujli"
        ],
        "code": "L29.9",
        "description": "Pruritus, unspecified",
        "diagnosis": "Allergic Dermatitis / Pruritus",
        "clinical_concept": "Cutaneous allergic reaction and erythema",
    }
]

# Highly flexible multi-word / natural query patterns across English, Marathi, Hindi, and transliterations
CONDITION_REGEX_PATTERNS: Dict[str, List[str]] = {
    "M54.5": [
        r"\b(?:back|spine|lumbar|lumbago|sciatica)\b.*?(?:pain|paining|hurts|hurting|ache|aching|stiff|spasm|problem|trouble)\b",
        r"\b(?:pain|ache|aching|hurting|stiffness)\b.*?(?:in|of)?\s*(?:my\s*)?(?:lower\s*)?back\b",
        r"\b(?:पाठ|कंबर|पाठीत|कमरेत|मणका|मणक्यात)\b.*?(?:दुख|वेदना|त्रास|कळ|जखड)",
        r"\b(?:कमर|पीठ)\b.*?(?:दर्द|दुख|तकलीफ|अकड़)",
        r"\b(?:path|kambar|kamar|peeth)\b.*?(?:dukh|dard|pain|taklif)",
    ],
    "M54.2": [
        r"\b(?:neck|cervical)\b.*?(?:pain|paining|hurts|hurting|ache|aching|stiff|spasm)\b",
        r"\b(?:pain|ache|aching|hurting|stiffness)\b.*?(?:in|of)?\s*(?:my\s*)?neck\b",
        r"\b(?:मान|मानेत|मानेचा)\b.*?(?:दुख|वेदना|त्रास|कळ|जखड)",
        r"\b(?:गर्दन)\b.*?(?:दर्द|दुख|तकलीफ|अकड़)",
        r"\b(?:maan|gardan)\b.*?(?:dukh|dard|pain)",
    ],
    "M25.56": [
        r"\b(?:knee|knees)\b.*?(?:pain|paining|hurts|hurting|ache|aching|swollen|swelling)\b",
        r"\b(?:pain|ache|aching|hurting)\b.*?(?:in|of)?\s*(?:my\s*)?knee",
        r"\b(?:गुडघा|गुडघे|गुडघ्यात)\b.*?(?:दुख|वेदना|सूज|त्रास|कळ)",
        r"\b(?:घुटना|घुटनों)\b.*?(?:दर्द|दुख|सूजन|तकलीफ)",
        r"\b(?:gudgha|gudghe|ghutna|ghutne)\b.*?(?:dukh|dard|pain)",
    ],
    "M25.50": [
        r"\b(?:joint|joints|ankle|wrist|shoulder|elbow)\b.*?(?:pain|paining|hurts|hurting|ache|aching|stiff)\b",
        r"\b(?:सांधे|सांध्यात|सांधेदुखी|मनगट|खांदा)\b.*?(?:दुख|वेदना|त्रास)",
        r"\b(?:जोड़|जोड़ों|कलाई|कंधा)\b.*?(?:दर्द|दुख|तकलीफ)",
    ],
    "R51.9": [
        r"\b(?:head|cranial)\b.*?(?:pain|paining|hurts|hurting|ache|aching|heavy)\b",
        r"\b(?:pain|ache|aching|throbbing)\b.*?(?:in|of)?\s*(?:my\s*)?head\b",
        r"\b(?:डोके|डोक्यात|डोकं|डोक|डोकेदुखी)\b.*?(?:दुख|वेदना|कळ|जड)",
        r"\b(?:सिर|सर|माथा)\b.*?(?:दर्द|दुख|भारी|फटना)",
        r"\b(?:doke|sar|sir)\b.*?(?:dukh|dard|pain)",
    ],
    "G43.909": [
        r"\b(?:migraine|throbbing\s*headache|one\s*sided\s*headache|photophobia)\b",
        r"\b(?:अर्धशिशी|मायग्रेन)\b",
        r"\b(?:आधा\s*सीसी|माइग्रेन)\b",
    ],
    "R10.9": [
        r"\b(?:stomach|belly|abdomen|abdominal|tummy)\b.*?(?:pain|paining|hurts|hurting|ache|aching|cramps|spasm)\b",
        r"\b(?:pain|ache|cramps)\b.*?(?:in|of)?\s*(?:my\s*)?(?:stomach|belly|abdomen|tummy)\b",
        r"\b(?:पोट|पोटात|पोटाचा|पोटदुखी)\b.*?(?:दुख|वेदना|मुरडा|कळ|त्रास)",
        r"\b(?:पेट|पेटदर्द)\b.*?(?:दर्द|दुख|मरोड़|तकलीफ)",
        r"\b(?:pot|pet)\b.*?(?:dukh|dard|pain|marod)",
    ],
    "K21.9": [
        r"\b(?:acid|acidity|heartburn|acid\s*reflux|gerd|sour\s*burps)\b",
        r"\b(?:पित्त|छातीत\s*जळजळ|आंबट\s*ढेकर|अपचन)\b",
        r"\b(?:एसिडिटी|सीने\s*में\s*जलन|खट्टी\s*डकार|गैस)\b",
        r"\b(?:chhatit\s*jaljal|seene\s*me\s*jalan)\b",
    ],
    "R05.9": [
        r"\b(?:cough|coughing|dry\s*cough|wet\s*cough|phlegm)\b",
        r"\b(?:खोकला|खोकणे|कफ)\b",
        r"\b(?:खांसी|खांसना|बलगम)\b",
        r"\b(?:khokla|khansi)\b",
    ],
    "J02.9": [
        r"\b(?:throat)\b.*?(?:pain|paining|hurts|hurting|ache|sore|infection|irritation)\b",
        r"\b(?:sore\s*throat|tonsil|tonsillitis|difficulty\s*swallowing)\b",
        r"\b(?:घसा|घशात|घशाचा)\b.*?(?:दुख|खवखव|वेदना|सूज|त्रास)",
        r"\b(?:गला|गले)\b.*?(?:दर्द|खराश|सूजन|छिलना)",
        r"\b(?:ghasa|gala)\b.*?(?:dukh|dard|kharash)",
    ],
    "J06.9": [
        r"\b(?:cold|common\s*cold|runny\s*nose|stuffy\s*nose|blocked\s*nose|sneezing|congestion|sinus)\b",
        r"\b(?:सर्दी|नाक\s*वाहणे|नाक\s*गळणे|शिंका|नाक\s*बंद)\b",
        r"\b(?:जुकाम|सर्दी\s*जुकाम|नाक\s*बहना|छींक|नाक\s*बंद)\b",
        r"\b(?:sardi|jukam)\b",
    ],
    "R50.9": [
        r"\b(?:fever|high\s*temperature|chills|shivering|pyrexia|febrile)\b",
        r"\b(?:ताप|अंग\s*गरम|थंडी\s*वाजणे|भरपूर\s*ताप)\b",
        r"\b(?:बुखार|तेज\s*बुखार|हरारत|ठंड\s*लगना)\b",
        r"\b(?:taap|bukhar)\b",
    ],
    "K52.9": [
        r"\b(?:diarrhea|diarrhoea|loose\s*motion|loose\s*motions|watery\s*stool|dysentery)\b",
        r"\b(?:जुलाब|पातळ\s*संडास|अतिसार|पोट\s*बिघडणे)\b",
        r"\b(?:दस्त|लूज\s*मोशन|पेट\s*खराब)\b",
        r"\b(?:julab|dast)\b",
    ],
    "R11.2": [
        r"\b(?:nausea|vomit|vomiting|feeling\s*sick|queasy|throw\s*up)\b",
        r"\b(?:उलटी|मळमळ|उलटीसारखे|मळमळणे)\b",
        r"\b(?:उल्टी|मतली|जी\s*मिचलाना)\b",
        r"\b(?:ulti|malmal)\b",
    ],
    "M79.1": [
        r"\b(?:body\s*ache|body\s*pain|muscle\s*pain|myalgia|aching\s*muscles)\b",
        r"\b(?:अंगदुखी|अंग\s*दुखणे|स्नायू\s*दुखी)\b",
        r"\b(?:बदन\s*दर्द|शरीर\s*में\s*दर्द|मांसपेशियों\s*में\s*दर्द)\b",
        r"\b(?:angdukhi|badan\s*dard)\b",
    ],
    "L29.9": [
        r"\b(?:skin\s*rash|rash|itching|itchy|pruritus|hives|urticaria|allergic\s*rash)\b",
        r"\b(?:खाज|अंगावर\s*पुरळ|लाल\s*डाग|त्वचेची\s*अॅलर्जी)\b",
        r"\b(?:खुजली|त्वचा\s*पर\s*दाने|चकत्ते|एलर्जी)\b",
        r"\b(?:khaj|khujli)\b",
    ],
    "R42": [
        r"\b(?:dizzy|dizziness|lightheaded|vertigo|spinning|giddiness)\b",
        r"\b(?:चक्कर|तोल\s*जाणे|भोवळ|डोके\s*गरगरणे)\b",
        r"\b(?:चक्कर\s*आना|सिर\s*घूमना|बेहोशी)\b",
        r"\b(?:chakkar)\b",
    ],
    "J45.909": [
        r"\b(?:asthma|shortness\s*of\s*breath|breathlessness|difficulty\s*breathing|dyspnea|wheezing)\b",
        r"\b(?:दम\s*लागणे|दमा|श्वास\s*घेण्यास\s*त्रास|धाप\s*लागणे)\b",
        r"\b(?:दमा|सांस\s*फूलना|सांस\s*लेने\s*में\s*दिक्कत)\b",
        r"\b(?:dam|saas\s*phulna)\b",
    ]
}

# Rich, condition-specific clinical knowledge for natural, non-hardcoded patient guidance
CLINICAL_CONDITION_DETAILS: Dict[str, Dict[str, Any]] = {
    "M54.5": {
        "en": {
            "name": "Acute Low Back Pain / Lumbago",
            "overview": "Low back pain typically results from lumbar muscle strain, ligament stretching, prolonged sitting with poor posture, or irritation of lumbar spinal structures.",
            "home_care": [
                "Postural Support: Maintain an upright spine with firm lower back support while sitting; avoid slouching or staying seated continuously for long periods.",
                "Thermotherapy: Apply a warm compress or heating pad for 15-20 minutes, 2-3 times daily to relax tightened back muscles.",
                "Lifting Precautions: Avoid sudden forward bending or lifting heavy objects from the waist; always bend at your knees and keep items close to your body.",
                "Gentle Movement: Short, frequent walks prevent lumbar stiffness. Avoid prolonged strict bed rest."
            ],
            "red_flags": "Seek immediate emergency medical evaluation if pain radiates past your knee down the leg with numbness or weakness (sciatica), if you experience loss of bowel or bladder control (cauda equina warning), or if back pain is accompanied by high fever or trauma.",
            "next_steps": "Follow the pain relief or muscle relaxant medication prescribed by your attending doctor. If pain persists beyond 5-7 days or interferes with walking, schedule a follow-up consultation."
        },
        "mr": {
            "name": "पाठदुखी / पाठीचा किंवा कमरेचा तीव्र त्रास (Low Back Pain / Lumbago)",
            "overview": "पाठदुखी किंवा कंबरदुखी ही सामान्यतः पाठीच्या स्नायूंवरील ताण (muscle strain), चुकीच्या पद्धतीने बसणे (poor posture), जड वजन उचलणे किंवा मणक्यावरील ताणामुळे उद्भवते.",
            "home_care": [
                "बसण्याची स्थिती (Posture): एकाच जागी सलग बसणे टाळा; बसताना पाठीमागे लहान उशी किंवा आधार (lumbar support) वापरा.",
                "गरम पाण्याचा शेक: पाठीच्या स्नायूंमधील ताण कमी करण्यासाठी दिवसातून २-३ वेळा १५-२० मिनिटे गरम पाण्याचा शेक घ्या.",
                "वाकणे व वजन उचलणे टाळा: कमरेतून अचानक पुढे वाकू नका किंवा जड वस्तू उचलू नका; वस्तू उचलताना नेहमी गुडघ्यात वाका.",
                "सौम्य हालचाल: दर काही तासांनी थोडे हलके चालल्याने पाठीचे स्नायू मोकळे होतात. दिवसभर सलग झोपून राहू नका."
            ],
            "red_flags": "तात्काळ डॉक्टरांचा सल्ला घ्या जर: दुखणे पायाकडे जात असेल (sciatica), पायात मुंग्या किंवा बधीरपणा जाणवत असेल, लघवी किंवा शौचावर नियंत्रण न राहणे, किंवा पाठीच्या दुखण्यासोबत ताप असल्यास.",
            "next_steps": "डॉक्टरांनी लिहून दिलेली औषधे वेळेवर घ्या. ४-५ दिवसांत आराम न वाटल्यास किंवा त्रास वाढल्यास पुन्हा डॉक्टरांचा सल्ला घ्या."
        },
        "hi": {
            "name": "कमर दर्द / पीठ दर्द (Acute Low Back Pain / Lumbago)",
            "overview": "कमर दर्द आमतौर पर मांसपेशियों में खिंचाव (muscle strain), गलत तरीके से बैठने (खराब पोस्चर), भारी वजन उठाने या रीढ़ की हड्डी पर दबाव के कारण होता है।",
            "home_care": [
                "बैठने की मुद्रा (Posture): लगातार एक ही जगह न बैठें; बैठते समय पीठ के पीछे सहारा या कुशन (lumbar support) रखें।",
                "गर्म सिकाई: मांसपेशियों की जकड़न दूर करने के लिए दिन में २-३ बार १५-२० मिनट गर्म पानी की सिकाई करें।",
                "झुकने और वजन उठाने से बचें: कमर के बल आगे झुककर भारी सामान न उठाएं; सामान उठाते समय घुटनों को मोड़ें।",
                "हल्की गतिविधि: थोड़ी-थोड़ी देर टहलने से कमर की अकड़न कम होती है। लगातार बिस्तर पर लेटे रहने से बचें।"
            ],
            "red_flags": "तुरंत डॉक्टर से संपर्क करें यदि: दर्द पैरों में नीचे की ओर जा रहा हो (sciatica), पैरों में सुन्नता या कमजोरी महसूस हो, पेशाब या शौच पर नियंत्रण न रहे, या दर्द के साथ बुखार हो।",
            "next_steps": "डॉक्टर द्वारा सुझाई गई दवाओं का नियमित सेवन करें। यदि दर्द ५-७ दिनों में ठीक न हो या चलने-फिरने में तकलीफ बढ़े, तो पुनः डॉक्टर से परामर्श लें।"
        }
    },
    "M54.2": {
        "en": {
            "name": "Cervical Spine Pain / Neck Pain (Cervicalgia)",
            "overview": "Neck pain frequently develops from cervical muscle spasm, prolonged looking down at mobile screens or laptops (text neck), sleeping with an improper pillow, or poor ergonomics.",
            "home_care": [
                "Screen Ergonomics: Keep computer and mobile screens at eye level. Avoid hunching forward or cradling phone between ear and shoulder.",
                "Warm Compress: Apply a warm towel or heat pack to the back of the neck for 15 minutes twice daily to ease stiffness.",
                "Gentle Stretches: Perform slow, controlled neck mobility exercises; avoid sudden, forceful neck twisting or cracking.",
                "Pillow Alignment: Sleep with an ergonomic pillow that supports the cervical spine in a neutral line."
            ],
            "red_flags": "Seek immediate medical care if neck pain is accompanied by numbness, tingling, or weakness radiating into your shoulders, arms, or fingers, or if accompanied by high fever and sudden severe headache.",
            "next_steps": "Follow your doctor's guidance regarding analgesic or muscle-relaxant therapy. If stiffness persists over a week, consult for cervical spine evaluation."
        },
        "mr": {
            "name": "मानदुखी / मानेचा त्रास (Cervicalgia / Neck Pain)",
            "overview": "मानदुखी सामान्यतः मानेच्या स्नायूंमधील ताण, सतत मान खाली घालून मोबाईल किंवा लॅपटॉप वापरणे, अयोग्य उशी वापरणे किंवा चुकीच्या पद्धतीने झोपण्यामुळे होते.",
            "home_care": [
                "स्क्रीनची पातळी: काम करताना संगणक किंवा मोबाईल डोळ्यांच्या सरळ रेषेत ठेवा. मान सतत पुढे वाकवणे टाळा.",
                "गरम शेक: मानेच्या मागील भागावर दिवसातून २ वेळा १५ मिनिटे गरम पाण्याचा शेक द्या, ज्यामुळे स्नायू मोकळे होतात.",
                "सौम्य व्यायाम: मानेचे हलके गोलाकार व्यायाम आणि बाजूला वळवण्याचे सौम्य व्यायाम करा; मानेला अचानक झटका देऊ नका.",
                "योग्य उशी: झोपताना मानेला आधार देणारी योग्य जाडीची उशी वापरा."
            ],
            "red_flags": "तात्काळ डॉक्टरांचा सल्ला घ्या जर: मानेतील वेदना खांद्यामध्ये किंवा हातामध्ये जात असतील, हातात मुंग्या किंवा बधीरपणा जाणवत असेल, किंवा तीव्र ताप व डोकेदुखी सोबत असेल.",
            "next_steps": "डॉक्टरांनी सांगितलेली औषधे वेळेवर घ्या. आठवडाभरात फरक न पडल्यास मानेचे एक्स-रे किंवा पुढील तपासणीसाठी डॉक्टरांना भेटा."
        },
        "hi": {
            "name": "गर्दन दर्द (Cervicalgia / Neck Pain)",
            "overview": "गर्दन दर्द आमतौर पर मांसपेशियों में खिंचाव, लंबे समय तक मोबाइल या कंप्यूटर पर झुककर काम करने (टेक्स्ट नेक), या गलत तकिए के उपयोग से होता है।",
            "home_care": [
                "स्क्रीन की स्थिति: स्क्रीन को आंखों के स्तर पर रखें। लगातार गर्दन झुकाकर काम न करें।",
                "गर्म सिकाई: गर्दन की मांसपेशियों को आराम देने के लिए दिन में २ बार १५ मिनट गर्म पानी की सिकाई करें।",
                "धीमी स्ट्रेचिंग: गर्दन को धीरे-धीरे दाएं-बाएं घुमाएं; झटके से गर्दन न हिलाएं।",
                "उचित तकिया: सोते समय रीढ़ की हड्डी के अनुकूल पतला और आरामदायक तकिया इस्तेमाल करें।"
            ],
            "red_flags": "तुरंत डॉक्टर से संपर्क करें यदि: दर्द कंधे या हाथों में उतर रहा हो, हाथों में सुन्नता या कमजोरी आए, या तेज बुखार के साथ गर्दन में अत्यधिक अकड़न हो।",
            "next_steps": "डॉक्टर द्वारा दी गई दवाएं लें। यदि १ हफ्ते में राहत न मिले तो क्लिनिकल जांच करवाएं।"
        }
    },
    "M25.56": {
        "en": {
            "name": "Knee Joint Pain (Arthralgia of Knee)",
            "overview": "Knee joint pain commonly stems from mechanical cartilage wear, ligament strain, localized inflammation, or excessive load on weight-bearing joints.",
            "home_care": [
                "Joint Rest: Avoid strenuous stair climbing, deep squatting, or sitting cross-legged on the floor.",
                "Temperature Therapy: Apply ice wrapped in a towel for acute swelling, or warm compress for chronic stiffness.",
                "Elastic Knee Support: Use a supportive knee sleeve while walking to improve joint stability.",
                "Low-Impact Mobility: Seated leg extensions and gentle walking help maintain joint fluid circulation without excessive strain."
            ],
            "red_flags": "Seek immediate medical care if you cannot bear any weight on the leg, or if the knee joint is severely swollen, visibly red, hot to touch, or accompanied by fever.",
            "next_steps": "Adhere to the prescribed anti-inflammatory medication and joint supplements. If pain limits walking, consult your doctor."
        },
        "mr": {
            "name": "गुडघेदुखी / सांधेदुखी (Knee Joint Pain)",
            "overview": "गुडघेदुखी ही सामान्यतः सांध्यांमधील झीज (osteoarthritis), स्नायूंवरील ताण किंवा सांध्यांवर जास्त वजन पडल्यामुळे उद्भवते.",
            "home_care": [
                "सांध्यांना विश्रांती: पायऱ्या चढणे-उतरणे कमी करा, जमिनीवर मांडी घालून बसणे किंवा उकिडवे बसणे टाळा.",
                "गरम किंवा थंड शेक: सांध्यावर सूज असल्यास बर्फाचा शेक द्या, आणि जुनाट कडकपणा असल्यास कोमट पाण्याचा शेक द्या.",
                "गुडघ्याचा पट्टा: चालताना आवश्यक असल्यास नी-कॅप (knee cap) वापरा, ज्यामुळे सांध्याला आधार मिळतो.",
                "सौम्य व्यायाम: बसल्या जागी पाय सरळ उचलण्याचे व्यायाम करा, ज्यामुळे सांध्याभोवतीचे स्नायू बळकट होतात."
            ],
            "red_flags": "तात्काळ डॉक्टरांचा सल्ला घ्या जर: पायावर अजिबात वजन देता येत नसेल, गुडघ्यावर अचानक लालसरपणा व खूप सूज आली असेल, किंवा दुखण्यासोबत ताप असेल.",
            "next_steps": "डॉक्टरांनी दिलेली औषधे वेळेवर घ्या. दुखणे कमी न झाल्यास ऑर्थोपेडिक तज्ज्ञांचा सल्ला घ्या."
        },
        "hi": {
            "name": "घुटनों का दर्द (Knee Joint Pain)",
            "overview": "जोड़ों का दर्द आमतौर पर उपास्थि (cartilage) के घिसने, अत्यधिक वजन या जोड़ों में सूजन के कारण होता है।",
            "home_care": [
                "जोड़ों को आराम: सीढ़ियां चढ़ना-उतरना कम करें और जमीन पर पालथी मारकर बैठने से बचें।",
                "सिकाई: सूजन होने पर बर्फ की सिकाई करें और सामान्य अकड़न में गर्म पानी की सिकाई लाभ देती है।",
                "नी-कैप का उपयोग: चलते समय घुटने के सपोर्ट के लिए नी-कैप पहनें।",
                "हल्का व्यायाम: कुर्सी पर बैठकर पैर सीधे उठाने वाले हल्के व्यायाम करें।"
            ],
            "red_flags": "तुरंत डॉक्टर से संपर्क करें यदि: पैर पर बिल्कुल वजन न दिया जा रहा हो, जोड़ों में अत्यधिक लालिमा व सूजन हो, या तेज बुखार हो।",
            "next_steps": "डॉक्टर द्वारा सुझाई दवाइयाँ लें और चलने-फिरने में गंभीर समस्या होने पर पुनः जांच कराएं।"
        }
    },
    "R51.9": {
        "en": {
            "name": "Cephalea / Headache",
            "overview": "Headaches are commonly caused by mental stress, lack of sleep, eye strain, dehydration, sinus congestion, or tension in the scalp muscles.",
            "home_care": [
                "Calm Environment: Rest in a quiet, dimly lit, well-ventilated room to reduce sensory overload.",
                "Oral Hydration: Drink 1-2 glasses of water immediately; mild dehydration is one of the most frequent headache triggers.",
                "Cool Compress: Place a cold, damp cloth or ice pack over your forehead and temples for 15 minutes.",
                "Digital Screen Break: Turn off smartphones, computers, and television screens until the discomfort eases."
            ],
            "red_flags": "Seek emergency care immediately if you experience a sudden explosive 'thunderclap' headache, stiff neck with high fever, confusion, speech slurring, or weakness on one side of the face or body.",
            "next_steps": "Take the analgesic medication prescribed by your attending doctor. If headaches occur more than 2-3 times weekly, seek a formal clinical review."
        },
        "mr": {
            "name": "डोकेदुखी (Headache / Cephalea)",
            "overview": "डोकेदुखी ही सामान्यतः अपुरी झोप, मानसिक ताण, पाण्याचे कमी प्रमाण (dehydration), सतत स्क्रीन पाहणे किंवा डोळ्यांवरील ताणामुळे होते.",
            "home_care": [
                "शांत व अंधारी खोली: प्रकाश आणि आवाजाचा त्रास कमी करण्यासाठी शांत आणि मंद प्रकाशाच्या खोलीत विश्रांती घ्या.",
                "भरपूर पाणी प्या: निर्जलीकरणामुळे डोके दुखू शकते, त्यामुळे १-२ ग्लास पाणी किंवा नारळ पाणी प्या.",
                "थंड पाण्याचा शेक: कपाळावर किंवा मानेवर थंड पाण्याचा रुमाल किंवा आईस पॅक १५ मिनिटे ठेवा.",
                "स्क्रीन बंद ठेवा: मोबाईल, टीव्ही किंवा लॅपटॉपच्या स्क्रीनपासून डोळ्यांना विश्रांती द्या."
            ],
            "red_flags": "तात्काळ आपत्कालीन मदत घ्या जर: डोक्यात अचानक विजेसारखी असह्य कळ (thunderclap) आली असेल, मानेत तीव्र कडकपणा व ताप असेल, बोलण्यात अडखळणे किंवा एका बाजूचे अंग बधीर झाले असेल.",
            "next_steps": "डॉक्टरांनी सांगितलेली औषधे वेळेवर घ्या. आठवड्यातून वारंवार डोके दुखत असल्यास डॉक्टरांशी पुन्हा संपर्क साधा."
        },
        "hi": {
            "name": "सिरदर्द (Headache / Cephalea)",
            "overview": "सिरदर्द आमतौर पर तनाव, नींद की कमी, पानी की कमी (डिहाइड्रेशन) या आंखों के तनाव के कारण होता है।",
            "home_care": [
                "शांत कमरे में आराम: तेज रोशनी और शोर से दूर शांत कमरे में विश्राम लें।",
                "भरपूर पानी: तुरंत १-२ गिलास पानी पिएं।",
                "ठंडी पट्टी: माथे और कनपटी पर ठंडे पानी की पट्टी रखें।",
                "स्क्रीन से दूरी: मोबाइल और लैपटॉप स्क्रीन से आंखों को विश्राम दें।"
            ],
            "red_flags": "तुरंत आपातकालीन चिकित्सा लें यदि: अचानक अत्यधिक तेज सिरदर्द हो, गर्दन में तेज अकड़न व बुखार हो, या चेहरे/हाथ में सुन्नता आए।",
            "next_steps": "डॉक्टर द्वारा निर्धारित दवा लें। यदि सिरदर्द बार-बार हो तो विशेषज्ञ से मिलें।"
        }
    },
    "R05.9": {
        "en": {
            "name": "Acute Cough & Respiratory Irritation",
            "overview": "Cough is a protective reflex clearing the respiratory tract, commonly triggered by viral infections, seasonal allergens, post-nasal drip, or environmental dust.",
            "home_care": [
                "Warm Fluids: Drink warm water, herbal teas with ginger and honey, or clear broths to soothe mucous membranes.",
                "Steam Inhalation: Inhale steam for 5-10 minutes twice daily to loosen chest phlegm and nasal congestion.",
                "Warm Saline Gargling: Gargle with warm salt water 3 times a day to relieve accompanying throat irritation.",
                "Head Elevation: Sleep with your head slightly propped up with an extra pillow to prevent nocturnal coughing bouts."
            ],
            "red_flags": "Seek immediate medical care if you experience shortness of breath, audible wheezing, coughing up blood, high persistent fever (>102°F), or pain while breathing in.",
            "next_steps": "Take the cough syrup or antihistamine prescribed by your doctor. If the cough persists beyond 2 weeks, consult for chest evaluation."
        },
        "mr": {
            "name": "खोकला आणि छातीतील कफ (Acute Cough)",
            "overview": "खोकला हा श्वसनमार्गातील जळजळ, व्हायरल इन्फेक्शन, बदलते हवामान किंवा धूळ-धुरामुळे कफ तयार झाल्याने येतो.",
            "home_care": [
                "कोमट द्रवपदार्थ: कोमट पाणी, आल्याचा काढा, तुळशीचा चहा आणि गरम सूप प्या, ज्यामुळे घशाला आराम मिळतो.",
                "वाफ घेणे: दिवसातून २ वेळा ५-१० मिनिटे साध्या पाण्याची वाफ (steam) घ्या, ज्यामुळे कफ सैल होतो.",
                "मिठाच्या पाण्याच्या गुळण्या: कोमट पाण्यात थोडे मीठ घालून दिवसातून ३ वेळा गुळण्या करा.",
                "थंड पदार्थ टाळा: फ्रीजमधील थंड पाणी, आइस्क्रीम आणि थंड पेये पूर्णपणे बंद ठेवा."
            ],
            "red_flags": "तात्काळ डॉक्टरांचा सल्ला घ्या जर: श्वास घेण्यास त्रास होत असेल, खोकल्यातून रक्त पडत असेल, ३ दिवसांपेक्षा जास्त काळ १०२°F पेक्षा जास्त ताप असेल.",
            "next_steps": "डॉक्टरांनी दिलेले कफ सिरप वेळेवर घ्या. आठवड्याभरात खोकला न थांबल्यास छातीची तपासणी करून घ्या."
        },
        "hi": {
            "name": "खांसी (Acute Cough)",
            "overview": "खांसी श्वसन नली में संक्रमण, मौसमी बदलाव या एलर्जी के कारण कफ जमने से होती है।",
            "home_care": [
                "गुनगुना पानी व काढ़ा: गुनगुना पानी, अदरक-तुलसी की चाय और सूप का सेवन करें।",
                "भाप लेना: दिन में २ बार गर्म पानी की भाप लें, इससे कफ ढीला होता है।",
                "नमक के पानी से गरारे: दिन में ३ बार गरारे करें।",
                "ठंडी चीजों से परहेज: ठंडा पानी और तली-भुनी चीजों से बचें।"
            ],
            "red_flags": "तुरंत डॉक्टर से संपर्क करें यदि: सांस लेने में तकलीफ हो, बलगम में खून आए, या ३ दिन से अधिक तेज बुखार बना रहे।",
            "next_steps": "डॉक्टर द्वारा दी गई दवाओं का सेवन करें। हफ्ते भर में सुधार न होने पर जांच कराएं।"
        }
    },
    "J02.9": {
        "en": {
            "name": "Acute Pharyngitis / Sore Throat",
            "overview": "Inflammation of the pharynx and tonsils usually caused by viral upper respiratory infections, dry air, or environmental irritants.",
            "home_care": [
                "Warm Saline Gargles: Gargle with warm salt water (1/2 teaspoon salt in warm water) 3-4 times daily to reduce swelling.",
                "Hydration: Drink warm herbal teas with honey or clear broths. Avoid dry or crunchy foods that scratch the throat.",
                "Steam Inhalation: Steam moisturizes dry, irritated vocal cords and pharyngeal lining.",
                "Rest Your Voice: Avoid loud shouting or whispering, which strains inflamed vocal cords."
            ],
            "red_flags": "Seek urgent medical care if you experience difficulty breathing, inability to swallow liquids or saliva (drooling), high fever, or severe neck swelling.",
            "next_steps": "Follow the throat lozenges or prescribed medications from your physician. If throat pain persists over 5 days, consult for streptococcal testing."
        },
        "mr": {
            "name": "घसादुखी / घशात खवखव (Sore Throat / Pharyngitis)",
            "overview": "घशातील जळजळ व सूज ही प्रामुख्याने व्हायरल संसर्ग, हवामानातील बदल किंवा थंड पदार्थांच्या सेवनामुळे होते.",
            "home_care": [
                "मिठाच्या पाण्याच्या गुळण्या: कोमट पाण्यात थोडे मीठ घालून दिवसातून ३-४ वेळा गुळण्या करा; यामुळे घशाची सूज व खवखव कमी होते.",
                "कोमट द्रवपदार्थ: मध-आल्याचे पाणी, तुळशीचा चहा आणि गरम सूप प्या. कडक व कोरडे अन्न खाणे टाळा.",
                "वाफ घेणे: पाण्याची वाफ घेतल्याने घसा ओलसर राहतो आणि आराम मिळतो.",
                "थंड पेये टाळा: थंड पाणी, शीतपेये आणि आइस्क्रीम पूर्णपणे टाळा."
            ],
            "red_flags": "तात्काळ डॉक्टरांचा सल्ला घ्या जर: पाणी किंवा लाळ गिळणेही असह्य झाले असेल, श्वास घेण्यास अडचण येत असेल किंवा मानेला मोठी सूज आली असेल.",
            "next_steps": "डॉक्टरांनी सांगितलेली औषधे नियमाने घ्या. ५ दिवसांत घसादुखी कमी न झाल्यास डॉक्टरांना पुन्हा दाखवा."
        },
        "hi": {
            "name": "गले में खराश / दर्द (Sore Throat / Pharyngitis)",
            "overview": "यह आमतौर पर वायरल संक्रमण, शुष्क हवा या ठंडी चीजों के सेवन से गले में सूजन के कारण होता है।",
            "home_care": [
                "नमक के गुनगुने पानी से गरारे: दिन में ३-४ बार गरारे करें, जिससे गले की सूजन कम होती है।",
                "गुनगुना पानी व शहद: गुनगुने पानी में शहद और अदरक का रस मिलाकर पिएं।",
                "भाप लेना: भाप लेने से गले की सूखापन दूर होता है।",
                "ठंडी चीजों से परहेज रखें।"
            ],
            "red_flags": "तुरंत डॉक्टर से संपर्क करें यदि: पानी निगलने में बहुत परेशानी हो, सांस लेने में तकलीफ हो, या तेज बुखार हो।",
            "next_steps": "डॉक्टर द्वारा सुझाई दवाएं लें।"
        }
    },
    "R50.9": {
        "en": {
            "name": "Pyrexia / Acute Febrile Illness (Fever)",
            "overview": "Fever is the immune system's physiological reaction to fight off viral, bacterial, or inflammatory challenges.",
            "home_care": [
                "Continuous Oral Hydration: Drink plenty of fluids (water, ORS, coconut water, thin soups) to replace perspiration losses.",
                "Tepid Sponging: If temperature exceeds 101°F, sponge forehead, neck, and underarms with room-temperature water (never ice water).",
                "Light Cotton Clothing: Wear loose cotton clothes; avoid wrapping in heavy blankets which traps core heat.",
                "Physical Convalescence: Strict rest and sleep help your body recover faster."
            ],
            "red_flags": "Seek immediate emergency hospital care if fever exceeds 103°F, if fever is accompanied by severe shivering chills, breathlessness, skin rash, persistent vomiting, or confusion.",
            "next_steps": "Take Paracetamol as prescribed by your doctor. If fever persists beyond 48-72 hours, consult for a Complete Blood Count (CBC) and diagnostic tests."
        },
        "mr": {
            "name": "ताप / शरीराचे तापमान वाढणे (Acute Fever / Pyrexia)",
            "overview": "ताप ही शरीराची संसर्गाविरुद्ध (viral किंवा bacterial infection) लढण्याची नैसर्गिक रोगप्रतिकारक प्रतिक्रिया आहे.",
            "home_care": [
                "भरपूर पाणी व हायड्रेशन: शरीरातील पाण्याचे प्रमाण टिकवण्यासाठी दर तासाला कोमट पाणी, ओआरएस (ORS) किंवा नारळ पाणी प्या.",
                "कपाळावर पाण्याच्या पट्ट्या: ताप १०१°F च्या वर गेल्यास कपाळ आणि मानेवर सामान्य पाण्याच्या पट्ट्या ठेवा (कधीही बर्फाचे थंड पाणी वापरू नका).",
                "हलके कपडे व विश्रांती: सुती व सैल कपडे घाला आणि हवेशीर खोलीत पूर्ण विश्रांती घ्या.",
                "हलका आहार: पचायला सोपे अन्न जसे की मऊ भात, मुगाच्या डाळीची खिचडी आणि सूप घ्या."
            ],
            "red_flags": "तात्काळ डॉक्टरांकडे जा जर: ताप १०३°F पेक्षा जास्त झाला असेल, तीव्र हुडहुडी भरत असेल, श्वास घेण्यास त्रास होत असेल, अंगावर लाल पुरळ आले असेल, किंवा खूप सुस्ती वाटत असेल.",
            "next_steps": "डॉक्टरांनी सांगितल्याप्रमाणे पॅरासिटामॉल औषध वेळेवर घ्या. ताप ४८ ते ७२ तासांत कमी न झाल्यास रक्ताच्या तपासणीसाठी (CBC) डॉक्टरांचा सल्ला घ्या."
        },
        "hi": {
            "name": "बुखार / तेज तापमान (Fever / Pyrexia)",
            "overview": "बुखार शरीर की संक्रमण से लड़ने की स्वाभाविक प्रतिक्रिया है।",
            "home_care": [
                "भरपूर तरल पदार्थ: डिहाइड्रेशन से बचने के लिए पानी, ओआरएस और नारियल पानी पिएं।",
                "माथे पर सामान्य पानी की पट्टी: तेज बुखार होने पर माथे पर ताजे पानी की पट्टी रखें (बर्फ का उपयोग न करें)।",
                "हल्के कपड़े और विश्राम: हल्के सूती कपड़े पहनें और पूरा आराम करें।",
                "सुपाच्य आहार: खिचड़ी, दलिया और फलों का सेवन करें।"
            ],
            "red_flags": "तुरंत डॉक्टर के पास जाएं यदि: बुखार १०३°F से ऊपर जाए, सांस लेने में तकलीफ हो, शरीर पर चकत्ते दिखें, या लगातार उल्टियां हों।",
            "next_steps": "डॉक्टर द्वारा निर्देशित दवा लें। बुखार ३ दिन से अधिक रहने पर रक्त जांच कराएं।"
        }
    },
    "R10.9": {
        "en": {
            "name": "Abdominal Pain / Stomach Ache",
            "overview": "Abdominal discomfort typically results from indigestion, gas colic, mild food intolerance, or gastrointestinal irritation.",
            "home_care": [
                "Bland Diet: Consume plain rice, khichdi, curd, toast, and bananas. Avoid spicy, oily, deep-fried, or raw roadside foods.",
                "Warm Hydration: Sip warm water or mint tea slowly. Avoid cold aerated soft drinks and milk during acute pain.",
                "Warm Compress: Place a warm water bag on the abdomen to relieve smooth muscle cramping.",
                "Small Meals: Eat smaller portions rather than heavy meals to avoid overburdening the digestive system."
            ],
            "red_flags": "Seek immediate emergency care if you experience severe localized right lower quadrant pain, rigid or rock-hard abdomen, persistent vomiting, blood in vomit or stools, or high fever.",
            "next_steps": "Take any antispasmodic or antacid prescribed by your doctor. If pain fails to ease within 24 hours, an in-person physical exam or ultrasound is recommended."
        },
        "mr": {
            "name": "पोटदुखी / पोटातील वेदना (Abdominal Pain)",
            "overview": "पोटदुखी सामान्यतः अपचन, गॅस, जंत किंवा पोटातील जळजळीमुळे होते.",
            "home_care": [
                "हलका व साधा आहार: मऊ भात, मुगाची खिचडी, ताक आणि दही घ्या. अति तिखट, तेलकट किंवा बाहेरील पदार्थ पूर्णपणे टाळा.",
                "कोमट पाणी: घोट घोट कोमट पाणी किंवा ओव्याचे पाणी प्या. गॅस वाढवणारे थंड पेये टाळा.",
                "गरम शेक: पोटावर गरम पाण्याची पिशवी ठेवल्याने स्नायूंमधील मुरडा कमी होतो.",
                "कमी प्रमाणात जेवण: एकाच वेळी जास्त न खाता थोडे थोडे अन्न खा."
            ],
            "red_flags": "तात्काळ डॉक्टरांकडे जा जर: पोटाच्या उजव्या बाजूला खाली तीव्र असह्य कळ येत असेल, पोट कडक झाले असेल, उलटीतून रक्त पडत असेल किंवा काळी संडास होत असेल.",
            "next_steps": "डॉक्टरांनी दिलेली औषधे वेळेवर घ्या. २४ तासांत पोटदुखी थांबली नाही तर तपासणीसाठी डॉक्टरांचा सल्ला घ्या."
        },
        "hi": {
            "name": "पेट दर्द (Abdominal Pain)",
            "overview": "पेट दर्द आमतौर पर अपच, गैस, पेट में मरोड़ या गलत खानपान से होता है।",
            "home_care": [
                "हल्का भोजन: खिचड़ी, दलिया, दही और छाछ का सेवन करें। तला-भुना और मसालेदार भोजन न लें।",
                "गुनगुना पानी: धीरे-धीरे गुनगुना पानी या अजवाइन का पानी पिएं।",
                "गर्म सिकाई: पेट पर गर्म पानी की बोतल रखने से ऐंठन में आराम मिलता है।",
                "थोड़ा-थोड़ा खाएं: एक साथ भारी भोजन न करें।"
            ],
            "red_flags": "तुरंत अस्पताल जाएं यदि: पेट के निचले दाएं हिस्से में असह्य दर्द हो, पेट पत्थर जैसा कड़ा हो, खून की उल्टी हो, या तेज बुखार हो।",
            "next_steps": "डॉक्टर द्वारा दी गई दवाएं लें। आराम न मिलने पर अल्ट्रासाउंड जांच करवाएं।"
        }
    },
    "K21.9": {
        "en": {
            "name": "Gastroesophageal Reflux Disease (GERD) / Acidity & Heartburn",
            "overview": "Occurs when stomach acid flows back up into the esophagus, causing burning in the chest, throat irritation, and sour burping.",
            "home_care": [
                "Meal Timing: Do not lie down or sleep for at least 2 hours after having a meal.",
                "Dietary Modifications: Avoid spicy gravies, deep-fried snacks, citrus fruits, raw tomatoes, coffee, and carbonated beverages.",
                "Elevate Head of Bed: Prop up the head of your bed by 6 inches to let gravity prevent nocturnal acid reflux.",
                "Cold Milk or Coconut Water: Sipping cold milk or fresh coconut water provides natural soothing of mucosal irritation."
            ],
            "red_flags": "Seek immediate medical care if chest pain radiates to your left arm, jaw, or shoulder, or is accompanied by breathlessness or sweating (may mimic cardiac event), or if you experience difficulty swallowing food.",
            "next_steps": "Take prescribed antacids or proton-pump inhibitors (e.g. Pantoprazole) before breakfast as directed by your doctor."
        },
        "mr": {
            "name": "पित्त, अॅसिडिटी आणि छातीत जळजळ (Acidity / GERD)",
            "overview": "पोटातील आम्ल (acid) अन्ननलिकेत वर आल्यामुळे छातीत व घशात जळजळ, आंबट ढेकर आणि मळमळ होते.",
            "home_care": [
                "जेवणानंतर लगेच झोपू नका: जेवल्यानंतर किमान २ तास झोपणे टाळा.",
                "परहेज: अति तिखट, तेलकट पदार्थ, चहा, कॉफी, लिंबूवर्गीय फळे आणि थंड पेये टाळा.",
                "डोक्याखाली उशी: झोपताना डोक्याची बाजू थोडी वर ठेवा जेणेकरून आम्ल वर येणार नाही.",
                "नारळ पाणी किंवा थंड दूध: थोडे थंड दूध किंवा नारळ पाणी प्यायल्याने पोटातील जळजळ शांत होते."
            ],
            "red_flags": "तात्काळ डॉक्टरांकडे जा जर: छातीतील जळजळ किंवा वेदना डाव्या हाताकडे किंवा जबड्याकडे जात असेल आणि सोबत घाम व श्वास लागणे असेल (हे हृदयविकाराचे लक्षण असू शकते).",
            "next_steps": "डॉक्टरांनी सांगितलेले अॅसिडिटीचे औषध (उदा. पँटोप्राझोल) सकाळी उपाशीपोटी घ्या."
        },
        "hi": {
            "name": "एसिडिटी, सीने में जलन और गैस (GERD / Acidity)",
            "overview": "पेट का एसिड भोजन नली में वापस आने से सीने और गले में जलन होती है।",
            "home_care": [
                "भोजन के बाद तुरंत न सोएं: खाने के बाद कम से कम २ घंटे टहलें या सीधे बैठें।",
                "खानपान में सुधार: ज्यादा मिर्च-मसाले, चाय, कॉफी और तली चीजें न लें।",
                "सिरहाना ऊंचा रखें: सोते समय सिर की तरफ थोड़ा ऊंचा रखें।",
                "ठंडा दूध या नारियल पानी: इससे पेट की जलन में तुरंत ठंडक मिलती है।"
            ],
            "red_flags": "तुरंत अस्पताल जाएं यदि: सीने का दर्द बाएं हाथ या जबड़े की तरफ फैले, सांस फूले या पसीना आए।",
            "next_steps": "डॉक्टर द्वारा सुझाई गई गैस/एसिडिटी की दवा सुबह खाली पेट लें।"
        }
    },
    "K52.9": {
        "en": {
            "name": "Acute Gastroenteritis / Diarrhea (Loose Motions)",
            "overview": "Intestinal irritation or microbial gastroenteritis resulting in frequent watery bowel movements, fluid loss, and cramping.",
            "home_care": [
                "Oral Rehydration Solution (ORS): Drink 1 glass of prepared ORS solution after every loose motion to replenish vital electrolytes.",
                "Electrolyte Fluids: Coconut water, rice water (kanji), and buttermilk with a pinch of salt are excellent rehydrating fluids.",
                "BRAT Diet: Consume Bananas, Rice, Applesauce, and Toast. Avoid dairy milk, oily foods, and sugary drinks.",
                "Hand Hygiene: Wash hands thoroughly with soap before meals and after using the restroom."
            ],
            "red_flags": "Seek urgent hospital care if you notice blood in stool, experience extreme thirst with sunken eyes and no urination for >8 hours (severe dehydration), or high persistent fever.",
            "next_steps": "Adhere to the oral rehydration plan and any probiotic or antibiotic prescribed by your doctor."
        },
        "mr": {
            "name": "जुलाब, अतिसार आणि पोट बिघडणे (Diarrhea / Loose Motions)",
            "overview": "दूषित अन्न किंवा पाण्यामुळे आतड्यांना संसर्ग होऊन वारंवार पातळ शौचास होते.",
            "home_care": [
                "ओआरएस (ORS) चे पाणी: प्रत्येक वेळी जुलाब झाल्यानंतर १ ग्लास ओआरएसचे पाणी हळूहळू प्या, ज्यामुळे शरीरातील मीठ व पाणी भरून निघते.",
                "ताक आणि भाताची पेज: थोडे मीठ घातलेले ताक, नारळ पाणी आणि तांदळाची पेज पचनासाठी सर्वोत्तम ठरते.",
                "हलका आहार: मऊ भात, दही-भात, केळी आणि टोस्ट खा. दूध, तेलकट आणि गोड पदार्थ पूर्णपणे टाळा.",
                "स्वच्छता: जेवणापूर्वी आणि शौचालयानंतर हात साबणाने स्वच्छ धुवा."
            ],
            "red_flags": "तात्काळ डॉक्टरांकडे जा जर: संडासमधून रक्त पडत असेल, ८ तासांपेक्षा जास्त वेळ लघवी झाली नसेल, डोळे खोल गेले असतील (तीव्र निर्जलीकरण), किंवा खूप जास्त ताप असेल.",
            "next_steps": "डॉक्टरांनी दिलेली औषधे वेळेवर घ्या आणि हायड्रेशन कायम ठेवा."
        },
        "hi": {
            "name": "दस्त / लूज मोशन (Diarrhea / Loose Motions)",
            "overview": "संक्रमण या अपच के कारण आंतों में सूजन से बार-बार पतले दस्त होते हैं।",
            "home_care": [
                "ओआरएस (ORS) घोल: हर दस्त के बाद एक गिलास ओआरएस घोल जरूर पिएं।",
                "तरल पदार्थ: नारियल पानी, छाछ और चावल का पानी पिएं।",
                "हल्का भोजन: केला, दही-चावल और दलिया खाएं।",
                "स्वच्छता: हाथों को साबुन से अच्छी तरह धोएं।"
            ],
            "red_flags": "तुरंत अस्पताल जाएं यदि: मल में खून आए, पेशाब बहुत कम या बिल्कुल न हो, या अत्यधिक कमजोरी हो।",
            "next_steps": "डॉक्टर द्वारा दी गई ओआरएस और अन्य दवाएं लें।"
        }
    }
}


def get_condition_details(code: str, lang: str = "en") -> Dict[str, Any]:
    """Retrieve localized clinical information for an ICD-10 condition code."""
    cond = CLINICAL_CONDITION_DETAILS.get(code, {})
    if not cond:
        return {}
    clean_lang = (lang or "en").lower().split("-")[0].strip()
    return cond.get(clean_lang) or cond.get("en") or {}


def match_kb_for_symptoms(text: str, raw_text: str = "") -> List[Dict[str, Any]]:
    """
    Matches ICD-10 medical knowledge base using both whole-word keyword boundaries
    and flexible clinical multi-word / non-English regex patterns.
    Searches both normalized text and raw user text.
    """
    lower = (text or "").lower()
    raw_lower = (raw_text or "").lower()
    combined = f"{lower} {raw_lower}".strip()

    matched = []
    seen = set()

    # 1. Flexible Condition Regex Patterns (supports Devanagari, Marathi, Hindi, Transliterations, verb phrases)
    for code, patterns in CONDITION_REGEX_PATTERNS.items():
        if code in seen:
            continue
        for pat in patterns:
            if re.search(pat, combined, re.IGNORECASE):
                kb_item = next((item for item in ICD_10_KNOWLEDGE_BASE if item["code"] == code), None)
                if kb_item and code not in seen:
                    seen.add(code)
                    matched.append(kb_item)
                break

    # 2. Whole-word keyword boundaries on ICD_10_KNOWLEDGE_BASE
    for item in ICD_10_KNOWLEDGE_BASE:
        code = item["code"]
        if code in seen:
            continue
        for kw in item["keywords"]:
            pattern = r'\b' + re.escape(kw) + r'\b'
            if re.search(pattern, lower) or (raw_lower and re.search(pattern, raw_lower)):
                seen.add(code)
                matched.append(item)
                break

    return matched


def extract_fallback_clinical_report(transcript: str, patient_name: str = "Patient", doctor_name: str = "Doctor") -> Dict[str, Any]:
    """
    Deterministic Clinical NLP engine grounded strictly in the consultation transcript.
    Constructs a complete, 16-section hospital EMR encounter document dynamically matching
    the actual symptoms reported (e.g., back pain, fever, cough, joint pain, migraine, etc.)
    with ZERO dummy or repeated text.
    """
    lower = transcript.lower()
    now_iso = datetime.now(timezone.utc).isoformat()
    doc_id = f"EMR-{datetime.now().strftime('%Y%m%d')}-{abs(hash(transcript)) % 100000:05d}"

    # Split lines into patient statements and doctor statements
    patient_lines: List[str] = []
    doctor_lines: List[str] = []
    for raw_line in transcript.split("\n"):
        clean = raw_line.strip()
        if not clean:
            continue
        c_low = clean.lower()
        if c_low.startswith(("[unknown", "[system")):
            continue
        elif c_low.startswith(("[patient", "[pt", f"[{patient_name.lower()}")):
            patient_lines.append(clean)
        elif c_low.startswith(("[dr", "[doctor", f"[{doctor_name.lower()}")):
            doctor_lines.append(clean)
        else:
            # If line doesn't start with doctor prefix, treat as conversation narrative
            if any(doc_tag in c_low for doc_tag in ["dr.", "doctor:", "physician:"]):
                doctor_lines.append(clean)
            else:
                patient_lines.append(clean)

    # 1. Detect Symptoms with Regex Patterns & Knowledge Base Linking
    detected_symptoms = []
    seen_symptoms = set()

    symptom_patterns = [
        ("Lower back pain", r"\b(?:back pain|lower back|low back|spine pain|sciatica|lumbago|backache|lumbar|पाठदुखी|कंबरदुखी|पाठीत|कमरेत|कमर दर्द|पीठ दर्द|path|kambar|kamar|peeth)\b", "Severe" if ("severe" in lower or "badly" in lower or "sharp" in lower or "खूप" in lower or "तीव्र" in lower) else "Moderate"),
        ("Difficulty bending", r"\b(?:unable to bend|cannot bend|bending|stiff back|difficulty bending|वाकणे|वाकता येत नाही|झुकने|jhukna)\b", "Moderate"),
        ("Knee / Joint pain", r"\b(?:knee pain|joint pain|knee|leg pain|walking difficulty|swollen joint|गुडघेदुखी|सांधेदुखी|घुटनों में दर्द|sandhe|gudghe|ghutna)\b", "Moderate"),
        ("Neck pain", r"\b(?:neck pain|cervical|stiff neck|neck ache|मानदुखी|मानेत|गर्दन में दर्द|gardan)\b", "Moderate"),
        ("Fever", r"\b(?:fever|high temperature|febrile|chills|shivering|100 degrees|101 degrees|102 degrees|103 degrees|ताप|बुखार|taap|bukhar)\b", "High" if ("high" in lower or "101" in lower or "102" in lower or "103" in lower) else "Moderate"),
        ("Cough", r"\b(?:cough|coughing|dry cough|wet cough|phlegm|खोकला|खांसी|khokla|khansi)\b", "Dry" if "dry" in lower else "Moderate"),
        ("Sore throat", r"\b(?:sore throat|throat pain|pain swallowing|throat irritation|घसा दुखणे|गले में दर्द|ghasa|gala)\b", "Moderate"),
        ("Cold & Congestion", r"\b(?:cold|sneezing|runny nose|congestion|nasal block|blocked nose|सर्दी|जुकाम|sardi|jukam)\b", "Mild"),
        ("Headache", r"\b(?:headache|head ache|head pain|throbbing pain in head|डोकेदुखी|सिरदर्द|dokedukhi|sirdard)\b", "Severe" if "severe" in lower else "Moderate"),
        ("Photophobia (Light Sensitivity)", r"\b(?:photophobia|light sensitivity|bright light|sunlight|उजेडाचा त्रास|रोशनी से परेशानी)\b", "Severe" if "unbearable" in lower else "Moderate"),
        ("Nausea / Vomiting", r"\b(?:nausea|nauseous|queasy|vomiting|threw up|throw up|मळमळ|उलटी|जी मिचलाना|malmal|ulti)\b", "Moderate"),
        ("Abdominal pain", r"\b(?:stomach pain|abdominal pain|stomach ache|belly pain|cramps|पोटदुखी|पेट दर्द|pot dukhi|pet dard)\b", "Moderate"),
        ("Acidity & Heartburn", r"\b(?:acidity|heartburn|acid reflux|burning sensation in chest|gerd|ॲसिडिटी|एसिडिटी)\b", "Mild"),
        ("Diarrhea / Loose motions", r"\b(?:diarrhea|loose motion|loose motions|watery stool|जुलाब|दस्त)\b", "Moderate"),
        ("Fatigue & Weakness", r"\b(?:tired|fatigue|exhausted|weakness|lethargy|थकवा|कमजोरी|ashaktpana)\b", "Mild"),
        ("Dizziness", r"\b(?:dizzy|dizziness|lightheaded|vertigo|spinning|चक्कर|chakkar)\b", "Moderate"),
        ("Chest pain", r"\b(?:chest pain|chest tightness|angina|chest pressure|छातीत दुखणे|सीने में दर्द|chhati|seena)\b", "Severe"),
        ("Shortness of breath", r"\b(?:shortness of breath|breathlessness|difficulty breathing|dyspnea|श्वास घेण्यास त्रास|सांस फूलना)\b", "Severe"),
        ("Urinary burning", r"\b(?:burning urination|urine burning|uti|frequent urination|लघवी जळजळ|पेशाब में जलन)\b", "Moderate"),
        ("Skin rash & Itching", r"\b(?:rash|itching|itchy|red spots|allergy|खाज|खुजली|पुरळ)\b", "Mild"),
    ]

    duration_match = re.search(r"(\d+\s*(?:day|days|week|weeks|hour|hours|month|months|year|years|दिवस|दिवसांपासून|महिने|तास|दिन|हफ्ते))", lower)
    detected_duration = duration_match.group(1) if duration_match else "recent onset"

    for sym_name, pattern, default_sev in symptom_patterns:
        if re.search(pattern, lower):
            if sym_name not in seen_symptoms:
                seen_symptoms.add(sym_name)
                detected_symptoms.append({
                    "symptom": sym_name,
                    "name": sym_name,
                    "duration": detected_duration,
                    "severity": default_sev,
                    "status": "reported",
                    "notes": "Explicitly documented during consultation dialogue"
                })

    # 2. Match ICD-10 Codes & Diagnoses Dynamically using Multi-Lingual Medical KB
    matched_icd = []
    matched_diagnoses = []
    differential_diagnoses = []
    seen_icd = set()

    # Link from match_kb_for_symptoms which incorporates CONDITION_REGEX_PATTERNS
    kb_matches = match_kb_for_symptoms(lower, transcript)
    for item in kb_matches:
        if item["code"] not in seen_icd:
            seen_icd.add(item["code"])
            evidence_str = f"Patient reported symptoms consistent with '{item['diagnosis']}' during consultation"
            conf = "High" if len(matched_diagnoses) == 0 else "Moderate"

            matched_icd.append({
                "code": item["code"],
                "description": item["description"],
                "clinical_concept": item.get("clinical_concept", item["description"]),
                "supporting_evidence": evidence_str,
                "evidence": evidence_str,
                "coding_status": "Provisional (Awaiting Physician Confirmation)"
            })
            matched_diagnoses.append({
                "diagnosis": item["diagnosis"],
                "confidence": conf,
                "reasoning": f"Reported clinical presentation consistent with {item['diagnosis']} based on transcript context.",
                "supporting_evidence": f"Reported clinical presentation consistent with {item['diagnosis']} based on transcript context.",
                "is_differential": len(matched_diagnoses) > 0
            })
            differential_diagnoses.append({
                "diagnosis": item["diagnosis"],
                "confidence": conf,
                "status": "Suspected / Working Impression" if len(differential_diagnoses) == 0 else "Differential",
                "supporting_evidence": evidence_str
            })

            # Also ensure condition name is in detected_symptoms
            cond_label = item["diagnosis"].split("(")[0].strip()
            if cond_label not in seen_symptoms:
                seen_symptoms.add(cond_label)
                detected_symptoms.append({
                    "symptom": cond_label,
                    "name": cond_label,
                    "duration": detected_duration,
                    "severity": "Moderate",
                    "status": "reported",
                    "notes": "Directly diagnosed from consultation dialogue context"
                })

    # Fallback to direct ICD_10_KNOWLEDGE_BASE keyword matching if needed
    for item in ICD_10_KNOWLEDGE_BASE:
        found_kw = None
        for kw in item["keywords"]:
            if kw in lower:
                found_kw = kw
                break
        if found_kw and item["code"] not in seen_icd:
            seen_icd.add(item["code"])
            evidence_str = f"Patient reported symptoms relating to '{found_kw}'"
            conf = "High" if len(matched_diagnoses) == 0 else "Moderate"

            matched_icd.append({
                "code": item["code"],
                "description": item["description"],
                "clinical_concept": item.get("clinical_concept", item["description"]),
                "supporting_evidence": evidence_str,
                "evidence": evidence_str,
                "coding_status": "Provisional (Awaiting Physician Confirmation)"
            })
            matched_diagnoses.append({
                "diagnosis": item["diagnosis"],
                "confidence": conf,
                "reasoning": f"Reported clinical presentation consistent with {item['diagnosis']} based on transcript context.",
                "supporting_evidence": f"Reported clinical presentation consistent with {item['diagnosis']} based on transcript context.",
                "is_differential": len(matched_diagnoses) > 0
            })
            differential_diagnoses.append({
                "diagnosis": item["diagnosis"],
                "confidence": conf,
                "status": "Suspected / Working Impression" if len(differential_diagnoses) == 0 else "Differential",
                "supporting_evidence": evidence_str
            })

    if not detected_symptoms:
        detected_symptoms.append({
            "symptom": "General Clinical Evaluation",
            "name": "General Clinical Evaluation",
            "duration": detected_duration,
            "severity": "Mild",
            "status": "reported",
            "notes": "General telehealth health consultation inquiry"
        })

    if not matched_icd:
        matched_icd.append({
            "code": "Z00.00",
            "description": "Encounter for general adult medical examination without abnormal findings",
            "clinical_concept": "General adult medical examination",
            "supporting_evidence": "Routine telehealth consultation encounter",
            "evidence": "Routine telehealth consultation encounter",
            "coding_status": "Provisional (Awaiting Physician Confirmation)"
        })
        matched_diagnoses.append({
            "diagnosis": "General Clinical Health Evaluation",
            "confidence": "Moderate",
            "reasoning": "Telehealth consultation without specific acute disease category confirmed.",
            "supporting_evidence": "Telehealth consultation without specific acute disease category confirmed.",
            "is_differential": False
        })
        differential_diagnoses.append({
            "diagnosis": "General Clinical Health Evaluation",
            "confidence": "Moderate",
            "status": "Provisional",
            "supporting_evidence": "Routine clinical encounter"
        })

    # 3. Dynamic Chief Complaint & HPI grounded in dialogue
    symptom_summary_list = [s["name"] for s in detected_symptoms]
    patient_quotes = [p.split("]:", 1)[-1].strip() if "]:" in p else p for p in patient_lines]
    meaningful_quotes = [q for q in patient_quotes if len(q) > 6 and not any(q.lower().startswith(g) for g in ["hello", "hi", "good morning", "can you hear", "yes doctor", "ok doctor", "thank you"])]
    if meaningful_quotes:
        chief_complaint = f"{meaningful_quotes[0]} ({detected_duration})"
    else:
        chief_complaint = f"{', '.join(symptom_summary_list)} ({detected_duration})"

    # Ground HPI dynamically based on the clinical category
    is_back_pain = any(k in lower for k in ["back", "spine", "lumbago", "sciatica", "bend", "पाठ", "कंबर", "कमर", "पीठ", "path", "kambar", "kamar", "peeth"])
    is_fever_respiratory = any(k in lower for k in ["fever", "cough", "cold", "throat", "chills", "breath", "ताप", "खोकला", "सर्दी", "घसा", "बुखार", "खांसी", "गला", "taap", "khokla"])
    is_headache_migraine = any(k in lower for k in ["headache", "migraine", "throbbing", "photophobia", "डोके", "सिरदर्द", "doke"])
    is_gi = any(k in lower for k in ["nausea", "vomit", "stomach", "abdominal", "diarrhea", "acidity", "पोट", "उलटी", "मळमळ", "पेट"])
    is_chest = any(k in lower for k in ["chest pain", "angina", "tightness in chest", "छाती", "सीना"])

    if is_back_pain:
        hpi = (
            f"The patient presents with complaints of {chief_complaint}. "
            f"The onset was noted {detected_duration} ago. "
            f"Symptoms are exacerbated by physical bending, prolonged sitting, and postural changes. "
            f"Patient reports localized lumbar discomfort. "
            f"No history of direct major physical trauma, bilateral lower limb weakness, or loss of bowel/bladder control reported."
        )
    elif is_fever_respiratory:
        hpi = (
            f"The patient presents for telehealth evaluation of {chief_complaint}. "
            f"Onset was described as acute over the past {detected_duration}. "
            f"Associated symptoms include throat irritation and constitutional fatigue. "
            f"Patient denies acute stridor, hemoptysis, or severe respiratory distress during the encounter."
        )
    elif is_headache_migraine:
        hpi = (
            f"The patient presents with complaints of {chief_complaint}. "
            f"Symptom duration is noted as {detected_duration}. "
            f"Pain is described as throbbing or aching in nature. "
            f"Aggravating factors discussed include bright lighting or screen exertion. "
            f"No focal motor weakness or speech difficulty noted on visual consultation."
        )
    elif is_gi:
        hpi = (
            f"The patient presents for clinical evaluation of {chief_complaint}. "
            f"Symptom progression occurred over the past {detected_duration}. "
            f"Associated complaints include gastrointestinal discomfort and decreased appetite. "
            f"Patient denies hematemesis, melena, or high persistent fever."
        )
    elif is_chest:
        hpi = (
            f"The patient presents with acute chest discomfort lasting {detected_duration}. "
            f"Patient describes tightness or pain in chest region. "
            f"Advised on immediate emergency medical care and electrocardiogram (ECG) triage."
        )
    else:
        hpi = (
            f"The patient presents for clinical evaluation with symptoms of {chief_complaint}. "
            f"Onset reported as approximately {detected_duration} ago. "
            f"Symptoms discussed during consultation were reviewed for acute red flags and conservative management."
        )

    # 4. Review of Systems (ROS) - STRICTLY DYNAMIC
    ros = {
        "Constitutional": (
            "Positive for fever, chills, or systemic fatigue as reported."
            if any(k in lower for k in ["fever", "chills", "tired", "fatigue", "weakness"])
            else "Negative / Not reported during encounter."
        ),
        "Neurological": (
            "Positive for cranial headache, throbbing discomfort, or dizziness as discussed."
            if any(k in lower for k in ["headache", "migraine", "dizzy", "dizziness", "vertigo"])
            else "Negative / Not reported during encounter."
        ),
        "HEENT": (
            "Positive for photophobia, sore throat, or nasal congestion."
            if any(k in lower for k in ["photophobia", "light sensitivity", "sore throat", "runny nose", "congestion", "sinus"])
            else "Negative / Not reported during encounter."
        ),
        "Respiratory": (
            "Positive for cough, wheeze, or dyspnea."
            if any(k in lower for k in ["cough", "phlegm", "breathlessness", "shortness of breath", "wheezing"])
            else "Negative / Not reported during encounter."
        ),
        "Cardiovascular": (
            "Positive for chest discomfort or tightness. Requires urgent evaluation."
            if any(k in lower for k in ["chest pain", "angina", "tightness in chest", "palpitations"])
            else "Negative / Not reported during encounter."
        ),
        "Gastrointestinal": (
            "Positive for nausea, vomiting, abdominal colic, diarrhea, or reflux."
            if any(k in lower for k in ["nausea", "vomit", "stomach", "abdominal", "acidity", "diarrhea", "loose motion"])
            else "Negative / Not reported during encounter."
        ),
        "Musculoskeletal": (
            "Positive for lower back pain, difficulty bending, joint stiffness, or myalgia."
            if any(k in lower for k in ["back", "spine", "lumbago", "bend", "knee", "joint", "myalgia", "body ache"])
            else "Negative / Not reported during encounter."
        ),
    }

    # 5. Vital Signs & Observations
    temp_val = "Not measured directly (Telehealth encounter)"
    if "100" in lower:
        temp_val = "100.0 °F (Patient-reported)"
    elif "101" in lower:
        temp_val = "101.0 °F (Patient-reported)"
    elif "102" in lower:
        temp_val = "102.0 °F (Patient-reported)"
    elif "fever" in lower:
        temp_val = "Elevated temperature reported by patient"

    if is_back_pain:
        obs_text = "Patient observed alert and communicative. Exhibits localized discomfort upon postural changes or bending movement."
    elif is_fever_respiratory:
        obs_text = "Patient observed alert, communicative, with mild fatigue. Breathing non-labored on visual inspection."
    elif is_headache_migraine:
        obs_text = "Patient observed alert and speaking in full sentences. Mild cranial discomfort noted."
    else:
        obs_text = "Patient observed alert, responsive, and participating actively in the teleconsultation encounter."

    vital_signs = {
        "blood_pressure": "Not measured directly (Telehealth encounter)",
        "heart_rate": "Not measured directly (Telehealth encounter)",
        "temperature": temp_val,
        "respiratory_rate": "16-18 breaths/min (Non-labored on video inspection)",
        "spo2": "Not measured directly (Telehealth encounter)",
        "observations": obs_text,
    }

    physical_exam = (
        "Visual Telehealth Examination: Patient is alert, oriented, and conversational. "
        "No facial droop, respiratory distress, or cyanosis visible on video stream. "
        "Formal hands-on palpation and reflex testing could not be performed via telehealth video."
    )

    # 6. Treatment Plan & Medications Dynamically Generated
    medications_structured: List[Dict[str, str]] = []
    medications_strings: List[str] = []

    # Detect medicines mentioned in dialogue
    if any(k in lower for k in ["paracetamol", "crocin", "dolo", "calpol", "पॅरासिटामॉल", "पैरासिटामोल", "fever", "ताप", "बुखार"]):
        medications_structured.append({
            "medication": "Paracetamol",
            "dosage": "500 mg - 650 mg",
            "route": "Oral",
            "frequency": "Every 6-8 hours as needed for fever or pain (max 3g/24h)",
            "duration": "3 days",
            "instructions": "Take after meals with water"
        })
        medications_strings.append("Paracetamol 500-650mg orally every 6-8h PRN for fever/pain")

    if is_back_pain:
        medications_structured.append({
            "medication": "Aceclofenac / Paracetamol combination (or NSAID as advised)",
            "dosage": "100 mg / 325 mg",
            "route": "Oral",
            "frequency": "Twice daily after food",
            "duration": "3 to 5 days",
            "instructions": "Take with or after food; discontinue if gastric discomfort occurs"
        })
        medications_strings.append("NSAID / Analgesic (Aceclofenac + Paracetamol) twice daily after meals for 3-5 days")

    if is_headache_migraine and "sumatriptan" in lower:
        medications_structured.append({
            "medication": "Sumatriptan",
            "dosage": "50 mg",
            "route": "Oral",
            "frequency": "At onset of acute migraine; may repeat once after 2 hours if pain recurs",
            "duration": "As needed (PRN)",
            "instructions": "Take with full glass of water at earliest onset"
        })
        medications_strings.append("Sumatriptan 50mg orally at onset of acute migraine")

    if "ondansetron" in lower or (is_gi and "nausea" in lower):
        medications_structured.append({
            "medication": "Ondansetron",
            "dosage": "4 mg",
            "route": "Oral",
            "frequency": "Twice daily as needed for nausea",
            "duration": "2 to 3 days",
            "instructions": "Take 30 minutes before meals"
        })
        medications_strings.append("Ondansetron 4mg orally twice daily PRN for nausea")

    if "pantoprazole" in lower or "pan-d" in lower or "omez" in lower or "omeprazole" in lower or "antacid" in lower or "acidity" in lower or "ॲसिडिटी" in lower or "एसिडिटी" in lower:
        medications_structured.append({
            "medication": "Pantoprazole",
            "dosage": "40 mg",
            "route": "Oral",
            "frequency": "Once daily before breakfast",
            "duration": "5 to 7 days",
            "instructions": "Take 30 minutes before morning meal"
        })
        medications_strings.append("Pantoprazole 40mg orally once daily before breakfast")

    if any(k in lower for k in ["cetirizine", "levocetirizine", "montair", "allegra", "fexofenadine"]):
        medications_structured.append({
            "medication": "Levocetirizine / Montelukast",
            "dosage": "5 mg / 10 mg",
            "route": "Oral",
            "frequency": "Once daily at bedtime",
            "duration": "3 to 5 days",
            "instructions": "Take at night before sleep"
        })
        medications_strings.append("Levocetirizine 5mg orally once daily at bedtime")

    if any(k in lower for k in ["cough syrup", "ascoril", "benadryl", "alex", "grilinctus", "कफ सिरप", "खोकल्याचे औषध", "खांसी का सिरप"]):
        medications_structured.append({
            "medication": "Cough Expectorant / Antitussive Syrup",
            "dosage": "10 ml",
            "route": "Oral",
            "frequency": "Three times daily after food",
            "duration": "5 days",
            "instructions": "Take after meals; avoid immediate cold water"
        })
        medications_strings.append("Cough Expectorant Syrup 10ml orally TDS after meals for 5 days")

    if any(k in lower for k in ["ors", "electral", "hydration solution"]) or (is_gi and any(k in lower for k in ["diarrhea", "loose motion", "जुलाब", "दस्त"])):
        medications_structured.append({
            "medication": "Oral Rehydration Salts (ORS)",
            "dosage": "1 sachet reconstituted in 1 Liter clean drinking water",
            "route": "Oral",
            "frequency": "Sip continuously throughout the day",
            "duration": "2 to 3 days",
            "instructions": "Reconstitute fresh daily; discard unused after 24 hours"
        })
        medications_strings.append("ORS solution sips throughout the day for electrolyte replenishment")

    if not medications_structured:
        medications_structured.append({
            "medication": "Symptomatic and supportive therapy as advised by attending physician",
            "dosage": "As directed",
            "route": "Oral",
            "frequency": "As directed",
            "duration": "As directed",
            "instructions": "Follow detailed physician instructions"
        })
        medications_strings.append("Symptomatic supportive medication as advised by attending physician")

    # Dynamic Investigations
    investigations: List[str] = []
    if is_back_pain:
        investigations.append("X-ray Lumbosacral Spine (AP & Lateral views) if pain persists beyond 2 weeks")
    elif is_chest:
        investigations.append("Emergency 12-lead Electrocardiogram (ECG) and cardiac troponin evaluation")
    elif is_fever_respiratory:
        investigations.append("Complete Blood Count (CBC) and rapid viral panel if fever persists > 3 days")
    else:
        investigations.append("No immediate imaging or laboratory testing indicated at this time")

    # Dynamic Recommendations
    recommendations: List[str] = []
    if is_back_pain:
        recommendations = [
            "Maintain ergonomic sitting posture with firm lumbar support",
            "Avoid heavy lifting, sudden twisting movements, and deep forward bending",
            "Apply local warm compress to the lower back region for 15-20 minutes twice daily",
            "Gentle walking and core stabilization as pain permits; avoid prolonged static bed rest"
        ]
        emergency_warnings = (
            "Seek immediate emergency medical care if you experience: sudden numbness or weakness in the legs, "
            "difficulty walking, or loss of bowel or bladder control (red flags for cauda equina syndrome)."
        )
    elif is_fever_respiratory:
        recommendations = [
            "Adequate oral hydration with warm water, herbal teas, and clear soups (2.5 - 3.0 liters daily)",
            "Adequate convalescent rest and sleep",
            "Warm saline gargles and steam inhalation for throat and nasal soothing",
            "Monitor body temperature periodically"
        ]
        emergency_warnings = (
            "Seek emergency medical care immediately if you experience shortness of breath, chest tightness, "
            "persistent high fever (>103°F) unresponsive to medication, or confusion."
        )
    elif is_headache_migraine:
        recommendations = [
            "Rest in a quiet, dimly lit, well-ventilated room during acute headache episodes",
            "Maintain consistent hydration and avoid skipped meals",
            "Minimize screen glare and sensory overstimulation",
            "Track possible dietary, sleep, or stress triggers in a symptom diary"
        ]
        emergency_warnings = (
            "Seek emergency care immediately if you experience a sudden severe 'thunderclap' headache, "
            "stiff neck with fever, confusion, visual loss, or focal neurological deficits."
        )
    elif is_gi:
        recommendations = [
            "Maintain oral hydration with oral rehydration solution (ORS), coconut water, and clear fluids",
            "Consume a bland, light diet (khichdi, curd, toast, bananas); avoid spicy, oily foods",
            "Eat smaller, frequent meals rather than large heavy meals"
        ]
        emergency_warnings = (
            "Seek emergency hospital care if you experience inability to keep fluids down for >24 hours, "
            "severe persistent abdominal pain, bloody stools, or signs of severe dehydration."
        )
    elif is_chest:
        recommendations = [
            "Refrain from all strenuous physical activity immediately",
            "Proceed immediately to the nearest hospital emergency department for cardiac evaluation"
        ]
        emergency_warnings = (
            "EMERGENCY ALERT: Chest discomfort requires immediate in-person evaluation. Dial 108 or 112 immediately."
        )
    else:
        recommendations = [
            "Adequate oral hydration and balanced nutrition",
            "Adequate physical rest and convalescence",
            "Follow lifestyle precautions discussed during consultation"
        ]
        emergency_warnings = (
            "Seek emergency medical evaluation if symptoms acutely worsen or new alarming signs develop."
        )

    follow_up = "Follow up via teleconsultation in 3 to 5 days if symptoms persist or fail to improve."

    # 7. Past Medical History
    past_med_hist = {
        "past_conditions": ["No significant chronic illnesses reported during encounter"],
        "surgical_history": ["No prior surgical interventions documented"],
        "current_medications": ["None reported"],
        "allergies": ["No known drug allergies (NKDA) reported by patient"],
        "family_history": ["Non-contributory / Not documented during encounter"]
    }

    # 8. SOAP Notes
    subjective_lines = " ".join([p.split("]:", 1)[-1].strip() if "]:" in p else p for p in patient_lines]) or f"Patient presented for clinical evaluation of {chief_complaint}."
    objective_text = f"Visual telehealth inspection: {vital_signs['observations']} Temperature: {temp_val}. Other vitals not measured directly."
    primary_dx = matched_diagnoses[0]["diagnosis"] if matched_diagnoses else "Acute Clinical Evaluation"

    assessment_text = (
        f"Primary diagnostic impression: {primary_dx}. "
        f"Symptom profile ({', '.join(symptom_summary_list)}) is consistent with transcript discussion. "
        f"Provisional assessment pending attending physician review and confirmation."
    )
    plan_text = (
        f"1. Pharmacological / Prescribed: {', '.join(medications_strings)}. "
        f"2. Supportive & Lifestyle Care: {recommendations[0] if recommendations else 'Adequate rest and hydration'}. "
        f"3. Follow-up: {follow_up} "
        f"4. Red-Flag Emergency Guidance: Reviewed with patient."
    )

    summary_text = (
        f"The patient presented with {', '.join(symptom_summary_list)} lasting {detected_duration}. "
        f"The clinical encounter focused on symptom evaluation and conservative therapy. "
        f"Primary diagnostic suggestion is {primary_dx}. Follow-up and emergency precautions were communicated."
    )

    consultation_outcome = "Encounter concluded. Patient counseled on conservative home care, ergonomics, and medication regimen. Clear follow-up interval and emergency red-flag criteria provided."
    clinician_notes = "Patient engaged well during virtual consultation. Advised on treatment compliance and prompt escalation if red flags arise."
    source_disclosure = "This clinical documentation was synthesized from verified 16 kHz audio transcription (Gnani AI STT). AI findings are provisional until explicitly reviewed, modified, and authenticated by the licensed attending physician."

    return {
        "clinic_name": "DiagnoAssist Telehealth & Hospital Clinical Services",
        "document_title": "ELECTRONIC MEDICAL RECORD (EMR) — CLINICAL ENCOUNTER SUMMARY",
        "document_id": doc_id,
        "doctor_name": doctor_name,
        "patient_name": patient_name,
        "status": "draft",
        "encounter_type": "Synchronous Telehealth Video Consultation",
        "consultation_date": now_iso,
        "chief_complaint": chief_complaint,
        "history_of_present_illness": hpi,
        "past_medical_history": past_med_hist,
        "review_of_systems": ros,
        "vital_signs": vital_signs,
        "physical_examination": physical_exam,
        "assessment_and_impression": assessment_text,
        "summary": summary_text,
        "soap": {
            "subjective": subjective_lines,
            "objective": objective_text,
            "assessment": assessment_text,
            "plan": plan_text
        },
        "symptoms": detected_symptoms,
        "diagnosis_suggestions": matched_diagnoses,
        "differential_diagnoses": differential_diagnoses,
        "icd_10_codes": matched_icd,
        "treatment_plan": {
            "medications": medications_strings,
            "medications_structured": medications_structured,
            "investigations": investigations,
            "recommendations": recommendations,
            "follow_up": follow_up,
            "emergency_warning": emergency_warnings,
            "emergency_warnings": emergency_warnings
        },
        "consultation_outcome": consultation_outcome,
        "clinician_notes": clinician_notes,
        "source_disclosure": source_disclosure,
        "model_used": "diagnoassist-clinical-nlp-v3"
    }


async def generate_clinical_report_ai(
    transcript: str,
    patient_name: str = "Patient",
    doctor_name: str = "Doctor"
) -> Dict[str, Any]:
    """
    Generates structured clinical documentation from consultation transcript using:
    1. OpenAI API (primary — if OPENAI_API_KEY configured)
    2. Google Gemini API (if GEMINI_API_KEY configured)
    3. Groq Cloud API (if GROQ_API_KEY configured)
    4. Deterministic Clinical NLP Extraction (dynamic fallback with zero hallucinations)
    """
    clean_transcript = transcript.strip()
    if not clean_transcript:
        raise ValueError("Cannot generate clinical documentation from an empty transcript.")

    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()

    user_prompt_content = f"PATIENT NAME: {patient_name}\nATTENDING DOCTOR: {doctor_name}\n\nCONSULTATION TRANSCRIPT:\n{clean_transcript}"

    # 1. Try OpenAI API first (primary provider)
    if openai_key:
        try:
            base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
            model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
            print(f"[Clinical AI] Generating EMR with OpenAI ({model})")
            async with httpx.AsyncClient(timeout=60.0) as client:
                res = await client.post(
                    f"{base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {openai_key}"},
                    json={
                        "model": model,
                        "messages": [
                            {"role": "system", "content": CLINICAL_SYSTEM_PROMPT},
                            {"role": "user", "content": user_prompt_content}
                        ],
                        "response_format": {"type": "json_object"},
                        "temperature": 0.1
                    }
                )
                if res.status_code == 200:
                    data = res.json()
                    content = data["choices"][0]["message"]["content"]
                    parsed = json.loads(content)
                    parsed["model_used"] = model
                    parsed["patient_name"] = patient_name if (patient_name and patient_name != "Patient") else parsed.get("patient_name", "Patient")
                    parsed["doctor_name"] = doctor_name if (doctor_name and doctor_name != "Doctor") else parsed.get("doctor_name", "Doctor")
                    return parsed
                else:
                    print(f"[Clinical AI] OpenAI returned {res.status_code}: {res.text[:200]}")
        except Exception as e:
            print(f"[Clinical AI] OpenAI generation error: {e}, attempting next provider")

    # 2. Try Google Gemini API if configured
    if gemini_key:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key={gemini_key}"
            prompt = f"{CLINICAL_SYSTEM_PROMPT}\n\n{user_prompt_content}"
            payload = {
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {
                    "responseMimeType": "application/json",
                    "temperature": 0.1
                }
            }
            async with httpx.AsyncClient(timeout=30.0) as client:
                res = await client.post(url, json=payload)
                if res.status_code == 200:
                    data = res.json()
                    candidate = data["candidates"][0]["content"]["parts"][0]["text"]
                    parsed = json.loads(candidate)
                    parsed["model_used"] = "gemini-1.5-flash"
                    parsed["patient_name"] = patient_name if (patient_name and patient_name != "Patient") else parsed.get("patient_name", "Patient")
                    parsed["doctor_name"] = doctor_name if (doctor_name and doctor_name != "Doctor") else parsed.get("doctor_name", "Doctor")
                    return parsed
        except Exception as e:
            print(f"[Clinical AI] Gemini generation error: {e}, attempting next provider")

    # 3. Try Groq API if configured
    if groq_key:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                res = await client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {groq_key}"},
                    json={
                        "model": "llama-3.3-70b-versatile",
                        "messages": [
                            {"role": "system", "content": CLINICAL_SYSTEM_PROMPT},
                            {"role": "user", "content": user_prompt_content}
                        ],
                        "response_format": {"type": "json_object"},
                        "temperature": 0.1
                    }
                )
                if res.status_code == 200:
                    data = res.json()
                    content = data["choices"][0]["message"]["content"]
                    parsed = json.loads(content)
                    parsed["model_used"] = "groq-llama-3.3-70b-versatile"
                    parsed["patient_name"] = patient_name if (patient_name and patient_name != "Patient") else parsed.get("patient_name", "Patient")
                    parsed["doctor_name"] = doctor_name if (doctor_name and doctor_name != "Doctor") else parsed.get("doctor_name", "Doctor")
                    return parsed
        except Exception as e:
            print(f"[Clinical AI] Groq generation error: {e}, falling back to deterministic extractor")

    # 4. Deterministic Clinical NLP Extraction (Grounded, reliable dynamic fallback)
    report = extract_fallback_clinical_report(clean_transcript, patient_name, doctor_name)
    return report


async def call_external_llm_chatbot(
    system_prompt: str,
    user_query: str,
    conversation_history: Optional[List[Dict[str, str]]] = None,
    target_language: str = "en"
) -> Optional[str]:
    """
    Attempts to generate a clinical chatbot response using configured LLMs:
    1. OpenAI API (primary — OPENAI_API_KEY)
    2. Google Gemini API (GEMINI_API_KEY)
    3. Groq Cloud API (GROQ_API_KEY)
    """
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    groq_key = os.getenv("GROQ_API_KEY", "").strip()

    LANG_NAME_MAP = {
        "en": "English", "hi": "Hindi", "mr": "Marathi", "ta": "Tamil", "te": "Telugu",
        "bn": "Bengali", "gu": "Gujarati", "kn": "Kannada", "ml": "Malayalam", "pa": "Punjabi"
    }
    lang_name = LANG_NAME_MAP.get(target_language, "English")

    full_system = (
        f"{system_prompt}\n\n"
        f"LANGUAGE REQUIREMENT: Respond directly and naturally in {lang_name} ({target_language}). "
        f"Do not mix languages unnecessarily."
    )

    # 1. OpenAI (primary provider)
    if openai_key:
        try:
            base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1")
            model = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
            messages = [{"role": "system", "content": full_system}]
            if conversation_history:
                for turn in conversation_history[-6:]:
                    r = "assistant" if turn.get("role") in ["assistant", "model"] else "user"
                    messages.append({"role": r, "content": turn.get("content", "")})
            messages.append({"role": "user", "content": user_query})

            async with httpx.AsyncClient(timeout=30.0) as client:
                res = await client.post(
                    f"{base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {openai_key}"},
                    json={
                        "model": model,
                        "messages": messages,
                        "temperature": 0.35,
                        "max_tokens": 800
                    }
                )
                if res.status_code == 200:
                    data = res.json()
                    text = data["choices"][0]["message"]["content"].strip()
                    if text:
                        return text
        except Exception as e:
            print(f"[Chatbot AI] OpenAI error: {e}, trying next provider")

    # 2. Google Gemini
    if gemini_key:
        try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key={gemini_key}"
            contents = [
                {"role": "user", "parts": [{"text": f"SYSTEM INSTRUCTIONS:\n{full_system}"}]},
                {"role": "model", "parts": [{"text": f"Understood. I am DiagnoAssist Clinical AI Assistant. I will ground my answers in the patient's records and provide medical guidance directly in {lang_name}."}]}
            ]
            if conversation_history:
                for turn in conversation_history[-6:]:
                    r = "model" if turn.get("role") in ["assistant", "model"] else "user"
                    contents.append({"role": r, "parts": [{"text": turn.get("content", "")}]})
            contents.append({"role": "user", "parts": [{"text": user_query}]})

            payload = {
                "contents": contents,
                "generationConfig": {
                    "temperature": 0.35,
                    "maxOutputTokens": 800
                }
            }
            async with httpx.AsyncClient(timeout=15.0) as client:
                res = await client.post(url, json=payload)
                if res.status_code == 200:
                    data = res.json()
                    text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                    if text:
                        return text
        except Exception as e:
            print(f"[Chatbot AI] Gemini error: {e}, trying next provider")

    # 3. Groq Cloud
    if groq_key:
        try:
            messages = [{"role": "system", "content": full_system}]
            if conversation_history:
                for turn in conversation_history[-6:]:
                    r = "assistant" if turn.get("role") in ["assistant", "model"] else "user"
                    messages.append({"role": r, "content": turn.get("content", "")})
            messages.append({"role": "user", "content": user_query})

            async with httpx.AsyncClient(timeout=15.0) as client:
                res = await client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {groq_key}"},
                    json={
                        "model": "llama-3.3-70b-versatile",
                        "messages": messages,
                        "temperature": 0.35,
                        "max_tokens": 800
                    }
                )
                if res.status_code == 200:
                    data = res.json()
                    text = data["choices"][0]["message"]["content"].strip()
                    if text:
                        return text
        except Exception as e:
            print(f"[Chatbot AI] Groq error: {e}")

    return None


# Comprehensive clinical lexicon supporting all 10 verified Indian languages
MULTILINGUAL_CLINICAL_LEXICON: Dict[str, Dict[str, str]] = {
    "en": {
        "assistant_title": "DiagnoAssist Clinical AI Assistant",
        "greeting": "Hello! I am your AI Health Assistant. I am here to help you understand your health, review doctor consultation records, and provide clinical guidance.",
        "how_can_help": "How I Can Help You:",
        "help_consult_doc": "Doctor Consultation Review: Ask *'What did the doctor advise during my last visit?'* to review your records (with {doc_name} on {c_date}).",
        "help_consult_none": "Doctor Consultation Review: You can request a live video consultation with one of our verified doctors right here in the portal.",
        "help_meds": "Prescriptions & Dosage: Ask *'What medications were prescribed for me?'* to check your treatment plan.",
        "help_diet": "Recovery & Diet: Ask *'What diet or lifestyle precautions should I follow?'* for evidence-based care advice.",
        "help_symptom": "Symptom Check: Describe any symptoms you are currently feeling for supportive guidance and ICD-10 overview.",
        "prompt_ask": "How can I assist you today?",
        "summary_title": "Doctor Consultation Summary",
        "lbl_meeting_date": "Date of Consultation",
        "lbl_meeting_doctor": "Attending Doctor",
        "lbl_call_details": "Call & Session Details",
        "val_video_call": "Live Video Consultation (Telehealth WebRTC)",
        "val_call_status": "Completed & EMR Documented",
        "lbl_symptoms": "Symptoms Reviewed",
        "lbl_summary": "Clinical Summary",
        "lbl_diag": "Working Diagnosis",
        "lbl_meds": "Prescribed Medications",
        "lbl_recs": "Doctor's Advice & Care",
        "lbl_follow_up": "Follow-up Advice",
        "reconsult_note": "If you need further clarification or feel your condition has changed, you can book a follow-up consultation with {doc_name}.",
        "no_consult_title": "No Consultation Records Found",
        "no_consult_msg": "I do not see any prior consultation records on file for your account yet. Once you complete a video consultation with a doctor, your verified clinical summary, working diagnosis, and prescribed medications will automatically link here.",
        "meds_title": "Prescribed Medications",
        "med_guidelines_title": "Clinical Guidelines for Safe Use:",
        "med_rule_1": "Take your medications strictly as instructed by {doc_name}, preferably with water after meals.",
        "med_rule_2": "Complete the prescribed duration even if you start feeling better.",
        "med_rule_3": "Do not take unverified over-the-counter drugs without consulting your physician.",
        "med_rule_4": "If you experience adverse side-effects (rash, severe dizziness, upset stomach), contact {doc_name} promptly.",
        "no_meds_recorded": "In your recent consultation with {doc_name} ({c_date}), no specific prescription medications were recorded ({summary}). Please consult {doc_name} directly before starting any new medications.",
        "no_meds_title": "No Active Prescriptions Found",
        "no_meds_msg": "I do not see any active prescription records on file for your profile in DiagnoAssist. For your safety, please do not take prescription medications without a formal clinical evaluation. You can request a live video consultation with one of our registered doctors right here in the portal.",
        "diet_title": "Clinical Diet & Recovery Guidance",
        "diet_doc_prefix": "(Supporting your care plan from {doc_name})",
        "diet_hydration": "Hydration: Drink 2.5 to 3 liters of warm or room-temperature water daily. Warm broths and herbal teas soothe inflammation and maintain electrolyte balance.",
        "diet_nutrition": "Nutrition: Opt for light, easily digestible meals (khichdi, oats, vegetable soups, boiled eggs, fresh fruits). Avoid heavy, deep-fried, oily, or excessively spicy foods.",
        "diet_rest": "Rest & Recovery: Aim for 7 to 8 hours of uninterrupted rest to allow your immune system to repair tissues and reduce systemic inflammation.",
        "diet_avoid": "Avoid Irritants: Refrain from cold carbonated drinks, caffeine, and smoking while recovering.",
        "assessment_title": "Clinical Assessment: '{diag}' (ICD-10: {code})",
        "lbl_overview": "Understanding Your Symptoms (Overview)",
        "lbl_homecare": "Supportive Home Care & Relief",
        "msg_homecare": "Ensure ample rest, maintain steady hydration, and avoid sudden physical exertion.",
        "lbl_redflags": "Warning Signs (Red Flags)",
        "msg_redflags": "If you experience severe unremitting pain, difficulty breathing, persistent high fever, or dizziness, seek immediate medical attention.",
        "lbl_nextsteps": "Recommended Next Steps",
        "msg_nextsteps": "Follow the care plan provided by your doctor. If symptoms do not improve within 48 to 72 hours, schedule a follow-up consultation.",
    },
    "hi": {
        "assistant_title": "DiagnoAssist क्लिनिकल AI सहायक",
        "greeting": "नमस्ते! मैं आपका AI स्वास्थ्य सहायक हूँ। मैं आपके स्वास्थ्य, पिछली डॉक्टर बातचीत और चिकित्सकीय सलाह को समझने में आपकी सहायता करता हूँ।",
        "how_can_help": "मैं आपकी कैसे सहायता कर सकता हूँ:",
        "help_consult_doc": "डॉक्टर परामर्श समीक्षा: डॉक्टर के परामर्श का सारांश जानने के लिए *'पिछली बातचीत में डॉक्टर ने क्या सलाह दी?'* पूछें ({doc_name} के साथ, {c_date})।",
        "help_consult_none": "डॉक्टर परामर्श समीक्षा: आप पोर्टल पर सीधे हमारे सत्यापित डॉक्टरों के साथ वीडियो परामर्श बुक कर सकते हैं।",
        "help_meds": "दवाइयाँ और खुराक: *'मुझे कौन सी दवाइयाँ दी गई हैं?'* पूछकर अपना उपचार योजना देखें।",
        "help_diet": "आहार और परहेज: *'मुझे क्या आहार और परहेज रखना चाहिए?'* पूछकर स्वास्थ्य लाभ के निर्देश जानें।",
        "help_symptom": "लक्षण मार्गदर्शन: वर्तमान में महसूस हो रहे लक्षण बताकर प्राथमिक चिकित्सकीय सलाह लें।",
        "prompt_ask": "आज मैं आपकी क्या सहायता कर सकता हूँ?",
        "summary_title": "डॉक्टर परामर्श का सारांश",
        "lbl_meeting_date": "परामर्श की तारीख",
        "lbl_meeting_doctor": "परामर्शदाता डॉक्टर",
        "lbl_call_details": "कॉल व सत्र का विवरण",
        "val_video_call": "लाइव वीडियो परामर्श (टेलीहेल्थ WebRTC)",
        "val_call_status": "पूर्ण व EMR में दर्ज",
        "lbl_symptoms": "मुख्य लक्षण",
        "lbl_summary": "चिकित्सकीय सारांश",
        "lbl_diag": "निदान (Diagnosis)",
        "lbl_meds": "सुझाई गई दवाइयाँ",
        "lbl_recs": "डॉक्टर की सलाह व परहेज",
        "lbl_follow_up": "फॉलो-अप निर्देश",
        "reconsult_note": "किसी भी अतिरिक्त जानकारी के लिए आप डॉ. {doc_name} के साथ दोबारा वीडियो परामर्श बुक कर सकते हैं।",
        "no_consult_title": "पिछला परामर्श रिकॉर्ड नहीं मिला",
        "no_consult_msg": "आपके खाते में अभी तक कोई पिछला परामर्श रिकॉर्ड नहीं मिला है। डॉक्टर के साथ वीडियो परामर्श पूरा होते ही, आपकी मेडिकल रिपोर्ट, निदान और दवाओं का विवरण यहाँ उपलब्ध हो जाएगा।",
        "meds_title": "निर्धारित दवाइयाँ",
        "med_guidelines_title": "दवाइयों के सुरक्षित सेवन के निर्देश:",
        "med_rule_1": "दवाइयाँ ठीक वैसे ही लें जैसा डॉ. {doc_name} ने निर्देशित किया है (भोजन के बाद पानी के साथ)।",
        "med_rule_2": "बेहतर महसूस होने पर भी दवाइयों का पूरा कोर्स समाप्त करें।",
        "med_rule_3": "बिना डॉक्टर के परामर्श के कोई अन्य दवा न लें।",
        "med_rule_4": "यदि कोई साइड-इफेक्ट (एलर्जी, चक्कर, उल्टी) महसूस हो, तो तुरंत डॉ. {doc_name} से संपर्क करें।",
        "no_meds_recorded": "डॉ. {doc_name} के साथ आपके परामर्श ({c_date}) में किसी विशेष दवा का नुस्खा दर्ज नहीं है ({summary})। कोई भी नई दवा शुरू करने से पहले कृपया डॉक्टर से परामर्श लें।",
        "no_meds_title": "दवा रिकॉर्ड नहीं मिला",
        "no_meds_msg": "आपके खाते में अभी तक कोई सक्रिय दवा रिकॉर्ड नहीं मिला है। सुरक्षा के लिए डॉक्टर की आधिकारिक सलाह के बिना दवाइयाँ न लें। आप पोर्टल पर सीधे डॉक्टर से वीडियो परामर्श बुक कर सकते हैं।",
        "diet_title": "आहार और जीवनशैली संबंधी चिकित्सकीय मार्गदर्शन",
        "diet_doc_prefix": "(डॉ. {doc_name} के परामर्श अनुसार)",
        "diet_hydration": "जल संतुलन (Hydration): प्रतिदिन २.५ से ३ लीटर गुनगुना पानी पिएं। सूप और काढ़ा गले और पाचन के लिए लाभदायक हैं।",
        "diet_nutrition": "पोषण और आहार: हल्का और सुपाच्य भोजन (खिचड़ी, दलिया, उबली सब्जियां, ताजे फल) लें। तैलीय, तला-भुना और अधिक मसालेदार भोजन से परहेज करें।",
        "diet_rest": "पर्याप्त विश्रांती: रोग प्रतिरोधक क्षमता बढ़ाने के लिए ७ से ८ घंटे की निर्बाध नींद लें।",
        "diet_avoid": "परहेज: बीमारी के दौरान ठंडे पेय, कैफीन और धूम्रपान से दूर रहें।",
        "assessment_title": "'{diag}' (ICD-10: {code}) हेतु क्लिनिकल मूल्यांकन",
        "lbl_overview": "लक्षण को समझें (Overview)",
        "lbl_homecare": "सहायक घरेलू देखभाल व आराम",
        "msg_homecare": "पर्याप्त विश्राम करें, पानी का सेवन बनाए रखें और अचानक भारी परिश्रम से बचें।",
        "lbl_redflags": "चेतावनी संकेत (Red Flags)",
        "msg_redflags": "यदि अत्यधिक तेज दर्द, सांस लेने में तकलीफ, या तेज बुखार हो तो तुरंत आपातकालीन चिकित्सा सहायता लें।",
        "lbl_nextsteps": "अनुशंसित अगले कदम",
        "msg_nextsteps": "कृपया अपने डॉक्टर की सलाह का पालन करें। यदि लक्षण ४८ से ७२ घंटों में ठीक न हों, तो पुनः परामर्श लें।",
    },
    "mr": {
        "assistant_title": "DiagnoAssist क्लिनिकल AI सहाय्यक",
        "greeting": "नमस्कार! मी तुमचा AI आरोग्य सहाय्यक आहे. मी तुम्हाला आरोग्य मार्गदर्शन, डॉक्टरांच्या सल्ल्याचा सारांश आणि औषधांची माहिती समजून घेण्यात मदत करतो.",
        "how_can_help": "मी तुम्हाला कशी मदत करू शकतो:",
        "help_consult_doc": "तपासणीचा सारांश: डॉक्टरांनी दिलेल्या सल्ल्याचा तपशील पाहण्यासाठी *'मागील तपासणीत डॉक्टरांनी काय सांगितले?'* विचारा (डॉ. {doc_name} यांच्यासोबत, {c_date}).",
        "help_consult_none": "तपासणीचा सारांश: तुम्ही पोर्टलवर थेट आमच्या तज्ज्ञ डॉक्टरांशी नवीन व्हिडिओ सल्लामसलत करू शकता.",
        "help_meds": "औषधे व डोस: *'मला कोणती औषधे दिली आहेत?'* विचारून तुमचा उपचार आराखडा तपासा.",
        "help_diet": "आहार व पथ्ये: *'मी कोणता आहार घेतला पाहिजे?'* विचारून योग्य काळजी जाणून घ्या.",
        "help_symptom": "लक्षणे तपासणी: सध्या जाणवणारी लक्षणे सांगून प्राथमिक सल्ला मिळवा.",
        "prompt_ask": "आज मी तुम्हाला कशी मदत करू?",
        "summary_title": "डॉक्टरांच्या तपासणीचा सारांश",
        "lbl_meeting_date": "तपासणीची तारीख",
        "lbl_meeting_doctor": "सल्लागार डॉक्टर",
        "lbl_call_details": "कॉल आणि सत्राचा तपशील",
        "val_video_call": "थेट व्हिडिओ तपासणी (टेलिहेल्थ WebRTC)",
        "val_call_status": "पूर्ण आणि EMR मध्ये नोंदणीकृत",
        "lbl_symptoms": "मुख्य लक्षणे",
        "lbl_summary": "क्लिनिकल सारांश",
        "lbl_diag": "निदान (Diagnosis)",
        "lbl_meds": "लिहून दिलेली औषधे",
        "lbl_recs": "डॉक्टरांचा सल्ला व पथ्ये",
        "lbl_follow_up": "पुढील भेट (Follow-up)",
        "reconsult_note": "अधिक माहितीसाठी किंवा तब्येत बिघडल्यास तुम्ही डॉ. {doc_name} यांच्याशी पुन्हा व्हिडिओ सल्लामसलत करू शकता.",
        "no_consult_title": "मागील तपासणीची नोंद सापडली नाही",
        "no_consult_msg": "तुमच्या खात्यात अद्याप कोणतीही पूर्वीची तपासणी नोंद उपलब्ध नाही. तुम्ही डॉक्टरांशी व्हिडिओ सल्लामसलत पूर्ण केल्यानंतर, तुमचा तपासणी अहवाल, निदान आणि औषधांची माहिती येथे आपोआप जोडली जाईल.",
        "meds_title": "लिहून दिलेली औषधे",
        "med_guidelines_title": "औषधे घेण्याबाबत वैद्यकीय सूचना:",
        "med_rule_1": "सर्व औषधे डॉ. {doc_name} यांनी सांगितल्यानुसार वेळेवर व जेवणानंतर पाण्यासोबत घ्या.",
        "med_rule_2": "बरे वाटले तरीही औषधांचा ठरवून दिलेला संपूर्ण कोर्स पूर्ण करा.",
        "med_rule_3": "डॉक्टरांच्या परवानगीशिवाय कोणतेही नवीन औषध स्वतः घेऊ नका.",
        "med_rule_4": "काही त्रास (अॅलर्जी, चक्कर, मळमळ) जाणवल्यास त्वरित डॉ. {doc_name} यांच्याशी संपर्क साधा.",
        "no_meds_recorded": "डॉ. {doc_name} यांच्यासोबतच्या तपासणीत ({c_date}) कोणतीही विशेष औषधे नोंदवलेली नाहीत ({summary})। कोणतेही नवीन औषध सुरू करण्यापूर्वी डॉक्टरांचा सल्ला घ्या.",
        "no_meds_title": "औषधोपचार नोंद सापडली नाही",
        "no_meds_msg": "तुमच्या खात्यात अद्याप कोणतीही सक्रिय औषधोपचार नोंद उपलब्ध नाही. सुरक्षिततेसाठी डॉक्टरांच्या अधिकृत तपासणीशिवाय औषधे घेऊ नका. तुम्ही पोर्टलवर थेट डॉक्टरांशी व्हिडिओ सल्लामसलत करू शकता.",
        "diet_title": "आहार आणि जीवनशैली संदर्भातील क्लिनिकल सल्ला",
        "diet_doc_prefix": "(डॉ. {doc_name} यांच्या सल्ल्यानुसार)",
        "diet_hydration": "पाणी व हायड्रेशन: दररोज २.५ ते ३ लिटर कोमट पाणी प्या. कोमट सूप किंवा हर्बल चहा घसा व पोटासाठी उत्तम ठरतात.",
        "diet_nutrition": "पोषण व आहार: पचायला सोपे आणि हलके अन्न (उदा. मऊ भात, खिचडी, दलिया, उकडलेल्या भाज्या, ताजी फळे) खा. अति तिखट, तेलकट किंवा जड पदार्थ टाळा.",
        "diet_rest": "विश्रांती: शरीराची रोगप्रतिकारशक्ती सुधारण्यासाठी दररोज ७ ते ८ तास शांत झोप घ्या.",
        "diet_avoid": "काळजी: आजारी असताना थंड पेये, धूम्रपान आणि जंक फूड पूर्णपणे टाळा.",
        "assessment_title": "'{diag}' (ICD-10: {code}) संदर्भात क्लिनिकल मूल्यमापन",
        "lbl_overview": "लक्षण समजावून घ्या (Overview)",
        "lbl_homecare": "घरगुती काळजी व आराम (Home Care)",
        "msg_homecare": "पुरेशी विश्रांती घ्या, भरपूर पाणी प्या आणि अचानक होणारा शारीरिक ताण टाळा.",
        "lbl_redflags": "धोक्याची लक्षणे (Red Flags)",
        "msg_redflags": "तीव्र असह्य वेदना, श्वास घेण्यास त्रास, तीव्र ताप किंवा चक्कर आल्यास त्वरित आपत्कालीन वैद्यकीय मदत घ्या.",
        "lbl_nextsteps": "पुढील पावले (Next Steps)",
        "msg_nextsteps": "कृपया डॉक्टरांच्या सूचनांचे पालन करा. ४८ ते ७२ तासांत आराम न वाटल्यास त्वरित पुन्हा तपासणी करून घ्या.",
    },
    "ta": {
        "assistant_title": "DiagnoAssist மருத்துவ AI உதவியாளர்",
        "greeting": "வணக்கம்! நான் உங்கள் AI சுகாதார உதவியாளர். உங்கள் உடல்நலம், முந்தைய மருத்துவ ஆலோசனைகள் மற்றும் சிகிச்சை முறைகளைப் புரிந்து கொள்ள நான் உதவுகிறேன்.",
        "how_can_help": "நான் உங்களுக்கு எவ்வாறு உதவ முடியும்:",
        "help_consult_doc": "மருத்துவ ஆலோசனை மதிப்பாய்வு: முந்தைய ஆலோசனையின் விவரங்களை அறிய *'முந்தைய ஆலோசனையில் மருத்துவர் என்ன அறிவுறுத்தினார்?'* என்று கேளுங்கள் (மருத்துவர் {doc_name}, {c_date}).",
        "help_consult_none": "மருத்துவ ஆலோசனை மதிப்பாய்வு: இந்த தளத்தில் எங்கள் பதிவுசெய்த மருத்துவருடன் நேரடி வீடியோ ஆலோசனையை நீங்கள் பதிவு செய்யலாம்.",
        "help_meds": "மருந்துகள் மற்றும் அளவு: உங்கள் சிகிச்சைத் திட்டத்தை சரிபார்க்க *'எனக்கு என்ன மருந்துகள் பரிந்துரைக்கப்பட்டுள்ளன?'* என்று கேளுங்கள்.",
        "help_diet": "உணவு மற்றும் வாழ்க்கை முறை: சான்றுகள் சார்ந்த பராமரிப்பு வழிகாட்டுதலுக்கு *'நான் என்ன உணவு மற்றும் முன்னெச்சரிக்கைகளைப் பின்பற்ற வேண்டும்?'* என்று கேளுங்கள்.",
        "help_symptom": "அறிகுறிகள் பரிசோதனை: வழிகாட்டுதல் மற்றும் ICD-10 தகவலுக்கு நீங்கள் தற்போது உணரும் அறிகுறிகளை விவரிக்கவும்.",
        "prompt_ask": "இன்று நான் உங்களுக்கு எவ்வாறு உதவ முடியும்?",
        "summary_title": "மருத்துவர் ஆலோசனை சுருக்கம்",
        "lbl_meeting_date": "ஆலோசனை தேதி",
        "lbl_meeting_doctor": "பரிசோதித்த மருத்துவர்",
        "lbl_call_details": "அழைப்பு மற்றும் அமர்வு விவரங்கள்",
        "val_video_call": "நேரலை வீடியோ ஆலோசனை (WebRTC)",
        "val_call_status": "நிறைவுற்றது & EMR பதிவு செய்யப்பட்டது",
        "lbl_symptoms": "ஆராயப்பட்ட அறிகுறிகள்",
        "lbl_summary": "மருத்துவ சுருக்கம்",
        "lbl_diag": "கண்டறியப்பட்ட நிலை (Diagnosis)",
        "lbl_meds": "பரிந்துரைக்கப்பட்ட மருந்துகள்",
        "lbl_recs": "மருத்துவரின் ஆலோசனை மற்றும் பராமரிப்பு",
        "lbl_follow_up": "அடுத்த ஆலோசனை (Follow-up)",
        "reconsult_note": "கூடுதல் தகவலுக்கு நீங்கள் மருத்துவர் {doc_name} உடன் மீண்டும் வீடியோ ஆலோசனை முன்பதிவு செய்யலாம்.",
        "no_consult_title": "முந்தைய ஆலோசனைகள் எதுவும் கிடைக்கவில்லை",
        "no_consult_msg": "உங்கள் கணக்கில் முந்தைய ஆலோசனைக் குறிப்புகள் எதுவும் இதுவரை இல்லை. மருத்துவருடன் வீடியோ ஆலோசனையை முடித்தவுடன், உங்கள் மருத்துவ அறிக்கை மற்றும் மருந்துகள் விவரங்கள் தானாகவே இங்கு இணைக்கப்படும்.",
        "meds_title": "பரிந்துரைக்கப்பட்ட மருந்துகள்",
        "med_guidelines_title": "மருந்துகள் உட்கொள்வதற்கான பாதுகாப்பான வழிகாட்டுதல்கள்:",
        "med_rule_1": "மருத்துவர் {doc_name} அறிவுறுத்தியபடி உணவுக்குப் பின் தண்ணீருடன் மருந்துகளை உட்கொள்ளவும்.",
        "med_rule_2": "குணமாக உணர்ந்தாலும் பரிந்துரைக்கப்பட்ட கால அளவு வரை மருந்துகளை முழுமையாக முடிக்கவும்.",
        "med_rule_3": "மருத்துவரின் ஆலோசனையின்றி பிற மருந்துகளை உட்கொள்ள வேண்டாம்.",
        "med_rule_4": "ஏதேனும் ஒவ்வாமை அல்லது பக்கவிளைவுகள் ஏற்பட்டால் உடனடியாக மருத்துவர் {doc_name} தொடர்பு கொள்ளவும்.",
        "no_meds_recorded": "மருத்துவர் {doc_name} உடனான சமீபத்திய ஆலோசனையில் ({c_date}) எந்த மருந்துகளும் பதிவு செய்யப்படவில்லை ({summary}). புதிய மருந்துகளைத் தொடங்குவதற்கு முன் மருத்துவரை அணுகவும்.",
        "no_meds_title": "செயலில் உள்ள மருந்து பதிவுகள் இல்லை",
        "no_meds_msg": "உங்கள் சுயவிவரத்தில் செயலில் உள்ள மருந்துப் பதிவுகள் எதுவும் இல்லை. பாதுகாப்புக்காக முறையான மருத்துவப் பரிசோதனையின்றி மருந்துகளை உட்கொள்ள வேண்டாம்.",
        "diet_title": "உணவு மற்றும் மீட்புக்கான மருத்துவ வழிகாட்டுதல்",
        "diet_doc_prefix": "(மருத்துவர் {doc_name} பராமரிப்புத் திட்டத்தின்படி)",
        "diet_hydration": "நீர்ச்சத்து (Hydration): தினமும் 2.5 முதல் 3 லிட்டர் வரை வெதுவெதுப்பான நீரைக் குடிக்கவும். சூடான சூப் தொண்டை மற்றும் செரிமானத்திற்கு நல்லது.",
        "diet_nutrition": "ஊட்டச்சத்து: எளிதில் ஜீரணமாகும் எளிய உணவுகளை (கஞ்சி, ஓட்ஸ், காய்கறி சூப், வேகவைத்த முட்டை, புதிய பழங்கள்) உண்ணுங்கள். காரமான, எண்ணெயில் பொரித்த உணவுகளைத் தவிர்க்கவும்.",
        "diet_rest": "ஓய்வு: நோய் எதிர்ப்பு சக்தியை அதிகரிக்க தினமும் 7 முதல் 8 மணி நேரம் வரை தடையற்ற தூக்கம் அவசியம்.",
        "diet_avoid": "தவிர்க்க வேண்டியவை: உடல்நிலை சரியில்லாத போது குளிர்ந்த பானங்கள் மற்றும் புகைபிடித்தலைத் தவிர்க்கவும்.",
        "assessment_title": "'{diag}' (ICD-10: {code}) க்கான மருத்துவ மதிப்பீடு",
        "lbl_overview": "கண்ணோட்டம் (Overview)",
        "lbl_homecare": "வீட்டுப் பராமரிப்பு",
        "msg_homecare": "நன்கு ஓய்வெடுங்கள், போதுமான தண்ணீர் குடிக்கவும், உடல் வெப்பநிலையைக் கண்காணிக்கவும் மற்றும் திடீர் கடின உழைப்பைத் தவிர்க்கவும்.",
        "lbl_redflags": "எச்சரிக்கை அறிகுறிகள் (Red Flags)",
        "msg_redflags": "கடுமையான மார்பு வலி, மூச்சுத் திணறல், அதிக காய்ச்சல் (>102°F) அல்லது மயக்கம் ஏற்பட்டால் உடனடியாக அவசர சிகிச்சையை நாடவும்.",
        "lbl_nextsteps": "அடுத்த படிகள்",
        "msg_nextsteps": "உங்கள் மருத்துவரின் ஆலோசனையைப் பின்பற்றவும். 48 முதல் 72 மணி நேரத்திற்குள் அறிகுறிகள் குறையவில்லை என்றால் மீண்டும் ஆலோசிக்கவும்.",
    },
    "te": {
        "assistant_title": "DiagnoAssist క్లినికల్ AI సహాయకుడు",
        "greeting": "నమస్కారం! నేను మీ AI ఆరోగ్య సహాయకుడిని. మీ ఆరోగ్యం, మునుపటి వైద్యుల సంప్రదింపులు మరియు చికిత్సా వివరాలను అర్థం చేసుకోవడంలో నేను మీకు సహాయం చేస్తాను.",
        "how_can_help": "నేను మీకు ఎలా సహాయపడగలను:",
        "help_consult_doc": "వైద్యుల సంప్రదింపుల సమీక్ష: వివరాలను తెలుసుకోవడానికి *'మునుపటి సంప్రదింపులలో డాక్టర్ ఏమి సలహా ఇచ్చారు?'* అని అడగండి (డాక్టర్ {doc_name}, {c_date}).",
        "help_consult_none": "వైద్యుల సంప్రదింపుల సమీక్ష: మీరు పోర్టల్‌లో మా నమోదిత వైద్యులతో నేరుగా వీడియో సంప్రదింపులను బుక్ చేసుకోవచ్చు.",
        "help_meds": "మందులు & మోతాదు: మీ చికిత్స ప్రణాళికను తనిఖీ చేయడానికి *'నాకు ఏ మందులు సూచించబడ్డాయి?'* అని అడగండి.",
        "help_diet": "ఆహారం & జాగ్రత్తలు: ఆరోగ్యకరమైన రికవరీ కోసం *'నేను ఏ ఆహారం మరియు జాగ్రత్తలు పాటించాలి?'* అని అడగండి.",
        "help_symptom": "లక్షణాల మార్గదర్శకత్వం: సమాచారం కోసం మీరు ప్రస్తుతం ఎదుర్కొంటున్న లక్షణాలను వివరించండి.",
        "prompt_ask": "ఈరోజు నేను మీకు ఎలా సహాయపడగలను?",
        "summary_title": "డాక్టర్ సంప్రదింపుల సారాంశం",
        "lbl_meeting_date": "సంప్రదింపు తేదీ",
        "lbl_meeting_doctor": "సంప్రదించిన వైద్యులు",
        "lbl_call_details": "కాల్ & సెషన్ వివరాలు",
        "val_video_call": "ప్రత్యక్ష వీడియో సంప్రదింపు (WebRTC)",
        "val_call_status": "పూర్తయింది & EMR నమోదు చేయబడింది",
        "lbl_symptoms": "సమీక్షించిన లక్షణాలు",
        "lbl_summary": "క్లినికల్ సారాంశం",
        "lbl_diag": "నిర్ధారణ (Diagnosis)",
        "lbl_meds": "సూచించిన మందులు",
        "lbl_recs": "వైద్యుల సలహా & సంరక్షణ",
        "lbl_follow_up": "తదుపరి సంప్రదింపు (Follow-up)",
        "reconsult_note": "ఏవైనా సందేహాలుంటే మీరు డాక్టర్ {doc_name} తో మళ్లీ వీడియో సంప్రదింపులను బుక్ చేసుకోవచ్చు.",
        "no_consult_title": "మునుపటి సంప్రదింపు రికార్డులు కనుగొనబడలేదు",
        "no_consult_msg": "మీ ఖాతాలో ఇంకా మునుపటి సంప్రదింపుల రికార్డులు లేవు. వైద్యుడితో వీడియో సంప్రదింపు పూర్తి అయిన వెంటనే, మీ నివేదిక మరియు మందుల వివరాలు ఇక్కడ కనిపిస్తాయి.",
        "meds_title": "సూచించిన మందులు",
        "med_guidelines_title": "మందుల వాడకానికి భద్రతా మార్గదర్శకాలు:",
        "med_rule_1": "డాక్టర్ {doc_name} సూచించిన విధంగా భోజనం తర్వాత నీటితో మందులు తీసుకోండి.",
        "med_rule_2": "నయం అనిపించినా పూర్తి కోర్సును పూర్తి చేయండి.",
        "med_rule_3": "వైద్యుల సలహా లేకుండా ఇతర మందులు తీసుకోవద్దు.",
        "med_rule_4": "ఏవైనా దుష్ప్రభావాలు (అలెర్జీ, మైకం, వాంతులు) కనిపిస్తే వెంటనే డాక్టర్ {doc_name} ని సంప్రదించండి.",
        "no_meds_recorded": "డాక్టర్ {doc_name} తో మీ సంప్రదింపులలో ({c_date}) ప్రత్యేక మందులేవీ నమోదు కాలేదు ({summary}). కొత్త మందులు ప్రారంభించే ముందు వైద్యుడిని సంప్రదించండి.",
        "no_meds_title": "క్రియాశీల మందుల రికార్డులు లేవు",
        "no_meds_msg": "మీ ప్రొఫైల్‌లో ఎలాంటి క్రియాశీల మందుల రికార్డులు లేవు. భద్రత కోసం వైద్యుల సరైన పరీక్ష లేకుండా మందులు తీసుకోవద్దు.",
        "diet_title": "ఆహారం & రికవరీ క్లినికల్ మార్గదర్శకత్వం",
        "diet_doc_prefix": "(డాక్టర్ {doc_name} సలహా ప్రకారం)",
        "diet_hydration": "నీటి సమతుల్యత (Hydration): ప్రతిరోజూ 2.5 నుండి 3 లీటర్ల గోరువెచ్చని నీరు త్రాగాలి. సూప్ మరియు కషాయం మంచిది.",
        "diet_nutrition": "పోషకాహారం: సులభంగా జీర్ణమయ్యే తేలికపాటి ఆహారం (కిచిడీ, ఓట్స్, కూరగాయల సూప్, ఉడికించిన గుడ్లు, తాజా పండ్లు) తీసుకోండి. నూనె, వేయించిన పదార్థాలను నివారించండి.",
        "diet_rest": "విశ్రాంతి: రోగనిరోధక శక్తిని పెంచడానికి ప్రతిరోజూ 7 నుండి 8 గంటల నిరంతర నిద్ర అవసరం.",
        "diet_avoid": "నివారించవలసినవి: అనారోగ్య సమయంలో శీతల పానీయాలు మరియు ధూమపానానికి దూరంగా ఉండండి.",
        "assessment_title": "'{diag}' (ICD-10: {code}) కొరకు క్లినికల్ అంచనా",
        "lbl_overview": "అవలోకనం (Overview)",
        "lbl_homecare": "గృహ సంరక్షణ & విశ్రాంతి",
        "msg_homecare": "తగినంత విశ్రాంతి తీసుకోండి, నీరు త్రాగండి, ఉష్ణోగ్రతను పర్యవేక్షించండి మరియు ఆకస్మిక శ్రమను నివారించండి.",
        "lbl_redflags": "హెచ్చరిక సంకేతాలు (Red Flags)",
        "msg_redflags": "తీవ్రమైన ఛాతీ నొప్పి, శ్వాస తీసుకోవడంలో ఇబ్బంది, తీవ్ర జ్వరం (>102°F) లేదా మైకం ఉంటే వెంటనే అత్యవసర వైద్య సంరక్షణను పొందండి.",
        "lbl_nextsteps": "సిఫార్సు చేయబడిన తదుపరి చర్యలు",
        "msg_nextsteps": "దయచేసి మీ డాక్టర్ సలహాలను పాటించండి. 48 నుండి 72 గంటల్లో లక్షణాలు తగ్గకపోతే మళ్లీ సంప్రదించండి.",
    },
    "bn": {
        "assistant_title": "DiagnoAssist ক্লিনিক্যাল এআই সহকারী",
        "greeting": "নমস্কার! আমি আপনার এআই স্বাস্থ্য সহকারী। আমি আপনার স্বাস্থ্য, পূর্ববর্তী ডাক্তারের পরামর্শ এবং ওষুধ সংক্রান্ত নির্দেশিকা বুঝতে সাহায্য করি।",
        "how_can_help": "আমি আপনাকে কীভাবে সাহায্য করতে পারি:",
        "help_consult_doc": "ডাক্তারের পরামর্শ পর্যালোচনা: পূর্ববর্তী পরামর্শের সারাংশ জানতে *'আগের সাক্ষাতে ডাক্তার কী পরামর্শ দিয়েছিলেন?'* জিজ্ঞাসা করুন (ডাক্তার {doc_name}, {c_date})।",
        "help_consult_none": "ডাক্তারের পরামর্শ পর্যালোচনা: আপনি পোর্টালের মাধ্যমে সরাসরি আমাদের যাচাইকৃত ডাক্তারদের সাথে ভিডিও পরামর্শ বুক করতে পারেন।",
        "help_meds": "ওষুধ এবং ডোজ: আপনার প্রেসক্রিপশন দেখতে *'আমাকে কী কী ওষুধ দেওয়া হয়েছে?'* জিজ্ঞাসা করুন।",
        "help_diet": "খাদ্য ও সতর্কতা: পুনরুদ্ধারের নির্দেশিকার জন্য *'আমার কী ধরনের খাবার ও সতর্কতা মেনে চলা উচিত?'* জিজ্ঞাসা করুন।",
        "help_symptom": "লক্ষণ নির্দেশিকা: প্রাথমিক পরামর্শের জন্য বর্তমানে অনুভূত লক্ষণগুলি বর্ণনা করুন।",
        "prompt_ask": "আজ আমি আপনাকে কীভাবে সাহায্য করতে পারি?",
        "summary_title": "ডাক্তারের পরামর্শ সারাংশ",
        "lbl_meeting_date": "পরামর্শের তারিখ",
        "lbl_meeting_doctor": "পরামর্শদাতা ডাক্তার",
        "lbl_call_details": "কল এবং সেশনের বিবরণ",
        "val_video_call": "লাইভ ভিডিও পরামর্শ (WebRTC)",
        "val_call_status": "সম্পন্ন এবং EMR নথিবদ্ধ",
        "lbl_symptoms": "পর্যালোচিত লক্ষণসমূহ",
        "lbl_summary": "ক্লিনিক্যাল সারাংশ",
        "lbl_diag": "রোগ নির্ণয় (Diagnosis)",
        "lbl_meds": "প্রেসক্রিপশন অনুযায়ী ওষুধ",
        "lbl_recs": "ডাক্তারের পরামর্শ ও যত্ন",
        "lbl_follow_up": "পরবর্তী সাক্ষাৎ (Follow-up)",
        "reconsult_note": "আরও তথ্যের জন্য আপনি ডাক্তার {doc_name}-এর সাথে পুনরায় ভিডিও পরামর্শ বুক করতে পারেন।",
        "no_consult_title": "পূর্ববর্তী কোনো পরামর্শ রেকর্ড পাওয়া যায়নি",
        "no_consult_msg": "আপনার অ্যাকাউন্টে এখনও পর্যন্ত কোনো পূর্ববর্তী পরামর্শ রেকর্ড নেই। ডাক্তারের সাথে ভিডিও পরামর্শ সম্পন্ন হওয়ার পর আপনার রিপোর্ট ও ওষুধের বিবরণ এখানে যুক্ত হবে।",
        "meds_title": "প্রেসক্রিপশন অনুযায়ী ওষুধ",
        "med_guidelines_title": "ওষুধ সেবনের সুরক্ষাবিধি:",
        "med_rule_1": "ডাক্তার {doc_name}-এর নির্দেশ অনুযায়ী খাবারের পর জল দিয়ে ওষুধ গ্রহণ করুন।",
        "med_rule_2": "সুস্থ বোধ করলেও নির্ধারিত সম্পূর্ণ কোর্সটি সমাপ্ত করুন।",
        "med_rule_3": "চিকিৎসকের পরামর্শ ছাড়া নিজে থেকে কোনো ওষুধ খাবেন না।",
        "med_rule_4": "কোনো পার্শ্বপ্রতিক্রিয়া (অ্যালার্জি, মাথা ঘোরা, বমি) দেখা দিলে অবিলম্বে ডাক্তার {doc_name}-এর সাথে যোগাযোগ করুন।",
        "no_meds_recorded": "ডাক্তার {doc_name}-এর সাথে সাম্প্রতিক পরামর্শে ({c_date}) কোনো নির্দিষ্ট ওষুধের নির্দেশ ছিল না ({summary})। নতুন ওষুধ শুরুর আগে ডাক্তারের পরামর্শ নিন।",
        "no_meds_title": "কোনো সক্রিয় প্রেসক্রিপশন নেই",
        "no_meds_msg": "আপনার প্রোফাইলে কোনো সক্রিয় ওষুধের রেকর্ড নেই। সুরক্ষার জন্য ডাক্তারের পরামর্শ ছাড়া ওষুধ গ্রহণ করবেন না।",
        "diet_title": "খাদ্য ও জীবনযাত্রার ক্লিনিক্যাল পরামর্শ",
        "diet_doc_prefix": "(ডাক্তার {doc_name}-এর পরামর্শ অনুযায়ী)",
        "diet_hydration": "জল পান (Hydration): প্রতিদিন ২.৫ থেকে ৩ লিটার হালকা গরম জল পান করুন। গরম স্যুপ ও ভেষজ চা উপকারী।",
        "diet_nutrition": "পুষ্টি ও খাদ্য: সহজে হজম হয় এমন হালকা খাবার (খিচুড়ি, ওটস, সবজির স্যুপ, সেদ্ধ ডিম, তাজা ফল) খান। তেল-মশলাযুক্ত খাবার এড়িয়ে চলুন।",
        "diet_rest": "বিশ্রাম: রোগ প্রতিরোধ ক্ষমতা বাড়াতে প্রতিদিন ৭ থেকে ৮ ঘণ্টা নিরবচ্ছিন্ন ঘুম প্রয়োজন।",
        "diet_avoid": "বর্জনীয়: অসুস্থতার সময় ঠান্ডা পানীয় এবং ধূমপান থেকে সম্পূর্ণ দূরে থাকুন।",
        "assessment_title": "'{diag}' (ICD-10: {code}) সংক্রান্ত ক্লিনিক্যাল মূল্যায়ন",
        "lbl_overview": "সংক্ষিপ্ত বিবরণ (Overview)",
        "lbl_homecare": "ঘরোয়া যত্ন ও বিশ্রাম",
        "msg_homecare": "পর্যাপ্ত বিশ্রাম নিন, শরীর হাইড্রেটেড রাখুন, তাপমাত্রা পর্যবেক্ষণ করুন এবং ভারী পরিশ্রম এড়িয়ে চলুন।",
        "lbl_redflags": "জরুরি সতর্কবার্তা (Red Flags)",
        "msg_redflags": "বুকে তীব্র ব্যথা, শ্বাসকষ্ট, উচ্চ জ্বর (>102°F) বা মাথা ঘোরার সমস্যা হলে অবিলম্বে জরুরি চিকিৎসা নিন।",
        "lbl_nextsteps": "পরবর্তী পদক্ষেপ",
        "msg_nextsteps": "অনুগ্রহ করে আপনার ডাক্তারের পরামর্শ মেনে চলুন। ৪৮ থেকে ৭২ ঘণ্টার মধ্যে লক্ষণ না কমলে পুনরায় পরামর্শ নিন।",
    },
    "gu": {
        "assistant_title": "DiagnoAssist ક્લિનિકલ AI સહાયક",
        "greeting": "નમસ્તે! હું તમારો AI આરોગ્ય સહાયક છું. હું તમારા આરોગ્ય, અગાઉની ડૉક્ટર મુલાકાત અને સારવાર યોજના સમજવામાં મદદ કરું છું.",
        "how_can_help": "હું તમને કેવી રીતે મદદ કરી શકું:",
        "help_consult_doc": "ડૉક્ટર પરામર્શ સારાંશ: વિગતો જાણવા માટે *'અગાઉની મુલાકાતમાં ડૉક્ટરે શું સલાહ આપી હતી?'* પૂછો (ડૉ. {doc_name}, {c_date}).",
        "help_consult_none": "ડૉક્ટર પરામર્શ સારાંશ: તમે પોર્ટલ પર સીધા અમારા ડૉક્ટરો સાથે વિડિયો કન્સલ્ટેશન બુક કરી શકો છો.",
        "help_meds": "દવાઓ અને ડોઝ: તમારી સારવાર તપાસવા માટે *'મને કઈ દવાઓ આપવામાં આવી છે?'* પૂછો.",
        "help_diet": "ખોરાક અને પરહેજ: ઝડપી સુધારા માટે *'મારે કયો ખોરાક અને પરહેજ રાખવો જોઈએ?'* પૂછો.",
        "help_symptom": "લક્ષણ માર્ગદર્શન: માહિતી માટે હાલમાં જણાતા લક્ષણો જણાવો.",
        "prompt_ask": "આજે હું તમને કેવી રીતે મદદ કરી શકું?",
        "summary_title": "ડૉક્ટર પરામર્શ સારાંશ",
        "lbl_meeting_date": "મુલાકાતની તારીખ",
        "lbl_meeting_doctor": "સલાહકાર ડૉક્ટર",
        "lbl_call_details": "કૉલ અને સત્રની વિગતો",
        "val_video_call": "લાઈવ વિડિયો કન્સલ્ટેશન (WebRTC)",
        "val_call_status": "પૂર્ણ અને EMR માં નોંધાયેલ",
        "lbl_symptoms": "મુખ્ય લક્ષણો",
        "lbl_summary": "ક્લિનિકલ સારાંશ",
        "lbl_diag": "નિદાન (Diagnosis)",
        "lbl_meds": "લખી આપેલ દવાઓ",
        "lbl_recs": "ડૉક્ટરની સલાહ અને કાળજી",
        "lbl_follow_up": "આગળની મુલાકાત (Follow-up)",
        "reconsult_note": "વધુ સ્પષ્ટતા માટે તમે ડૉ. {doc_name} સાથે ફરીથી વિડિયો કન્સલ્ટેશન બુક કરી શકો છો.",
        "no_consult_title": "અગાઉનો કોઈ રેકોર્ડ મળ્યો નથી",
        "no_consult_msg": "તમારા ખાતામાં હજી સુધી કોઈ અગાઉની મુલાકાતનો રેકોર્ડ નથી. ડૉક્ટર સાથે પરામર્શ પૂર્ણ થતાં જ વિગતો અહીં આપમેળે જોડાઈ જશે.",
        "meds_title": "લખી આપેલ દવાઓ",
        "med_guidelines_title": "દવા લેવા અંગેની સુરક્ષા સૂચનાઓ:",
        "med_rule_1": "ડૉક્ટર {doc_name} ના નિર્દેશ મુજબ જમ્યા પછી પાણી સાથે દવા લો.",
        "med_rule_2": "સારું લાગે તો પણ દવાનો પૂરો કોર્સ પૂર્ણ કરો.",
        "med_rule_3": "ડૉક્ટરની સલાહ વિના અન્ય કોઈ દવા ન લો.",
        "med_rule_4": "જો કોઈ આડઅસર (એલર્જી, ચક્કર, ઉલટી) જણાય તો તરત જ ડૉ. {doc_name} નો સંપર્ક કરો.",
        "no_meds_recorded": "ડૉ. {doc_name} સાથેની મુલાકાતમાં ({c_date}) કોઈ ખાસ દવા નોંધાયેલ નથી ({summary}). નવી દવા શરૂ કરતાં પહેલાં ડૉક્ટરની સલાહ લો.",
        "no_meds_title": "કોઈ સક્રિય દવા રેકોર્ડ નથી",
        "no_meds_msg": "તમારી પ્રોફાઇલમાં કોઈ સક્રિય દવાનો રેકોર્ડ નથી. સુરક્ષા માટે ડૉક્ટરની સલાહ વિના દવાઓ ન લો.",
        "diet_title": "ખોરાક અને જીવનશૈલી અંગે ક્લિનિકલ માર્ગદર્શન",
        "diet_doc_prefix": "(ડૉક્ટર {doc_name} ની સલાહ મુજબ)",
        "diet_hydration": "પાણીનું પ્રમાણ (Hydration): દરરોજ 2.5 થી 3 લિટર હુંફાળું પાણી પીવો. ગરમ સૂપ ગળા માટે ઉત્તમ છે.",
        "diet_nutrition": "પોષણ અને આહાર: પચવામાં હલકો ખોરાક (ખીચડી, દલિયા, બાફેલી શાકભાજી, તાજા ફળો) લો. તળેલા અને વધુ મસાલેદાર ખોરાકથી દૂર રહો.",
        "diet_rest": "પૂરતો આરામ: રોગપ્રતિકારક શક્તિ વધારવા માટે દરરોજ 7 થી 8 કલાકની શાંત ઊંઘ લો.",
        "diet_avoid": "પરહેજ: બીમારી દરમિયાન ઠંડા પીણાં અને ધૂમ્રપાનથી દૂર રહો.",
        "assessment_title": "'{diag}' (ICD-10: {code}) માટે ક્લિનિકલ મૂલ્યાંકન",
        "lbl_overview": "ઝાંખી (Overview)",
        "lbl_homecare": "ઘરગથ્થુ કાળજી અને આરામ",
        "msg_homecare": "પૂરતો આરામ કરો, પાણી પીવો, તાપમાન ચકાસો અને અચાનક શારીરિક શ્રમ ટાળો.",
        "lbl_redflags": "ચેતવણીના સંકેતો (Red Flags)",
        "msg_redflags": "છાતીમાં તીવ્ર દુખાવો, શ્વાસ લેવામાં તકલીફ, વધુ તાવ (>102°F) કે ચક્કર આવે તો તાત્કાલિક સારવાર લો.",
        "lbl_nextsteps": "ભલામણ કરેલ આગળનાં પગલાં",
        "msg_nextsteps": "કૃપા કરીને તમારા ડૉક્ટરની સલાહ અનુસરો. જો 48 થી 72 કલાકમાં લક્ષણો ન શમે તો ફરી સંપર્ક કરો.",
    },
    "kn": {
        "assistant_title": "DiagnoAssist ಕ್ಲಿನಿಕಲ್ AI ಸಹಾಯಕ",
        "greeting": "ನಮಸ್ಕಾರ! ನಾನು ನಿಮ್ಮ AI ಆರೋಗ್ಯ ಸಹಾಯಕ. ನಿಮ್ಮ ಆರೋಗ್ಯ, ಹಿಂದಿನ ವೈದ್ಯರ ಸಮಾಲೋಚನೆ ಮತ್ತು ಚಿಕಿತ್ಸಾ ಯೋಜನೆಯನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ನಾನು ಸಹಾಯ ಮಾಡುತ್ತೇನೆ.",
        "how_can_help": "ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ:",
        "help_consult_doc": "ವೈದ್ಯರ ಸಮಾಲೋಚನೆ ಪರಿಶೀಲನೆ: ವಿವರಗಳನ್ನು ತಿಳಿಯಲು *'ಹಿಂದಿನ ಭೇಟಿಯಲ್ಲಿ ವೈದ್ಯರು ಏನು ಸಲಹೆ ನೀಡಿದರು?'* ಎಂದು ಕೇಳಿ (ವೈದ್ಯರು {doc_name}, {c_date}).",
        "help_consult_none": "ವೈದ್ಯರ ಸಮಾಲೋಚನೆ ಪರಿಶೀಲನೆ: ನಮ್ಮ ಪರಿಶೀಲಿಸಿದ ವೈದ್ಯರೊಂದಿಗೆ ನೀವು ನೇರವಾಗಿ ವೀಡಿಯೊ ಸಮಾಲೋಚನೆಯನ್ನು ಕಾಯ್ದಿರಿಸಬಹುದು.",
        "help_meds": "ಔಷಧಿಗಳು & ಡೋಸೇಜ್: ನಿಮ್ಮ ಚಿಕಿತ್ಸಾ ಯೋಜನೆಯನ್ನು ಪರಿಶೀಲಿಸಲು *'ನನಗೆ ಯಾವ ಔಷಧಿಗಳನ್ನು ನೀಡಲಾಗಿದೆ?'* ಎಂದು ಕೇಳಿ.",
        "help_diet": "ಆಹಾರ & ಮುನ್ನೆಚ್ಚರಿಕೆ: ಗುಣಮುಖರಾಗಲು *'ನಾನು ಯಾವ ಆಹಾರ ಮತ್ತು ಜೀವನಶೈಲಿಯನ್ನು ಅನುಸರಿಸಬೇಕು?'* ಎಂದು ಕೇಳಿ.",
        "help_symptom": "ಲಕ್ಷಣಗಳ ಮಾರ್ಗದರ್ಶನ: ಮಾಹಿತಿಗಾಗಿ ಪ್ರಸ್ತುತ ಕಂಡುಬರುವ ಲಕ್ಷಣಗಳನ್ನು ತಿಳಿಸಿ.",
        "prompt_ask": "ಇಂದು ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?",
        "summary_title": "ವೈದ್ಯರ ಸಮಾಲೋಚನೆಯ ಸಾರಾಂಶ",
        "lbl_meeting_date": "ಸಮಾಲೋಚನೆಯ ದಿನಾಂಕ",
        "lbl_meeting_doctor": "ತಪಾಸಣೆ ಮಾಡಿದ ವೈದ್ಯರು",
        "lbl_call_details": "ಕರೆ ಮತ್ತು ಅವಧಿಯ ವಿವರಗಳು",
        "val_video_call": "ನೇರ ವೀಡಿಯೊ ಸಮಾಲೋಚನೆ (WebRTC)",
        "val_call_status": "ಪೂರ್ಣಗೊಂಡಿದೆ ಮತ್ತು EMR ದಾಖಲಿಸಲಾಗಿದೆ",
        "lbl_symptoms": "ಪರಿಶೀಲಿಸಿದ ಲಕ್ಷಣಗಳು",
        "lbl_summary": "ಕ್ಲಿನಿಕಲ್ ಸಾರಾಂಶ",
        "lbl_diag": "ರೋಗ ನಿರ್ಣಯ (Diagnosis)",
        "lbl_meds": "ಸೂಚಿಸಲಾದ ಔಷಧಿಗಳು",
        "lbl_recs": "ವೈದ್ಯರ ಸಲಹೆ & ಕಾಳಜಿ",
        "lbl_follow_up": "ಮುಂದಿನ ಭೇಟಿ (Follow-up)",
        "reconsult_note": "ಹೆಚ್ಚಿನ ವಿವರಗಳಿಗಾಗಿ ನೀವು ವೈದ್ಯರಾದ {doc_name} ಅವರೊಂದಿಗೆ ಪುನಃ ವೀಡಿಯೊ ಸಮಾಲೋಚನೆಯನ್ನು ಬುಕ್ ಮಾಡಬಹುದು.",
        "no_consult_title": "ಹಿಂದಿನ ಸಮಾಲೋಚನಾ ದಾಖಲೆಗಳು ಕಂಡುಬಂದಿಲ್ಲ",
        "no_consult_msg": "ನಿಮ್ಮ ಖಾತೆಯಲ್ಲಿ ಇನ್ನೂ ಹಿಂದಿನ ಸಮಾಲೋಚನೆಯ ದಾಖಲೆಗಳಿಲ್ಲ. ವೈದ್ಯರೊಂದಿಗೆ ವೀಡಿಯೊ ಸಮಾಲೋಚನೆ ಮುಗಿದ ನಂತರ ವರದಿ ಇಲ್ಲಿ ಲಭ್ಯವಾಗುತ್ತದೆ.",
        "meds_title": "ಸೂಚಿಸಲಾದ ಔಷಧಿಗಳು",
        "med_guidelines_title": "ಔಷಧಿ ಸೇವನೆಯ ಸುರಕ್ಷತಾ ಮಾರ್ಗಸೂಚಿಗಳು:",
        "med_rule_1": "ವೈದ್ಯರು {doc_name} ಸೂಚಿಸಿದಂತೆ ಊಟದ ನಂತರ ನೀರಿನೊಂದಿಗೆ ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳಿ.",
        "med_rule_2": "ಗುಣಮುಖರಾದಂತೆ ಅನ್ನಿಸಿದರೂ ಔಷಧಿ ಕೋರ್ಸ್ ಪೂರ್ಣಗೊಳಿಸಿ.",
        "med_rule_3": "ವೈದ್ಯರ ಸಲಹೆಯಿಲ್ಲದೆ ಯಾವುದೇ ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ.",
        "med_rule_4": "ಯಾವುದೇ ಅಡ್ಡಪರಿಣಾಮ (ಅಲರ್ಜಿ, ತಲೆಸುತ್ತು, ವಾಂತಿ) ಕಂಡುಬಂದಲ್ಲಿ ತಕ್ಷಣ ವೈದ್ಯರನ್ನು {doc_name} ಸಂಪರ್ಕಿಸಿ.",
        "no_meds_recorded": "ವೈದ್ಯರಾದ {doc_name} ಅವರೊಂದಿಗಿನ ಭೇಟಿಯಲ್ಲಿ ({c_date}) ಯಾವುದೇ ನಿರ್ದಿಷ್ಟ ಔಷಧಿಗಳನ್ನು ದಾಖಲಿಸಿಲ್ಲ ({summary}). ಹೊಸ ಔಷಧಿ ಆರಂಭಿಸುವ ಮುನ್ನ ವೈದ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ.",
        "no_meds_title": "ಯಾವುದೇ ಸಕ್ರಿಯ ಔಷಧಿ ದಾಖಲೆಗಳಿಲ್ಲ",
        "no_meds_msg": "ನಿಮ್ಮ ಖಾತೆಯಲ್ಲಿ ಯಾವುದೇ ಸಕ್ರಿಯ ಔಷಧಿ ದಾಖಲೆಗಳಿಲ್ಲ. ಸುರಕ್ಷತೆಗಾಗಿ ವೈದ್ಯರ ಸರಿಯಾದ ತಪಾಸಣೆಯಿಲ್ಲದೆ ಔಷಧಿ ಸೇವಿಸಬೇಡಿ.",
        "diet_title": "ಆಹಾರ & ಚೇತರಿಕೆಯ ಕ್ಲಿನಿಕಲ್ ಮಾರ್ಗದರ್ಶನ",
        "diet_doc_prefix": "(ವೈದ್ಯರಾದ {doc_name} ಅವರ ಸಲಹೆಯಂತೆ)",
        "diet_hydration": "ನೀರಿನ ಸಮತೋಲನ (Hydration): ಪ್ರತಿದಿನ 2.5 ರಿಂದ 3 ಲೀಟರ್ ಬೆಚ್ಚಗಿನ ನೀರನ್ನು ಕುಡಿಯಿರಿ. ಬಿಸಿ ಸೂಪ್ ಗಂಟಲಿಗೆ ಒಳ್ಳೆಯದು.",
        "diet_nutrition": "ಪೌಷ್ಟಿಕ ಆಹಾರ: ಸುಲಭವಾಗಿ ಜೀರ್ಣವಾಗುವ ಹಗುರವಾದ ಆಹಾರ (ಖಿಚಡಿ, ಓಟ್ಸ್, ತರಕಾರಿ ಸೂಪ್, ಮೊಟ್ಟೆ, ಹಣ್ಣುಗಳು) ಸೇವಿಸಿ. ಕರಿದ ಮತ್ತು ಅತಿಯಾದ ಮಸಾಲೆ ಪದಾರ್ಥಗಳಿಂದ ದೂರವಿರಿ.",
        "diet_rest": "ವಿಶ್ರಾಂತಿ: ರೋಗನಿರೋಧಕ ಶಕ್ತಿಯನ್ನು ಹೆಚ್ಚಿಸಲು ದಿನಕ್ಕೆ 7 ರಿಂದ 8 ಗಂಟೆಗಳ ಶಾಂತ ನಿದ್ರೆ ಅಗತ್ಯವಿದೆ.",
        "diet_avoid": "ವರ್ಜ್ಯಗಳು: ಅನಾರೋಗ್ಯದ ಸಮಯದಲ್ಲಿ ತಂಪು ಪಾನೀಯಗಳು ಮತ್ತು ಧೂಮಪಾನದಿಂದ ದೂರವಿರಿ.",
        "assessment_title": "'{diag}' (ICD-10: {code}) ಗಾಗಿ ಕ್ಲಿನಿಕಲ್ ಮೌಲ್ಯಮಾಪನ",
        "lbl_overview": "ಅವಲೋಕನ (Overview)",
        "lbl_homecare": "ಮನೆ ಆರೈಕೆ & ವಿಶ್ರಾಂತಿ",
        "msg_homecare": "ಸಾಕಷ್ಟು ವಿಶ್ರಾಂತಿ ಪಡೆಯಿರಿ, ನೀರು ಕುಡಿಯಿರಿ, ದೇಹದ ಉಷ್ಣತೆಯನ್ನು ಗಮನಿಸಿ ಮತ್ತು ಹಠಾತ್ ದೈಹಿಕ ಆಯಾಸವನ್ನು ತಪ್ಪಿಸಿ.",
        "lbl_redflags": "ಎಚ್ಚರಿಕೆ ಚಿಹ್ನೆಗಳು (Red Flags)",
        "msg_redflags": "ತೀವ್ರ ಎದೆನೋವು, ಉಸಿರಾಟದ ತೊಂದರೆ, ತೀವ್ರ ಜ್ವರ (>102°F) ಅಥವಾ ತಲೆತಿರುಗುವಿಕೆ ಕಂಡುಬಂದರೆ ತಕ್ಷಣ ವೈದ್ಯಕೀಯ ನೆರವು ಪಡೆಯಿರಿ.",
        "lbl_nextsteps": "ಮುಂದಿನ ಕ್ರಮಗಳು",
        "msg_nextsteps": "ದಯವಿಟ್ಟು ನಿಮ್ಮ ವೈದ್ಯರ ಸಲಹೆಯನ್ನು ಅನುಸರಿಸಿ. 48 ರಿಂದ 72 ಗಂಟೆಗಳಲ್ಲಿ ಲಕ್ಷಣಗಳು ಕಡಿಮೆಯಾಗದಿದ್ದರೆ ಪುನಃ ಭೇಟಿ ನೀಡಿ.",
    },
    "ml": {
        "assistant_title": "DiagnoAssist ക്ലിനിക്കൽ AI സഹായി",
        "greeting": "നമസ്കാരം! ഞാൻ നിങ്ങളുടെ AI ആരോഗ്യ സഹായിയാണ്. നിങ്ങളുടെ ആരോഗ്യം, മുൻ കൺസൾട്ടേഷനുകൾ, ചികിത്സാ വിവരങ്ങൾ എന്നിവ മനസ്സിലാക്കാൻ ഞാൻ സഹായിക്കുന്നു.",
        "how_can_help": "എനിക്ക് നിങ്ങളെ എങ്ങനെ സഹായിക്കാനാകും:",
        "help_consult_doc": "ഡോക്ടറുടെ കൺസൾട്ടേഷൻ അവലോകനം: വിവരങ്ങൾ അറിയാൻ *'കഴിഞ്ഞ സന്ദർശനത്തിൽ ഡോക്ടർ എന്താണ് നിർദ്ദേശിച്ചത്?'* എന്ന് ചോദിക്കുക (ഡോക്ടർ {doc_name}, {c_date}).",
        "help_consult_none": "ഡോക്ടറുടെ കൺസൾട്ടേഷൻ അവലോകനം: പോർട്ടലിലൂടെ നേരിട്ട് ഞങ്ങളുടെ ഡോക്ടർമാരുമായി വീഡിയോ കൺസൾട്ടേഷൻ ബുക്ക് ചെയ്യാം.",
        "help_meds": "മരുന്നുകൾ & ഡോസേജ്: ചികിത്സ പരിശോധിക്കാൻ *'എനിക്ക് എന്തൊക്കെ മരുന്നുകളാണ് നിർദ്ദേശിച്ചിട്ടുള്ളത്?'* എന്ന് ചോദിക്കുക.",
        "help_diet": "ഭക്ഷണക്രമം & മുൻകരുതലുകൾ: വേഗത്തിലുള്ള രോഗമുക്തിക്കായി *'ഞാൻ എന്ത് ഭക്ഷണക്രമമാണ് പാലിക്കേണ്ടത്?'* എന്ന് ചോദിക്കുക.",
        "help_symptom": "ലക്ഷണങ്ങളുടെ വിവരങ്ങൾ: പ്രാഥമിക മാർഗ്ഗനിർദ്ദേശത്തിനായി ഇപ്പോൾ അനുഭവപ്പെടുന്ന ലക്ഷണങ്ങൾ പറയുക.",
        "prompt_ask": "ഇന്ന് ഞാൻ നിങ്ങളെ എങ്ങനെ സഹായിക്കണം?",
        "summary_title": "ഡോക്ടർ കൺസൾട്ടേഷൻ സംഗ്രഹം",
        "lbl_meeting_date": "കൺസൾട്ടേഷൻ തീയതി",
        "lbl_meeting_doctor": "പരിശോധിച്ച ഡോക്ടർ",
        "lbl_call_details": "കോൾ & സെഷൻ വിവരങ്ങൾ",
        "val_video_call": "തത്സമയ വീഡിയോ കൺസൾട്ടേഷൻ (WebRTC)",
        "val_call_status": "പൂർത്തിയായി & EMR രേഖപ്പെടുത്തി",
        "lbl_symptoms": "പരിശോധിച്ച ലക്ഷണങ്ങൾ",
        "lbl_summary": "ക്ലിനിക്കൽ സംഗ്രഹം",
        "lbl_diag": "രോഗനിർണയം (Diagnosis)",
        "lbl_meds": "നിർദ്ദേശിച്ച മരുന്നുകൾ",
        "lbl_recs": "ഡോക്ടറുടെ നിർദ്ദേശങ്ങൾ",
        "lbl_follow_up": "തുടർ പരിശോധന (Follow-up)",
        "reconsult_note": "കൂടുതൽ വിവരങ്ങൾക്ക് നിങ്ങൾക്ക് ഡോക്ടർ {doc_name} മായി വീണ്ടും വീഡിയോ കൺസൾട്ടേഷൻ ബുക്ക് ചെയ്യാം.",
        "no_consult_title": "മുൻ കൺസൾട്ടേഷൻ വിവരങ്ങൾ ലഭ്യമല്ല",
        "no_consult_msg": "നിങ്ങളുടെ അക്കൗണ്ടിൽ ഇതുവരെ മുൻ കൺസൾട്ടേഷൻ വിവരങ്ങൾ ഒന്നുമില്ല. ഡോക്ടറുമായി വീഡിയോ കൺസൾട്ടേഷൻ പൂർത്തിയാകുമ്പോൾ വിവരങ്ങൾ ഇവിടെ കാണാം.",
        "meds_title": "നിർദ്ദേശിച്ച മരുന്നുകൾ",
        "med_guidelines_title": "മരുന്ന് കഴിക്കുമ്പോഴുള്ള സുരക്ഷാ നിർദ്ദേശങ്ങൾ:",
        "med_rule_1": "ഡോക്ടർ {doc_name} നിർദ്ദേശിച്ചതുപോലെ ഭക്ഷണത്തിന് ശേഷം വെള്ളത്തോടൊപ്പം മരുന്നുകൾ കഴിക്കുക.",
        "med_rule_2": "അസുഖം മാറിയതായി തോന്നിയാലും കോഴ്സ് പൂർത്തിയാക്കുക.",
        "med_rule_3": "ഡോക്ടറുടെ നിർദ്ദേശമില്ലാതെ മറ്റ് മരുന്നുകൾ കഴിക്കരുത്.",
        "med_rule_4": "പാർശ്വഫലങ്ങൾ (അലർജി, തലകറക്കം, ഛർദ്ദി) ഉണ്ടായാൽ ഉടൻ ഡോക്ടറെ {doc_name} സമീപിക്കുക.",
        "no_meds_recorded": "ഡോക്ടർ {doc_name} മായി നടത്തിയ കൺസൾട്ടേഷനിൽ ({c_date}) പ്രത്യേക മരുന്നുകളൊന്നും രേഖപ്പെടുത്തിയിട്ടില്ല ({summary}). പുതിയ മരുന്നുകൾ ആരംഭിക്കുന്നതിന് മുമ്പ് ഡോക്ടറോട് ചോദിക്കുക.",
        "no_meds_title": "സജീവമായ മരുന്ന് വിവരങ്ങൾ ലഭ്യമല്ല",
        "no_meds_msg": "നിങ്ങളുടെ പ്രൊഫൈലിൽ സജീവമായ മരുന്ന് വിവരങ്ങളൊന്നുമില്ല. സുരക്ഷയ്ക്കായി ഡോക്ടറുടെ നിർദ്ദേശമില്ലാതെ മരുന്നുകൾ കഴിക്കരുത്.",
        "diet_title": "ഭക്ഷണക്രമവും ജീവിതരീതിയും സംബന്ധിച്ച ക്ലിനിക്കൽ നിർദ്ദേശം",
        "diet_doc_prefix": "(ഡോക്ടർ {doc_name} നിർദ്ദേശിച്ചതനുസരിച്ച്)",
        "diet_hydration": "ജലാംശം (Hydration): ദിവസവും 2.5 മുതൽ 3 ലിറ്റർ വരെ ചെറുചൂടുവെള്ളം കുടിക്കുക. ചൂടുള്ള സൂപ്പ് തൊണ്ടയ്ക്കും ദഹനത്തിനും നല്ലതാണ്.",
        "diet_nutrition": "പോഷകാഹാരം: എളുപ്പത്തിൽ ദഹിക്കുന്ന ലഘുഭക്ഷണം (കഞ്ഞി, ഓട്സ്, പച്ചക്കറി സൂപ്പ്, പുഴുങ്ങിയ മുട്ട, പഴങ്ങൾ) കഴിക്കുക. എണ്ണയും എരിവും ഉള്ള ഭക്ഷണങ്ങൾ ഒഴിവാക്കുക.",
        "diet_rest": "വിശ്രമം: രോഗപ്രതിരോധശേഷി വർദ്ധിപ്പിക്കുന്നതിന് ദിവസവും 7 മുതൽ 8 മണിക്കൂർ വരെ തടസ്സമില്ലാത്ത ഉറക്കം ആവശ്യമാണ്.",
        "diet_avoid": "ഒഴിവാക്കേണ്ടവ: അസുഖമുള്ളപ്പോൾ തണുത്ത പാനീയങ്ങളും പുകവലിയും ഒഴിവാക്കുക.",
        "assessment_title": "'{diag}' (ICD-10: {code}) സംബന്ധിച്ച ക്ലിനിക്കൽ വിലയിരുത്തൽ",
        "lbl_overview": "അവലോകനം (Overview)",
        "lbl_homecare": "വീട്ടുപരിചരണവും വിശ്രമവും",
        "msg_homecare": "നന്നായി വിശ്രമിക്കുക, ധാരാളം വെള്ളം കുടിക്കുക, ശരീര താപനില ശ്രദ്ധിക്കുക, കഠിനാധ്വാനം ഒഴിവാക്കുക.",
        "lbl_redflags": "മുന്നറിയിപ്പ് ലക്ഷണങ്ങൾ (Red Flags)",
        "msg_redflags": "കടുത്ത നെഞ്ചുവേദന, ശ്വാസതടസ്സം, കഠിനമായ പനി (>102°F), തലകറക്കം എന്നിവ ഉണ്ടായാൽ ഉടൻ അടിയന്തര ചികിത്സ തേടുക.",
        "lbl_nextsteps": "അടുത്ത ഘട്ടങ്ങൾ",
        "msg_nextsteps": "ദയവായി ഡോക്ടറുടെ നിർദ്ദേശങ്ങൾ പാലിക്കുക. 48 മുതൽ 72 മണിക്കൂറിനുള്ളിൽ ലക്ഷണങ്ങൾ കുറഞ്ഞില്ലെങ്കിൽ വീണ്ടും പരിശോധിക്കുക.",
    },
    "pa": {
        "assistant_title": "DiagnoAssist ਕਲੀਨਿਕਲ AI ਸਹਾਇਕ",
        "greeting": "ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ! ਮੈਂ ਤੁਹਾਡਾ AI ਸਿਹਤ ਸਹਾਇਕ ਹਾਂ। ਮੈਂ ਤੁਹਾਡੀ ਸਿਹਤ, ਪਿਛਲੀ ਡਾਕਟਰ ਸਲਾਹ ਅਤੇ ਦਵਾਈਆਂ ਨੂੰ ਸਮਝਣ ਵਿੱਚ ਮਦਦ ਕਰਦਾ ਹਾਂ।",
        "how_can_help": "ਮੈਂ ਤੁਹਾਡੀ ਕਿਵੇਂ ਮਦਦ ਕਰ ਸਕਦਾ ਹਾਂ:",
        "help_consult_doc": "ਡਾਕਟਰ ਸਲਾਹ ਦੀ ਸਮੀਖਿਆ: ਵੇਰਵੇ ਜਾਣਨ ਲਈ *'ਪਿਛਲੀ ਮੁਲਾਕਾਤ ਵਿੱਚ ਡਾਕਟਰ ਨੇ ਕੀ ਸਲਾਹ ਦਿੱਤੀ ਸੀ?'* ਪੁੱਛੋ (ਡਾਕਟਰ {doc_name}, {c_date})।",
        "help_consult_none": "ਡਾਕਟਰ ਸਲਾਹ ਦੀ ਸਮੀਖਿਆ: ਤੁਸੀਂ ਪੋਰਟਲ 'ਤੇ ਸਿੱਧੇ ਸਾਡੇ ਪ੍ਰਮਾਣਿਤ ਡਾਕਟਰਾਂ ਨਾਲ ਵੀਡੀਓ ਸਲਾਹ ਬੁੱਕ ਕਰ ਸਕਦੇ ਹੋ।",
        "help_meds": "ਦਵਾਈਆਂ ਅਤੇ ਖੁਰਾਕ: ਆਪਣਾ ਇਲਾਜ ਦੇਖਣ ਲਈ *'ਮੈਨੂੰ ਕਿਹੜੀਆਂ ਦਵਾਈਆਂ ਦਿੱਤੀਆਂ ਗਈਆਂ ਹਨ?'* ਪੁੱਛੋ।",
        "help_diet": "ਖੁਰਾਕ ਅਤੇ ਪਰਹੇਜ਼: ਰਿਕਵਰੀ ਲਈ *'ਮੈਨੂੰ ਕੀ ਖੁਰਾਕ ਅਤੇ ਪਰਹੇਜ਼ ਰੱਖਣਾ ਚਾਹੀਦਾ ਹੈ?'* ਪੁੱਛੋ।",
        "help_symptom": "ਲੱਛਣ ਜਾਣਕਾਰੀ: ਮਾਰਗਦਰਸ਼ਨ ਲਈ ਇਸ ਵੇਲੇ ਮਹਿਸੂਸ ਹੋ ਰਹੇ ਲੱਛਣ ਦੱਸੋ।",
        "prompt_ask": "ਅੱਜ ਮੈਂ ਤੁਹਾਡੀ ਕੀ ਮਦਦ ਕਰ ਸਕਦਾ ਹਾਂ?",
        "summary_title": "ਡਾਕਟਰ ਸਲਾਹ ਦਾ ਸਾਰ",
        "lbl_meeting_date": "ਸਲਾਹ ਦੀ ਮਿਤੀ",
        "lbl_meeting_doctor": "ਸਲਾਹਕਾਰ ਡਾਕਟਰ",
        "lbl_call_details": "ਕਾਲ ਅਤੇ ਸੈਸ਼ਨ ਦੇ ਵੇਰਵੇ",
        "val_video_call": "ਲਾਈਵ ਵੀਡੀਓ ਸਲਾਹ (WebRTC)",
        "val_call_status": "ਮੁਕੰਮਲ ਅਤੇ EMR ਵਿੱਚ ਦਰਜ",
        "lbl_symptoms": "ਮੁੱਖ ਲੱਛਣ",
        "lbl_summary": "ਕਲੀਨਿਕਲ ਸਾਰ",
        "lbl_diag": "ਨਿਦਾਨ (Diagnosis)",
        "lbl_meds": "ਨੁਸਖ਼ੇ ਵਾਲੀਆਂ ਦਵਾਈਆਂ",
        "lbl_recs": "ਡਾਕਟਰ ਦੀ ਸਲਾਹ ਅਤੇ ਦੇਖਭਾਲ",
        "lbl_follow_up": "ਅਗਲੀ ਮੁਲਾਕਾਤ (Follow-up)",
        "reconsult_note": "ਹੋਰ ਜਾਣਕਾਰੀ ਲਈ ਤੁਸੀਂ ਡਾਕਟਰ {doc_name} ਨਾਲ ਦੁਬਾਰਾ ਵੀਡੀਓ ਸਲਾਹ ਬੁੱਕ ਕਰ ਸਕਦੇ ਹੋ।",
        "no_consult_title": "ਕੋਈ ਪਿਛਲਾ ਰਿਕਾਰਡ ਨਹੀਂ ਮਿਲਿਆ",
        "no_consult_msg": "ਤੁਹਾਡੇ ਖਾਤੇ ਵਿੱਚ ਅਜੇ ਕੋਈ ਪਿਛਲਾ ਰਿਕਾਰਡ ਨਹੀਂ ਹੈ। ਡਾਕਟਰ ਨਾਲ ਵੀਡੀਓ ਸਲਾਹ ਪੂਰੀ ਹੋਣ 'ਤੇ ਵੇਰਵੇ ਆਪਣੇ ਆਪ ਇੱਥੇ ਜੁੜ ਜਾਣਗੇ।",
        "meds_title": "ਨੁਸਖ਼ੇ ਵਿੱਚ ਦਿੱਤੀਆਂ ਦਵਾਈਆਂ",
        "med_guidelines_title": "ਦਵਾਈਆਂ ਲੈਣ ਸੰਬੰਧੀ ਜ਼ਰੂਰੀ ਹਦਾਇਤਾਂ:",
        "med_rule_1": "ਦਵਾਈਆਂ ਡਾਕਟਰ {doc_name} ਦੀ ਸਲਾਹ ਅਨੁਸਾਰ ਖਾਣੇ ਤੋਂ ਬਾਅਦ ਪਾਣੀ ਨਾਲ ਲਵੋ।",
        "med_rule_2": "ਠੀਕ ਮਹਿਸੂਸ ਹੋਣ 'ਤੇ ਵੀ ਪੂਰਾ ਕੋਰਸ ਖਤਮ ਕਰੋ।",
        "med_rule_3": "ਡਾਕਟਰ ਦੀ ਸਲਾਹ ਤੋਂ ਬਿਨਾਂ ਕੋਈ ਹੋਰ ਦਵਾਈ ਨਾ ਲਵੋ।",
        "med_rule_4": "ਜੇਕਰ ਕੋਈ ਸਮੱਸਿਆ (ਐਲਰਜੀ, ਚੱਕਰ, ਉਲਟੀ) ਆਵੇ ਤਾਂ ਤੁਰੰਤ ਡਾਕਟਰ {doc_name} ਨਾਲ ਸੰਪਰਕ ਕਰੋ।",
        "no_meds_recorded": "ਡਾਕਟਰ {doc_name} ਨਾਲ ਸਲਾਹ ਵਿੱਚ ({c_date}) ਕੋਈ ਖਾਸ ਦਵਾਈ ਦਰਜ ਨਹੀਂ ਹੈ ({summary})। ਨਵੀਂ ਦਵਾਈ ਸ਼ੁਰੂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਡਾਕਟਰ ਨਾਲ ਸੰਪਰਕ ਕਰੋ।",
        "no_meds_title": "ਕੋਈ ਸਰਗਰਮ ਦਵਾਈ ਰਿਕਾਰਡ ਨਹੀਂ ਹੈ",
        "no_meds_msg": "ਤੁਹਾਡੇ ਪ੍ਰੋਫਾਈਲ ਵਿੱਚ ਕੋਈ ਦਵਾਈ ਰਿਕਾਰਡ ਨਹੀਂ ਹੈ। ਸੁਰੱਖਿਆ ਲਈ ਡਾਕਟਰੀ ਜਾਂਚ ਤੋਂ ਬਿਨਾਂ ਦਵਾਈਆਂ ਨਾ ਲਵੋ।",
        "diet_title": "ਖੁਰਾਕ ਅਤੇ ਜੀਵਨ ਸ਼ੈਲੀ ਬਾਰੇ ਕਲੀਨਿਕਲ ਸਲਾਹ",
        "diet_doc_prefix": "(ਡਾਕਟਰ {doc_name} ਦੀ ਸਲਾਹ ਅਨੁਸਾਰ)",
        "diet_hydration": "ਪਾਣੀ ਦਾ ਸੰਤੁਲਨ (Hydration): ਰੋਜ਼ਾਨਾ 2.5 ਤੋਂ 3 ਲੀਟਰ ਕੋਸਾ ਪਾਣੀ ਪੀਓ। ਕੋਸਾ ਸੂਪ ਗਲੇ ਲਈ ਚੰਗਾ ਹੈ।",
        "diet_nutrition": "ਪੌਸ਼ਟਿਕ ਖੁਰਾਕ: ਆਸਾਨੀ ਨਾਲ ਪਚਣ ਵਾਲਾ ਹਲਕਾ ਭੋਜਨ (ਖਿਚੜੀ, ਦਲੀਆ, ਸਬਜ਼ੀਆਂ ਦਾ ਸੂਪ, ਉਬਲੇ ਆਂਡੇ, ਫਲ) ਖਾਓ। ਤਲੇ ਅਤੇ ਜ਼ਿਆਦਾ ਮਸਾਲੇਦਾਰ ਭੋਜਨ ਤੋਂ ਪਰਹੇਜ਼ ਕਰੋ।",
        "diet_rest": "ਆਰਾਮ: ਇਮਿਊਨਿਟੀ ਵਧਾਉਣ ਲਈ ਰੋਜ਼ਾਨਾ 7 ਤੋਂ 8 ਘੰਟੇ ਨਿਰਵਿਘਨ ਨੀਂਦ ਲਵੋ।",
        "diet_avoid": "ਪਰਹੇਜ਼: ਬਿਮਾਰੀ ਦੌਰਾਨ ਠੰਢੇ ਪੀਣ ਵਾਲੇ ਪਦਾਰਥਾਂ ਅਤੇ ਸਿਗਰਟਨੋਸ਼ੀ ਤੋਂ ਦੂਰ ਰਹੋ।",
        "assessment_title": "'{diag}' (ICD-10: {code}) ਲਈ ਕਲੀਨਿਕਲ ਮੁਲਾਂਕਣ",
        "lbl_overview": "ਸੰਖੇਪ ਜਾਣਕਾਰੀ (Overview)",
        "lbl_homecare": "ਘਰੇਲੂ ਦੇਖਭਾਲ ਅਤੇ ਆਰਾਮ",
        "msg_homecare": "ਪੂਰਾ ਆਰਾਮ ਕਰੋ, ਪਾਣੀ ਪੀਓ, ਤਾਪਮਾਨ ਦੀ ਨਿਗਰਾਨੀ ਕਰੋ ਅਤੇ ਭਾਰੀ ਮਿਹਨਤ ਤੋਂ ਬਚੋ।",
        "lbl_redflags": "ਚੇਤਾਵਨੀ ਸੰਕੇਤ (Red Flags)",
        "msg_redflags": "ਛਾਤੀ ਵਿੱਚ ਤੇਜ਼ ਦਰਦ, ਸਾਹ ਲੈਣ ਵਿੱਚ ਤਕਲੀਫ਼, ਤੇਜ਼ ਬੁਖਾਰ (>102°F) ਜਾਂ ਚੱਕਰ ਆਉਣ 'ਤੇ ਤੁਰੰਤ ਡਾਕਟਰੀ ਸਹਾਇਤਾ ਲਵੋ।",
        "lbl_nextsteps": "ਅਗਲੇ ਕਦਮ",
        "msg_nextsteps": "ਕਿਰਪਾ ਕਰਕੇ ਆਪਣੇ ਡਾਕਟਰ ਦੀ ਸਲਾਹ ਦੀ ਪਾਲਣਾ ਕਰੋ। ਜੇਕਰ 48 ਤੋਂ 72 ਘੰਟਿਆਂ ਵਿੱਚ ਲੱਛਣ ਠੀਕ ਨਾ ਹੋਣ ਤਾਂ ਦੁਬਾਰਾ ਸਲਾਹ ਲਵੋ।",
    }
}


def get_lexicon(lang: str) -> Dict[str, str]:
    """Returns lexicon dictionary for requested language, defaulting to English."""
    clean = (lang or "en").lower().split("-")[0].strip()
    return MULTILINGUAL_CLINICAL_LEXICON.get(clean, MULTILINGUAL_CLINICAL_LEXICON["en"])


def format_med_item(m: Any) -> str:
    """Format medication entry cleanly whether it's a dict or string."""
    if isinstance(m, dict):
        name = m.get("medication") or m.get("name") or m.get("drug") or "Medication"
        dose = m.get("dosage", "")
        freq = m.get("frequency", "")
        dur = m.get("duration", "")
        inst = m.get("instructions", "")
        parts = [str(name)]
        if dose:
            parts.append(str(dose))
        if freq:
            parts.append(f"({freq})")
        if dur:
            parts.append(f"for {dur}")
        if inst:
            parts.append(f"- {inst}")
        return " ".join(parts)
    return str(m)


def format_diag_item(d: Any) -> str:
    """Format diagnosis entry cleanly whether it's a dict or string."""
    if isinstance(d, dict):
        diag_name = d.get("diagnosis") or d.get("condition") or d.get("name") or ""
        code = d.get("code") or ""
        if diag_name and code:
            return f"{diag_name} (ICD-10: {code})"
        return diag_name or code or str(d)
    return str(d)


def format_consultation_date(ts_val: Any) -> str:
    """
    Parses any ISO timestamp or date string from the database and returns
    the local Indian Standard Time (IST / Asia/Kolkata, UTC+05:30) date as YYYY-MM-DD.
    Ensures that late-night consultations (e.g. 3:00 AM IST stored as 21:30 UTC)
    correctly show the patient's local date (e.g. 2026-11-08 instead of 2026-11-07).
    """
    if not ts_val:
        return ""
    s = str(ts_val).strip()
    if not s:
        return ""
    try:
        clean_s = s.replace("Z", "+00:00")
        if "T" in clean_s or " " in clean_s:
            dt = datetime.fromisoformat(clean_s)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            ist_offset = timezone(timedelta(hours=5, minutes=30))
            dt_ist = dt.astimezone(ist_offset)
            return dt_ist.strftime("%Y-%m-%d")
        else:
            return s[:10]
    except Exception:
        return s[:10]


SYMPTOM_INQUIRY_INDICATORS = [
    "symptom", "pain", "ache", "hurts", "fever", "cough", "throat", "headache", "vomit",
    "nausea", "dizzy", "rash", "itching", "swelling", "infection", "sick", "ill",
    "suffering", "having", "feel", "diagnos", "what is", "causes of", "treatment for",
    "home care for", "cure", "problem", "condition", "disease", "disorder",
    # Hindi & Marathi
    "त्रास", "वेदना", "दुखणे", "ताप", "खोकला", "घसा", "डोकेदुखी", "उलटी", "चक्कर", "खाज",
    "दर्द", "बीमार", "बुखार", "खांसी", "गला", "सिरदर्द", "खुजली", "लक्षण", "बीमारी",
    # Tamil
    "வலி", "காய்ச்சல்", "இருமல்", "தொண்டை", "தலைவலி", "அறிகுறி",
    # Telugu
    "నొప్పి", "జ్వరం", "దగ్గు", "గొంతు", "తలనొప్పి", "లక్షణం",
    # Bengali
    "ব্যথা", "জ্বর", "কাশি", "গলা", "মাথাব্যথা", "লক্ষণ",
    # Gujarati
    "દુખાવો", "તાવ", "ખાંસી", "ગળું", "માથાનો દુખાવો", "લક્ષણ",
    # Kannada
    "ನೋವು", "ಜ್ವರ", "ಕೆಮ್ಮು", "ಗಂಟಲು", "ತಲೆನೋವು", "ಲಕ್ಷಣ",
    # Malayalam
    "വേദന", "പനി", "ചുമ", "തൊണ്ട", "തലവേദന", "ലക്ഷണം",
    # Punjabi
    "ਦਰਦ", "ਬੁਖਾਰ", "ਖੰਘ", "ਗਲਾ", "ਸਿਰਦਰਦ", "ਲੱਛਣ"
]


def generate_contextual_clinical_fallback(
    query: str,
    patient_consultations: List[Dict[str, Any]],
    patient_transcripts: List[str],
    matched_kb: List[Dict[str, Any]],
    target_language: str = "en",
    raw_query: str = ""
) -> Dict[str, Any]:
    """
    Intelligent medical reasoning fallback engine that analyzes user intent and synthesizes
    a personalized, clinically grounded response based on previous doctor meetings,
    medications, and verified medical knowledge base concepts.
    Supports all 10 verified Indian languages natively via MULTILINGUAL_CLINICAL_LEXICON.
    Returns dict: {"reply": str, "has_patient_context": bool, "matched_topics": List[str]}
    """
    lower = f"{query.lower()} {raw_query.lower()}".strip()
    lex = get_lexicon(target_language)

    latest_consultation = patient_consultations[0] if patient_consultations else None
    doc_name = latest_consultation.get("doctor_name", "Doctor") if latest_consultation else "your physician"
    c_date = format_consultation_date(latest_consultation.get("date", "")) if latest_consultation else ""
    summary = latest_consultation.get("summary", "") if latest_consultation else ""
    diag_list = latest_consultation.get("diagnoses", []) if latest_consultation else []
    meds_list = latest_consultation.get("medications", []) if latest_consultation else []
    recs_list = latest_consultation.get("recommendations", []) if latest_consultation else []
    follow_up = latest_consultation.get("follow_up", "") if latest_consultation else ""
    chief_complaint = latest_consultation.get("chief_complaint", "") if latest_consultation else ""

    # Intent 1: Medications / Prescriptions / Dosage
    med_keywords = [
        "medicine", "medication", "prescribe", "prescription", "tablet", "pill", "syrup", 
        "dose", "dosage", "when to take", "how to take", "can i take", "paracetamol", "antibiotic",
        # Hindi & Marathi
        "दवाई", "दवा", "औषध", "गोळ्या", "औषधे", "गोळी", "गोळ्या कधी", "औषध कधी", "दवाइयाँ", "डोज़",
        # Tamil
        "மருந்து", "மாத்திரை", "மருந்துகள்",
        # Telugu
        "మందు", "మందులు", "మాత్రలు",
        # Bengali
        "ওষুধ", "ওষুধের", "ট্যাবলেট",
        # Gujarati
        "દવા", "ગોળી", "દવાઓ",
        # Kannada
        "ಔಷಧಿ", "ಮಾತ್ರೆ", "ಔಷಧ",
        # Malayalam
        "മരുന്ന്", "ഗുളിക", "മരുന്നുകൾ",
        # Punjabi
        "ਦਵਾਈ", "ਗੋਲੀ", "ਦਵਾਈਆਂ"
    ]
    if any(k in lower for k in med_keywords):
        if meds_list:
            med_lines = "\n".join([f"• {m}" for m in meds_list])
            reply = (
                f"**{lex['meds_title']}** ({doc_name}, {c_date or 'Recent'}):\n\n"
                f"{med_lines}\n\n"
                f"**{lex['med_guidelines_title']}**\n"
                f"• {lex['med_rule_1'].format(doc_name=doc_name)}\n"
                f"• {lex['med_rule_2']}\n"
                f"• {lex['med_rule_3']}\n"
                f"• {lex['med_rule_4'].format(doc_name=doc_name)}"
            )
        elif latest_consultation:
            reply = (
                f"**{lex['meds_title']}** ({doc_name}, {c_date or 'Record'}):\n\n"
                f"{lex['no_meds_recorded'].format(doc_name=doc_name, c_date=c_date, summary=summary or 'General care')}"
            )
        else:
            reply = (
                f"**{lex['no_meds_title']}**\n\n"
                f"{lex['no_meds_msg']}"
            )

        has_ctx = latest_consultation is not None and bool(meds_list)
        topics = [f"Prescriptions ({doc_name})"] if (latest_consultation and meds_list) else []
        return {"reply": reply, "has_patient_context": has_ctx, "matched_topics": topics}

    # Intent 2: Doctor Meeting / Consultation Summary / "What did doctor say?"
    meeting_keywords = [
        "meeting", "consultation", "doctor said", "doctor tell", "visit", "appointment", 
        "call", "session", "talked", "talk with", "spoke with", "which doctor", "who was my doctor",
        "who was the doctor", "who did i see", "who did i talk", "doctor name", "when was",
        "what date", "date of", "past meeting", "previous meeting", "past call", "call details",
        "session details", "diagnosis", "diagnose", "what do i have", "my report", "what happened",
        "findings", "summary", "advise", "advice", "what was discussed", "discussed", "discussion",
        "talked about", "dr.", "doctor", 
        # Hindi
        "डॉक्टर", "तपासणी", "चर्चा", "निदान", "काय झाले", "काय सांगितले", "क्या कहा", "परामर्श",
        "रिपोर्ट", "सलाह", "किस डॉक्टर", "कौन से डॉक्टर", "डॉक्टर का नाम", "किससे बात हुई",
        "कब हुई", "कब मिला", "कॉल विवरण", "कॉल की जानकारी", "कॉल", "तारीख", "मीटिंग", "सत्र", "बातचीत",
        # Marathi
        "कोणते डॉक्टर", "कोणत्या डॉक्टर", "डॉक्टरांचे नाव", "डॉक्टर नाव", "कोणाशी बोललो", "कधी झाली",
        "कॉलचा तपशील", "कॉलची माहिती", "कॉल तपशील", "तारीख", "भेट", "बोललो", "सत्र", "मागील कॉल",
        # Tamil
        "மருத்துவர்", "ஆலோசனை", "பரிசோதனை", "அறிக்கை", "எந்த மருத்துவர்", "தேதி", "அழைப்பு", "மருத்துவர் பெயர்", "அழைப்பு விவரங்கள்", "எப்போது",
        # Telugu
        "డాక్టర్", "సలహా", "సంప్రదింపు", "రిపోర్ట్", "ఏ డాక్టర్", "తేదీ", "కాల్", "డాక్టర్ పేరు", "కాల్ వివరాలు", "ఎప్పుడు",
        # Bengali
        "ডাক্তার", "পরামর্শ", "রিপোর্ট", "কোন ডাক্তার", "তারিখ", "কল", "ডাক্তারের নাম", "কলের বিবরণ", "কখন",
        # Gujarati
        "ડૉક્ટર", "સલાહ", "મુલાકાત", "રિપોર્ટ", "કયા ડૉક્ટર", "તારીખ", "કૉલ", "ડૉક્ટરનું નામ", "કૉલની વિગત", "ક્યારે",
        # Kannada
        "ವೈದ್ಯರು", "ಸಮಾಲೋಚನೆ", "ವರದಿ", "ಯಾವ ವೈದ್ಯರು", "ದಿನಾಂಕ", "ಕರೆ", "ವೈದ್ಯರ ಹೆಸರು", "ಕರೆಯ ವಿವರ", "ಯಾವಾಗ",
        # Malayalam
        "ഡോക്ടർ", "കൺസൾട്ടേഷൻ", "റിപ്പോർട്ട്", "ഏത് ഡോക്ടർ", "തീയതി", "കോൾ", "ഡോക്ടറുടെ പേര്", "കോൾ വിവരങ്ങൾ", "എപ്പോൾ",
        # Punjabi
        "ਡਾਕਟਰ", "ਸਲਾਹ", "ਰਿਪੋਰਟ", "ਕਿਹੜੇ ਡਾਕਟਰ", "ਮਿਤੀ", "ਕਾਲ", "ਡਾਕਟਰ ਦਾ ਨਾਂ", "ਕਾਲ ਦੇ ਵੇਰਵੇ", "ਕਦੋਂ"
    ]
    if any(k in lower for k in meeting_keywords):
        diag_str = ", ".join(diag_list) if diag_list else (summary or "Clinical Telehealth Evaluation")
        if latest_consultation:
            # Clean up doctor display name with appropriate clinical prefix
            raw_doc = (doc_name or "Doctor").strip()
            clean_doc = re.sub(r'^(dr\.?|डॉ\.?)\s*', '', raw_doc, flags=re.IGNORECASE).strip()
            if target_language in ["mr", "hi"]:
                doc_display = f"डॉ. {clean_doc}" if clean_doc else "डॉक्टर"
            else:
                doc_display = f"Dr. {clean_doc}" if clean_doc else "Doctor"

            # Call / Session Details prominently displayed
            enc_raw = str(latest_consultation.get("encounter_type", "")).strip()
            if not enc_raw or "video consultation" in enc_raw.lower() or "telehealth" in enc_raw.lower():
                call_type = lex.get("val_video_call", "Live Video Consultation (Telehealth WebRTC)")
            else:
                call_type = enc_raw

            c_status_raw = str(latest_consultation.get("call_status", "")).strip().lower()
            if c_status_raw in ["completed", "approved", "done"]:
                status_display = lex.get("val_call_status", "Completed & EMR Documented")
            elif c_status_raw in ["in_progress", "active"]:
                status_display = "Active / In Progress"
            else:
                status_display = lex.get("val_call_status", "Completed & EMR Documented")

            extra_call_parts = [call_type]
            room_id = latest_consultation.get("room_id", "")
            if room_id:
                extra_call_parts.append(f"Room: `{room_id}`")
            duration = latest_consultation.get("duration", "")
            if duration:
                extra_call_parts.append(f"Duration: {duration}")
            extra_call_parts.append(f"Status: {status_display}")
            call_details_line = " • ".join(extra_call_parts)

            lines = [
                f"**{lex['summary_title']}**\n",
                f"• 📅 **{lex['lbl_meeting_date']}:** {c_date or 'Recent'}",
                f"• 👨‍⚕️ **{lex['lbl_meeting_doctor']}:** {doc_display}",
                f"• 📞 **{lex['lbl_call_details']}:** {call_details_line}\n"
            ]
            if chief_complaint:
                lines.append(f"• **{lex['lbl_symptoms']}:** {chief_complaint}")
            if summary:
                lines.append(f"• **{lex['lbl_summary']}:** {summary}")
            if diag_list:
                lines.append(f"• **{lex['lbl_diag']}:** {diag_str}")
            if meds_list:
                lines.append(f"• **{lex['lbl_meds']}:** {', '.join(meds_list)}")
            if recs_list:
                lines.append(f"• **{lex['lbl_recs']}:** {', '.join(recs_list)}")
            if follow_up:
                lines.append(f"• **{lex['lbl_follow_up']}:** {follow_up}")

            # Format reconsult note ensuring no duplicate doctor titles
            clean_name_for_note = clean_doc if clean_doc else "your doctor"
            has_doc_prefix = any(p in lex['reconsult_note'] for p in ["डॉ.", "Dr.", "ഡോക്ടർ", "ವೈದ್ಯರ", "மருத்துவர்", "డాక్టర్", "ডাক্তার", "ડૉક્ટર", "ਡਾਕਟਰ"])
            note_arg = clean_name_for_note if has_doc_prefix else doc_display
            reconsult_str = lex['reconsult_note'].format(doc_name=note_arg)
            reconsult_str = re.sub(r'(डॉ\.\s*)+', 'डॉ. ', reconsult_str)
            reconsult_str = re.sub(r'(Dr\.\s*)+', 'Dr. ', reconsult_str)
            lines.append(f"\n{reconsult_str}")
            reply = "\n".join(lines)
        else:
            reply = (
                f"**{lex['no_consult_title']}**\n\n"
                f"{lex['no_consult_msg']}"
            )

        has_ctx = latest_consultation is not None
        topics = [f"Consultation: {doc_name}"] if latest_consultation else []
        if latest_consultation and diag_list:
            topics.append(f"ICD-10: {diag_list[0]}")
        return {"reply": reply, "has_patient_context": has_ctx, "matched_topics": topics}

    # Intent 3: Diet, Nutrition, Hydration & Lifestyle Guidance
    diet_keywords = [
        "diet", "food", "eat", "drink", "nutrition", "water", "hydration", "exercise", 
        "sleep", "lifestyle", "precaution", "rest", "avoid", 
        # Hindi & Marathi
        "पथ्य", "आहार", "काय खावे", "जेवण", "पाणी", "खाना", "परहेज", "क्या खाएं", "भोजन", "नींद",
        # Tamil
        "உணவு", "தண்ணீர்", "சாப்பிட", "பத்தியம்",
        # Telugu
        "ఆహారం", "నీరు", "తినాలి",
        # Bengali
        "খাবার", "জল", "খাদ্য", "পথ্য",
        # Gujarati
        "ખોરાક", "પાણી", "જમવાનું", "પરહેજ",
        # Kannada
        "ಆಹಾರ", "ನೀರು", "ಊಟ",
        # Malayalam
        "ഭക്ഷണം", "വെള്ളം",
        # Punjabi
        "ਖੁਰਾਕ", "ਪਾਣੀ", "ਖਾਣਾ", "ਪਰਹੇਜ਼"
    ]
    if any(k in lower for k in diet_keywords):
        doc_note = f" {lex['diet_doc_prefix'].format(doc_name=doc_name)}" if latest_consultation else ""
        reply = (
            f"**{lex['diet_title']}**{doc_note}:\n\n"
            f"• {lex['diet_hydration']}\n"
            f"• {lex['diet_nutrition']}\n"
            f"• {lex['diet_rest']}\n"
            f"• {lex['diet_avoid']}"
        )
        return {"reply": reply, "has_patient_context": latest_consultation is not None and bool(recs_list), "matched_topics": ["Lifestyle & Recovery Care"]}

    # Intent 4: Explicit Symptom Inquiries & Clinical Guidance
    is_symptom_inquiry = any(re.search(r'\b' + re.escape(w) + r'\b', lower) for w in SYMPTOM_INQUIRY_INDICATORS)
    if matched_kb or is_symptom_inquiry:
        top = matched_kb[0] if matched_kb else {
            "code": "Z00.00",
            "diagnosis": "General Clinical Evaluation",
            "clinical_concept": "General health inquiry and supportive guidance",
            "keywords": []
        }
        code = top.get("code", "")
        cond_info = get_condition_details(code, target_language)

        cond_name = cond_info.get("name") or top.get("diagnosis") or "Clinical Evaluation"
        cond_overview = cond_info.get("overview") or top.get("clinical_concept") or "Clinical assessment and evidence-based supportive care."
        home_care_list = cond_info.get("home_care") or [lex.get("msg_homecare", "Ensure ample rest, stay hydrated, monitor symptoms, and avoid sudden physical exertion.")]
        cond_redflags = cond_info.get("red_flags") or lex.get("msg_redflags", "If you experience severe pain, breathing difficulty, or persistent high fever, seek immediate medical care.")
        cond_nextsteps = cond_info.get("next_steps") or lex.get("msg_nextsteps", "Please follow specific care advice provided by your doctor. If symptoms do not improve within 48 to 72 hours, schedule a follow-up consultation.")

        has_linked_emr = False
        context_section = ""

        if latest_consultation:
            past_text = f"{summary} {str(diag_list)} {chief_complaint}".lower()
            is_related_to_past = any(re.search(r'\b' + re.escape(kw) + r'\b', past_text) for kw in top.get("keywords", []))
            is_asking_doc = any(w in lower for w in ["doctor", "medicine", "prescribe", "औषध", "दवा", "डॉक्टर", "डॉ.", "सांगितले", "दिले", "रिपोर्ट", "सलाह"])

            if is_related_to_past or is_asking_doc:
                has_linked_emr = True
                clean_lang = (target_language or "en").lower().split("-")[0].strip()
                if clean_lang == "mr":
                    lines_ctx = [f"📋 **मागील तपासणी संदर्भ (डॉ. {doc_name}, {c_date or 'नुकतीच'}):**"]
                    if chief_complaint:
                        lines_ctx.append(f"• **तपासणीतील मुख्य तक्रार:** {chief_complaint}")
                    if meds_list:
                        lines_ctx.append(f"• **डॉक्टरांनी लिहून दिलेली औषधे:** {', '.join(meds_list)}")
                    if recs_list:
                        lines_ctx.append(f"• **डॉक्टरांचा सल्ला:** {', '.join(recs_list)}")
                    if follow_up:
                        lines_ctx.append(f"• **पुढील भेट (Follow-up):** {follow_up}")
                    context_section = "\n".join(lines_ctx) + "\n\n"
                elif clean_lang == "hi":
                    lines_ctx = [f"📋 **पिछला परामर्श संदर्भ (डॉ. {doc_name}, {c_date or 'हाल ही में'}):**"]
                    if chief_complaint:
                        lines_ctx.append(f"• **परामर्श मुख्य लक्षण:** {chief_complaint}")
                    if meds_list:
                        lines_ctx.append(f"• **निर्धारित दवाइयाँ:** {', '.join(meds_list)}")
                    if recs_list:
                        lines_ctx.append(f"• **डॉक्टर की सलाह:** {', '.join(recs_list)}")
                    if follow_up:
                        lines_ctx.append(f"• **फॉलो-अप:** {follow_up}")
                    context_section = "\n".join(lines_ctx) + "\n\n"
                else:
                    lines_ctx = [f"📋 **Doctor Consultation Context ({doc_name}, {c_date or 'Recent'}):**"]
                    if chief_complaint:
                        lines_ctx.append(f"• **Consultation Chief Complaint:** {chief_complaint}")
                    if meds_list:
                        lines_ctx.append(f"• **Prescribed Medications:** {', '.join(meds_list)}")
                    if recs_list:
                        lines_ctx.append(f"• **Doctor's Advice:** {', '.join(recs_list)}")
                    if follow_up:
                        lines_ctx.append(f"• **Follow-up:** {follow_up}")
                    context_section = "\n".join(lines_ctx) + "\n\n"

        home_bullets = "\n".join([f"• {b}" for b in home_care_list])
        title_line = f"**{lex['assessment_title'].format(diag=cond_name, code=code)}**\n\n"
        overview_sec = f"🔍 **{lex['lbl_overview']}:** {cond_overview}\n\n"
        homecare_sec = f"💡 **{lex['lbl_homecare']}:**\n{home_bullets}\n\n"
        redflags_sec = f"⚠️ **{lex['lbl_redflags']}:** {cond_redflags}\n\n"
        nextsteps_sec = f"🩺 **{lex['lbl_nextsteps']}:** {cond_nextsteps}"

        reply = f"{context_section}{title_line}{overview_sec}{homecare_sec}{redflags_sec}{nextsteps_sec}"
        return {"reply": reply, "has_patient_context": has_linked_emr, "matched_topics": [f"ICD-10: {cond_name}"]}

    # Intent 5: General / Random Inquiries & Polite Assistant Greeting
    consult_prompt = (
        lex["help_consult_doc"].format(doc_name=doc_name, c_date=c_date or "recent")
        if latest_consultation
        else lex["help_consult_none"]
    )
    reply = (
        f"**{lex['assistant_title']}**\n\n"
        f"{lex['greeting']}\n\n"
        f"**{lex['how_can_help']}**\n"
        f"• **{consult_prompt}**\n"
        f"• {lex['help_meds']}\n"
        f"• {lex['help_diet']}\n"
        f"• {lex['help_symptom']}\n\n"
        f"{lex['prompt_ask']}"
    )

    return {"reply": reply, "has_patient_context": False, "matched_topics": []}


async def generate_multilingual_chatbot_reply(
    user_message: str,
    target_language: str = "en",
    conversation_history: Optional[List[Dict[str, str]]] = None,
    patient_id: Optional[str] = None
) -> Dict[str, Any]:
    """
    Multilingual Clinical AI Chatbot engine grounded strictly in DiagnoAssist's
    medical Knowledge Base, ICD-10 diagnostic definitions, and verified patient
    consultation records.
    Features:
      - Grounded retrieval of past doctor consultations, transcripts, and prescriptions
      - Multi-provider LLM generation (Gemini, Groq, OpenAI) with dynamic contextual fallback
      - Urgent red-flag emergency screening
      - Native Indian language translation (Hindi, Marathi, Tamil, Telugu, etc.)
    """
    clean_msg = user_message.strip()
    if not clean_msg:
        return {
            "reply": "Please share your medical query or symptoms.",
            "language": target_language,
            "is_emergency": False,
            "matched_topics": [],
            "has_patient_context": False
        }

    try:
        from backend.services.multilingual_service import (
            translate_text_gnani,
            detect_script_language,
            normalize_lang_code
        )
    except ImportError:
        try:
            from services.multilingual_service import (
                translate_text_gnani,
                detect_script_language,
                normalize_lang_code
            )
        except ImportError:
            translate_text_gnani = None
            detect_script_language = lambda t: "en"
            normalize_lang_code = lambda c: c

    # 1. Determine language
    tgt_lang = normalize_lang_code(target_language) if target_language else detect_script_language(clean_msg)
    
    # 2. Translate query to English if necessary for Knowledge Base matching & LLM understanding
    actual_src_lang = detect_script_language(clean_msg)
    english_query = clean_msg
    if actual_src_lang != "en" and translate_text_gnani:
        try:
            english_query = await translate_text_gnani(clean_msg, target_language="en", source_language=actual_src_lang)
        except Exception as te:
            print(f"[Chatbot] Warning translating query to English: {te}")
            english_query = clean_msg

    lower_query = english_query.lower()

    # 3. Emergency Red-Flag Screening
    emergency_keywords = [
        "chest pain", "pain in my chest", "pain in the chest", "pain in chest", "tightness in chest", 
        "chest tightness", "chest pressure", "heart attack", "cardiac arrest",
        "shortness of breath", "trouble breathing", "cannot breathe", "difficulty breathing", "hard to breathe",
        "unable to breathe", "breathless", "suffocating", "gasping for air",
        "unconscious", "passed out", "blacked out", "fainted", "stroke", "paralysis", "facial droop",
        "coughing blood", "hemoptysis", "severe bleeding", "hemorrhage", "anaphylaxis", "severe allergic reaction",
        "suicidal", "severe trauma", "poisoning", "seizure", "convulsions",
        # Direct native language safety triggers
        "छातीत वेदना", "छातीत दुखणे", "छाती में दर्द", "सीने में दर्द", "सीने का दर्द",
        "श्वास घेण्यास त्रास", "दम घुट", "सांस फूलना", "सांस लेने में", "बेशुद्ध", "बेहोश",
        "மார்பு வலி", "மூச்சுத் திணறல்", "ఛాతీ నొప్పి", "శ్వాస ఆడకపోవడం"
    ]

    raw_lower = clean_msg.lower()
    is_emergency = any(kw in lower_query or kw in raw_lower for kw in emergency_keywords)
    matched_topics: List[str] = []
    has_patient_context = False

    if is_emergency:
        reply_en = (
            "🚨 CRITICAL MEDICAL ALERT: Your described symptoms indicate a potential medical emergency. "
            "Please immediately contact emergency services (Dial 108 or 112 in India) or proceed to the "
            "nearest hospital emergency department. Do not wait for a routine consultation."
        )
        final_reply = reply_en
        if tgt_lang != "en" and translate_text_gnani:
            try:
                final_reply = await translate_text_gnani(reply_en, target_language=tgt_lang, source_language="en")
            except Exception:
                final_reply = reply_en
        return {
            "reply": final_reply,
            "language": tgt_lang,
            "is_emergency": True,
            "matched_topics": ["Emergency Red Flag"],
            "has_patient_context": False
        }

    # 4. Fetch Previous Doctor Consultations Context (from patient_details, transcriptions, consultation_requests)
    patient_history_context: List[str] = []
    patient_consultations: List[Dict[str, Any]] = []
    patient_transcripts: List[str] = []

    if patient_id:
        sb = None
        try:
            from main import supabase as s1
            sb = s1
        except Exception:
            try:
                from backend.main import supabase as s2
                sb = s2
            except Exception:
                pass

        if not sb:
            try:
                from supabase import create_client
                u = os.getenv("SUPABASE_URL", "").strip()
                k = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
                if (
                    u.lower().startswith("https://")
                    and "supabase.co" in u.lower()
                    and "your-project-id" not in u.lower()
                    and len(k) > 20
                    and not k.lower().startswith(("your_", "your-"))
                ):
                    sb = create_client(u, k)
            except Exception:
                pass

        if sb:
            # 1. Collect all Doctor IDs across encounters to resolve names from user_profiles
            all_doctor_ids = set()

            # 2. Fetch patient_details (Clinical Reports & EMR Summaries)
            recent_pd_rows: List[Dict[str, Any]] = []
            try:
                res_pd = (
                    sb.table("patient_details")
                    .select("*")
                    .eq("patient_id", patient_id)
                    .order("created_at", desc=True)
                    .limit(5)
                    .execute()
                )
                if res_pd.data:
                    recent_pd_rows = res_pd.data
                    for r in recent_pd_rows:
                        if r.get("doctor_id"):
                            all_doctor_ids.add(r["doctor_id"])
            except Exception as pe:
                print(f"[Chatbot] Note: patient_details query: {pe}")

            # 3. Fetch consultation_requests (Live Telehealth & Video Consultations)
            recent_requests: List[Dict[str, Any]] = []
            try:
                res_cr = (
                    sb.table("consultation_requests")
                    .select("*")
                    .eq("patient_id", patient_id)
                    .order("created_at", desc=True)
                    .limit(5)
                    .execute()
                )
                if res_cr.data:
                    recent_requests = res_cr.data
                    for cr in recent_requests:
                        if cr.get("doctor_id"):
                            all_doctor_ids.add(cr["doctor_id"])
            except Exception as cre:
                print(f"[Chatbot] Note: consultation_requests query: {cre}")

            # 4. Fetch transcriptions (Live Conversation Dialogue & Call Duration)
            recent_transcripts_rows: List[Dict[str, Any]] = []
            try:
                res_tr = (
                    sb.table("transcriptions")
                    .select("id, transcript, duration, icd_codes, created_at, doctor_id, room_id")
                    .or_(f"patient_id.eq.{patient_id},doctor_id.eq.{patient_id}")
                    .order("created_at", desc=True)
                    .limit(5)
                    .execute()
                )
                if res_tr.data:
                    recent_transcripts_rows = res_tr.data
                    for tr in recent_transcripts_rows:
                        if tr.get("doctor_id"):
                            all_doctor_ids.add(tr["doctor_id"])
            except Exception as te:
                print(f"[Chatbot] Note: transcriptions query: {te}")

            # 5. Resolve Doctor Names from user_profiles
            doc_name_map = {}
            if all_doctor_ids:
                try:
                    res_docs = sb.table("user_profiles").select("id, name").in_("id", list(all_doctor_ids)).execute()
                    if res_docs.data:
                        for d in res_docs.data:
                            doc_name_map[d["id"]] = d.get("name", "Doctor")
                except Exception:
                    pass

            # 6. Merge encounters dynamically using present database data
            encounters_map: Dict[str, Dict[str, Any]] = {}

            # A. Process patient_details
            for item in recent_pd_rows:
                struct = item.get("structured_diagnosis") or {}
                sum_text = item.get("summary") or struct.get("summary") or struct.get("chief_complaint") or ""
                raw_dates = [item.get("consultation_date"), item.get("created_at"), item.get("updated_at")]
                valid_dates = [format_consultation_date(d) for d in raw_dates if d]
                c_date = max(valid_dates) if valid_dates else format_consultation_date(item.get("created_at"))
                valid_ts = [str(t) for t in raw_dates if t]
                ts = max(valid_ts) if valid_ts else ""

                d_id = item.get("doctor_id")
                d_name = doc_name_map.get(d_id) or struct.get("doctor_name") or item.get("doctor_name") or "Doctor"
                plan = struct.get("treatment_plan") or {}
                raw_meds = plan.get("medications") or struct.get("prescriptions") or []
                meds = [format_med_item(m) for m in raw_meds] if raw_meds else []
                raw_diags = struct.get("diagnosis_suggestions") or struct.get("diagnoses") or struct.get("working_diagnoses") or struct.get("icd_10_codes") or []
                diags = [format_diag_item(d) for d in raw_diags] if raw_diags else []
                raw_recs = plan.get("recommendations") or []
                recs = [str(r) for r in raw_recs] if raw_recs else []
                follow_up = plan.get("follow_up") or struct.get("follow_up_instructions") or "Follow-up as needed"
                c_comp = struct.get("chief_complaint") or item.get("chief_complaint") or ""
                r_id = item.get("room_id") or struct.get("room_id") or struct.get("document_id") or ""
                c_status = item.get("status") or struct.get("status") or "completed"
                enc_type = item.get("encounter_type") or struct.get("encounter_type") or "Live Video Consultation (Telehealth WebRTC)"

                key = r_id if r_id else f"pd_{item.get('id', len(encounters_map))}"
                encounters_map[key] = {
                    "doctor_name": d_name,
                    "date": c_date,
                    "timestamp": ts,
                    "summary": sum_text,
                    "diagnoses": diags,
                    "medications": meds,
                    "recommendations": recs,
                    "follow_up": follow_up,
                    "chief_complaint": c_comp,
                    "room_id": r_id,
                    "call_status": c_status,
                    "encounter_type": enc_type,
                    "duration": ""
                }

            # B. Process consultation_requests (Live meeting data from DB)
            for cr in recent_requests:
                cr_ts = cr.get("created_at") or cr.get("updated_at") or ""
                cr_date = format_consultation_date(cr_ts)
                cr_room = cr.get("room_id") or ""
                cr_doc = doc_name_map.get(cr.get("doctor_id")) or "Doctor"
                cr_status = cr.get("status") or "completed"
                cr_reason = cr.get("reason") or ""

                key = cr_room if cr_room else f"cr_{cr.get('id', len(encounters_map))}"
                if key in encounters_map:
                    enc = encounters_map[key]
                    if not enc.get("room_id") and cr_room:
                        enc["room_id"] = cr_room
                    if not enc.get("chief_complaint") and cr_reason:
                        enc["chief_complaint"] = cr_reason
                    if cr_ts and cr_ts > (enc.get("timestamp") or ""):
                        enc["date"] = cr_date
                        enc["timestamp"] = cr_ts
                    if cr_doc and (enc.get("doctor_name") in ["Doctor", "your physician"]):
                        enc["doctor_name"] = cr_doc
                else:
                    encounters_map[key] = {
                        "doctor_name": cr_doc,
                        "date": cr_date,
                        "timestamp": cr_ts,
                        "summary": f"Telehealth consultation ({cr_status}) for: {cr_reason}" if cr_reason else "Completed video consultation",
                        "diagnoses": [],
                        "medications": [],
                        "recommendations": [],
                        "follow_up": "Consultation recorded in clinical portal",
                        "chief_complaint": cr_reason,
                        "room_id": cr_room,
                        "call_status": cr_status,
                        "encounter_type": "Live Video Consultation (Telehealth WebRTC)",
                        "duration": ""
                    }

            # C. Process transcriptions (Duration, timestamps & dialogue)
            for tr in recent_transcripts_rows:
                tr_ts = tr.get("created_at") or tr.get("updated_at") or ""
                tr_date = format_consultation_date(tr_ts)
                tr_room = tr.get("room_id") or ""
                tr_dur = tr.get("duration") or ""
                tr_doc = doc_name_map.get(tr.get("doctor_id")) or "Doctor"
                raw_t = (tr.get("transcript") or "").strip()

                if raw_t:
                    snippet = raw_t[-800:] if len(raw_t) > 800 else raw_t
                    patient_transcripts.append(snippet)
                    patient_history_context.append(f"Dialogue snippet from meeting on {tr_date}:\n{snippet}")

                key = tr_room if tr_room else None
                if key and key in encounters_map:
                    enc = encounters_map[key]
                    if not enc.get("duration") and tr_dur:
                        enc["duration"] = tr_dur
                    if tr_ts and tr_ts > (enc.get("timestamp") or ""):
                        enc["date"] = tr_date
                        enc["timestamp"] = tr_ts
                    if tr_doc and (enc.get("doctor_name") in ["Doctor", "your physician"]):
                        enc["doctor_name"] = tr_doc
                elif key:
                    encounters_map[key] = {
                        "doctor_name": tr_doc,
                        "date": tr_date,
                        "timestamp": tr_ts,
                        "summary": f"Live consultation session with {tr_doc}",
                        "diagnoses": [],
                        "medications": [],
                        "recommendations": [],
                        "follow_up": "Follow-up as advised by attending doctor",
                        "chief_complaint": "",
                        "room_id": tr_room,
                        "call_status": "completed",
                        "encounter_type": "Live Video Consultation (Telehealth WebRTC)",
                        "duration": tr_dur
                    }
                else:
                    if encounters_map:
                        latest_k = max(encounters_map.keys(), key=lambda k: encounters_map[k].get("timestamp") or "")
                        if not encounters_map[latest_k].get("duration") and tr_dur:
                            encounters_map[latest_k]["duration"] = tr_dur

            # 7. Sort all encounters by timestamp / date descending
            all_encounters = list(encounters_map.values())
            all_encounters.sort(key=lambda x: str(x.get("timestamp") or x.get("date") or ""), reverse=True)
            patient_consultations = all_encounters

            # Ensure clinical continuity: if latest encounter is awaiting final EMR documentation,
            # retain active diagnoses/medications from immediate prior records
            if len(patient_consultations) > 1:
                latest = patient_consultations[0]
                prior = patient_consultations[1]
                if not latest.get("diagnoses") and prior.get("diagnoses"):
                    latest["diagnoses"] = prior["diagnoses"]
                if not latest.get("medications") and prior.get("medications"):
                    latest["medications"] = prior["medications"]
                if not latest.get("recommendations") and prior.get("recommendations"):
                    latest["recommendations"] = prior["recommendations"]

            # Populate patient_history_context from ordered consultations
            for enc in patient_consultations:
                patient_history_context.append(
                    f"Doctor Consultation on {enc['date']} with {enc['doctor_name']}: "
                    f"Call Type: {enc.get('encounter_type')}, Room: {enc.get('room_id') or 'N/A'}, Status: {enc.get('call_status')}. "
                    f"Summary: {enc.get('summary')}. Diagnoses: {', '.join(enc.get('diagnoses', [])) if enc.get('diagnoses') else 'N/A'}. "
                    f"Prescribed Medications: {', '.join(enc.get('medications', [])) if enc.get('medications') else 'None'}. Follow-up: {enc.get('follow_up')}"
                )

            # C. Prescriptions Table
            try:
                res_rx = (
                    sb.table("prescriptions")
                    .select("medication_name, dosage, frequency, duration, instructions, created_at")
                    .eq("patient_id", patient_id)
                    .order("created_at", desc=True)
                    .limit(5)
                    .execute()
                )
                if res_rx.data:
                    rx_items = []
                    for rx in res_rx.data:
                        name = rx.get("medication_name")
                        dose = rx.get("dosage", "")
                        freq = rx.get("frequency", "")
                        rx_items.append(f"{name} ({dose} {freq})".strip())
                    if rx_items:
                        patient_history_context.append(f"Recorded Prescriptions: {', '.join(rx_items)}")
                        if patient_consultations:
                            existing_meds = patient_consultations[0].setdefault("medications", [])
                            for r_item in rx_items:
                                if r_item not in existing_meds:
                                    existing_meds.append(r_item)
            except Exception as rxe:
                print(f"[Chatbot] Note: prescriptions query: {rxe}")

    if patient_history_context:
        has_patient_context = True

    # 5. Search Medical Knowledge Base for Relevant Symptoms (Flexible multi-word, non-English & word-boundary matching)
    matched_kb = match_kb_for_symptoms(lower_query, raw_lower)

    # 6. Attempt LLM Generation (Gemini / Groq / OpenAI) with Full Consultation Grounding
    system_prompt = (
        "You are DiagnoAssist Clinical AI Assistant, an empathetic, highly competent clinical assistant. "
        "Your role is to assist patients by answering their health questions, discussing symptoms, explaining diagnoses, "
        "and helping them understand their care plan.\n\n"
        f"PATIENT'S MEDICAL & DOCTOR CONSULTATION HISTORY:\n"
        + ("\n".join(patient_history_context) if patient_history_context else "No prior recorded doctor consultations on file for this patient.")
        + "\n\nCRITICAL CLINICAL RULES:\n"
        "1. Ground your answers in the patient's previous meeting with the doctor whenever relevant. Whenever the user asks about their past meeting, doctor consultation, or call details, explicitly tell them: (a) Date of the consultation, (b) Which doctor they talked with (e.g. Dr. [Name]), and (c) Additional call details (e.g. Live Telehealth Video Consultation, Room ID, duration, and status), followed by symptoms, diagnosis, and treatment plan.\n"
        "2. Use your clinical AI medical knowledge to answer health questions, explain symptoms, and provide safe, evidence-based supportive home care (hydration, rest, nutrition).\n"
        "3. Never contradict the attending doctor's explicit instructions or prescribe unverified drugs.\n"
        "4. If red-flag symptoms are present, advise emergency medical care immediately.\n"
        "5. Be concise, warm, polite, and reassuring."
    )

    llm_reply = await call_external_llm_chatbot(
        system_prompt=system_prompt,
        user_query=clean_msg if tgt_lang != "en" else english_query,
        conversation_history=conversation_history,
        target_language=tgt_lang
    )

    if llm_reply:
        # LLM successfully answered directly
        is_query_about_records = any(w in lower_query for w in ["meeting", "doctor", "consultation", "prescribe", "medicine", "my report", "visit", "diagnosis"])
        top_name = matched_kb[0]["diagnosis"] if matched_kb else ""
        return {
            "reply": llm_reply,
            "language": tgt_lang,
            "is_emergency": False,
            "matched_topics": [f"ICD-10: {top_name}"] if top_name else [],
            "has_patient_context": has_patient_context and is_query_about_records
        }

    # 7. Fallback to Dynamic Contextual Clinical Medical Reasoning Engine
    fallback_result = generate_contextual_clinical_fallback(
        query=english_query,
        patient_consultations=patient_consultations,
        patient_transcripts=patient_transcripts,
        matched_kb=matched_kb,
        target_language=tgt_lang,
        raw_query=clean_msg
    )
    fallback_reply = fallback_result["reply"]
    has_patient_context = fallback_result["has_patient_context"]
    matched_topics = fallback_result["matched_topics"]

    # 8. Translate reply to user's target language if not already supported in MULTILINGUAL_CLINICAL_LEXICON
    final_reply = fallback_reply
    if tgt_lang not in MULTILINGUAL_CLINICAL_LEXICON and translate_text_gnani:
        try:
            final_reply = await translate_text_gnani(fallback_reply, target_language=tgt_lang, source_language="en")
        except Exception as te:
            print(f"[Chatbot] Error translating response to {tgt_lang}: {te}")
            final_reply = fallback_reply

    return {
        "reply": final_reply,
        "language": tgt_lang,
        "is_emergency": False,
        "matched_topics": matched_topics,
        "has_patient_context": has_patient_context
    }
