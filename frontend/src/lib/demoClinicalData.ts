import type { ClinicalReport } from "@/lib/consultationService";

export type ClinicalNoteStatus = "draft" | "pending_review" | "approved";

export interface DemoPatient {
    id: string;
    name: string;
    age: number;
    gender: "Female" | "Male" | "Other";
    phone: string;
    email?: string;
    bloodGroup: string;
    location: string;
    lastConsultation: string;
    allergies: string[];
    medicalHistory: string[];
    currentMedications: string[];
    primaryCondition: string;
}

export interface StructuredDiagnosisEntry {
    id: string;
    code: string;
    diagnosis: string;
    rationale: string;
    source: "ai_suggested" | "clinician_confirmed";
    confidence?: "High" | "Moderate" | "Low";
    uncertain?: boolean;
}

export interface StructuredMedicationEntry {
    id: string;
    name: string;
    dosage: string;
    frequency: string;
    duration: string;
    instructions: string;
    source: "ai_suggested" | "clinician_confirmed";
}

export interface StructuredConsultationNote {
    id: string;
    patientId: string;
    patientName: string;
    clinicianName: string;
    date: string;
    language: "en-IN" | "hi-IN" | "mr-IN";
    durationSeconds: number;
    status: ClinicalNoteStatus;
    transcript: string;
    chiefComplaint: string;
    chiefComplaintConfirmed: boolean;
    symptomsAndDuration: {
        symptom: string;
        duration: string;
        severity: "Mild" | "Moderate" | "Severe";
        source: "ai_suggested" | "clinician_confirmed";
    }[];
    medicalHistory: string;
    medicalHistoryConfirmed: boolean;
    allergies: string;
    allergiesConfirmed: boolean;
    vitals: {
        bloodPressure: string;
        heartRate: string;
        temperature: string;
        spo2: string;
        respiratoryRate: string;
    };
    examinationFindings: string;
    examinationConfirmed: boolean;
    diagnoses: StructuredDiagnosisEntry[];
    medications: StructuredMedicationEntry[];
    investigations: string;
    followUpPlan: string;
    redFlagWarnings: string;
    clinicianNotes: string;
    approvedBy?: string;
    approvedAt?: string;
    updatedAt: string;
}

export interface ClinicianPreferences {
    defaultLanguage: "en-IN" | "hi-IN" | "mr-IN";
    noteTemplate: "soap_standard" | "opd_concise" | "detailed_emr";
    autoExtractPreview: boolean;
    voiceReadbackEnabled: boolean;
    clinicName: string;
    specialty: string;
    regNumber: string;
    phone: string;
}

