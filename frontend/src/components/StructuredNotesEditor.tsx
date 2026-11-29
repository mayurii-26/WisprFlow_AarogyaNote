"use client";

import type {
    StructuredConsultationNote,
    StructuredDiagnosisEntry,
    StructuredMedicationEntry,
} from "@/lib/demoClinicalData";

interface StructuredNotesEditorProps {
    note: StructuredConsultationNote;
    onChange: (updated: StructuredConsultationNote) => void;
    readOnly?: boolean;
}

function SourceBadge({ confirmed, onToggle, readOnly }: { confirmed: boolean; onToggle: () => void; readOnly?: boolean }) {
    return (
        <button
            type="button"
            disabled={readOnly}
            onClick={onToggle}
            title={readOnly ? undefined : "Toggle between AI Suggestion and Clinician Confirmed"}
            className={`an-pill ${confirmed ? "green" : "amber"}`}
            style={{
                cursor: readOnly ? "default" : "pointer",
                borderStyle: "solid",
            }}
        >
            {confirmed ? "✓ Clinician Confirmed" : "⚠ AI Suggestion / Unconfirmed"}
        </button>
    );
}

export default function StructuredNotesEditor({
    note,
    onChange,
    readOnly = false,
}: StructuredNotesEditorProps) {
    const updateField = <K extends keyof StructuredConsultationNote>(
        key: K,
        value: StructuredConsultationNote[K]
    ) => {
        onChange({
            ...note,
            [key]: value,
            updatedAt: new Date().toISOString(),
        });
    };

    const addSymptom = () => {
        updateField("symptomsAndDuration", [
            ...note.symptomsAndDuration,
            { symptom: "", duration: "", severity: "Moderate", source: "clinician_confirmed" },
        ]);
    };

    const updateSymptom = (
        index: number,
        patch: Partial<StructuredConsultationNote["symptomsAndDuration"][number]>
    ) => {
        const next = note.symptomsAndDuration.map((s, i) => (i === index ? { ...s, ...patch } : s));
        updateField("symptomsAndDuration", next);
    };

    const removeSymptom = (index: number) => {
        updateField(
            "symptomsAndDuration",
            note.symptomsAndDuration.filter((_, i) => i !== index)
        );
    };

    const addDiagnosis = () => {
        const nextDx: StructuredDiagnosisEntry = {
            id: `dx_${Date.now()}`,
            code: "",
            diagnosis: "",
            rationale: "",
            source: "clinician_confirmed",
            confidence: "Moderate",
            uncertain: false,
        };
        updateField("diagnoses", [...note.diagnoses, nextDx]);
    };

    const updateDiagnosis = (index: number, patch: Partial<StructuredDiagnosisEntry>) => {
        const next = note.diagnoses.map((d, i) => (i === index ? { ...d, ...patch } : d));
        updateField("diagnoses", next);
    };

    const removeDiagnosis = (index: number) => {
        updateField(
            "diagnoses",
            note.diagnoses.filter((_, i) => i !== index)
        );
    };

    const addMedication = () => {
        const nextMed: StructuredMedicationEntry = {
            id: `rx_${Date.now()}`,
            name: "",
            dosage: "",
            frequency: "",
            duration: "",
            instructions: "",
            source: "clinician_confirmed",
        };
        updateField("medications", [...note.medications, nextMed]);
    };

    const updateMedication = (index: number, patch: Partial<StructuredMedicationEntry>) => {
        const next = note.medications.map((m, i) => (i === index ? { ...m, ...patch } : m));
        updateField("medications", next);
    };

    const removeMedication = (index: number) => {
        updateField(
            "medications",
            note.medications.filter((_, i) => i !== index)
        );
    };

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* Provenance Legend */}
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "10px",
                    padding: "12px 16px",
                    borderRadius: "var(--an-radius-sm)",
                    background: "var(--an-sage-pale)",
                    border: "1px solid var(--an-border-strong)",
                    fontSize: "0.8rem",
                    color: "var(--an-text-strong)",
                }}
            >
                <span>
                    <strong>Clinical Provenance:</strong> AI-generated suggestions stay provisional until explicitly confirmed by a clinician.
                </span>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <span className="an-pill amber">⚠ AI Suggestion / Unconfirmed</span>
                    <span className="an-pill green">✓ Clinician Confirmed</span>
                </div>
            </div>

            {/* 1. Chief Complaints */}
            <div className="card">
                <div className="card-header" style={{ padding: "14px 18px" }}>
                    <div>
                        <div className="card-title">1. Chief Complaints</div>
                        <div className="card-subtitle">Primary reason for visit</div>
                    </div>
                    <SourceBadge
                        confirmed={note.chiefComplaintConfirmed}
                        readOnly={readOnly}
                        onToggle={() => updateField("chiefComplaintConfirmed", !note.chiefComplaintConfirmed)}
                    />
                </div>
                <div className="card-body" style={{ padding: "14px 18px" }}>
                    <textarea
                        className="an-textarea"
                        rows={2}
                        disabled={readOnly}
                        value={note.chiefComplaint}
                        onChange={(e) => updateField("chiefComplaint", e.target.value)}
                        placeholder="Enter primary complaint and duration (e.g., Throbbing frontal headache for 3 days)..."
                    />
                </div>
            </div>

            {/* 2. Symptoms and Duration */}
            <div className="card">
                <div className="card-header" style={{ padding: "14px 18px" }}>
                    <div>
                        <div className="card-title">2. Symptoms &amp; Duration</div>
                        <div className="card-subtitle">Structured symptom timeline and severity</div>
                    </div>
                    {!readOnly && (
                        <button type="button" className="an-btn-secondary" style={{ padding: "6px 12px", fontSize: "0.78rem" }} onClick={addSymptom}>
                            + Add Symptom
                        </button>
                    )}
                </div>
                <div className="card-body" style={{ padding: "14px 18px" }}>
                    {note.symptomsAndDuration.length === 0 ? (
                        <p style={{ margin: 0, color: "var(--an-muted)", fontSize: "0.84rem" }}>
                            No structured symptoms added yet.
                        </p>
                    ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                            {note.symptomsAndDuration.map((s, idx) => (
                                <div
                                    key={idx}
                                    style={{
                                        display: "grid",
                                        gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                                        gap: "8px",
                                        alignItems: "center",
                                        padding: "10px",
                                        borderRadius: "var(--an-radius-sm)",
                                        background: "var(--an-ivory-soft)",
                                        border: "1px solid var(--d-border-light)",
                                    }}
                                >
                                    <input
                                        type="text"
                                        className="an-input"
                                        disabled={readOnly}
                                        value={s.symptom}
                                        onChange={(e) => updateSymptom(idx, { symptom: e.target.value })}
                                        placeholder="Symptom"
                                    />
                                    <input
                                        type="text"
                                        className="an-input"
                                        disabled={readOnly}
                                        value={s.duration}
                                        onChange={(e) => updateSymptom(idx, { duration: e.target.value })}
                                        placeholder="Duration (e.g. 3 days)"
                                    />
                                    <select
                                        className="an-select"
                                        disabled={readOnly}
                                        value={s.severity}
                                        onChange={(e) => updateSymptom(idx, { severity: e.target.value as "Mild" | "Moderate" | "Severe" })}
                                    >
                                        <option value="Mild">Mild</option>
                                        <option value="Moderate">Moderate</option>
                                        <option value="Severe">Severe</option>
                                    </select>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                                        <SourceBadge
                                            confirmed={s.source === "clinician_confirmed"}
                                            readOnly={readOnly}
                                            onToggle={() =>
                                                updateSymptom(idx, {
                                                    source: s.source === "clinician_confirmed" ? "ai_suggested" : "clinician_confirmed",
                                                })
                                            }
                                        />
                                        {!readOnly && (
                                            <button
                                                type="button"
                                                onClick={() => removeSymptom(idx)}
                                                style={{ background: "none", border: "none", color: "var(--an-error)", cursor: "pointer", fontWeight: 700, padding: "4px 6px" }}
                                                aria-label="Remove symptom"
                                            >
                                                ×
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* 3. Medical History & 4. Allergies */}
            <div className="an-two-col">
                <div className="card">
                    <div className="card-header" style={{ padding: "14px 18px" }}>
                        <div className="card-title">3. Medical History</div>
                        <SourceBadge
                            confirmed={note.medicalHistoryConfirmed}
                            readOnly={readOnly}
                            onToggle={() => updateField("medicalHistoryConfirmed", !note.medicalHistoryConfirmed)}
                        />
                    </div>
                    <div className="card-body" style={{ padding: "14px 18px" }}>
                        <textarea
                            className="an-textarea"
                            rows={3}
                            disabled={readOnly}
                            value={note.medicalHistory}
                            onChange={(e) => updateField("medicalHistory", e.target.value)}
                            placeholder="Chronic conditions, past surgeries, baseline history..."
                        />
                    </div>
                </div>

                <div className="card">
                    <div className="card-header" style={{ padding: "14px 18px" }}>
                        <div className="card-title">4. Allergies</div>
                        <SourceBadge
                            confirmed={note.allergiesConfirmed}
                            readOnly={readOnly}
                            onToggle={() => updateField("allergiesConfirmed", !note.allergiesConfirmed)}
                        />
                    </div>
                    <div className="card-body" style={{ padding: "14px 18px" }}>
                        <textarea
                            className="an-textarea"
                            rows={3}
                            disabled={readOnly}
                            value={note.allergies}
                            onChange={(e) => updateField("allergies", e.target.value)}
                            placeholder="Drug, food, or environmental allergies (or NKDA)..."
                        />
                    </div>
                </div>
            </div>

            {/* 5. Vital Signs */}
            <div className="card">
                <div className="card-header" style={{ padding: "14px 18px" }}>
                    <div>
                        <div className="card-title">5. Vital Signs</div>
                        <div className="card-subtitle">Measured clinical parameters</div>
                    </div>
                </div>
                <div className="card-body" style={{ padding: "14px 18px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "12px" }}>
                    {[
                        { key: "bloodPressure", label: "Blood Pressure", placeholder: "120/80 mmHg" },
                        { key: "heartRate", label: "Heart Rate", placeholder: "76 bpm" },
                        { key: "temperature", label: "Temperature", placeholder: "98.6 °F" },
                        { key: "spo2", label: "SpO₂", placeholder: "98%" },
                        { key: "respiratoryRate", label: "Resp. Rate", placeholder: "16 /min" },
                    ].map((field) => (
                        <div key={field.key}>
                            <label style={{ display: "block", fontSize: "0.75rem", fontWeight: 600, color: "var(--an-muted)", marginBottom: "4px" }}>
                                {field.label}
                            </label>
                            <input
                                type="text"
                                className="an-input"
                                disabled={readOnly}
                                value={note.vitals[field.key as keyof typeof note.vitals]}
                                onChange={(e) =>
                                    updateField("vitals", {
                                        ...note.vitals,
                                        [field.key]: e.target.value,
                                    })
                                }
                                placeholder={field.placeholder}
                            />
                        </div>
                    ))}
                </div>
            </div>

            {/* 6. Examination Findings */}
            <div className="card">
                <div className="card-header" style={{ padding: "14px 18px" }}>
                    <div>
                        <div className="card-title">6. Examination Findings</div>
                        <div className="card-subtitle">Objective physical / observational exam</div>
                    </div>
                    <SourceBadge
                        confirmed={note.examinationConfirmed}
                        readOnly={readOnly}
                        onToggle={() => updateField("examinationConfirmed", !note.examinationConfirmed)}
                    />
                </div>
                <div className="card-body" style={{ padding: "14px 18px" }}>
                    <textarea
                        className="an-textarea"
                        rows={3}
                        disabled={readOnly}
                        value={note.examinationFindings}
                        onChange={(e) => updateField("examinationFindings", e.target.value)}
                        placeholder="Record general appearance, systemic examination findings..."
                    />
                </div>
            </div>

            {/* 7. Diagnosis Suggestions for Professional Review */}
            <div className="card">
                <div className="card-header" style={{ padding: "14px 18px" }}>
                    <div>
                        <div className="card-title">7. Diagnosis Suggestions for Professional Review</div>
                        <div className="card-subtitle">Distinguishes provisional AI suggestions from clinician-confirmed diagnoses</div>
                    </div>
                    {!readOnly && (
                        <button type="button" className="an-btn-secondary" style={{ padding: "6px 12px", fontSize: "0.78rem" }} onClick={addDiagnosis}>
                            + Add Diagnosis
                        </button>
                    )}
                </div>
                <div className="card-body" style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: "12px" }}>
                    {note.diagnoses.length === 0 ? (
                        <p style={{ margin: 0, color: "var(--an-muted)", fontSize: "0.84rem" }}>
                            No diagnoses documented yet. Add a diagnosis or review AI suggestions.
                        </p>
                    ) : (
                        note.diagnoses.map((dx, idx) => (
                            <div
                                key={dx.id}
                                style={{
                                    padding: "12px 14px",
                                    borderRadius: "var(--an-radius-sm)",
                                    border: `1px solid ${dx.source === "clinician_confirmed" ? "var(--an-success-border)" : "var(--an-warning-border)"}`,
                                    background: dx.source === "clinician_confirmed" ? "var(--an-success-light)" : "var(--an-warning-light)",
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: "8px",
                                }}
                            >
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                                    <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                                        <SourceBadge
                                            confirmed={dx.source === "clinician_confirmed"}
                                            readOnly={readOnly}
                                            onToggle={() =>
                                                updateDiagnosis(idx, {
                                                    source: dx.source === "clinician_confirmed" ? "ai_suggested" : "clinician_confirmed",
                                                })
                                            }
                                        />
                                        {dx.uncertain && <span className="an-pill info">Uncertain / Differential</span>}
                                    </div>
                                    {!readOnly && (
                                        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                                            <label style={{ fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }}>
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(dx.uncertain)}
                                                    onChange={(e) => updateDiagnosis(idx, { uncertain: e.target.checked })}
                                                    style={{ accentColor: "var(--an-forest)" }}
                                                />
                                                Mark uncertain
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => removeDiagnosis(idx)}
                                                style={{ background: "none", border: "none", color: "var(--an-error)", cursor: "pointer", fontSize: "0.8rem", fontWeight: 600 }}
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    )}
                                </div>

                                <div style={{ display: "grid", gridTemplateColumns: "140px minmax(0, 1fr)", gap: "10px" }}>
                                    <input
                                        type="text"
                                        className="an-input"
                                        disabled={readOnly}
                                        value={dx.code}
                                        onChange={(e) => updateDiagnosis(idx, { code: e.target.value })}
                                        placeholder="ICD-10 (e.g. R51.9)"
                                    />
                                    <input
                                        type="text"
                                        className="an-input"
                                        disabled={readOnly}
                                        value={dx.diagnosis}
                                        onChange={(e) => updateDiagnosis(idx, { diagnosis: e.target.value })}
                                        placeholder="Condition / diagnosis name"
                                    />
                                </div>

                                <input
                                    type="text"
                                    className="an-input"
                                    disabled={readOnly}
                                    value={dx.rationale}
                                    onChange={(e) => updateDiagnosis(idx, { rationale: e.target.value })}
                                    placeholder="Supporting clinical rationale from transcript / exam"
                                />
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* 8. Treatment and Follow-up Plan */}
            <div className="card">
                <div className="card-header" style={{ padding: "14px 18px" }}>
                    <div>
                        <div className="card-title">8. Treatment &amp; Follow-up Plan</div>
                        <div className="card-subtitle">Medications, investigations, follow-up, and emergency red-flag advice</div>
                    </div>
                    {!readOnly && (
                        <button type="button" className="an-btn-secondary" style={{ padding: "6px 12px", fontSize: "0.78rem" }} onClick={addMedication}>
                            + Add Medication
                        </button>
                    )}
                </div>
                <div className="card-body" style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: "14px" }}>
                    {note.medications.length > 0 && (
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                            {note.medications.map((med, idx) => (
                                <div
                                    key={med.id}
                                    style={{
                                        padding: "12px",
                                        borderRadius: "var(--an-radius-sm)",
                                        border: "1px solid var(--an-border)",
                                        background: "var(--an-ivory-soft)",
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: "8px",
                                    }}
                                >
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                                        <SourceBadge
                                            confirmed={med.source === "clinician_confirmed"}
                                            readOnly={readOnly}
                                            onToggle={() =>
                                                updateMedication(idx, {
                                                    source: med.source === "clinician_confirmed" ? "ai_suggested" : "clinician_confirmed",
                                                })
                                            }
                                        />
                                        {!readOnly && (
                                            <button
                                                type="button"
                                                onClick={() => removeMedication(idx)}
                                                style={{ background: "none", border: "none", color: "var(--an-error)", cursor: "pointer", fontSize: "0.8rem", fontWeight: 600 }}
                                            >
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "8px" }}>
                                        <input
                                            type="text"
                                            className="an-input"
                                            disabled={readOnly}
                                            value={med.name}
                                            onChange={(e) => updateMedication(idx, { name: e.target.value })}
                                            placeholder="Medication name"
                                        />
                                        <input
                                            type="text"
                                            className="an-input"
                                            disabled={readOnly}
                                            value={med.dosage}
                                            onChange={(e) => updateMedication(idx, { dosage: e.target.value })}
                                            placeholder="Dosage (e.g. 500 mg)"
                                        />
                                        <input
                                            type="text"
                                            className="an-input"
                                            disabled={readOnly}
                                            value={med.frequency}
                                            onChange={(e) => updateMedication(idx, { frequency: e.target.value })}
                                            placeholder="Frequency (e.g. BD)"
                                        />
                                        <input
                                            type="text"
                                            className="an-input"
                                            disabled={readOnly}
                                            value={med.duration}
                                            onChange={(e) => updateMedication(idx, { duration: e.target.value })}
                                            placeholder="Duration (e.g. 5 days)"
                                        />
                                    </div>
                                    <input
                                        type="text"
                                        className="an-input"
                                        disabled={readOnly}
                                        value={med.instructions}
                                        onChange={(e) => updateMedication(idx, { instructions: e.target.value })}
                                        placeholder="Instructions (e.g. Take after meals)"
                                    />
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="an-two-col">
                        <div>
                            <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: "4px" }}>
                                Investigations / Lab Orders
                            </label>
                            <textarea
                                className="an-textarea"
                                rows={2}
                                disabled={readOnly}
                                value={note.investigations}
                                onChange={(e) => updateField("investigations", e.target.value)}
                                placeholder="e.g. CBC, Fasting Glucose, or None indicated"
                            />
                        </div>
                        <div>
                            <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: "4px" }}>
                                Follow-up Plan
                            </label>
                            <textarea
                                className="an-textarea"
                                rows={2}
                                disabled={readOnly}
                                value={note.followUpPlan}
                                onChange={(e) => updateField("followUpPlan", e.target.value)}
                                placeholder="e.g. Follow up in 5 days or if symptoms worsen"
                            />
                        </div>
                    </div>

                    <div className="an-two-col">
                        <div>
                            <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: "4px", color: "var(--an-error)" }}>
                                Emergency Red-Flag Warnings
                            </label>
                            <textarea
                                className="an-textarea"
                                rows={2}
                                disabled={readOnly}
                                value={note.redFlagWarnings}
                                onChange={(e) => updateField("redFlagWarnings", e.target.value)}
                                placeholder="Warning signs requiring urgent care..."
                            />
                        </div>
                        <div>
                            <label style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: "4px" }}>
                                Clinician Remarks
                            </label>
                            <textarea
                                className="an-textarea"
                                rows={2}
                                disabled={readOnly}
                                value={note.clinicianNotes}
                                onChange={(e) => updateField("clinicianNotes", e.target.value)}
                                placeholder="Additional counseling or clinical notes..."
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
