interface AuthBrandPanelProps {
    headline?: string;
    subtitle?: string;
    editionLabel?: string;
}

/**
 * Shared left architectural branding showcase for AarogyaNote authentication routes.
 */
export default function AuthBrandPanel({
    headline = "Clinical notes crafted at the speed of conversation.",
    subtitle = "AarogyaNote empowers physicians and community health teams across Indian PHCs and HWCs to capture multilingual voice consultations, verify AI-assisted clinical structure, and sign clear EMR summaries.",
    editionLabel = "PHC & HWC Clinical Edition",
}: AuthBrandPanelProps) {
    return (
        <aside className="auth-branding" aria-label="AarogyaNote platform overview">
            <div className="auth-branding-top">
                <div className="auth-brand-lockup">
                    <div className="auth-brand-mark" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 21s-6.5-4.35-8.5-9.2C2 8.2 4.4 4.5 8 4.5c2.1 0 3.4 1.1 4 2.2.6-1.1 1.9-2.2 4-2.2 3.6 0 6 3.7 4.5 7.3C18.5 16.65 12 21 12 21z" />
                            <path d="M7.5 11.5h2l1.3-2.5 2.2 4.5 1.3-2h2.2" />
                        </svg>
                    </div>
                    <div>
                        <div className="auth-brand-name">AarogyaNote</div>
                        <div className="auth-brand-eyebrow">Voice-First Clinical EMR</div>
                    </div>
                </div>
                <span className="auth-edition-chip">{editionLabel}</span>
            </div>

            <div className="auth-branding-hero">
                <div className="auth-hero-tag">
                    <span className="auth-hero-tag-dot" aria-hidden="true" />
                    <span>Primary Healthcare Documentation</span>
                </div>
                <h1>{headline}</h1>
                <p>{subtitle}</p>
            </div>

            <div className="auth-proof-grid">
                <div className="auth-proof-item">
                    <div className="auth-proof-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                            <path d="M19 10v2a7 7 0 01-14 0v-2" />
                        </svg>
                    </div>
                    <div>
                        <div className="auth-proof-title">Multilingual Voice Capture</div>
                        <div className="auth-proof-desc">Dictate consultations in English, Hindi, or Marathi with editable live transcripts.</div>
                    </div>
                </div>

                <div className="auth-proof-item">
                    <div className="auth-proof-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                            <line x1="16" y1="13" x2="8" y2="13" />
                            <line x1="16" y1="17" x2="8" y2="17" />
                        </svg>
                    </div>
                    <div>
                        <div className="auth-proof-title">Structured SOAP &amp; Sign-Off</div>
                        <div className="auth-proof-desc">AI drafts stay clearly marked as provisional until explicitly approved by the clinician.</div>
                    </div>
                </div>

                <div className="auth-proof-item">
                    <div className="auth-proof-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        </svg>
                    </div>
                    <div>
                        <div className="auth-proof-title">Role-Scoped Patient Access</div>
                        <div className="auth-proof-desc">Patients receive verified medical records, translated transcripts, and 24/7 health guidance.</div>
                    </div>
                </div>
            </div>
        </aside>
    );
}