export const DEMO_PATIENTS: DemoPatient[] = [
    {
        id: "AN-PAT-1001",
        name: "Kavita Deshmukh",
        age: 42,
        gender: "Female",
        phone: "+91 98230 11204",
        email: "kavita.d@example.org",
        bloodGroup: "B+",
        location: "Pune, Maharashtra",
        lastConsultation: "2026-11-28",
        allergies: ["Sulfonamides"],
        medicalHistory: ["Migraine without aura (since 2022)", "Mild iron-deficiency anemia"],
        currentMedications: ["Iron + Folic Acid OD"],
        primaryCondition: "Recurrent Frontal Headache",
    },
    {
        id: "AN-PAT-1002",
        name: "Rameshwar Patil",
        age: 58,
        gender: "Male",
        phone: "+91 97654 33810",
        bloodGroup: "O+",
        location: "Satara, Maharashtra",
        lastConsultation: "2026-11-28",
        allergies: ["No known drug allergies (NKDA)"],
        medicalHistory: ["Type 2 Diabetes Mellitus (6 years)", "Essential Hypertension"],
        currentMedications: ["Metformin 500mg BD", "Amlodipine 5mg OD"],
        primaryCondition: "Hypertension & Glycemic Follow-up",
    },
    {
        id: "AN-PAT-1003",
        name: "Sunita Kulkarni",
        age: 34,
        gender: "Female",
        phone: "+91 98901 44512",
        bloodGroup: "A+",
        location: "Nashik, Maharashtra",
        lastConsultation: "2026-11-26",
        allergies: ["Penicillin (urticarial rash)"],
        medicalHistory: ["Seasonal allergic rhinitis"],
        currentMedications: ["Cetirizine 10mg PRN"],
        primaryCondition: "Acute Upper Respiratory Tract Infection",
    },
    {
        id: "AN-PAT-1004",
        name: "Arjun Verma",
        age: 47,
        gender: "Male",
        phone: "+91 99210 77821",
        bloodGroup: "AB+",
        location: "Nagpur, Maharashtra",
        lastConsultation: "2026-11-24",
        allergies: [],
        medicalHistory: ["Mechanical low back strain (2024)"],
        currentMedications: ["None reported"],
        primaryCondition: "Lumbar Strain / Low Back Pain",
    },
    {
        id: "AN-PAT-1005",
        name: "Meena Joshi",
        age: 63,
        gender: "Female",
        phone: "+91 94220 55190",
        bloodGroup: "O-",
        location: "Kolhapur, Maharashtra",
        lastConsultation: "2026-11-21",
        allergies: ["Ibuprofen (gastric irritation)"],
        medicalHistory: ["Osteoarthritis (bilateral knees)", "GERD"],
        currentMedications: ["Pantoprazole 40mg OD"],
        primaryCondition: "Knee Arthralgia & Dyspepsia",
    },
];

