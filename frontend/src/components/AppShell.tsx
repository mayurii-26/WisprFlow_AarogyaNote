"use client";

import { useState } from "react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";

export default function AppShell({ children }: { children: React.ReactNode }) {
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    return (
        <div className="dashboard-layout">
            <Sidebar
                isMobileOpen={mobileMenuOpen}
                onCloseMobile={() => setMobileMenuOpen(false)}
            />
            <div className="dashboard-main">
                <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
                <div className="dashboard-content">{children}</div>
            </div>
        </div>
    );
}
