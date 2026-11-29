"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import {
    getConsultationHistory,
    type CompletedConsultation,
} from "@/lib/consultationService";

export default function PatientDashboardPage() {
    const { user } = useAuth();
    const [recentConsultations, setRecentConsultations] = useState<CompletedConsultation[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const loadData = useCallback(async () => {
        if (!user?.id) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const data = await getConsultationHistory(user.id, "patient");
            setRecentConsultations(data.slice(0, 5));
        } catch (err) {
            console.error("Failed to load patient dashboard visits:", err);
            setError("Unable to load your recent consultations right now.");
        } finally {
            setLoading(false);
        }
    }, [user?.id]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const formatDate = (isoString?: string) => {
        if (!isoString) return "Recent";
        try {
            return new Date(isoString).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
            });
        } catch {
            return isoString;
        }
    };

    const formatDuration = (secs: number) => {
        if (!secs || secs <= 0) return "< 1 min";
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        return `${m}m ${s.toString().padStart(2, "0")}s`;
    };

    const patientName =
        (user?.user_metadata?.full_name as string | undefined) ||
        user?.email?.split("@")[0] ||
        "Patient";

    return (
        <div style={{ paddingBottom: "40px" }}>
            {/* Welcoming Forest-Green Patient Portal Hero */}
            <section className="an-hero-banner an-hero-banner--patient" aria-label="Patient portal welcome">
                <div>
                    <div
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "7px",
                            fontSize: "0.72rem",
                            fontWeight: 700,
                            letterSpacing: "0.08em",
                            textTransform: "uppercase",
                            color: "var(--an-sage)",
                            marginBottom: "6px",
                        }}
                    >
                        <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "var(--an-terracotta)" }} />
                        Personal Health Portal
                    </div>
                    <h1 style={{ fontSize: "1.65rem", fontWeight: 700, margin: 0, letterSpacing: "-0.02em" }}>
                        Welcome, {patientName}
                    </h1>
                    <p style={{ marginTop: "6px", fontSize: "0.9rem", maxWidth: "560px" }}>
                        Connect with verified doctors, read your multilingual visit transcripts, and access clinician-approved medical summaries in one place.
                    </p>
                </div>

                <Link
                    href="/patient/consultation"
                    className="an-btn-terracotta"
                    style={{
                        background: "var(--an-terracotta)",
                        borderColor: "var(--an-terracotta)",
                        color: "#FFFFFF",
                        padding: "11px 20px",
                    }}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="23 7 16 12 23 17 23 7" />
                        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                    </svg>
                    Consult a Doctor Now
                </Link>
            </section>

            {/* Quick Care Navigation Cards */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px", marginBottom: "22px" }}>
                {[
                    {
                        href: "/patient/consultation",
                        title: "Find a Doctor",
                        desc: "Check available physicians & request a live visit",
                        tag: "Care",
                    },
                    {
                        href: "/patient/records",
                        title: "Medical Records",
                        desc: "View signed EMR summaries & diagnoses",
                        tag: "EMR",
                    },
                    {
                        href: "/patient/history",
                        title: "My Consultations",
                        desc: "Read and translate past visit transcripts",
                        tag: "Archive",
                    },
                ].map((item) => (
                    <Link
                        key={item.href}
                        href={item.href}
                        className="card"
                        style={{
                            padding: "16px 18px",
                            textDecoration: "none",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                        }}
                    >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <span style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--an-forest)" }}>
                                {item.title}
                            </span>
                            <span className="an-pill sage">{item.tag}</span>
                        </div>
                        <span style={{ fontSize: "0.8rem", color: "var(--an-muted)", lineHeight: 1.45 }}>
                            {item.desc}
                        </span>
                    </Link>
                ))}
            </div>

            <div className="dashboard-grid">
                {/* Encounter Summary Card */}
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon info">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <line x1="18" y1="20" x2="18" y2="10" />
                                    <line x1="12" y1="20" x2="12" y2="4" />
                                    <line x1="6" y1="20" x2="6" y2="14" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Encounter Summary</div>
                                <div className="card-subtitle">Your recorded care activity</div>
                            </div>
                        </div>
                        <span className="status-badge completed">Live</span>
                    </div>
                    <div className="card-body">
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
                            <div style={{ padding: "16px", background: "var(--an-ivory-soft)", borderRadius: "var(--an-radius-sm)", border: "1px solid var(--an-border)" }}>
                                <div style={{ fontSize: "0.75rem", color: "var(--an-muted)", textTransform: "uppercase", fontWeight: 700, letterSpacing: "0.04em" }}>
                                    Total Consultations
                                </div>
                                <div style={{ fontSize: "1.85rem", fontWeight: 700, fontVariantNumeric: "tabular-nums", color: "var(--an-forest)", marginTop: "4px" }}>
                                    {recentConsultations.length}
                                </div>
                            </div>
                            <div style={{ padding: "16px", background: "var(--an-ivory-soft)", borderRadius: "var(--an-radius-sm)", border: "1px solid var(--an-border)" }}>
                                <div style={{ fontSize: "0.75rem", color: "var(--an-muted)", textTransform: "uppercase", fontWeight: 700, letterSpacing: "0.04em" }}>
                                    Transcripts Saved
                                </div>
                                <div style={{ fontSize: "1.85rem", fontWeight: 700, fontVariantNumeric: "tabular-nums", color: "var(--an-success)", marginTop: "4px" }}>
                                    {recentConsultations.filter((c) => Boolean(c.transcript)).length}
                                </div>
                            </div>
                        </div>

                        <div
                            style={{
                                marginTop: "16px",
                                padding: "12px 14px",
                                borderRadius: "var(--an-radius-sm)",
                                background: "var(--an-sage-pale)",
                                border: "1px solid var(--an-border-strong)",
                                fontSize: "0.82rem",
                                color: "var(--an-text-strong)",
                                lineHeight: 1.5,
                            }}
                        >
                            Your records are protected with role-scoped clinical access. Draft notes remain private until reviewed and approved by your doctor.
                        </div>
                    </div>
                </div>

                {/* Recent Consultations Card */}
                <div className="card">
                    <div className="card-header">
                        <div className="card-header-left">
                            <div className="card-header-icon forest">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                                    <polyline points="14 2 14 8 20 8" />
                                </svg>
                            </div>
                            <div>
                                <div className="card-title">Recent Consultations</div>
                                <div className="card-subtitle">Last 5 completed visits</div>
                            </div>
                        </div>
                        <Link
                            href="/patient/history"
                            style={{
                                fontSize: "0.82rem",
                                color: "var(--an-forest)",
                                textDecoration: "none",
                                fontWeight: 700,
                            }}
                        >
                            View All →
                        </Link>
                    </div>

                    <div className="card-body" style={{ padding: 0 }}>
                        {loading ? (
                            <div style={{ padding: "32px", textAlign: "center", color: "var(--an-muted)" }}>
                                Loading your recent visits...
                            </div>
                        ) : error ? (
                            <div style={{ padding: "24px", textAlign: "center", color: "var(--an-error)" }}>
                                <p style={{ margin: "0 0 10px", fontSize: "0.88rem" }}>{error}</p>
                                <button type="button" onClick={loadData} className="an-btn-secondary">
                                    Retry
                                </button>
                            </div>
                        ) : recentConsultations.length === 0 ? (
                            <div style={{ padding: "36px 20px", textAlign: "center", color: "var(--an-muted)" }}>
                                <p style={{ margin: 0, fontSize: "0.88rem" }}>No past consultations found yet.</p>
                                <Link
                                    href="/patient/consultation"
                                    style={{
                                        display: "inline-block",
                                        marginTop: "10px",
                                        fontSize: "0.84rem",
                                        color: "var(--an-forest)",
                                        fontWeight: 700,
                                        textDecoration: "underline",
                                    }}
                                >
                                    Browse available physicians →
                                </Link>
                            </div>
                        ) : (
                            <div style={{ display: "flex", flexDirection: "column" }}>
                                {recentConsultations.map((c, idx) => (
                                    <div
                                        key={c.id}
                                        style={{
                                            padding: "14px 20px",
                                            borderBottom: idx === recentConsultations.length - 1 ? "none" : "1px solid var(--d-border-light)",
                                            display: "flex",
                                            justifyContent: "space-between",
                                            alignItems: "center",
                                            gap: "10px",
                                        }}
                                    >
                                        <div>
                                            <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--an-text-strong)" }}>
                                                {c.doctorName}
                                            </div>
                                            <div style={{ fontSize: "0.78rem", color: "var(--an-muted)", marginTop: "2px" }}>
                                                {formatDate(c.createdAt)} · {formatDuration(c.duration)}
                                            </div>
                                        </div>
                                        <Link
                                            href="/patient/history"
                                            className="an-btn-secondary"
                                            style={{ padding: "5px 12px", fontSize: "0.78rem" }}
                                        >
                                            Transcript
                                        </Link>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