export const DEMO_CONSULTATIONS: StructuredConsultationNote[] = [
    {
        id: "AN-CON-2026-01",
        patientId: "AN-PAT-1001",
        patientName: "Kavita Deshmukh",
        clinicianName: "Dr. Attending Clinician",
        date: "2026-11-28T10:15:00+05:30",
        language: "en-IN",
        durationSeconds: 410,
        status: "pending_review",
        transcript:
            "[Clinician]: Good morning Kavita. What brings you in today?\n" +
            "[Patient]: I have been having a throbbing headache over my forehead for the last 3 days, with mild nausea and sensitivity to bright light.\n" +
            "[Clinician]: Any fever, neck stiffness, or vision loss?\n" +
            "[Patient]: No fever or vision loss, just mild fatigue. Paracetamol 500mg helped only partially.\n" +
            "[Clinician]: Let's check your vitals and plan migraine relief plus hydration.",
        chiefComplaint: "Throbbing frontal headache for 3 days with mild nausea and photophobia",
        chiefComplaintConfirmed: true,
        symptomsAndDuration: [
            { symptom: "Frontal headache (throbbing)", duration: "3 days", severity: "Moderate", source: "clinician_confirmed" },
            { symptom: "Mild nausea", duration: "2 days", severity: "Mild", source: "ai_suggested" },
            { symptom: "Photophobia", duration: "3 days", severity: "Moderate", source: "ai_suggested" },
        ],
        medicalHistory: "Migraine without aura (since 2022); mild iron-deficiency anemia.",
        medicalHistoryConfirmed: true,
        allergies: "Sulfonamides",
        allergiesConfirmed: true,
        vitals: {
            bloodPressure: "118/76 mmHg",
            heartRate: "78 bpm",
            temperature: "98.4 °F",
            spo2: "99%",
            respiratoryRate: "16 /min",
        },
        examinationFindings: "Alert, oriented x3. Cranial nerves II-XII intact. No neck rigidity or focal neurological deficit.",
        examinationConfirmed: true,
        diagnoses: [
            {
                id: "dx-1",
                code: "G43.909",
                diagnosis: "Migraine without aura, unspecified",
                rationale: "3-day throbbing frontal headache with photophobia and nausea; prior history of migraine.",
                source: "ai_suggested",
                confidence: "High",
                uncertain: false,
            },
            {
                id: "dx-2",
                code: "G44.2",
                diagnosis: "Tension-type headache (differential)",
                rationale: "Consider if photophobia subsides or stress trigger predominates.",
                source: "ai_suggested",
                confidence: "Low",
                uncertain: true,
            },
        ],
        medications: [
            {
                id: "rx-1",
                name: "Sumatriptan 50mg",
                dosage: "50 mg",
                frequency: "At headache onset (PRN)",
                duration: "5 doses",
                instructions: "Max 200 mg in 24 hours; avoid if chest tightness occurs.",
                source: "ai_suggested",
            },
            {
                id: "rx-2",
                name: "Ondansetron 4mg",
                dosage: "4 mg",
                frequency: "Twice daily PRN for nausea",
                duration: "3 days",
                instructions: "Take 30 minutes before meals if nauseated.",
                source: "clinician_confirmed",
            },
        ],
        investigations: "",
        followUpPlan: "Review in 5 days or earlier if headache frequency increases.",
        redFlagWarnings: "Seek urgent emergency care for sudden thunderclap headache, fever with neck stiffness, or visual loss.",
        clinicianNotes: "Advised hydration (2.5 L/day), regular sleep schedule, and screen-glare reduction.",
        updatedAt: "2026-11-28T10:25:00+05:30",
    },
    {
        id: "AN-CON-2026-02",
        patientId: "AN-PAT-1002",
        patientName: "Rameshwar Patil",
        clinicianName: "Dr. Attending Clinician",
        date: "2026-11-28T09:10:00+05:30",
        language: "mr-IN",
        durationSeconds: 325,
        status: "approved",
        transcript:
            "[Clinician]: नमस्कार रमेशराव, आज कसं वाटतंय?\n" +
            "[Patient]: बीपी आणि साखरेच्या गोळ्या नियमित चालू आहेत, पण सकाळी थोडा थकवा जाणवतो.\n" +
            "[Clinician]: ठीक आहे, आजचा बीपी १३४/८४ आहे. आपण HbA1c आणि फास्टिंग शुगर तपासूया.",
        chiefComplaint: "Routine follow-up for hypertension and Type 2 diabetes with mild morning fatigue",
        chiefComplaintConfirmed: true,
        symptomsAndDuration: [
            { symptom: "Mild morning fatigue", duration: "1 week", severity: "Mild", source: "clinician_confirmed" },
        ],
        medicalHistory: "Type 2 Diabetes Mellitus (6 years), Essential Hypertension.",
        medicalHistoryConfirmed: true,
        allergies: "No known drug allergies (NKDA)",
        allergiesConfirmed: true,
        vitals: {
            bloodPressure: "134/84 mmHg",
            heartRate: "74 bpm",
            temperature: "98.2 °F",
            spo2: "98%",
            respiratoryRate: "16 /min",
        },
        examinationFindings: "Alert, well-hydrated. No pedal edema. Heart sounds S1 S2 normal, lungs clear bilaterally.",
        examinationConfirmed: true,
        diagnoses: [
            {
                id: "dx-3",
                code: "E11.9",
                diagnosis: "Type 2 diabetes mellitus without complications",
                rationale: "Longstanding T2DM on Metformin; morning fatigue warrants glycemic check.",
                source: "clinician_confirmed",
                confidence: "High",
                uncertain: false,
            },
            {
                id: "dx-4",
                code: "I10",
                diagnosis: "Essential (primary) hypertension",
                rationale: "BP 134/84 mmHg on Amlodipine 5mg OD.",
                source: "clinician_confirmed",
                confidence: "High",
                uncertain: false,
            },
        ],
        medications: [
            {
                id: "rx-3",
                name: "Metformin 500mg",
                dosage: "500 mg",
                frequency: "Twice daily after meals",
                duration: "30 days",
                instructions: "Continue existing regimen.",
                source: "clinician_confirmed",
            },
            {
                id: "rx-4",
                name: "Amlodipine 5mg",
                dosage: "5 mg",
                frequency: "Once daily in the morning",
                duration: "30 days",
                instructions: "Continue existing regimen.",
                source: "clinician_confirmed",
            },
        ],
        investigations: "Fasting Blood Glucose, Post-Prandial Glucose, HbA1c, Serum Creatinine.",
        followUpPlan: "Follow up in 2 weeks with lab reports.",
        redFlagWarnings: "Report immediately if chest pain, dizziness, hypoglycemia (<70 mg/dL), or severe headache develops.",
        clinicianNotes: "Reinforced low-sodium diet and 30-minute daily walking.",
        approvedBy: "Dr. Attending Clinician",
        approvedAt: "2026-11-28T09:22:00+05:30",
        updatedAt: "2026-11-28T09:22:00+05:30",
    },
    {
        id: "AN-CON-2026-03",
        patientId: "AN-PAT-1003",
        patientName: "Sunita Kulkarni",
        clinicianName: "Dr. Attending Clinician",
        date: "2026-11-26T16:40:00+05:30",
        language: "hi-IN",
        durationSeconds: 290,
        status: "draft",
        transcript:
            "[Patient]: मुझे दो दिन से हल्का बुखार, गले में खराश और सूखी खांसी है।\n" +
            "[Clinician]: क्या सांस लेने में कोई दिक्कत या सीने में दर्द है?\n" +
            "[Patient]: नहीं, केवल गले में दर्द और जुकाम है।",
        chiefComplaint: "Low-grade fever, sore throat, and dry cough for 2 days",
        chiefComplaintConfirmed: false,
        symptomsAndDuration: [
            { symptom: "Sore throat", duration: "2 days", severity: "Moderate", source: "ai_suggested" },
            { symptom: "Dry cough", duration: "2 days", severity: "Mild", source: "ai_suggested" },
            { symptom: "Low-grade fever", duration: "2 days", severity: "Mild", source: "ai_suggested" },
        ],
        medicalHistory: "Seasonal allergic rhinitis.",
        medicalHistoryConfirmed: true,
        allergies: "Penicillin (urticarial rash)",
        allergiesConfirmed: true,
        vitals: {
            bloodPressure: "",
            heartRate: "86 bpm",
            temperature: "100.2 °F",
            spo2: "98%",
            respiratoryRate: "",
        },
        examinationFindings: "",
        examinationConfirmed: false,
        diagnoses: [
            {
                id: "dx-5",
                code: "J06.9",
                diagnosis: "Acute upper respiratory infection, unspecified",
                rationale: "2-day URTI symptoms without dyspnea.",
                source: "ai_suggested",
                confidence: "Moderate",
                uncertain: true,
            },
        ],
        medications: [
            {
                id: "rx-5",
                name: "Paracetamol 500mg",
                dosage: "500 mg",
                frequency: "Every 6-8 hours PRN for fever",
                duration: "3 days",
                instructions: "Take after food; avoid penicillin derivatives.",
                source: "ai_suggested",
            },
        ],
        investigations: "",
        followUpPlan: "Return in 3 days if fever persists or sputum becomes purulent.",
        redFlagWarnings: "Seek immediate medical attention for shortness of breath, high fever >103°F, or chest pain.",
        clinicianNotes: "",
        updatedAt: "2026-11-26T16:50:00+05:30",
    },
    {
        id: "AN-CON-2026-04",
        patientId: "AN-PAT-1004",
        patientName: "Arjun Verma",
        clinicianName: "Dr. Attending Clinician",
        date: "2026-11-24T11:30:00+05:30",
        language: "en-IN",
        durationSeconds: 360,
        status: "approved",
        transcript:
            "[Patient]: My lower back started hurting after lifting boxes at home two days ago.\n" +
            "[Clinician]: Does the pain radiate down your legs or cause numbness?\n" +
            "[Patient]: No radiation or numbness, just stiffness when bending forward.",
        chiefComplaint: "Acute lower back pain and stiffness following heavy lifting (2 days)",
        chiefComplaintConfirmed: true,
        symptomsAndDuration: [
            { symptom: "Lower back pain", duration: "2 days", severity: "Moderate", source: "clinician_confirmed" },
            { symptom: "Lumbar stiffness", duration: "2 days", severity: "Mild", source: "clinician_confirmed" },
        ],
        medicalHistory: "Prior mechanical low back strain (2024).",
        medicalHistoryConfirmed: true,
        allergies: "Not documented — confirm with patient",
        allergiesConfirmed: false,
        vitals: {
            bloodPressure: "124/80 mmHg",
            heartRate: "76 bpm",
            temperature: "98.6 °F",
            spo2: "99%",
            respiratoryRate: "16 /min",
        },
        examinationFindings: "Paraspinal tenderness L4-L5; straight leg raise negative bilaterally; intact distal motor/sensory.",
        examinationConfirmed: true,
        diagnoses: [
            {
                id: "dx-6",
                code: "M54.5",
                diagnosis: "Low back pain / Acute lumbar strain",
                rationale: "Acute onset post-lifting without radiculopathy.",
                source: "clinician_confirmed",
                confidence: "High",
                uncertain: false,
            },
        ],
        medications: [
            {
                id: "rx-6",
                name: "Aceclofenac 100mg + Paracetamol 325mg",
                dosage: "1 tablet",
                frequency: "Twice daily after meals",
                duration: "5 days",
                instructions: "Apply warm compress 15 mins twice daily.",
                source: "clinician_confirmed",
            },
        ],
        investigations: "None indicated unless symptoms persist >2 weeks.",
        followUpPlan: "Follow up in 1 week if pain persists.",
        redFlagWarnings: "Immediate evaluation if leg weakness, numbness, or bowel/bladder dysfunction occurs.",
        clinicianNotes: "Ergonomic lifting counseling provided.",
        approvedBy: "Dr. Attending Clinician",
        approvedAt: "2026-11-24T11:45:00+05:30",
        updatedAt: "2026-11-24T11:45:00+05:30",
    },
];

