"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
    DOCTOR_ACCOUNT_ROUTES,
    DOCTOR_PRIMARY_ROUTES,
    PATIENT_ACCOUNT_ROUTES,
    PATIENT_PRIMARY_ROUTES,
    isNavItemActive,
    isPatientWorkspacePath,
    type NavRouteMeta,
} from "@/lib/navigationConfig";

const ICONS: Record<string, React.ReactNode> = {
    dashboard: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="7" height="9" rx="1" />
            <rect x="14" y="3" width="7" height="5" rx="1" />
            <rect x="14" y="12" width="7" height="9" rx="1" />
            <rect x="3" y="16" width="7" height="5" rx="1" />
        </svg>
    ),
    patients: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 00-3-3.87" />
            <path d="M16 3.13a4 4 0 010 7.75" />
        </svg>
    ),
    consultation: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
            <path d="M19 10v2a7 7 0 01-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
        </svg>
    ),
    history: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
        </svg>
    ),
    reports: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
            <polyline points="10 9 9 9 8 9" />
        </svg>
    ),
    records: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="16" y1="13" x2="8" y2="13" />
            <line x1="16" y1="17" x2="8" y2="17" />
            <polyline points="10 9 9 9 8 9" />
        </svg>
    ),
    settings: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1.08-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09a1.65 1.65 0 001.51-1.08 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001.08 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1.08z" />
        </svg>
    ),
    profile: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
            <circle cx="12" cy="7" r="4" />
        </svg>
    ),
};

interface SidebarProps {
    isMobileOpen?: boolean;
    onCloseMobile?: () => void;
}

export default function Sidebar({ isMobileOpen = false, onCloseMobile }: SidebarProps) {
    const pathname = usePathname();
    const { user, signOut } = useAuth();

    const userRole = user?.user_metadata?.role as string | undefined;
    const isPatientWorkspace = isPatientWorkspacePath(pathname, userRole);

    const primaryNav: NavRouteMeta[] = isPatientWorkspace ? PATIENT_PRIMARY_ROUTES : DOCTOR_PRIMARY_ROUTES;
    const accountNav: NavRouteMeta[] = isPatientWorkspace ? PATIENT_ACCOUNT_ROUTES : DOCTOR_ACCOUNT_ROUTES;

    const homeHref = isPatientWorkspace ? "/patient/dashboard" : "/doctor/dashboard";
    const profileHref = isPatientWorkspace ? "/patient/profile" : "/doctor/profile";
    const fallbackName = isPatientWorkspace ? "Patient" : "Clinician";
    const displayName = user?.user_metadata?.full_name || user?.email?.split("@")[0] || fallbackName;
    const roleLabel = isPatientWorkspace ? "Patient Portal" : "PHC / HWC Clinician";
    const initials = displayName.replace(/^Dr\.?\s*/i, "").substring(0, 2).toUpperCase() || "AN";

    return (
        <>
            <div
                className={`sidebar-backdrop ${isMobileOpen ? "open" : ""}`}
                onClick={onCloseMobile}
                aria-hidden="true"
            />
            <aside className={`sidebar ${isMobileOpen ? "open" : ""}`} aria-label="Main navigation">
                {/* Brand Header */}
                <div className="sidebar-header">
                    <Link href={homeHref} className="sidebar-logo" onClick={onCloseMobile}>
                        <div className="sidebar-logo-icon">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 21s-6.5-4.35-8.5-9.2C2 8.2 4.4 4.5 8 4.5c2.1 0 3.4 1.1 4 2.2.6-1.1 1.9-2.2 4-2.2 3.6 0 6 3.7 4.5 7.3C18.5 16.65 12 21 12 21z" />
                                <path d="M7.5 11.5h2l1.3-2.5 2.2 4.5 1.3-2h2.2" />
                            </svg>
                        </div>
                        <div className="sidebar-logo-text">
                            <h2>AarogyaNote</h2>
                            <span>{isPatientWorkspace ? "Personal Health Portal" : "PHC Clinical Platform"}</span>
                        </div>
                    </Link>


                </div>

                {/* Primary & Account Navigation */}
                <nav className="sidebar-nav">
                    <div className="sidebar-section-title">
                        {isPatientWorkspace ? "Care & Records" : "Clinical Operations"}
                    </div>
                    {primaryNav.map((item) => (
                        <Link
                            key={item.href}
                            href={item.href}
                            onClick={onCloseMobile}
                            className={`sidebar-link ${isNavItemActive(pathname, item.href) ? "active" : ""}`}
                        >
                            {ICONS[item.id]}
                            <span>{item.label}</span>
                        </Link>
                    ))}

                    <div className="sidebar-section-title" style={{ marginTop: "14px" }}>
                        Account &amp; Preferences
                    </div>
                    {accountNav.map((item) => (
                        <Link
                            key={item.href}
                            href={item.href}
                            onClick={onCloseMobile}
                            className={`sidebar-link ${isNavItemActive(pathname, item.href) ? "active" : ""}`}
                        >
                            {ICONS[item.id]}
                            <span>{item.label}</span>
                        </Link>
                    ))}
                </nav>

                {/* Identity footer */}
                <div className="sidebar-footer">
                    <div style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px 14px",
                        borderRadius: "var(--an-radius-sm)",
                        background: "var(--an-sage-pale)",
                        marginBottom: "8px",
                    }}>
                        <div style={{
                            width: "34px",
                            height: "34px",
                            borderRadius: "50%",
                            background: "var(--an-forest)",
                            color: "#fff",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontWeight: 700,
                            fontSize: "0.78rem",
                            flexShrink: 0,
                            letterSpacing: "0.02em",
                        }}>
                            {initials}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{
                                fontWeight: 700,
                                fontSize: "0.84rem",
                                color: "var(--an-text-strong)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                            }}>
                                {displayName}
                            </div>
                            <div style={{
                                fontSize: "0.72rem",
                                color: "var(--an-muted)",
                                marginTop: "1px",
                            }}>
                                {roleLabel}
                            </div>
                        </div>
                    </div>

                    <button type="button" className="logout-btn" onClick={signOut} aria-label="Sign out">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
                            <polyline points="16 17 21 12 16 7" />
                            <line x1="21" y1="12" x2="9" y2="12" />
                        </svg>
                        <span>Sign Out</span>
                    </button>
                </div>
            </aside>
        </>
    );
}
