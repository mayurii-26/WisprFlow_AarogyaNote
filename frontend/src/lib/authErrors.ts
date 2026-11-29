export type AuthFlowContext = "signup" | "login" | "resend" | "reset" | "update_password" | "callback";

export interface AuthErrorInfo {
    code: string;
    message: string;
    isRateLimit: boolean;
    isEmailNotConfirmed: boolean;
    isDuplicate: boolean;
    isExpiredOrInvalidLink: boolean;
    isDeliveryError: boolean;
    suggestedCooldownSeconds: number;
}

export const DEFAULT_EMAIL_COOLDOWN_SECONDS = 60;
export const RATE_LIMIT_COOLDOWN_SECONDS = 120;

interface RawAuthErrorLike {
    message?: unknown;
    code?: unknown;
    status?: unknown;
}

function extractRawError(err: unknown): { rawMessage: string; rawCode: string; status: number | null } {
    if (typeof err === "string") {
        return { rawMessage: err, rawCode: "", status: null };
    }
    if (err && typeof err === "object") {
        const obj = err as RawAuthErrorLike;
        const rawMessage = typeof obj.message === "string" ? obj.message : "";
        const rawCode = typeof obj.code === "string" ? obj.code : "";
        const status = typeof obj.status === "number" ? obj.status : null;
        return { rawMessage, rawCode, status };
    }
    return { rawMessage: "", rawCode: "", status: null };
}

function parseSecondsHint(message: string): number | null {
    const match = message.match(/after\s+(\d+)\s+seconds?/i);
    if (match && match[1]) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > 0) {
            return parsed;
        }
    }
    return null;
}