export const DEFAULT_PREFERENCES: ClinicianPreferences = {
    defaultLanguage: "en-IN",
    noteTemplate: "soap_standard",
    autoExtractPreview: true,
    voiceReadbackEnabled: true,
    clinicName: "AarogyaNote Community Health Clinic",
    specialty: "General Medicine & Primary Care",
    regNumber: "MCI-MH-2026-0418",
    phone: "+91 98200 00000",
};

const PATIENTS_KEY = "aarogyanote_demo_patients_v1";
const CONSULTATIONS_KEY = "aarogyanote_demo_consultations_v1";
const PREFS_KEY = "aarogyanote_demo_prefs_v1";

export function loadDemoPatients(): DemoPatient[] {
    if (typeof window === "undefined") return DEMO_PATIENTS;
    try {
        const raw = window.sessionStorage.getItem(PATIENTS_KEY);
        if (!raw) return DEMO_PATIENTS;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEMO_PATIENTS;
    } catch {
        return DEMO_PATIENTS;
    }
}

export function saveDemoPatients(patients: DemoPatient[]): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(PATIENTS_KEY, JSON.stringify(patients));
    } catch {
        // Ignore storage quota errors
    }
}

export function loadDemoConsultations(): StructuredConsultationNote[] {
    if (typeof window === "undefined") return DEMO_CONSULTATIONS;
    try {
        const raw = window.sessionStorage.getItem(CONSULTATIONS_KEY);
        if (!raw) return DEMO_CONSULTATIONS;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEMO_CONSULTATIONS;
    } catch {
        return DEMO_CONSULTATIONS;
    }
}

