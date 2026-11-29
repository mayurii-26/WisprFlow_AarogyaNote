import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

export async function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;
    const response = NextResponse.next({
        request: { headers: request.headers },
    });

    // Redirect any legacy /patient/* routes — patients are not app users
    if (pathname.startsWith("/patient")) {
        return NextResponse.redirect(new URL("/doctor/dashboard", request.url));
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://fjzmfxzudhshztwspiwe.supabase.co";
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable__5AquYspheivwTU2YahMOA_ZBE_TbCl";

    const supabase = createServerClient(
        supabaseUrl,
        supabaseAnonKey,
        {
            cookies: {
                get(name: string) {
                    return request.cookies.get(name)?.value;
                },
                set(name: string, value: string, options: CookieOptions) {
                    request.cookies.set({ name, value, ...options });
                    response.cookies.set({ name, value, ...options });
                },
                remove(name: string, options: CookieOptions) {
                    request.cookies.set({ name, value: "", ...options });
                    response.cookies.set({ name, value: "", ...options });
                },
            },
        }
    );

    const hasDemoCookie = request.cookies.get("an_demo_user")?.value === "true";
    const { data: { user } } = await supabase.auth.getUser();

    // Not logged in → send to login
    if (pathname.startsWith("/doctor") && !user && !hasDemoCookie) {
        return NextResponse.redirect(new URL("/login", request.url));
    }

    if (user || hasDemoCookie) {
        // Logged-in user visiting /login or /signup → send to doctor dashboard
        if (pathname === "/login" || pathname === "/signup") {
            return NextResponse.redirect(new URL("/doctor/dashboard", request.url));
        }
    }

    return response;
}

export const config = {
    matcher: [
        "/doctor/:path*",
        "/patient/:path*",
        "/login",
        "/signup",
        "/dashboard/:path*",
    ],
};
