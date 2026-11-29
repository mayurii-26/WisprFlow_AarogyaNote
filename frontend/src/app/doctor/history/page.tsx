"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import {
    getConsultationHistory,
    loadLocalSessions,
    type CompletedConsultation,
    type SessionRecord,
} from "@/lib/consultationService";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(iso?: string) {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtTime(iso?: string) {
    if (!iso) return "";
    return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function fmtDuration(secs: number) {
    if (!secs || secs <= 0) return "< 1 min";
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
}

function initials(name: string) {
    return name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "??";
}

function downloadText(content: string, filename: string) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
}

function downloadReportHTML(report: any, patientName: string, doctorName: string, durationSecs: number) {
    const finalPatientName = (patientName && patientName !== "Patient")
        ? patientName
        : (report?.patient_name && report.patient_name !== "Patient" ? report.patient_name : "Patient");
    const date = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
    const time = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    const duration = fmtDuration(durationSecs);
    const docId = `AN-${Date.now().toString().slice(-8)}`;

    const symptoms: any[] = report.symptoms || [];
    const diagnoses: any[] = report.diagnosis_suggestions || [];
    const icd: any[] = report.icd_10_codes || [];
    const meds: any[] = report.treatment_plan?.medications_structured ||
        (report.treatment_plan?.medications || []).map((m: any) =>
            typeof m === "string" ? { medication: m } : m);
    const investigations: string[] = report.treatment_plan?.investigations || [];
    const recommendations: string[] = report.treatment_plan?.recommendations || [];

    const thead = (cols: string[]) =>
        `<thead><tr>${cols.map(c => `<th style="padding:7px 10px;text-align:left;background:#EEF3EC;color:#173F35;font-size:8pt;font-weight:700;border-bottom:2px solid #C9D4C5;">${c}</th>`).join("")}</tr></thead>`;
    const trow = (cells: string[]) =>
        `<tr>${cells.map(c => `<td style="padding:7px 10px;border-bottom:1px solid #E5E7EB;">${c}</td>`).join("")}</tr>`;
    const section = (title: string, content: string) =>
        `<div style="margin-bottom:18px;"><div style="font-size:8.5pt;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#173F35;border-bottom:1px solid #DFE6DC;padding-bottom:4px;margin-bottom:10px;">${title}</div>${content}</div>`;

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<title>Report — ${finalPatientName}</title>
<style>
@page{size:A4 portrait;margin:15mm 15mm 18mm 15mm;}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;color:#1F2D26;background:#fff;font-size:9.5pt;line-height:1.5;margin:0;padding:20px;}
table{width:100%;border-collapse:collapse;font-size:9pt;}p{margin:0 0 4px;}ul{margin:0;padding-left:18px;}li{margin-bottom:3px;}
@media print{body{padding:0;}}
</style></head><body><div style="max-width:780px;margin:0 auto;">
<div style="border-bottom:2.5px solid #173F35;padding-bottom:14px;margin-bottom:18px;display:flex;justify-content:space-between;align-items:flex-start;">
<div>
<div style="font-size:15pt;font-weight:800;color:#173F35;">AarogyaNote</div>
<div style="font-size:8.5pt;color:#77847B;text-transform:uppercase;letter-spacing:0.5px;margin-top:2px;">Clinical Documentation System</div>
<div style="font-size:11pt;font-weight:700;color:#1F2D26;margin-top:6px;">Consultation Report</div>
</div>
<div style="text-align:right;">
<div style="font-size:8pt;color:#77847B;">Doc ID: <strong>${docId}</strong></div>
<div style="font-size:8pt;color:#77847B;margin-top:3px;">Date: <strong>${date}</strong></div>
<div style="font-size:8pt;color:#77847B;margin-top:3px;">Time: <strong>${time}</strong></div>
<div style="margin-top:8px;display:inline-block;padding:4px 10px;border-radius:4px;font-size:7.5pt;font-weight:700;text-transform:uppercase;background:#FEF3C7;color:#B45309;border:1px solid #FDE68A;">Draft — Physician Review Required</div>
</div></div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:18px;">
<div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:6px;padding:12px 14px;">
<div style="font-size:8pt;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:#173F35;margin-bottom:8px;">Patient</div>
${[["Name", finalPatientName]].map(([l,v])=>`<div style="display:flex;margin-bottom:4px;font-size:8.5pt;"><span style="color:#77847B;min-width:90px;">${l}</span><strong>${v}</strong></div>`).join("")}
</div>
<div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:6px;padding:12px 14px;">
<div style="font-size:8pt;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:#173F35;margin-bottom:8px;">Encounter</div>
${[["Clinician",`Dr. ${doctorName}`],["Type","Outpatient Consultation"],["Duration",duration]].map(([l,v])=>`<div style="display:flex;margin-bottom:4px;font-size:8.5pt;"><span style="color:#77847B;min-width:90px;">${l}</span><strong>${v}</strong></div>`).join("")}
</div></div>
${report.chief_complaint ? section("Chief Complaint", `<p>${report.chief_complaint}</p>`) : ""}
${report.summary ? section("Clinical Summary", `<p style="line-height:1.6;">${report.summary}</p>`) : ""}
${report.history_of_present_illness ? section("History of Present Illness", `<p style="line-height:1.6;">${report.history_of_present_illness}</p>`) : ""}
${symptoms.length > 0 ? section("Symptoms", `<table>${thead(["Symptom","Duration","Severity","Notes"])}<tbody>${symptoms.map(s=>trow([`<strong>${s.symptom||s.name||"—"}</strong>`,s.duration||"—",s.severity||"—",s.notes||"—"])).join("")}</tbody></table>`) : ""}
${diagnoses.length > 0 ? section("Diagnosis", `<table>${thead(["Diagnosis","ICD-10","Confidence","Supporting Evidence"])}<tbody>${diagnoses.map((d,i)=>trow([`<strong>${d.diagnosis}</strong>`,icd[i]?`<code style="font-family:monospace;color:#173F35;">${icd[i].code}</code>`:"—",d.confidence||"Moderate",d.supporting_evidence||d.reasoning||"—"])).join("")}</tbody></table>`) : ""}
${meds.length > 0 ? section("Medications", `<table>${thead(["Medication","Dosage","Route","Frequency","Duration","Instructions"])}<tbody>${meds.map((m:any)=>trow([`<strong>${m.medication||"—"}</strong>`,m.dosage||"As directed",m.route||"Oral",m.frequency||"As directed",m.duration||"—",m.instructions||"—"])).join("")}</tbody></table>`) : ""}
${investigations.length > 0 ? section("Investigations", `<ul>${investigations.map(i=>`<li>${i}</li>`).join("")}</ul>`) : ""}
${recommendations.length > 0 ? section("Recommendations", `<ul>${recommendations.map(r=>`<li>${r}</li>`).join("")}</ul>`) : ""}
${report.treatment_plan?.follow_up ? section("Follow-up", `<p>${report.treatment_plan.follow_up}</p>`) : ""}
${report.treatment_plan?.emergency_warnings ? section("⚠ Red-Flag Advice", `<p style="color:#B94A48;font-weight:500;">${report.treatment_plan.emergency_warnings}</p>`) : ""}
${report.soap?.assessment ? section("SOAP Notes", `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">${[["S — Subjective",report.soap?.subjective],["O — Objective",report.soap?.objective],["A — Assessment",report.soap?.assessment],["P — Plan",report.soap?.plan]].filter(([,v])=>v).map(([l,v])=>`<div style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:4px;padding:10px;"><div style="font-size:8pt;font-weight:700;color:#173F35;margin-bottom:5px;">${l}</div><p style="font-size:8.5pt;color:#374151;">${v}</p></div>`).join("")}</div>`) : ""}
<div style="margin-top:28px;padding-top:14px;border-top:1px solid #DFE6DC;display:flex;justify-content:space-between;align-items:flex-end;">
<div style="font-size:8pt;color:#77847B;"><div>Generated by AarogyaNote · ${date} ${time}</div><div style="margin-top:2px;">AI-assisted draft. Physician review required before clinical use.</div></div>
<div style="text-align:center;"><div style="width:160px;border-top:1px solid #374151;padding-top:5px;font-size:8pt;color:#374151;"><div style="font-weight:600;">Dr. ${doctorName}</div><div style="color:#77847B;">Attending Physician</div></div></div>
</div></div>
<script>window.addEventListener('load',function(){setTimeout(function(){window.print();},300);});</script>
</body></html>`;

    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, "_blank");
    if (win) win.onload = () => { win.print(); URL.revokeObjectURL(url); };
}

// ─── Unified session type ─────────────────────────────────────────────────────

interface UnifiedSession {
    id: string;
    roomId: string;
    patientName: string;
    patientId: string;
    doctorName: string;
    createdAt: string;
    durationSecs: number;
    transcript: string;
    report: any | null;
    source: "db" | "local";
}

function mergeAndDedupe(db: CompletedConsultation[], local: SessionRecord[]): UnifiedSession[] {
    const map = new Map<string, UnifiedSession>();

    // DB records first
    for (const c of db) {
        map.set(c.roomId || c.id, {
            id: c.id,
            roomId: c.roomId || c.id,
            patientName: c.patientName,
            patientId: c.patientId,
            doctorName: c.doctorName,
            createdAt: c.createdAt,
            durationSecs: c.duration,
            transcript: c.transcript || "",
            report: null,
            source: "db",
        });
    }

    // Local sessions — add if missing, enrich with report if present
    for (const s of local) {
        const existing = map.get(s.roomId);
        if (existing) {
            // Enrich patientName if DB record had generic "Patient"
            if ((!existing.patientName || existing.patientName === "Patient") && s.patientName && s.patientName !== "Patient") {
                existing.patientName = s.patientName;
            }
            if (s.patientId && (!existing.patientId || existing.patientId === "")) {
                existing.patientId = s.patientId;
            }
            // Enrich DB record with report from local store
            if (s.report && !existing.report) existing.report = s.report;
            if (s.transcript && !existing.transcript) existing.transcript = s.transcript;
            if (s.durationSecs && !existing.durationSecs) existing.durationSecs = s.durationSecs;
        } else {
            map.set(s.roomId, {
                id: s.roomId,
                roomId: s.roomId,
                patientName: s.patientName || "Patient",
                patientId: s.patientId,
                doctorName: s.doctorName,
                createdAt: s.createdAt,
                durationSecs: s.durationSecs,
                transcript: s.transcript,
                report: s.report || null,
                source: "local",
            });
        }
    }

    return Array.from(map.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function DoctorHistoryPage() {
    const { user } = useAuth();

    const [sessions, setSessions] = useState<UnifiedSession[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [selected, setSelected] = useState<UnifiedSession | null>(null);

    const clinicianName = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Doctor";

    const load = useCallback(async () => {
        setLoading(true);
        const local = loadLocalSessions(user?.id);
        let db: CompletedConsultation[] = [];
        if (user?.id) {
            try { db = await getConsultationHistory(user.id, "doctor"); } catch { }
        }
        const merged = mergeAndDedupe(db, local);
        setSessions(merged);
        // Auto-select first if none selected
        if (merged.length > 0 && !selected) setSelected(merged[0]);
        setLoading(false);
    }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { load(); }, [load]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return sessions;
        return sessions.filter(s =>
            s.patientName.toLowerCase().includes(q) ||
            s.patientId.toLowerCase().includes(q) ||
            s.roomId.toLowerCase().includes(q)
        );
    }, [sessions, search]);

    return (
        <div style={{ paddingBottom: "36px" }}>
            {/* Header */}
            <div className="an-page-header">
                <div>
                    <div className="an-eyebrow">Encounter Log</div>
                    <h1>Consultation History</h1>
                    <p>All sessions — view patient details, full transcript, and download reports</p>
                </div>
                <Link href="/doctor/consultation" className="an-btn-primary">+ New Consultation</Link>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "320px 1fr", gap: "20px", alignItems: "start" }}>

                {/* ── Left: Session list ── */}
                <div className="card" style={{ position: "sticky", top: "20px" }}>
                    <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--an-border)" }}>
                        <input
                            className="an-input"
                            type="text"
                            placeholder="Search patient or session ID…"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                        />
                    </div>
                    <div style={{ maxHeight: "calc(100vh - 220px)", overflowY: "auto" }}>
                        {loading ? (
                            <div style={{ padding: "32px", textAlign: "center", color: "var(--an-muted)", fontSize: "0.84rem" }}>
                                Loading sessions…
                            </div>
                        ) : filtered.length === 0 ? (
                            <div style={{ padding: "32px 20px", textAlign: "center", color: "var(--an-muted)", fontSize: "0.84rem" }}>
                                {search ? `No sessions match "${search}".` : "No consultations yet."}
                            </div>
                        ) : filtered.map(s => {
                            const active = selected?.id === s.id;
                            return (
                                <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => setSelected(s)}
                                    style={{
                                        display: "flex",
                                        alignItems: "flex-start",
                                        gap: "10px",
                                        width: "100%",
                                        padding: "12px 16px",
                                        textAlign: "left",
                                        border: "none",
                                        borderBottom: "1px solid var(--an-border)",
                                        borderLeft: `3px solid ${active ? "var(--an-forest)" : "transparent"}`,
                                        background: active ? "var(--an-sage-pale)" : "transparent",
                                        cursor: "pointer",
                                        transition: "background 0.15s",
                                    }}
                                >
                                    <div style={{
                                        width: "34px", height: "34px", borderRadius: "50%", flexShrink: 0,
                                        background: "var(--an-forest)", color: "#fff",
                                        display: "flex", alignItems: "center", justifyContent: "center",
                                        fontWeight: 700, fontSize: "0.76rem",
                                    }}>
                                        {initials(s.patientName)}
                                    </div>
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                        <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--an-text-strong)" }}>
                                            {s.patientName}
                                        </div>
                                        <div style={{ fontSize: "0.75rem", color: "var(--an-muted)", marginTop: "2px" }}>
                                            {fmt(s.createdAt)} · {fmtTime(s.createdAt)}
                                        </div>
                                        <div style={{ display: "flex", gap: "5px", marginTop: "5px", flexWrap: "wrap" }}>
                                            {s.transcript && (
                                                <span style={{ fontSize: "0.68rem", padding: "2px 7px", borderRadius: "10px", background: "var(--an-info-light)", color: "var(--an-info)", fontWeight: 600 }}>
                                                    Transcript
                                                </span>
                                            )}
                                            {s.report && (
                                                <span style={{ fontSize: "0.68rem", padding: "2px 7px", borderRadius: "10px", background: "var(--an-success-light)", color: "var(--an-success)", fontWeight: 600 }}>
                                                    Report
                                                </span>
                                            )}
                                            {s.source === "local" && (
                                                <span style={{ fontSize: "0.68rem", padding: "2px 7px", borderRadius: "10px", background: "var(--an-warning-light)", color: "var(--an-warning)", fontWeight: 600 }}>
                                                    Local
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* ── Right: Detail panel ── */}
                {selected ? (
                    <SessionDetail
                        session={selected}
                        clinicianName={clinicianName}
                        onRefresh={load}
                    />
                ) : (
                    <div style={{ padding: "60px 20px", textAlign: "center", color: "var(--an-muted)" }}>
                        Select a session on the left to view details.
                    </div>
                )}
            </div>
        </div>
    );
}

// ─── Session Detail Panel ─────────────────────────────────────────────────────

function SessionDetail({ session, clinicianName, onRefresh }: {
    session: UnifiedSession;
    clinicianName: string;
    onRefresh: () => void;
}) {
    const r = session.report;
    const displayPatientName = (session.patientName && session.patientName !== "Patient")
        ? session.patientName
        : (r?.patient_name && r.patient_name !== "Patient" ? r.patient_name : "Patient");
    const symptoms: any[] = r?.symptoms || [];
    const diagnoses: any[] = r?.diagnosis_suggestions || [];
    const icd: any[] = r?.icd_10_codes || [];
    const meds: any[] = r?.treatment_plan?.medications_structured ||
        (r?.treatment_plan?.medications || []).map((m: any) => ({ medication: typeof m === "string" ? m : m.medication }));
    const investigations: string[] = r?.treatment_plan?.investigations || [];

    const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
        <div style={{ marginBottom: "20px" }}>
            <div style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--an-forest)", borderBottom: "1px solid var(--an-border)", paddingBottom: "4px", marginBottom: "10px" }}>
                {title}
            </div>
            {children}
        </div>
    );

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>

            {/* Top bar */}
            <div className="card">
                <div style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px" }}>
                    <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                            <div style={{ width: "42px", height: "42px", borderRadius: "50%", background: "var(--an-forest)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.9rem", flexShrink: 0 }}>
                                {initials(displayPatientName)}
                            </div>
                            <div>
                                <div style={{ fontWeight: 700, fontSize: "1.1rem", color: "var(--an-forest)" }}>{displayPatientName}</div>
                                <div style={{ fontSize: "0.78rem", color: "var(--an-muted)", marginTop: "2px" }}>
                                    {fmt(session.createdAt)} · {fmtTime(session.createdAt)} · {fmtDuration(session.durationSecs)} · Dr. {clinicianName}
                                </div>
                            </div>
                        </div>
                        {r?.chief_complaint && (
                            <div style={{ marginTop: "8px", fontSize: "0.86rem", color: "var(--an-text)", fontStyle: "italic" }}>
                                "{r.chief_complaint}"
                            </div>
                        )}
                    </div>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {session.transcript && (
                            <button
                                type="button"
                                className="an-btn-secondary"
                                onClick={() => {
                                    const content = [
                                        "CONSULTATION TRANSCRIPT",
                                        "─────────────────────────────────────────",
                                        `Patient   : ${displayPatientName}`,
                                        `Doctor    : Dr. ${clinicianName}`,
                                        `Date      : ${fmt(session.createdAt)}`,
                                        `Duration  : ${fmtDuration(session.durationSecs)}`,
                                        `Session   : ${session.roomId}`,
                                        "─────────────────────────────────────────",
                                        "",
                                        session.transcript,
                                    ].join("\n");
                                    downloadText(content, `transcript_${displayPatientName.replace(/\s+/g, "_")}_${session.roomId}.txt`);
                                }}
                            >
                                ↓ Transcript
                            </button>
                        )}
                        {r && (
                            <button
                                type="button"
                                className="an-btn-primary"
                                onClick={() => downloadReportHTML(r, displayPatientName, clinicianName, session.durationSecs)}
                            >
                                ↓ Report (PDF)
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Patient info */}
            <div className="card">
                <div style={{ padding: "16px 20px" }}>
                    <Section title="Patient Details">
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", fontSize: "0.86rem" }}>
                            {[
                                ["Patient Name", displayPatientName],
                                ["Session ID", session.roomId],
                                ["Date", `${fmt(session.createdAt)} at ${fmtTime(session.createdAt)}`],
                                ["Duration", fmtDuration(session.durationSecs)],
                                ["Attending Doctor", `Dr. ${clinicianName}`],
                                ["Source", session.source === "local" ? "Local session (not yet synced)" : "Database"],
                            ].map(([label, value]) => (
                                <div key={label}>
                                    <div style={{ color: "var(--an-muted)", fontSize: "0.74rem", marginBottom: "2px" }}>{label}</div>
                                    <div style={{ fontWeight: 500, color: "var(--an-text-strong)" }}>{value}</div>
                                </div>
                            ))}
                        </div>
                    </Section>

                    {/* Report sections */}
                    {r ? (
                        <>
                            {r.summary && (
                                <Section title="Clinical Summary">
                                    <p style={{ fontSize: "0.88rem", lineHeight: 1.65, color: "var(--an-text)", margin: 0 }}>{r.summary}</p>
                                </Section>
                            )}

                            {symptoms.length > 0 && (
                                <Section title="Symptoms">
                                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
                                        <thead>
                                            <tr>
                                                {["Symptom", "Duration", "Severity"].map(h => (
                                                    <th key={h} style={{ textAlign: "left", padding: "5px 8px", background: "var(--an-sage-pale)", color: "var(--an-forest)", fontWeight: 600, borderBottom: "1px solid var(--an-border)", fontSize: "0.76rem" }}>{h}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {symptoms.map((s, i) => (
                                                <tr key={i} style={{ borderBottom: "1px solid var(--an-border)" }}>
                                                    <td style={{ padding: "5px 8px", fontWeight: 500 }}>{s.symptom || s.name}</td>
                                                    <td style={{ padding: "5px 8px", color: "var(--an-muted)" }}>{s.duration || "—"}</td>
                                                    <td style={{ padding: "5px 8px", color: "var(--an-muted)" }}>{s.severity || "—"}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </Section>
                            )}

                            {diagnoses.length > 0 && (
                                <Section title="Diagnosis">
                                    {diagnoses.map((d, i) => (
                                        <div key={i} style={{ marginBottom: "8px", padding: "10px 12px", background: "var(--an-ivory-soft)", borderRadius: "var(--an-radius-xs)", border: "1px solid var(--an-border)" }}>
                                            <div style={{ fontWeight: 600, color: "var(--an-text-strong)", fontSize: "0.88rem" }}>
                                                {d.diagnosis}
                                                {icd[i] && <span style={{ marginLeft: "8px", fontFamily: "monospace", fontSize: "0.78rem", color: "var(--an-muted)" }}>ICD-10: {icd[i].code}</span>}
                                            </div>
                                            {d.supporting_evidence && <div style={{ color: "var(--an-muted)", fontSize: "0.82rem", marginTop: "3px" }}>{d.supporting_evidence}</div>}
                                        </div>
                                    ))}
                                </Section>
                            )}

                            {meds.length > 0 && (
                                <Section title="Medications">
                                    {meds.map((m: any, i: number) => (
                                        <div key={i} style={{ marginBottom: "6px", fontSize: "0.86rem" }}>
                                            <span style={{ fontWeight: 600 }}>{m.medication}</span>
                                            {(m.dosage || m.frequency) && (
                                                <span style={{ color: "var(--an-muted)", marginLeft: "8px" }}>
                                                    {[m.dosage, m.frequency, m.duration].filter(Boolean).join(" · ")}
                                                </span>
                                            )}
                                            {m.instructions && <div style={{ color: "var(--an-muted)", fontSize: "0.8rem" }}>{m.instructions}</div>}
                                        </div>
                                    ))}
                                </Section>
                            )}

                            {investigations.length > 0 && (
                                <Section title="Investigations">
                                    <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.86rem" }}>
                                        {investigations.map((inv, i) => <li key={i} style={{ marginBottom: "3px" }}>{inv}</li>)}
                                    </ul>
                                </Section>
                            )}

                            {r.treatment_plan?.follow_up && (
                                <Section title="Follow-up">
                                    <p style={{ fontSize: "0.88rem", margin: 0 }}>{r.treatment_plan.follow_up}</p>
                                </Section>
                            )}

                            {r.treatment_plan?.emergency_warnings && (
                                <Section title="⚠ Red Flags">
                                    <p style={{ fontSize: "0.88rem", fontWeight: 500, color: "var(--an-error)", margin: 0 }}>{r.treatment_plan.emergency_warnings}</p>
                                </Section>
                            )}

                            {(r.soap?.subjective || r.soap?.assessment) && (
                                <Section title="SOAP Notes">
                                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                                        {[["S — Subjective", r.soap?.subjective], ["O — Objective", r.soap?.objective], ["A — Assessment", r.soap?.assessment], ["P — Plan", r.soap?.plan]].filter(([, v]) => v).map(([label, value]) => (
                                            <div key={label as string} style={{ padding: "10px 12px", background: "var(--an-ivory-soft)", borderRadius: "var(--an-radius-xs)", border: "1px solid var(--an-border)" }}>
                                                <div style={{ fontWeight: 600, fontSize: "0.76rem", color: "var(--an-forest)", marginBottom: "5px" }}>{label}</div>
                                                <p style={{ fontSize: "0.84rem", color: "var(--an-text)", margin: 0, lineHeight: 1.55 }}>{value}</p>
                                            </div>
                                        ))}
                                    </div>
                                </Section>
                            )}
                        </>
                    ) : (
                        <div style={{ padding: "16px", background: "var(--an-warning-light)", borderRadius: "var(--an-radius-sm)", border: "1px solid var(--an-warning-border)", fontSize: "0.84rem", color: "var(--an-warning)" }}>
                            No AI report was generated for this session.
                        </div>
                    )}

                    {/* Transcript */}
                    {session.transcript && (
                        <Section title="Raw Transcript">
                            <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "0.86rem", lineHeight: 1.65, color: "var(--an-text-strong)", background: "var(--an-ivory-soft)", padding: "14px 16px", borderRadius: "var(--an-radius-sm)", border: "1px solid var(--an-border)", maxHeight: "300px", overflowY: "auto" }}>
                                {session.transcript}
                            </pre>
                        </Section>
                    )}
                </div>
            </div>
        </div>
    );
}