export function saveDemoConsultations(notes: StructuredConsultationNote[]): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(CONSULTATIONS_KEY, JSON.stringify(notes));
    } catch {
        // Ignore storage quota errors
    }
}

export function upsertDemoConsultation(note: StructuredConsultationNote): StructuredConsultationNote[] {
    const existing = loadDemoConsultations();
    const idx = existing.findIndex((n) => n.id === note.id);
    const updated = idx >= 0
        ? existing.map((n, i) => (i === idx ? note : n))
        : [note, ...existing];
    saveDemoConsultations(updated);
    return updated;
}

export function loadClinicianPreferences(): ClinicianPreferences {
    if (typeof window === "undefined") return DEFAULT_PREFERENCES;
    try {
        const raw = window.localStorage.getItem(PREFS_KEY);
        if (!raw) return DEFAULT_PREFERENCES;
        return { ...DEFAULT_PREFERENCES, ...JSON.parse(raw) };
    } catch {
        return DEFAULT_PREFERENCES;
    }
}

export function saveClinicianPreferences(prefs: ClinicianPreferences): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
        // Ignore storage quota errors
    }
}

/**
 * Computes missing & uncertain clinical fields for the Review & Approval safety checklist.
 */
export function analyzeNoteCompleteness(note: StructuredConsultationNote): {
    missingFields: string[];
    uncertainItems: string[];
} {
    const missingFields: string[] = [];
    const uncertainItems: string[] = [];

    if (!note.chiefComplaint.trim()) missingFields.push("Chief complaint");
    if (note.symptomsAndDuration.length === 0) missingFields.push("Symptoms & duration");
    if (!note.allergies.trim() || note.allergies.toLowerCase().includes("not documented")) {
        missingFields.push("Allergies confirmation");
    }
    if (!note.vitals.bloodPressure.trim() && !note.vitals.temperature.trim() && !note.vitals.spo2.trim()) {
        missingFields.push("Vital signs");
    }
    if (!note.examinationFindings.trim()) missingFields.push("Examination findings");
    if (note.diagnoses.length === 0) missingFields.push("Diagnosis / clinical impression");
    if (!note.followUpPlan.trim()) missingFields.push("Follow-up plan");

    if (!note.chiefComplaintConfirmed) uncertainItems.push("Chief complaint not yet confirmed by clinician");
    if (!note.allergiesConfirmed) uncertainItems.push("Allergies status unconfirmed");
    if (!note.examinationConfirmed && note.examinationFindings.trim()) {
        uncertainItems.push("Examination findings pending confirmation");
    }
    note.diagnoses.forEach((d) => {
        if (d.source === "ai_suggested" || d.uncertain) {
            uncertainItems.push(`Diagnosis "${d.diagnosis}" (${d.code || "No code"}) is AI-suggested / provisional`);
        }
    });
    note.medications.forEach((m) => {
        if (m.source === "ai_suggested") {
            uncertainItems.push(`Medication "${m.name}" requires clinician verification`);
        }
    });

    return { missingFields, uncertainItems };
}

