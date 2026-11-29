"use client";

import { Suspense, useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getRegisteredPatients, type RegisteredPatient } from "@/lib/consultationService";

function PatientsDirectoryContent() {
    const searchParams = useSearchParams();
    const initialQuery = searchParams.get("q") || "";

    const [patients, setPatients] = useState<RegisteredPatient[]>([]);
    const [search, setSearch] = useState(initialQuery);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const loadPatients = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await getRegisteredPatients();
            setPatients(data);
        } catch (err) {
            console.error("Failed to load patients:", err);
            setError("Unable to load the patient directory.");
        } finally {
            setLoading(false);
        }
    }, []);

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

    return (
        <div style={{ paddingBottom: "36px" }}>
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Clinical Registry</div>
                    <h1>Patient Directory</h1>
                    <p>Browse registered patients and start voice-first consultations</p>
                </div>
            </div>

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
