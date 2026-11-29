"use client";

import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { useRouter, usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { updateDoctorPresence } from "@/lib/consultationService";
import type { User } from "@supabase/supabase-js";

interface AuthContextType {
    user: User | null;
    loading: boolean;
    signOut: () => Promise<void>;
    refreshSession: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    loading: true,
    signOut: async () => { },
    refreshSession: async () => null,
});

export function useAuth() {
    return useContext(AuthContext);
}

const PUBLIC_ROUTES = [
    "/login",
    "/signup",
    "/",
    "/auth/callback",
    "/auth/forgot-password",
    "/auth/reset-password",
    "/auth/role-select",
];

export default function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [initialized, setInitialized] = useState(false);
    const router = useRouter();
    const pathname = usePathname();

    useEffect(() => {
        const supabase = createClient();

        // Check current session on mount
        supabase.auth.getUser().then(({ data: { user } }) => {
            setUser(user);
            setLoading(false);
            setInitialized(true);
        });

        // Listen for auth state changes (login, logout, token refresh)
        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            (event, session) => {
                const currentUser = session?.user ?? null;
                setUser(currentUser);
                setLoading(false);
                setInitialized(true);
                if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "TOKEN_REFRESHED") {
                    router.refresh();
                }
            }
        );

        return () => subscription.unsubscribe();
    }, [router]);

    const refreshSession = useCallback(async (): Promise<User | null> => {
        const supabase = createClient();
        const { data: { user: latestUser } } = await supabase.auth.getUser();
        setUser(latestUser ?? null);
        setLoading(false);
        setInitialized(true);
        return latestUser ?? null;
    }, []);

    // Route protection — only runs AFTER initial auth check
    useEffect(() => {
        if (!initialized || user || PUBLIC_ROUTES.includes(pathname)) {
            return; // Don't redirect if: loading, authenticated, or on public route
        }
        // Only redirect unauthenticated users away from protected routes
        router.replace("/login");
    }, [user, initialized, pathname, router]);

    const signOut = useCallback(async () => {
        const supabase = createClient();

        // If user was a doctor, mark them offline before signing out
        if (user && user.user_metadata?.role === "doctor") {
            try {
                await updateDoctorPresence(user.id, false);
            } catch (err) {
                console.warn("Could not clean up doctor presence on signOut:", err);
            }
        }

        await supabase.auth.signOut();
        setUser(null);
        router.replace("/login");
        router.refresh();
    }, [user, router]);

    // Show loading only on initial mount
    const contextValue = { user, loading, signOut, refreshSession };

    if (!initialized) {
        return (
            <AuthContext.Provider value={contextValue}>
                <div style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: "100vh",
                    background: "#F5F1E8",
                    fontFamily: "'Inter', sans-serif",
                    color: "#34443C",
                    fontSize: "0.9rem",
                }}>
                    <div style={{ textAlign: "center" }}>
                        <div style={{
                            width: 36,
                            height: 36,
                            border: "3px solid #DFE6DC",
                            borderTopColor: "#173F35",
                            borderRadius: "50%",
                            animation: "spin 0.8s linear infinite",
                            margin: "0 auto 12px",
                        }} />
                        Loading AarogyaNote...
                    </div>
                    <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
                </div>
            </AuthContext.Provider>
        );
    }

    return (
        <AuthContext.Provider value={contextValue}>
            {children}
        </AuthContext.Provider>
    );
}