export function mapSupabaseAuthError(err: unknown, context: AuthFlowContext): AuthErrorInfo {
    const { rawMessage, rawCode, status } = extractRawError(err);
    const msg = rawMessage.toLowerCase();
    const code = rawCode.toLowerCase();

    if (
        code === "over_email_send_rate_limit" ||
        code === "over_request_rate_limit" ||
        status === 429 ||
        msg.includes("rate limit") ||
        msg.includes("too many requests") ||
        msg.includes("only request this after")
    ) {
        const hinted = parseSecondsHint(rawMessage);
        const cooldown = hinted ?? RATE_LIMIT_COOLDOWN_SECONDS;
        return {
            code: "rate_limit_exceeded",
            message:
                `Too many verification or recovery emails were requested recently. Please wait about ${cooldown} seconds before trying again, and check your spam folder for an earlier email.`,
            isRateLimit: true,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: cooldown,
        };
    }

    if (
        code === "user_already_exists" ||
        msg.includes("already registered") ||
        msg.includes("already exists") ||
        msg.includes("email address is already")
    ) {
        return {
            code: "user_already_exists",
            message:
                "This email is already registered. Please sign in on the Login page — each email can only be used for one role (Doctor or Patient).",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: true,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    if (code === "email_not_confirmed" || msg.includes("email not confirmed")) {
        return {
            code: "email_not_confirmed",
            message:
                "Your email address is not verified yet. Please click the verification link in your inbox, or resend the confirmation email below.",
            isRateLimit: false,
            isEmailNotConfirmed: true,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    if (
        code === "invalid_credentials" ||
        msg.includes("invalid login credentials") ||
        msg.includes("invalid email or password")
    ) {
        return {
            code: "invalid_credentials",
            message: "Invalid email address or password. Please check your credentials and try again.",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    if (
        code === "validation_failed" ||
        msg.includes("provider is not enabled") ||
        msg.includes("unsupported provider")
    ) {
        return {
            code: "oauth_provider_disabled",
            message:
                "Google sign-in is not enabled yet for this AarogyaNote Supabase project. Please enable the Google provider in Supabase Auth settings or sign in with email and password.",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    if (code === "oauth_cancelled" || code === "access_denied") {
        return {
            code: "oauth_cancelled",
            message:
                "Google sign-in was cancelled. You can try again or sign in with your email and password.",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    if (
        code === "otp_expired" ||
        code === "flow_state_expired" ||
        msg.includes("otp_expired") ||
        msg.includes("expired") ||
        msg.includes("missing_code") ||
        msg.includes("auth_failed") ||
        msg.includes("invalid_link") ||
        msg.includes("token has expired") ||
        msg.includes("code verifier")
    ) {
        return {
            code: "expired_or_invalid_link",
            message:
                context === "reset" || context === "update_password"
                    ? "Your password reset link has expired or has already been used. Please request a new reset email."
                    : "Your email verification link is invalid or has expired. Sign in or request a new verification email.",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: true,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    if (
        msg.includes("error sending confirmation") ||
        msg.includes("error sending recovery") ||
        msg.includes("error sending magic") ||
        msg.includes("smtp") ||
        code === "unexpected_failure" ||
        (status !== null && status >= 500)
    ) {
        return {
            code: "email_delivery_failed",
            message:
                "We could not deliver the email right now due to an email server issue. Please wait a moment and try again.",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: true,
            suggestedCooldownSeconds: DEFAULT_EMAIL_COOLDOWN_SECONDS,
        };
    }

    if (code === "same_password" || msg.includes("different from the old password")) {
        return {
            code: "same_password",
            message: "Please choose a new password that is different from your current password.",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    if (code === "weak_password" || msg.includes("password should be at least")) {
        return {
            code: "weak_password",
            message: "Password must be at least 6 characters long.",
            isRateLimit: false,
            isEmailNotConfirmed: false,
            isDuplicate: false,
            isExpiredOrInvalidLink: false,
            isDeliveryError: false,
            suggestedCooldownSeconds: 0,
        };
    }

    return {
        code: code || "auth_error",
        message: rawMessage || "Authentication could not be completed. Please try again.",
        isRateLimit: false,
        isEmailNotConfirmed: false,
        isDuplicate: false,
        isExpiredOrInvalidLink: false,
        isDeliveryError: false,
        suggestedCooldownSeconds: 0,
    };
}

export function mapCallbackQueryError(errorParam: string | null): AuthErrorInfo | null {
    if (!errorParam) return null;
    const normalized = errorParam.trim().toLowerCase();
    if (normalized === "oauth_cancelled" || normalized === "access_denied") {
        return mapSupabaseAuthError(
            { code: "oauth_cancelled", message: "Google sign-in was cancelled" },
            "callback"
        );
    }
    if (normalized === "oauth_provider_disabled" || normalized === "validation_failed") {
        return mapSupabaseAuthError(
            { code: "validation_failed", message: "Unsupported provider: provider is not enabled" },
            "callback"
        );
    }
    if (normalized === "otp_expired" || normalized === "expired") {
        return mapSupabaseAuthError({ code: "otp_expired", message: "Link expired" }, "callback");
    }
    if (normalized === "missing_code" || normalized === "auth_failed" || normalized === "invalid_link") {
        return mapSupabaseAuthError({ code: normalized, message: "Verification link failed" }, "callback");
    }
    return mapSupabaseAuthError({ message: errorParam }, "callback");
}

export function isSafeInternalRedirect(nextPath: string | null | undefined): string | null {
    if (!nextPath) return null;
    const trimmed = nextPath.trim();
    if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
        return null;
    }
    return trimmed;
}

export function getAuthCallbackUrl(nextPath?: string): string {
    if (typeof window === "undefined") {
        return nextPath ? `/auth/callback?next=${encodeURIComponent(nextPath)}` : "/auth/callback";
    }
    const base = `${window.location.origin}/auth/callback`;
    return nextPath ? `${base}?next=${encodeURIComponent(nextPath)}` : base;
}

const COOLDOWN_PREFIX = "aarogyanote_auth_cd";

function makeCooldownKey(action: string, email: string): string {
    return `${COOLDOWN_PREFIX}:${action}:${email.trim().toLowerCase()}`;
}

export function getRemainingCooldownSeconds(action: string, email: string, nowMs: number = Date.now()): number {
    if (typeof window === "undefined" || !email.trim()) return 0;
    try {
        const raw = window.sessionStorage.getItem(makeCooldownKey(action, email));
        if (!raw) return 0;
        const expiresAt = Number.parseInt(raw, 10);
        if (!Number.isFinite(expiresAt) || expiresAt <= nowMs) {
            window.sessionStorage.removeItem(makeCooldownKey(action, email));
            return 0;
        }
        return Math.ceil((expiresAt - nowMs) / 1000);
    } catch {
        return 0;
    }
}

export function setCooldownSeconds(
    action: string,
    email: string,
    seconds: number,
    nowMs: number = Date.now()
): number {
    const cleanSeconds = Math.max(0, Math.round(seconds));
    if (typeof window === "undefined" || !email.trim() || cleanSeconds <= 0) return cleanSeconds;
    try {
        const expiresAt = nowMs + cleanSeconds * 1000;
        window.sessionStorage.setItem(makeCooldownKey(action, email), String(expiresAt));
    } catch {
        // Ignore storage errors in restricted environments
    }
    return cleanSeconds;
}
