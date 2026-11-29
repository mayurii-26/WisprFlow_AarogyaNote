import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type EmailOtpType } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { resolveAuthCallbackRedirect } from "@/lib/authCallbackHelper";

export async function GET(request: Request) {
    const cookieStore = await cookies();
    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                get(name: string) {
                    return cookieStore.get(name)?.value;
                },
                set(name: string, value: string, options: CookieOptions) {
                    cookieStore.set({ name, value, ...options });
                },
                remove(name: string, options: CookieOptions) {
                    cookieStore.set({ name, value: "", ...options, maxAge: 0 });
                },
            },
        }
    );

    const redirectUrl = await resolveAuthCallbackRedirect(request.url, {
        exchangeCodeForSession: async (code) => {
            const { data, error } = await supabase.auth.exchangeCodeForSession(code);
            return { data: { user: data?.user ?? null }, error };
        },
        verifyOtp: async ({ token_hash, type }) => {
            const { data, error } = await supabase.auth.verifyOtp({
                token_hash,
                type: type as EmailOtpType,
            });
            return { data: { user: data?.user ?? null }, error };
        },
        ensureUserProfile: async (user) => {
            const role = user.user_metadata?.role;
            if (!role) return;
            const fullName =
                user.user_metadata?.full_name ||
                user.user_metadata?.name ||
                user.email?.split("@")[0] ||
                "User";
            await supabase
                .from("user_profiles")
                .upsert(
                    { id: user.id, name: fullName, role },
                    { onConflict: "id", ignoreDuplicates: true }
                );
        },
    });

    return NextResponse.redirect(redirectUrl);
}
