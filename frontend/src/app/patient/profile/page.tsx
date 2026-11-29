"use client";

import { useState, useEffect, useCallback, FormEvent } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { createClient } from "@/lib/supabase";

export default function PatientProfilePage() {
    const { user, refreshSession } = useAuth();
    const [fullName, setFullName] = useState("");
    const [phone, setPhone] = useState("");
    const [age, setAge] = useState("");
    const [gender, setGender] = useState("unknown");
    const [bloodGroup, setBloodGroup] = useState("");
    const [allergiesText, setAllergiesText] = useState("");
    const [conditionsText, setConditionsText] = useState("");
    const [medicalHistory, setMedicalHistory] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const loadProfile = useCallback(async () => {
        if (!user?.id) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const supabase = createClient();
            const [profileRes, patientRes] = await Promise.all([
                supabase
                    .from("user_profiles")
                    .select("name, phone")
                    .eq("id", user.id)
                    .maybeSingle(),
                supabase
                    .from("patients")
                    .select("full_name, age, gender, phone, blood_group, allergies, chronic_conditions, medical_history")
                    .eq("user_profile_id", user.id)
                    .maybeSingle(),
            ]);

            const fallbackName =
                (user.user_metadata?.full_name as string | undefined) ||
                (user.user_metadata?.name as string | undefined) ||
                user.email?.split("@")[0] ||
                "";

            const pData = patientRes.data;
            const profData = profileRes.data;

            setFullName(pData?.full_name || profData?.name || fallbackName);
            setPhone(pData?.phone || profData?.phone || "");
            setAge(pData?.age !== null && pData?.age !== undefined ? String(pData.age) : "");
            setGender(pData?.gender || "unknown");
            setBloodGroup(pData?.blood_group || "");
            setAllergiesText(Array.isArray(pData?.allergies) ? pData.allergies.join(", ") : "");
            setConditionsText(
                Array.isArray(pData?.chronic_conditions) ? pData.chronic_conditions.join(", ") : ""
            );
            setMedicalHistory(pData?.medical_history || "");
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Failed to load profile.");
        } finally {
            setLoading(false);
        }
    }, [user?.id, user?.user_metadata, user?.email]);

    useEffect(() => {
        loadProfile();
    }, [loadProfile]);

    async function handleSave(e: FormEvent) {
        e.preventDefault();
        if (!user?.id || saving) return;

        const cleanName = fullName.trim();
        if (!cleanName) {
            setError("Full name is required.");
            return;
        }

        const parsedAge = age.trim() ? Number.parseInt(age.trim(), 10) : null;
        if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 150)) {
            setError("Age must be between 0 and 150.");
            return;
        }

        setSaving(true);
        setError(null);
        setSuccess(null);

        try {
            const supabase = createClient();
            const allergies = allergiesText
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
            const chronicConditions = conditionsText
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);

            const { error: authErr } = await supabase.auth.updateUser({
                data: { full_name: cleanName, role: "patient" },
            });
            if (authErr) throw authErr;

            const { error: profErr } = await supabase.from("user_profiles").upsert(
                {
                    id: user.id,
                    name: cleanName,
                    role: "patient",
                    phone: phone.trim() || null,
                },
                { onConflict: "id" }
            );
            if (profErr) throw profErr;

            const { error: patErr } = await supabase.from("patients").upsert(
                {
                    id: user.id,
                    user_profile_id: user.id,
                    full_name: cleanName,
                    email: user.email ?? null,
                    phone: phone.trim() || null,
                    age: parsedAge,
                    gender,
                    blood_group: bloodGroup.trim() || null,
                    allergies,
                    chronic_conditions: chronicConditions,
                    medical_history: medicalHistory.trim() || null,
                    is_walkin: false,
                },
                { onConflict: "user_profile_id" }
            );
            if (patErr) throw patErr;

            await refreshSession();
            setSuccess("Your patient profile has been updated.");
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Could not save profile changes.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div style={{ paddingBottom: "40px", maxWidth: "960px" }}>
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Personal Details</div>
                    <h1>My Profile</h1>
                    <p>Keep your contact details, allergies, and medical history up to date for safer consultations</p>
                </div>
                <Link href="/patient/settings" className="an-btn-secondary">
                    Account Settings
                </Link>
            </div>

            <div className="card">
                <div className="card-header">
                    <div className="card-header-left">
                        <div className="card-header-icon forest">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                                <circle cx="12" cy="7" r="4" />
                            </svg>
                        </div>
                        <div>
                            <div className="card-title">Patient Identity &amp; Health Summary</div>
                            <div className="card-subtitle">{user?.email || "Authenticated Patient"}</div>
                        </div>
                    </div>
                </div>

                <div className="card-body">
                    {loading ? (
                        <div style={{ padding: 28, textAlign: "center", color: "var(--an-muted)" }}>
                            Loading your profile…
                        </div>
                    ) : (
                        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
                                <div>
                                    <label htmlFor="pat-name" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                        Full Name
                                    </label>
                                    <input
                                        id="pat-name"
                                        type="text"
                                        className="an-input"
                                        value={fullName}
                                        onChange={(e) => setFullName(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="pat-phone" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                        Phone Number
                                    </label>
                                    <input
                                        id="pat-phone"
                                        type="tel"
                                        className="an-input"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="+91 ..."
                                    />
                                </div>
                                <div>
                                    <label htmlFor="pat-age" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                        Age
                                    </label>
                                    <input
                                        id="pat-age"
                                        type="number"
                                        min={0}
                                        max={150}
                                        className="an-input"
                                        value={age}
                                        onChange={(e) => setAge(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <label htmlFor="pat-gender" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                        Gender
                                    </label>
                                    <select
                                        id="pat-gender"
                                        className="an-select"
                                        value={gender}
                                        onChange={(e) => setGender(e.target.value)}
                                    >
                                        <option value="unknown">Prefer not to say</option>
                                        <option value="female">Female</option>
                                        <option value="male">Male</option>
                                        <option value="other">Other</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="pat-blood" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                        Blood Group
                                    </label>
                                    <input
                                        id="pat-blood"
                                        type="text"
                                        className="an-input"
                                        value={bloodGroup}
                                        onChange={(e) => setBloodGroup(e.target.value)}
                                        placeholder="e.g. O+, B+"
                                    />
                                </div>
                            </div>

                            <div className="an-two-col">
                                <div>
                                    <label htmlFor="pat-allergies" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                        Known Allergies (comma-separated)
                                    </label>
                                    <input
                                        id="pat-allergies"
                                        type="text"
                                        className="an-input"
                                        value={allergiesText}
                                        onChange={(e) => setAllergiesText(e.target.value)}
                                        placeholder="e.g. Penicillin, Peanuts"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="pat-conditions" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                        Chronic Conditions (comma-separated)
                                    </label>
                                    <input
                                        id="pat-conditions"
                                        type="text"
                                        className="an-input"
                                        value={conditionsText}
                                        onChange={(e) => setConditionsText(e.target.value)}
                                        placeholder="e.g. Asthma, Hypertension"
                                    />
                                </div>
                            </div>

                            <div>
                                <label htmlFor="pat-history" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: 6 }}>
                                    Medical History Notes
                                </label>
                                <textarea
                                    id="pat-history"
                                    rows={3}
                                    className="an-textarea"
                                    value={medicalHistory}
                                    onChange={(e) => setMedicalHistory(e.target.value)}
                                    placeholder="Optional relevant surgeries, ongoing medications, or clinical notes"
                                />
                            </div>

                            {error && <div className="an-alert error" style={{ marginBottom: 0 }}>{error}</div>}
                            {success && <div className="an-alert success" style={{ marginBottom: 0 }}>{success}</div>}

                            <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                                <button type="submit" className="an-btn-primary" disabled={saving}>
                                    {saving ? "Saving…" : "Save Profile"}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
}
