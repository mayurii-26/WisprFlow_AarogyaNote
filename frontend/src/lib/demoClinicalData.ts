import type { ClinicalReport } from "@/lib/consultationService";

// ─────────────────────────────────────────────────────────────────────────────
// SHARED TYPE DEFINITIONS
// Used by doctor pages for structured consultation notes and preferences.
// No hardcoded demo records — all data comes from Supabase at runtime.
// ─────────────────────────────────────────────────────────────────────────────

export type ClinicalNoteStatus = "draft" | "pending_review" | "approved";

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

// ─────────────────────────────────────────────────────────────────────────────
// PREFERENCE PERSISTENCE (localStorage, keyed per session — no hardcoded values)
// ─────────────────────────────────────────────────────────────────────────────

const PREFS_KEY = "aarogyanote_clinician_prefs_v1";

const EMPTY_PREFERENCES: ClinicianPreferences = {
    defaultLanguage: "en-IN",
    noteTemplate: "soap_standard",
    autoExtractPreview: true,
    voiceReadbackEnabled: true,
    clinicName: "",
    specialty: "",
    regNumber: "",
    phone: "",
};

export function loadClinicianPreferences(): ClinicianPreferences {
    if (typeof window === "undefined") return EMPTY_PREFERENCES;
    try {
        const raw = window.localStorage.getItem(PREFS_KEY);
        if (!raw) return EMPTY_PREFERENCES;
        return { ...EMPTY_PREFERENCES, ...JSON.parse(raw) };
    } catch {
        return EMPTY_PREFERENCES;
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

// ─────────────────────────────────────────────────────────────────────────────
// CONSULTATION NOTE PERSISTENCE (sessionStorage — for in-progress drafts only)
// ─────────────────────────────────────────────────────────────────────────────

const CONSULTATIONS_KEY = "aarogyanote_consultation_drafts_v1";

export function loadDraftConsultations(): StructuredConsultationNote[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.sessionStorage.getItem(CONSULTATIONS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveDraftConsultations(notes: StructuredConsultationNote[]): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(CONSULTATIONS_KEY, JSON.stringify(notes));
    } catch {
        // Ignore storage quota errors
    }
}

export function upsertDraftConsultation(note: StructuredConsultationNote): StructuredConsultationNote[] {
    const existing = loadDraftConsultations();
    const idx = existing.findIndex((n) => n.id === note.id);
    const updated =
        idx >= 0
            ? existing.map((n, i) => (i === idx ? note : n))
            : [note, ...existing];
    saveDraftConsultations(updated);
    return updated;
}

// ─────────────────────────────────────────────────────────────────────────────
// CLINICAL COMPLETENESS ANALYSIS
// ─────────────────────────────────────────────────────────────────────────────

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
    if (
        !note.vitals.bloodPressure.trim() &&
        !note.vitals.temperature.trim() &&
        !note.vitals.spo2.trim()
    ) {
        missingFields.push("Vital signs");
    }
    if (!note.examinationFindings.trim()) missingFields.push("Examination findings");
    if (note.diagnoses.length === 0) missingFields.push("Diagnosis / clinical impression");
    if (!note.followUpPlan.trim()) missingFields.push("Follow-up plan");

    if (!note.chiefComplaintConfirmed)
        uncertainItems.push("Chief complaint not yet confirmed by clinician");
    if (!note.allergiesConfirmed) uncertainItems.push("Allergies status unconfirmed");
    if (!note.examinationConfirmed && note.examinationFindings.trim()) {
        uncertainItems.push("Examination findings pending confirmation");
    }
    note.diagnoses.forEach((d) => {
        if (d.source === "ai_suggested" || d.uncertain) {
            uncertainItems.push(
                `Diagnosis "${d.diagnosis}" (${d.code || "No code"}) is AI-suggested / provisional`
            );
        }
    });
    note.medications.forEach((m) => {
        if (m.source === "ai_suggested") {
            uncertainItems.push(`Medication "${m.name}" requires clinician verification`);
        }
    });

    return { missingFields, uncertainItems };
}

// ─────────────────────────────────────────────────────────────────────────────
// SHAPE ADAPTER: StructuredConsultationNote → ClinicalReport
// ─────────────────────────────────────────────────────────────────────────────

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
        assessment_and_impression:
            note.diagnoses.map((d) => `${d.diagnosis} (${d.code})`).join("; ") ||
            "Pending clinician assessment",
        soap: {
            subjective: `${note.chiefComplaint}${
                note.symptomsAndDuration.length
                    ? "\nSymptoms: " +
                      note.symptomsAndDuration
                          .map((s) => `${s.symptom} (${s.duration})`)
                          .join(", ")
                    : ""
            }`,
            objective: `Vitals: BP ${note.vitals.bloodPressure || "N/A"}, HR ${
                note.vitals.heartRate || "N/A"
            }, Temp ${note.vitals.temperature || "N/A"}, SpO2 ${
                note.vitals.spo2 || "N/A"
            }.\nExam: ${note.examinationFindings || "Not documented"}`,
            assessment:
                note.diagnoses
                    .map(
                        (d) =>
                            `${d.diagnosis} [${d.code}] (${
                                d.source === "clinician_confirmed"
                                    ? "Confirmed"
                                    : "Provisional AI Suggestion"
                            })`
                    )
                    .join("; ") || "Pending clinician review",
            plan: `Medications: ${
                note.medications
                    .map((m) => `${m.name} ${m.dosage} ${m.frequency}`.trim())
                    .join("; ") || "None"
            }.\nInvestigations: ${note.investigations || "None"}.\nFollow-up: ${
                note.followUpPlan || "As advised"
            }.`,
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
            status:
                d.source === "clinician_confirmed"
                    ? "Confirmed by Clinician"
                    : "AI Suggestion (Unconfirmed)",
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
                coding_status:
                    d.source === "clinician_confirmed"
                        ? "Confirmed by Physician"
                        : "Provisional (Awaiting Physician Confirmation)",
            })),
        treatment_plan: {
            medications: note.medications.map(
                (m) =>
                    `${m.name} — ${m.dosage}, ${m.frequency}, ${m.duration}${
                        m.instructions ? ` (${m.instructions})` : ""
                    }`
            ),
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
        document_id: note.id,
        encounter_type: "Voice-First Outpatient Documentation",
        source_disclosure:
            "Generated by AarogyaNote. Clinician verification and sign-off required before permanent medical record archival.",
    };
}

