import { isSafeInternalRedirect } from "./authErrors";

export interface CallbackUserLike {
    id: string;
    email?: string | null;
    user_metadata?: {
        role?: string;
        full_name?: string;
        name?: string;
    } | null;
}

export interface CallbackAuthClientLike {
    exchangeCodeForSession: (
        code: string
    ) => Promise<{ data: { user: CallbackUserLike | null }; error: { message?: string; code?: string } | null }>;
    verifyOtp: (params: {
        token_hash: string;
        type: string;
    }) => Promise<{ data: { user: CallbackUserLike | null }; error: { message?: string; code?: string } | null }>;
    ensureUserProfile?: (user: CallbackUserLike) => Promise<void>;
}

export async function resolveAuthCallbackRedirect(
    requestUrl: string,
    authClient: CallbackAuthClientLike
): Promise<string> {
    const { searchParams, origin } = new URL(requestUrl);
    const code = searchParams.get("code");
    const tokenHash = searchParams.get("token_hash");
    const type = searchParams.get("type");
    const nextParam = searchParams.get("next");
    const urlError = searchParams.get("error");
    const urlErrorCode = searchParams.get("error_code");
    const urlErrorDescription = (searchParams.get("error_description") || "").toLowerCase();

    if (urlError || urlErrorCode) {
        let mappedCode = "auth_failed";
        if (urlErrorCode === "otp_expired" || urlErrorDescription.includes("expired")) {
            mappedCode = "otp_expired";
        } else if (urlError === "access_denied") {
            mappedCode = "oauth_cancelled";
        } else if (
            urlErrorCode === "validation_failed" ||
            urlErrorDescription.includes("provider is not enabled")
        ) {
            mappedCode = "oauth_provider_disabled";
        }
        return `${origin}/login?error=${encodeURIComponent(mappedCode)}`;
    }

    let user: CallbackUserLike | null = null;
    let authError: { message?: string; code?: string } | null = null;

    if (code) {
        const result = await authClient.exchangeCodeForSession(code);
        user = result.data.user;
        authError = result.error;
    } else if (tokenHash && type) {
        const result = await authClient.verifyOtp({ token_hash: tokenHash, type });
        user = result.data.user;
        authError = result.error;
    } else {
        return `${origin}/login?error=missing_code`;
    }

    if (authError || !user) {
        const msg = (authError?.message || "").toLowerCase();
        const errCode = (authError?.code || "").toLowerCase();
        const targetCode =
            errCode === "otp_expired" || msg.includes("expired") ? "otp_expired" : "invalid_link";
        return `${origin}/login?error=${encodeURIComponent(targetCode)}`;
    }

    if (authClient.ensureUserProfile) {
        try {
            await authClient.ensureUserProfile(user);
        } catch {
            // Non-blocking fallback: DB trigger already syncs user_profiles on auth.users
        }
    }

    const safeNext = isSafeInternalRedirect(nextParam);
    if (type === "recovery" || safeNext === "/auth/reset-password") {
        return `${origin}/auth/reset-password`;
    }

    const role = user.user_metadata?.role;
    if (!role) {
        return `${origin}/auth/role-select`;
    }

    const defaultDashboard = role === "doctor" ? "/doctor/dashboard" : "/patient/dashboard";
    const destination =
        safeNext && safeNext !== "/dashboard" ? safeNext : defaultDashboard;
    const verifiedSuffix = type === "signup" || type === "email" ? "?verified=1" : "";
    return `${origin}${destination}${verifiedSuffix}`;
}