/**
 * Adapts a StructuredConsultationNote into the ClinicalReport shape expected by
 * ClinicalReportModal and PrintableEMRDocument.
 */
export function toClinicalReport(note: StructuredConsultationNote): ClinicalReport {
    return {
        id: note.id,
        patient_id: note.patientId,
        patient_name: note.patientName,
        doctor_name: note.clinicianName,
        room_id: note.id,
        status: note.status === "approved" ? "approved" : "draft",
        summary: note.chiefComplaint || "Clinical encounter documentation.",
        chief_complaint: note.chiefComplaint,
        history_of_present_illness: note.transcript || note.chiefComplaint,
        past_medical_history: {
            past_conditions: note.medicalHistory ? [note.medicalHistory] : ["Not documented"],
            surgical_history: ["Not documented"],
            current_medications: note.medications.map((m) => `${m.name} ${m.dosage}`.trim()),
            allergies: note.allergies ? [note.allergies] : ["Not documented"],
            family_history: ["Not documented"],
        },
        vital_signs: {
            blood_pressure: note.vitals.bloodPressure || "Not recorded",
            heart_rate: note.vitals.heartRate || "Not recorded",
            temperature: note.vitals.temperature || "Not recorded",
            respiratory_rate: note.vitals.respiratoryRate || "Not recorded",
            spo2: note.vitals.spo2 || "Not recorded",
            observations: note.examinationFindings || "Not documented",
        },
        physical_examination: note.examinationFindings || "Not documented",
        assessment_and_impression: note.diagnoses.map((d) => `${d.diagnosis} (${d.code})`).join("; ") || "Pending clinician assessment",
        soap: {
            subjective: `${note.chiefComplaint}${note.symptomsAndDuration.length ? "\nSymptoms: " + note.symptomsAndDuration.map((s) => `${s.symptom} (${s.duration})`).join(", ") : ""}`,
            objective: `Vitals: BP ${note.vitals.bloodPressure || "N/A"}, HR ${note.vitals.heartRate || "N/A"}, Temp ${note.vitals.temperature || "N/A"}, SpO2 ${note.vitals.spo2 || "N/A"}.\nExam: ${note.examinationFindings || "Not documented"}`,
            assessment: note.diagnoses.map((d) => `${d.diagnosis} [${d.code}] (${d.source === "clinician_confirmed" ? "Confirmed" : "Provisional AI Suggestion"})`).join("; ") || "Pending clinician review",
            plan: `Medications: ${note.medications.map((m) => `${m.name} ${m.dosage} ${m.frequency}`.trim()).join("; ") || "None"}.\nInvestigations: ${note.investigations || "None"}.\nFollow-up: ${note.followUpPlan || "As advised"}.`,
        },
        symptoms: note.symptomsAndDuration.map((s) => ({
            symptom: s.symptom,
            name: s.symptom,
            duration: s.duration,
            severity: s.severity,
            status: s.source === "clinician_confirmed" ? "confirmed" : "ai_suggested",
        })),
        diagnosis_suggestions: note.diagnoses.map((d) => ({
            diagnosis: d.diagnosis,
            confidence: d.confidence || "Moderate",
            status: d.source === "clinician_confirmed" ? "Confirmed by Clinician" : "AI Suggestion (Unconfirmed)",
            supporting_evidence: d.rationale,
            is_differential: Boolean(d.uncertain),
        })),
        differential_diagnoses: note.diagnoses.map((d) => ({
            diagnosis: d.diagnosis,
            confidence: d.confidence || "Moderate",
            status: d.source === "clinician_confirmed" ? "Confirmed" : "Provisional",
            supporting_evidence: d.rationale,
        })),
        icd_10_codes: note.diagnoses
            .filter((d) => Boolean(d.code))
            .map((d) => ({
                code: d.code,
                description: d.diagnosis,
                supporting_evidence: d.rationale,
                coding_status: d.source === "clinician_confirmed" ? "Confirmed by Physician" : "Provisional (Awaiting Physician Confirmation)",
            })),
        treatment_plan: {
            medications: note.medications.map((m) => `${m.name} — ${m.dosage}, ${m.frequency}, ${m.duration}${m.instructions ? ` (${m.instructions})` : ""}`),
            medications_structured: note.medications.map((m) => ({
                medication: m.name,
                dosage: m.dosage,
                route: "Oral",
                frequency: m.frequency,
                duration: m.duration,
                instructions: m.instructions,
            })),
            investigations: note.investigations ? [note.investigations] : ["None ordered"],
            recommendations: note.clinicianNotes ? [note.clinicianNotes] : [],
            follow_up: note.followUpPlan,
            emergency_warnings: note.redFlagWarnings,
        },
        doctor_notes: note.clinicianNotes,
        consultation_date: note.date,
        created_at: note.date,
        approved_at: note.approvedAt,
        duration: note.durationSeconds,
        clinic_name: "AarogyaNote Clinical Documentation Services",
        document_title: "AAROGYANOTE — CLINICAL ENCOUNTER RECORD",
        document_id: note.id,
        encounter_type: "Voice-First Outpatient Documentation",
        source_disclosure: "Generated in AarogyaNote Phase 1 workspace. Clinician verification and sign-off required before permanent medical record archival.",
    };
}
