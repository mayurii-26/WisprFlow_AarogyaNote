"use client";

import { Suspense, useEffect, useMemo, useState, useCallback, FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getRegisteredPatients, createPatientProfile, deletePatientProfile, type RegisteredPatient } from "@/lib/consultationService";

function PatientsDirectoryContent() {
    const { user } = useAuth();
    const searchParams = useSearchParams();
    const initialQuery = searchParams.get("q") || "";

    const [patients, setPatients] = useState<RegisteredPatient[]>([]);
    const [search, setSearch] = useState(initialQuery);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Add Patient Form State
    const [showAddModal, setShowAddModal] = useState(false);
    const [regName, setRegName] = useState("");
    const [regPhone, setRegPhone] = useState("");
    const [regAge, setRegAge] = useState("");
    const [regGender, setRegGender] = useState("Female");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [addError, setAddError] = useState<string | null>(null);
    const [newlyAdded, setNewlyAdded] = useState<RegisteredPatient | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);

    const loadPatients = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const docId = user?.id;
            const data = await getRegisteredPatients(docId);
            // Doctor-scoped local storage fallback
            let local: any[] = [];
            if (typeof window !== "undefined" && docId) {
                try {
                    const docKey = `an_local_patients_v2_${docId}`;
                    local = JSON.parse(localStorage.getItem(docKey) || "[]");
                } catch {}
            }
            const all = [...data, ...local];
            // Deduplicate by ID
            const uniqueMap = new Map();
            all.forEach((p) => {
                if (p && p.id && p.name) uniqueMap.set(p.id, p);
            });
            setPatients(Array.from(uniqueMap.values()));
        } catch (err) {
            console.error("Failed to load patients:", err);
            setError("Unable to load the patient directory.");
        } finally {
            setLoading(false);
        }
    }, [user?.id]);

    const confirmDeletePatient = async () => {
        if (!deleteTarget) return;
        setIsDeleting(true);
        try {
            const pId = deleteTarget.id;
            setPatients((prev) => prev.filter((p) => p.id !== pId));
            await deletePatientProfile(pId);
            if (typeof window !== "undefined" && user?.id) {
                try {
                    const docKey = `an_local_patients_v2_${user.id}`;
                    const raw = JSON.parse(localStorage.getItem(docKey) || "[]");
                    const cleaned = raw.filter((p: any) => p.id !== pId);
                    localStorage.setItem(docKey, JSON.stringify(cleaned));
                } catch {}
            }
            setDeleteTarget(null);
        } catch (err) {
            console.error("Failed to delete patient:", err);
        } finally {
            setIsDeleting(false);
        }
    };

    useEffect(() => {
        loadPatients();
    }, [loadPatients]);

    useEffect(() => {
        if (initialQuery) setSearch(initialQuery);
    }, [initialQuery]);

    const filteredPatients = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return patients;
        return patients.filter(
            (p) =>
                p.name.toLowerCase().includes(q) ||
                p.id.toLowerCase().includes(q) ||
                (p.phone || "").toLowerCase().includes(q)
        );
    }, [patients, search]);

    const handleAddPatient = async (e: FormEvent) => {
        e.preventDefault();
        if (!regName.trim()) {
            setAddError("Patient full name is required.");
            return;
        }
        const ageNum = regAge ? Number(regAge) : undefined;
        if (ageNum !== undefined && (Number.isNaN(ageNum) || ageNum <= 0 || ageNum > 125)) {
            setAddError("Please enter a valid age (1-125).");
            return;
        }

        setIsSubmitting(true);
        setAddError(null);
        try {
            const saved = await createPatientProfile({
                name: regName.trim(),
                phone: regPhone.trim() || undefined,
                age: ageNum,
                gender: regGender,
                doctorId: user?.id || "",
            });

            if (saved) {
                setNewlyAdded(saved);
                if (typeof window !== "undefined" && user?.id) {
                    try {
                        const docKey = `an_local_patients_v2_${user.id}`;
                        const raw = JSON.parse(localStorage.getItem(docKey) || "[]");
                        const exists = raw.some((p: any) => p.id === saved.id);
                        if (!exists) {
                            localStorage.setItem(docKey, JSON.stringify([saved, ...raw]));
                        }
                    } catch {}
                }
                setRegName("");
                setRegPhone("");
                setRegAge("");
                setRegGender("Female");
                setShowAddModal(false);
                await loadPatients();
            } else if (user?.id) {
                const created: RegisteredPatient = {
                    id: `LOCAL-${Date.now().toString().slice(-6)}`,
                    name: regName.trim(),
                    phone: regPhone.trim() || undefined,
                    role: "patient",
                    created_at: new Date().toISOString(),
                };
                const docKey = `an_local_patients_v2_${user.id}`;
                const raw = JSON.parse(localStorage.getItem(docKey) || "[]");
                localStorage.setItem(docKey, JSON.stringify([created, ...raw]));
                setNewlyAdded(created);
                setRegName("");
                setRegPhone("");
                setRegAge("");
                setRegGender("Female");
                setShowAddModal(false);
                await loadPatients();
            } else {
                setAddError("Failed to register patient. Please ensure backend server is running.");
            }
        } catch (err: any) {
            setAddError(err?.message || "Error registering patient.");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div style={{ paddingBottom: "36px" }}>
            <div className="an-page-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "16px" }}>
                <div>
                    <div className="an-eyebrow">Clinical Registry</div>
                    <h1>Patient Directory</h1>
                    <p>Browse registered patients and start voice-first consultations</p>
                </div>
                <button
                    type="button"
                    className="an-btn-primary"
                    onClick={() => {
                        setShowAddModal(true);
                        setAddError(null);
                    }}
                    style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="12" y1="5" x2="12" y2="19"></line>
                        <line x1="5" y1="12" x2="19" y2="12"></line>
                    </svg>
                    Add Patient
                </button>
            </div>

            {/* Notification when patient is newly added */}
            {newlyAdded && (
                <div className="an-alert success" style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                    <div>
                        <strong>Patient Registered Successfully!</strong> {newlyAdded.name} is now available in the registry.
                    </div>
                    <div style={{ display: "inline-flex", gap: "8px" }}>
                        <Link
                            href={`/doctor/consultation?patient_id=${encodeURIComponent(newlyAdded.id)}`}
                            className="an-btn-primary"
                            style={{ padding: "5px 12px", fontSize: "0.8rem" }}
                        >
                            Start Consultation →
                        </Link>
                        <button
                            type="button"
                            className="an-btn-secondary"
                            onClick={() => setNewlyAdded(null)}
                            style={{ padding: "5px 10px", fontSize: "0.8rem" }}
                        >
                            Dismiss
                        </button>
                    </div>
                </div>
            )}

            {/* Register Patient Modal */}
            {showAddModal && (
                <div
                    style={{
                        position: "fixed",
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        background: "rgba(0,0,0,0.55)",
                        backdropFilter: "blur(4px)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        zIndex: 9999,
                        padding: "20px",
                    }}
                    onClick={() => setShowAddModal(false)}
                >
                    <div
                        className="card"
                        style={{
                            maxWidth: "480px",
                            width: "100%",
                            padding: "28px",
                            boxShadow: "0 20px 45px rgba(0,0,0,0.25)",
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
                            <div>
                                <h2 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 700, color: "var(--an-text-strong)" }}>
                                    Register New Patient
                                </h2>
                                <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "var(--an-muted)" }}>
                                    Add a patient record to the clinical database
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowAddModal(false)}
                                style={{
                                    background: "none",
                                    border: "none",
                                    fontSize: "1.3rem",
                                    cursor: "pointer",
                                    color: "var(--an-muted)",
                                }}
                            >
                                ✕
                            </button>
                        </div>

                        {addError && (
                            <div className="an-alert error" style={{ marginBottom: "16px", padding: "10px 14px", fontSize: "0.84rem" }}>
                                {addError}
                            </div>
                        )}

                        <form onSubmit={handleAddPatient} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                            <div>
                                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "5px", color: "var(--an-text-strong)" }}>
                                    Full Name <span style={{ color: "var(--an-error)" }}>*</span>
                                </label>
                                <input
                                    className="an-input"
                                    type="text"
                                    placeholder="e.g. Ramesh Kumar"
                                    value={regName}
                                    onChange={(e) => setRegName(e.target.value)}
                                    required
                                    autoFocus
                                />
                            </div>

                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "5px", color: "var(--an-text-strong)" }}>
                                        Age
                                    </label>
                                    <input
                                        className="an-input"
                                        type="number"
                                        placeholder="e.g. 35"
                                        min={1}
                                        max={125}
                                        value={regAge}
                                        onChange={(e) => setRegAge(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "5px", color: "var(--an-text-strong)" }}>
                                        Gender
                                    </label>
                                    <select
                                        className="an-select"
                                        value={regGender}
                                        onChange={(e) => setRegGender(e.target.value)}
                                    >
                                        <option value="Female">Female</option>
                                        <option value="Male">Male</option>
                                        <option value="Other">Other</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "5px", color: "var(--an-text-strong)" }}>
                                    Phone Number
                                </label>
                                <input
                                    className="an-input"
                                    type="tel"
                                    placeholder="e.g. +91 9876543210"
                                    value={regPhone}
                                    onChange={(e) => setRegPhone(e.target.value)}
                                />
                            </div>

                            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "10px" }}>
                                <button
                                    type="button"
                                    className="an-btn-secondary"
                                    onClick={() => setShowAddModal(false)}
                                    disabled={isSubmitting}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="an-btn-primary"
                                    disabled={isSubmitting}
                                >
                                    {isSubmitting ? "Registering…" : "Register Patient"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Search Toolbar */}
            <div className="card" style={{ marginBottom: "20px" }}>
                <div
                    className="card-body"
                    style={{
                        display: "flex",
                        gap: "14px",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                    }}
                >
                    <div style={{ flex: "1 1 280px" }}>
                        <input
                            type="text"
                            className="an-input"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Filter by name, ID, or phone…"
                            aria-label="Filter patients"
                        />
                    </div>
                    {search && (
                        <button
                            type="button"
                            className="an-btn-secondary"
                            style={{ padding: "6px 12px", fontSize: "0.78rem" }}
                            onClick={() => setSearch("")}
                        >
                            Clear
                        </button>
                    )}
                </div>
            </div>

            {/* Table */}
            <div className="card">
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon forest">
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
                                <circle cx="9" cy="7" r="4" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">
                                Registered Patients ({filteredPatients.length})
                            </div>
                            <div className="card-subtitle">
                                Click a patient to view their profile or launch a consultation
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="an-btn-secondary"
                        onClick={loadPatients}
                        style={{ fontSize: "0.78rem" }}
                    >
                        Refresh
                    </button>
                </div>

                <div className="card-body" style={{ padding: 0 }}>
                    {loading ? (
                        <div
                            style={{
                                padding: "40px",
                                textAlign: "center",
                                color: "var(--an-muted)",
                            }}
                        >
                            Loading patients…
                        </div>
                    ) : error ? (
                        <div className="an-alert error" style={{ margin: "16px 20px" }}>
                            <span>{error}</span>
                            <button
                                type="button"
                                onClick={loadPatients}
                                className="an-btn-secondary"
                            >
                                Retry
                            </button>
                        </div>
                    ) : filteredPatients.length === 0 ? (
                        <div
                            style={{
                                padding: "44px 20px",
                                textAlign: "center",
                                color: "var(--an-muted)",
                            }}
                        >
                            {patients.length === 0
                                ? "No registered patients found."
                                : "No patients match your search."}
                        </div>
                    ) : (
                        <div className="an-table-wrap">
                            <table className="an-table">
                                <thead>
                                    <tr>
                                        <th>Patient Name</th>
                                        <th>Contact</th>
                                        <th>Registered</th>
                                        <th style={{ textAlign: "right" }}>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredPatients.map((p) => (
                                        <tr key={p.id}>
                                            <td>
                                                <div
                                                    style={{
                                                        fontWeight: 700,
                                                        color: "var(--an-text-strong)",
                                                    }}
                                                >
                                                    {p.name}
                                                </div>
                                            </td>
                                            <td>{p.phone || "—"}</td>
                                            <td>
                                                {p.created_at
                                                    ? new Date(p.created_at).toLocaleDateString(
                                                          "en-IN"
                                                      )
                                                    : "—"}
                                            </td>
                                            <td
                                                style={{
                                                    textAlign: "right",
                                                    whiteSpace: "nowrap",
                                                }}
                                            >
                                                <div
                                                    style={{
                                                        display: "inline-flex",
                                                        gap: "8px",
                                                    }}
                                                >
                                                    <Link
                                                        href={`/doctor/patients/${encodeURIComponent(p.id)}`}
                                                        className="an-btn-secondary"
                                                        style={{
                                                            padding: "6px 12px",
                                                            fontSize: "0.78rem",
                                                        }}
                                                    >
                                                        View Profile
                                                    </Link>
                                                    <Link
                                                        href={`/doctor/consultation?patient_id=${encodeURIComponent(p.id)}`}
                                                        className="an-btn-primary"
                                                        style={{
                                                            padding: "6px 12px",
                                                            fontSize: "0.78rem",
                                                        }}
                                                    >
                                                        Start Consult
                                                    </Link>
                                                    <button
                                                        type="button"
                                                        onClick={() => setDeleteTarget({ id: p.id, name: p.name })}
                                                        className="an-btn-secondary"
                                                        title="Remove patient from directory"
                                                        style={{
                                                            padding: "6px 10px",
                                                            fontSize: "0.78rem",
                                                            color: "var(--an-error)",
                                                            borderColor: "rgba(220, 38, 38, 0.2)",
                                                        }}
                                                    >
                                                        Delete
                                                    </button>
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

            {/* Delete Confirmation Modal */}
            {deleteTarget && (
                <div
                    style={{
                        position: "fixed",
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        background: "rgba(0,0,0,0.55)",
                        backdropFilter: "blur(4px)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        zIndex: 9999,
                        padding: "20px",
                    }}
                    onClick={() => !isDeleting && setDeleteTarget(null)}
                >
                    <div
                        className="card"
                        style={{
                            maxWidth: "420px",
                            width: "100%",
                            padding: "24px",
                            boxShadow: "0 20px 45px rgba(0,0,0,0.25)",
                            border: "1px solid rgba(220, 38, 38, 0.3)",
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
                            <div
                                style={{
                                    width: "40px",
                                    height: "40px",
                                    borderRadius: "50%",
                                    background: "rgba(220, 38, 38, 0.12)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: "var(--an-error)",
                                    fontSize: "1.2rem",
                                    flexShrink: 0,
                                }}
                            >
                                ⚠️
                            </div>
                            <div>
                                <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700, color: "var(--an-text-strong)" }}>
                                    Delete Patient
                                </h3>
                                <div style={{ fontSize: "0.8rem", color: "var(--an-muted)" }}>
                                    Confirmation required
                                </div>
                            </div>
                        </div>

                        <p style={{ margin: "0 0 20px", fontSize: "0.88rem", color: "var(--an-text)", lineHeight: 1.5 }}>
                            Are you sure you want to delete patient <strong>{deleteTarget.name}</strong>? This will remove the patient record from your directory. This action cannot be undone.
                        </p>

                        <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                            <button
                                type="button"
                                className="an-btn-secondary"
                                onClick={() => setDeleteTarget(null)}
                                disabled={isDeleting}
                                style={{ padding: "8px 16px", fontSize: "0.85rem" }}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={confirmDeletePatient}
                                disabled={isDeleting}
                                style={{
                                    padding: "8px 16px",
                                    fontSize: "0.85rem",
                                    fontWeight: 600,
                                    backgroundColor: "#dc2626",
                                    color: "#fff",
                                    border: "none",
                                    borderRadius: "6px",
                                    cursor: isDeleting ? "not-allowed" : "pointer",
                                    opacity: isDeleting ? 0.7 : 1,
                                }}
                            >
                                {isDeleting ? "Deleting…" : "Yes, Delete Patient"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function PatientsDirectoryPage() {
    return (
        <Suspense
            fallback={
                <div
                    style={{
                        padding: "40px",
                        textAlign: "center",
                        color: "var(--an-muted)",
                    }}
                >
                    Loading patient directory…
                </div>
            }
        >
            <PatientsDirectoryContent />
        </Suspense>
    );
}
