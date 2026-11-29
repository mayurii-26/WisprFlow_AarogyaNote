"use client";

import { Suspense, useEffect, useMemo, useState, FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
    loadDemoPatients,
    saveDemoPatients,
    type DemoPatient,
} from "@/lib/demoClinicalData";

function PatientsDirectoryContent() {
    const searchParams = useSearchParams();
    const initialQuery = searchParams.get("q") || "";

    const [patients, setPatients] = useState<DemoPatient[]>([]);
    const [search, setSearch] = useState(initialQuery);
    const [genderFilter, setGenderFilter] = useState<"ALL" | "Female" | "Male" | "Other">("ALL");
    const [showAddModal, setShowAddModal] = useState(false);

    // Add Patient form state
    const [newName, setNewName] = useState("");
    const [newAge, setNewAge] = useState("");
    const [newGender, setNewGender] = useState<"Female" | "Male" | "Other">("Female");
    const [newPhone, setNewPhone] = useState("");
    const [newBloodGroup, setNewBloodGroup] = useState("O+");
    const [newLocation, setNewLocation] = useState("");
    const [newAllergies, setNewAllergies] = useState("");
    const [newHistory, setNewHistory] = useState("");
    const [newCondition, setNewCondition] = useState("");
    const [formError, setFormError] = useState<string | null>(null);
    const [bannerMsg, setBannerMsg] = useState<string | null>(null);

    useEffect(() => {
        queueMicrotask(() => {
            setPatients(loadDemoPatients());
            if (initialQuery) {
                setSearch(initialQuery);
            }
        });
    }, [initialQuery]);

    const filteredPatients = useMemo(() => {
        const q = search.trim().toLowerCase();
        return patients.filter((p) => {
            if (genderFilter !== "ALL" && p.gender !== genderFilter) return false;
            if (!q) return true;
            return (
                p.name.toLowerCase().includes(q) ||
                p.id.toLowerCase().includes(q) ||
                p.phone.toLowerCase().includes(q) ||
                p.primaryCondition.toLowerCase().includes(q) ||
                p.location.toLowerCase().includes(q)
            );
        });
    }, [patients, search, genderFilter]);

    const handleAddPatient = (e: FormEvent) => {
        e.preventDefault();
        setFormError(null);

        const ageNum = Number(newAge);
        if (!newName.trim() || !newAge || Number.isNaN(ageNum) || ageNum <= 0 || ageNum > 125) {
            setFormError("Please enter a valid patient full name and age (1–125).");
            return;
        }

        const nextId = `AN-PAT-${1001 + patients.length}`;
        const created: DemoPatient = {
            id: nextId,
            name: newName.trim(),
            age: ageNum,
            gender: newGender,
            phone: newPhone.trim() || "Not provided",
            bloodGroup: newBloodGroup,
            location: newLocation.trim() || "Not provided",
            lastConsultation: "No consultations yet",
            allergies: newAllergies
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            medicalHistory: newHistory
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            currentMedications: [],
            primaryCondition: newCondition.trim() || "New Patient Intake",
        };

        const updated = [created, ...patients];
        setPatients(updated);
        saveDemoPatients(updated);
        setShowAddModal(false);
        setNewName("");
        setNewAge("");
        setNewPhone("");
        setNewLocation("");
        setNewAllergies("");
        setNewHistory("");
        setNewCondition("");
        setBannerMsg(`Added ${created.name} (${created.id}) to local demonstration directory.`);
    };

    return (
        <div style={{ paddingBottom: "36px" }}>
            <div className="an-demo-banner">
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className="an-pill sage">Demo Directory</span>
                    <span>
                        Synthetic patient records stored in browser session only. Live database sync connects in subsequent deployment.
                    </span>
                </div>
            </div>

            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Clinical Registry</div>
                    <h1>Patient Directory</h1>
                    <p>Manage patient demographics, allergies, and start voice-first consultations</p>
                </div>
                <button type="button" className="an-btn-primary" onClick={() => setShowAddModal(true)}>
                    + Register Patient
                </button>
            </div>

            {bannerMsg && (
                <div className="an-alert success">
                    <span>✓ {bannerMsg}</span>
                    <button
                        type="button"
                        onClick={() => setBannerMsg(null)}
                        style={{ background: "none", border: "none", cursor: "pointer", fontWeight: 700, color: "inherit" }}
                    >
                        ×
                    </button>
                </div>
            )}

            {/* Search & Segmented Filter Toolbar */}
            <div className="card" style={{ marginBottom: "20px" }}>
                <div className="card-body" style={{ display: "flex", gap: "14px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{ flex: "1 1 280px" }}>
                        <input
                            type="text"
                            className="an-input"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Filter by Patient ID, name, phone, location, or clinical focus..."
                            aria-label="Filter patients"
                        />
                    </div>
                    <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                        <div className="an-chip-group" role="group" aria-label="Filter by gender">
                            {(["ALL", "Female", "Male", "Other"] as const).map((g) => (
                                <button
                                    key={g}
                                    type="button"
                                    onClick={() => setGenderFilter(g)}
                                    className={`an-chip-btn ${genderFilter === g ? "active" : ""}`}
                                >
                                    {g === "ALL" ? "All Genders" : g}
                                </button>
                            ))}
                        </div>
                        {(search || genderFilter !== "ALL") && (
                            <button
                                type="button"
                                className="an-btn-secondary"
                                style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                onClick={() => {
                                    setSearch("");
                                    setGenderFilter("ALL");
                                }}
                            >
                                Clear
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Patient Directory Table */}
            <div className="card">
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon forest">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
                                <circle cx="9" cy="7" r="4" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">Registered Patients ({filteredPatients.length})</div>
                            <div className="card-subtitle">Click a patient to inspect full history or launch consultation</div>
                        </div>
                    </div>
                </div>

                <div className="card-body" style={{ padding: 0 }}>
                    {filteredPatients.length === 0 ? (
                        <div style={{ padding: "44px 20px", textAlign: "center", color: "var(--an-muted)" }}>
                            No matching patients found. Try adjusting your search or register a new patient.
                        </div>
                    ) : (
                        <div className="an-table-wrap">
                            <table className="an-table">
                                <thead>
                                    <tr>
                                        <th>Patient ID</th>
                                        <th>Patient Name</th>
                                        <th>Age / Gender</th>
                                        <th>Contact</th>
                                        <th>Last Visit</th>
                                        <th>Allergies / Alerts</th>
                                        <th style={{ textAlign: "right" }}>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredPatients.map((p) => (
                                        <tr key={p.id}>
                                            <td style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, color: "var(--an-forest)" }}>
                                                {p.id}
                                            </td>
                                            <td>
                                                <div style={{ fontWeight: 700, color: "var(--an-text-strong)" }}>{p.name}</div>
                                                <div style={{ fontSize: "0.75rem", color: "var(--an-muted)" }}>{p.location}</div>
                                            </td>
                                            <td>
                                                {p.age} yrs · {p.gender}
                                            </td>
                                            <td>{p.phone}</td>
                                            <td>{p.lastConsultation}</td>
                                            <td>
                                                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                                    {p.allergies.length > 0 ? (
                                                        <span className="an-pill red">{p.allergies[0]}</span>
                                                    ) : (
                                                        <span className="an-pill slate">Unverified</span>
                                                    )}
                                                </div>
                                            </td>
                                            <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                                <div style={{ display: "inline-flex", gap: "8px" }}>
                                                    <Link
                                                        href={`/doctor/patients/${encodeURIComponent(p.id)}`}
                                                        className="an-btn-secondary"
                                                        style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                                    >
                                                        View Patient Profile
                                                    </Link>
                                                    <Link
                                                        href={`/doctor/consultation?patient_id=${encodeURIComponent(p.id)}`}
                                                        className="an-btn-primary"
                                                        style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                                                    >
                                                        Start Consult
                                                    </Link>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {/* Add Patient Modal */}
            {showAddModal && (
                <div
                    className="an-modal-backdrop"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowAddModal(false);
                    }}
                >
                    <div
                        className="card"
                        style={{
                            width: "100%",
                            maxWidth: "560px",
                            maxHeight: "90vh",
                            overflowY: "auto",
                        }}
                    >
                        <div className="card-header">
                            <div>
                                <div className="card-title">Register New Patient (Local Demo Session)</div>
                                <div className="card-subtitle">Creates a patient record in this browser session</div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowAddModal(false)}
                                style={{ background: "none", border: "none", fontSize: "1.4rem", cursor: "pointer", color: "var(--an-muted)" }}
                            >
                                ×
                            </button>
                        </div>

                        <form onSubmit={handleAddPatient} className="card-body" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                            {formError && <div className="an-alert error" style={{ marginBottom: 0 }}>{formError}</div>}

                            <div>
                                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                    Full Name *
                                </label>
                                <input
                                    type="text"
                                    className="an-input"
                                    value={newName}
                                    onChange={(e) => setNewName(e.target.value)}
                                    placeholder="e.g. Priya Sharma"
                                    required
                                />
                            </div>

                            <div className="an-two-col">
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                        Age (years) *
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={125}
                                        className="an-input"
                                        value={newAge}
                                        onChange={(e) => setNewAge(e.target.value)}
                                        placeholder="35"
                                        required
                                    />
                                </div>
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                        Gender *
                                    </label>
                                    <select
                                        className="an-select"
                                        value={newGender}
                                        onChange={(e) => setNewGender(e.target.value as "Female" | "Male" | "Other")}
                                    >
                                        <option value="Female">Female</option>
                                        <option value="Male">Male</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </div>
                            </div>

                            <div className="an-two-col">
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                        Contact Phone
                                    </label>
                                    <input
                                        type="text"
                                        className="an-input"
                                        value={newPhone}
                                        onChange={(e) => setNewPhone(e.target.value)}
                                        placeholder="+91 98XXX XXXXX"
                                    />
                                </div>
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                        Blood Group
                                    </label>
                                    <select className="an-select" value={newBloodGroup} onChange={(e) => setNewBloodGroup(e.target.value)}>
                                        {["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-", "Unknown"].map((bg) => (
                                            <option key={bg} value={bg}>{bg}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="an-two-col">
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                        City / Village
                                    </label>
                                    <input
                                        type="text"
                                        className="an-input"
                                        value={newLocation}
                                        onChange={(e) => setNewLocation(e.target.value)}
                                        placeholder="e.g. Pune, Maharashtra"
                                    />
                                </div>
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                        Primary Clinical Focus
                                    </label>
                                    <input
                                        type="text"
                                        className="an-input"
                                        value={newCondition}
                                        onChange={(e) => setNewCondition(e.target.value)}
                                        placeholder="e.g. Fever & Cough"
                                    />
                                </div>
                            </div>

                            <div>
                                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                    Known Allergies (comma-separated)
                                </label>
                                <input
                                    type="text"
                                    className="an-input"
                                    value={newAllergies}
                                    onChange={(e) => setNewAllergies(e.target.value)}
                                    placeholder="e.g. Penicillin, NSAIDs (leave blank if unverified)"
                                />
                            </div>

                            <div>
                                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "4px" }}>
                                    Relevant Medical History (comma-separated)
                                </label>
                                <input
                                    type="text"
                                    className="an-input"
                                    value={newHistory}
                                    onChange={(e) => setNewHistory(e.target.value)}
                                    placeholder="e.g. Hypertension, Type 2 Diabetes"
                                />
                            </div>

                            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "6px" }}>
                                <button type="button" className="an-btn-secondary" onClick={() => setShowAddModal(false)}>
                                    Cancel
                                </button>
                                <button type="submit" className="an-btn-primary">
                                    Save Patient (Demo)
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function PatientsDirectoryPage() {
    return (
        <Suspense fallback={<div style={{ padding: "40px", textAlign: "center", color: "var(--an-muted)" }}>Loading patient directory...</div>}>
            <PatientsDirectoryContent />
        </Suspense>
    );
}
