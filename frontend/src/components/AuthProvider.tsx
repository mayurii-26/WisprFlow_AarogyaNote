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

        // Check current session on mount (with demo fallback)
        supabase.auth.getUser().then(({ data: { user } }) => {
            if (user) {
                setUser(user);
            } else if (typeof window !== "undefined") {
                try {
                    const rawDemo = localStorage.getItem("an_demo_user");
                    if (rawDemo) setUser(JSON.parse(rawDemo));
                    else setUser(null);
                } catch {
                    setUser(null);
                }
            } else {
                setUser(null);
            }
            setLoading(false);
            setInitialized(true);
        }).catch(() => {
            if (typeof window !== "undefined") {
                try {
                    const rawDemo = localStorage.getItem("an_demo_user");
                    if (rawDemo) setUser(JSON.parse(rawDemo));
                } catch {}
            }
            setLoading(false);
            setInitialized(true);
        });

        // Listen for auth state changes (login, logout, token refresh)
        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            (event, session) => {
                const currentUser = session?.user ?? null;
                if (currentUser) {
                    setUser(currentUser);
                } else if (typeof window !== "undefined") {
                    try {
                        const rawDemo = localStorage.getItem("an_demo_user");
                        if (rawDemo) setUser(JSON.parse(rawDemo));
                        else setUser(null);
                    } catch {
                        setUser(null);
                    }
                } else {
                    setUser(null);
                }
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
        try {
            const { data: { user: latestUser } } = await supabase.auth.getUser();
            if (latestUser) {
                setUser(latestUser);
                setLoading(false);
                setInitialized(true);
                return latestUser;
            }
        } catch {}
        if (typeof window !== "undefined") {
            try {
                const rawDemo = localStorage.getItem("an_demo_user");
                if (rawDemo) {
                    const parsed = JSON.parse(rawDemo);
                    setUser(parsed);
                    setLoading(false);
                    setInitialized(true);
                    return parsed;
                }
            } catch {}
        }
        setUser(null);
        setLoading(false);
        setInitialized(true);
        return null;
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

        if (typeof window !== "undefined") {
            try {
                localStorage.removeItem("an_demo_user");
                document.cookie = "an_demo_user=; path=/; max-age=0; SameSite=Lax";
            } catch {}
        }

        await supabase.auth.signOut();
        setUser(null);
        router.replace("/login");
        router.refresh();
    }, [user, router]);

    const contextValue = { user, loading, signOut, refreshSession };

    return (
        <AuthContext.Provider value={contextValue}>
            {children}
        </AuthContext.Provider>
    );
}
