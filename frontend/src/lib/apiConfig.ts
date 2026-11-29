/**
 * Centralized API configuration for the AarogyaNote frontend.
 *
 * All backend HTTP and WebSocket base URLs are sourced from environment
 * variables so that hardcoded localhost references are eliminated.
 *
 * Environment variables (set in frontend/.env or deployment config):
 *   NEXT_PUBLIC_API_URL  – HTTP base URL  (default: http://localhost:8000)
 *   NEXT_PUBLIC_WS_URL   – WS  base URL  (default: ws://localhost:8000)
 */

function resolveLocalUrl(url: string): string {
    const trimmed = url.replace(/\/$/, "");
    if (typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
        return trimmed.replace("//localhost:", "//127.0.0.1:").replace("//localhost/", "//127.0.0.1/");
    }
    return trimmed;
}

/** HTTP base URL for all backend REST API calls. */
export const API_BASE_URL: string = resolveLocalUrl(
    process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000"
);

/** WebSocket base URL for all backend WebSocket connections. */
export const WS_BASE_URL: string = resolveLocalUrl(
    process.env.NEXT_PUBLIC_WS_URL || "ws://127.0.0.1:8000"
);

/**
 * Build an Authorization header object that includes the authenticated
 * Supabase access token when available.
 *
 * Usage:
 *   const headers = await getAuthHeaders();
 *   await fetch(`${API_BASE_URL}/some/endpoint`, { headers });
 *
 * @param accessToken - The Supabase JWT access token from the current session.
 *                      Pass `null` / `undefined` to get headers without auth.
 */
export function getAuthHeaders(
    accessToken?: string | null
): Record<string, string> {
    const headers: Record<string, string> = {
        "Content-Type": "application/json",
    };
    if (accessToken) {
        headers["Authorization"] = `Bearer ${accessToken}`;
    }
    return headers;
}

/**
 * Build a WebSocket URL with the language query parameter.
 *
 * @param lang - BCP-47 language code accepted by Gnani STT (e.g. "en-IN").
 */
export function getTranscribeWsUrl(lang = "en-IN"): string {
    return `${WS_BASE_URL}/ws/transcribe?lang=${encodeURIComponent(lang)}`;
}
