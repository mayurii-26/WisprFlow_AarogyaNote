export interface NavRouteMeta {
    id: string;
    label: string;
    href: string;
}

export const DOCTOR_PRIMARY_ROUTES: NavRouteMeta[] = [
    { id: "dashboard", label: "Dashboard", href: "/doctor/dashboard" },
    { id: "patients", label: "Patients", href: "/doctor/patients" },
    { id: "consultation", label: "New Consultation", href: "/doctor/consultation" },
    { id: "history", label: "Consultation History", href: "/doctor/history" },
    { id: "reports", label: "Clinical Reports", href: "/doctor/reports" },
];

export const DOCTOR_ACCOUNT_ROUTES: NavRouteMeta[] = [
    { id: "settings", label: "Settings", href: "/doctor/settings" },
    { id: "profile", label: "User Profile", href: "/doctor/profile" },
];

export const PATIENT_PRIMARY_ROUTES: NavRouteMeta[] = [
    { id: "dashboard", label: "Dashboard", href: "/patient/dashboard" },
    { id: "consultation", label: "New Consultation", href: "/patient/consultation" },
    { id: "history", label: "My Consultations", href: "/patient/history" },
    { id: "records", label: "Medical Records", href: "/patient/records" },
];

export const PATIENT_ACCOUNT_ROUTES: NavRouteMeta[] = [
    { id: "profile", label: "My Profile", href: "/patient/profile" },
    { id: "settings", label: "Settings", href: "/patient/settings" },
];

export function isPatientWorkspacePath(pathname: string, userRole?: string | null): boolean {
    if (pathname.startsWith("/patient")) return true;
    if (pathname.startsWith("/doctor")) return false;
    return userRole === "patient";
}

export function isNavItemActive(pathname: string, href: string): boolean {
    if (href === "/doctor/patients" || href === "/patient/records" || href === "/patient/history") {
        return pathname === href || pathname.startsWith(`${href}/`);
    }
    return pathname === href;
}
