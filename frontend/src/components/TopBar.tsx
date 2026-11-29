"use client";

import { useState, FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { isPatientWorkspacePath } from "@/lib/navigationConfig";

interface TopBarProps {
    onOpenMobileMenu?: () => void;
}

function getSectionLabel(pathname: string, isPatient: boolean): string {
    if (pathname.startsWith("/patient/consultation")) return "Doctors & Consultation";
    if (pathname.startsWith("/patient/history")) return "My Consultations";
    if (pathname.startsWith("/patient/records")) return "Medical Records";
    if (pathname.startsWith("/patient/profile")) return "My Profile";
    if (pathname.startsWith("/patient/settings")) return "Settings";
    if (pathname.startsWith("/patient")) return "Health Overview";

    if (pathname.startsWith("/doctor/consultation")) return "Voice Consultation";
    if (pathname.startsWith("/doctor/patients/")) return "Patient Dossier";
    if (pathname.startsWith("/doctor/patients")) return "Patient Directory";
    if (pathname.startsWith("/doctor/reports")) return "Reports & Sign-Off";
    if (pathname.startsWith("/doctor/history")) return "Encounter History";
    if (pathname.startsWith("/doctor/profile")) return "Clinician Profile";
    if (pathname.startsWith("/doctor/settings")) return "Workspace Settings";
    return isPatient ? "Health Overview" : "Clinical Command";
}

export default function TopBar({ onOpenMobileMenu }: TopBarProps) {
    const { user } = useAuth();
    const router = useRouter();
    const pathname = usePathname();
    const [searchQuery, setSearchQuery] = useState("");
    const [showNotifPanel, setShowNotifPanel] = useState(false);
    const [showHelpPanel, setShowHelpPanel] = useState(false);

    const userRole = user?.user_metadata?.role as string | undefined;
    const isPatientWorkspace = isPatientWorkspacePath(pathname, userRole);

    const displayName =
        user?.user_metadata?.full_name ||
        user?.email?.split("@")[0] ||
        (isPatientWorkspace ? "Patient" : "Clinician");
    const initials = displayName.replace(/^Dr\.?\s*/i, "").substring(0, 2).toUpperCase() || "AN";
    const sectionLabel = getSectionLabel(pathname, isPatientWorkspace);

    const handleSearchSubmit = (e: FormEvent) => {
        e.preventDefault();
        const trimmed = searchQuery.trim();
        if (isPatientWorkspace) {
            if (trimmed) {
                router.push(`/patient/records?q=${encodeURIComponent(trimmed)}`);
            } else {
                router.push("/patient/records");
            }
            return;
        }
        if (trimmed) {
            router.push(`/doctor/patients?q=${encodeURIComponent(trimmed)}`);
        } else {
            router.push("/doctor/patients");
        }
    };

    return (
        <header className="topbar">
            {/* Mobile Hamburger */}
            <button
                type="button"
                className="topbar-menu-btn"
                onClick={onOpenMobileMenu}
                aria-label="Open navigation menu"
            >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="3" y1="6" x2="21" y2="6" />
                    <line x1="3" y1="12" x2="21" y2="12" />
                    <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
            </button>

            {/* Live Section Context */}
            <div className="topbar-context">
                <span className="topbar-breadcrumb">
                    {isPatientWorkspace ? "Patient Portal" : "Clinical Workspace"}
                </span>
                <span className="topbar-section-name">{sectionLabel}</span>
            </div>

            {/* Search */}
            <form className="topbar-search" onSubmit={handleSearchSubmit}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                        isPatientWorkspace
                            ? "Search medical records or diagnoses..."
                            : "Search patients by name, ID, or condition..."
                    }
                    aria-label={isPatientWorkspace ? "Search medical records" : "Search patients"}
                />
            </form>

            {/* Right Actions */}
            <div className="topbar-actions" style={{ position: "relative" }}>
                <Link
                    href={isPatientWorkspace ? "/patient/consultation" : "/doctor/consultation"}
                    className="topbar-cta-btn"
                >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                        <path d="M19 10v2a7 7 0 01-14 0v-2" />
                    </svg>
                    <span className="topbar-cta-label">New Consultation</span>
                </Link>

                {/* Notifications */}
                <button
                    type="button"
                    className="topbar-btn"
                    aria-label="Notifications"
                    onClick={() => {
                        setShowNotifPanel((prev) => !prev);
                        setShowHelpPanel(false);
                    }}
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" />
                        <path d="M13.73 21a2 2 0 01-3.46 0" />
                    </svg>
                    <span className="notif-dot" />
                </button>

                {/* Help */}
                <button
                    type="button"
                    className="topbar-btn"
                    aria-label="Workspace Help"
                    onClick={() => {
                        setShowHelpPanel((prev) => !prev);
                        setShowNotifPanel(false);
                    }}
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3" />
                        <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                </button>

                <div className="topbar-divider" />

                {/* Profile Link */}
                <Link
                    href={isPatientWorkspace ? "/patient/profile" : "/doctor/profile"}
                    className="topbar-profile"
                    style={{ textDecoration: "none" }}
                >
                    <div className="topbar-profile-avatar">{initials}</div>
                    <div className="topbar-profile-info">
                        <div className="name">{displayName}</div>
                        <div className="role">{isPatientWorkspace ? "Patient Portal" : "Clinician"}</div>
                    </div>
                </Link>

                {/* Notifications Popover */}
                {showNotifPanel && (
                    <div
                        style={{
                            position: "absolute",
                            top: "52px",
                            right: "48px",
                            width: "306px",
                            background: "var(--an-white)",
                            border: "1px solid var(--an-border)",
                            borderRadius: "var(--an-radius)",
                            boxShadow: "var(--an-shadow-lg)",
                            padding: "14px",
                            zIndex: 60,
                        }}
                    >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                            <strong style={{ fontSize: "0.84rem", color: "var(--an-forest)" }}>
                                {isPatientWorkspace ? "Patient Notifications" : "Clinical Alerts"}
                            </strong>
                            <button
                                type="button"
                                onClick={() => setShowNotifPanel(false)}
                                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--an-muted)", fontSize: "1rem" }}
                            >
                                ×
                            </button>
                        </div>
                        {isPatientWorkspace ? (
                            <div style={{ fontSize: "0.8rem", color: "var(--an-text)", display: "flex", flexDirection: "column", gap: "8px" }}>
                                <div style={{ padding: "10px 12px", background: "var(--an-sage-pale)", borderRadius: "8px", border: "1px solid var(--an-border-strong)" }}>
                                    Approved clinical reports appear automatically under <strong>Medical Records</strong> and <strong>My Consultations</strong>.
                                </div>
                            </div>
                        ) : (
                            <div style={{ fontSize: "0.8rem", color: "var(--an-text)", display: "flex", flexDirection: "column", gap: "8px" }}>
                                <div style={{ padding: "10px 12px", background: "var(--an-warning-light)", borderRadius: "8px", border: "1px solid var(--an-warning-border)", color: "var(--an-warning)" }}>
                                    <strong>Draft Queue:</strong> Pending notes require explicit clinician review and sign-off.
                                </div>
                                <div style={{ padding: "10px 12px", background: "var(--an-sage-pale)", borderRadius: "8px", border: "1px solid var(--an-border-strong)" }}>
                                    Local session demonstration mode active for consultation staging.
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Help Popover */}
                {showHelpPanel && (
                    <div
                        style={{
                            position: "absolute",
                            top: "52px",
                            right: "0px",
                            width: "312px",
                            background: "var(--an-white)",
                            border: "1px solid var(--an-border)",
                            borderRadius: "var(--an-radius)",
                            boxShadow: "var(--an-shadow-lg)",
                            padding: "14px",
                            zIndex: 60,
                        }}
                    >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                            <strong style={{ fontSize: "0.84rem", color: "var(--an-forest)" }}>AarogyaNote Workflow Guide</strong>
                            <button
                                type="button"
                                onClick={() => setShowHelpPanel(false)}
                                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--an-muted)", fontSize: "1rem" }}
                            >
                                ×
                            </button>
                        </div>
                        {isPatientWorkspace ? (
                            <p style={{ fontSize: "0.79rem", color: "var(--an-text)", lineHeight: 1.55, margin: 0 }}>
                                1. Request a visit in <strong>New Consultation</strong>.<br />
                                2. Review visit transcripts in <strong>My Consultations</strong>.<br />
                                3. Access signed EMR summaries in <strong>Medical Records</strong>.<br />
                                4. Keep contact details current in <strong>My Profile</strong>.
                            </p>
                        ) : (
                            <p style={{ fontSize: "0.79rem", color: "var(--an-text)", lineHeight: 1.55, margin: 0 }}>
                                1. Select or register a patient.<br />
                                2. Record or type encounter speech in <strong>New Consultation</strong>.<br />
                                3. Distinguish AI suggestions from clinician-confirmed entries.<br />
                                4. Explicitly sign &amp; approve records in <strong>Clinical Reports</strong>.
                            </p>
                        )}
                    </div>
                )}
            </div>
        </header>
    );
}