// Keep legacy aliases so existing imports don't break while pages are updated
/** @deprecated Use loadDraftConsultations */
export const loadDemoConsultations = loadDraftConsultations;
/** @deprecated Use saveDraftConsultations */
export const saveDemoConsultations = saveDraftConsultations;
/** @deprecated Use upsertDraftConsultation */
export const upsertDemoConsultation = upsertDraftConsultation;

// ─────────────────────────────────────────────────────────────────────────────
// LEGACY DEMO PATIENT FUNCTIONS (Deprecated - use real Supabase data instead)
// ─────────────────────────────────────────────────────────────────────────────

export type DemoPatient = {
    id: string;
    name: string;
    age: number;
    gender: "Male" | "Female" | "Other";
    phone: string;
    bloodGroup: string;
    location: string;
    lastConsultation: string;
    allergies: string[];
    medicalHistory: string[];
    currentMedications: string[];
    primaryCondition: string;
};

/** @deprecated - Patients should be fetched from Supabase. Returns empty array. */
export function loadDemoPatients(): DemoPatient[] {
    // No demo patients - all patients should come from Supabase
    return [];
}

/** @deprecated - Patients should be saved to Supabase, not localStorage. */
export function saveDemoPatients(_patients: DemoPatient[]): void {
    // No-op: demo patients are deprecated
}
