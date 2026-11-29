"use client";

import React, { useState, useRef, useEffect } from "react";
import { useAuth } from "@/components/AuthProvider";
import {
    askMedicalChatbot,
    fetchSpeechAudio,
    SUPPORTED_MULTILINGUAL_LANGUAGES,
} from "@/lib/consultationService";
import { useGnaniVoice } from "@/hooks/useGnaniVoice";

interface ChatMessage {
    id: string;
    sender: "user" | "assistant";
    text: string;
    time: string;
    language?: string;
    isEmergency?: boolean;
    matchedTopics?: string[];
    hasPatientContext?: boolean;
    audioUrl?: string;
}

interface MultilingualChatbotProps {
    patientId?: string;
    patientName?: string;
}

const WELCOME_MESSAGES: Record<string, string> = {
    en: "Hello! I am your AarogyaNote Clinical AI Assistant. You can describe your symptoms, ask questions about your previous doctor meetings, prescriptions, or any health queries.",
    hi: "नमस्ते! मैं आपका AarogyaNote क्लिनिकल AI सहायक हूँ। आप अपने लक्षण बता सकते हैं, डॉक्टर से हुई पिछली बातचीत, दवाइयों या किसी भी स्वास्थ्य संबंधी विषय पर पूछ सकते हैं।",
    mr: "नमस्कार! मी तुमचा AarogyaNote क्लिनिकल AI सहाय्यक आहे. तुम्ही तुमची लक्षणे सांगू शकता, डॉक्टरांसोबत झालेली मागील चर्चा, औषधे किंवा आरोग्यासंबंधी कोणताही प्रश्न विचारू शकता.",
    ta: "வணக்கம்! நான் உங்கள் AarogyaNote மருத்துவ AI உதவியாளர். உங்கள் அறிகுறிகள், முந்தைய மருத்துவ ஆலோசனைகள் அல்லது மருந்துகள் பற்றி கேட்கலாம்.",
    te: "నమస్కారం! నేను మీ AarogyaNote క్లినికల్ AI సహాయకుడిని. మీ లక్షణాలు, మునుపటి వైద్యుల సంప్రదింపులు లేదా మందుల గురించి అడగవచ్చు.",
    bn: "নমস্কার! আমি আপনার AarogyaNote ক্লিনিক্যাল এআই সহকারী। আপনি আপনার লক্ষণ, পূর্ববর্তী ডাক্তারের পরামর্শ বা ওষুধ সম্পর্কে জিজ্ঞাসা করতে পারেন।",
    gu: "નમસ્તે! હું તમારો AarogyaNote ક્લિનિકલ AI સહાયક છું. તમે તમારા લક્ષણો, અગાઉની ડૉક્ટર મુલાકાત અથવા દવાઓ વિશે પૂછી શકો છો.",
    kn: "ನಮಸ್ಕಾರ! ನಾನು ನಿಮ್ಮ AarogyaNote ಕ್ಲಿನಿಕಲ್ AI ಸಹಾಯಕ. ನಿಮ್ಮ ಲಕ್ಷಣಗಳು, ಹಿಂದಿನ ವೈದ್ಯರ ಸಮಾಲೋಚನೆ ಅಥವಾ ಔಷಧಿಗಳ ಬಗ್ಗೆ ಕೇಳಬಹುದು.",
    ml: "നമസ്കാരം! ഞാൻ നിങ്ങളുടെ AarogyaNote ക്ലിനിക്കൽ AI സഹായിയാണ്. നിങ്ങളുടെ ലക്ഷണങ്ങളെക്കുറിച്ചോ മുൻ കൺസൾട്ടേഷനുകളെക്കുറിച്ചോ ചോദിക്കാം.",
    pa: "ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ! ਮੈਂ ਤੁਹਾਡਾ AarogyaNote ਕਲੀਨਿਕਲ AI ਸਹਾਇਕ ਹਾਂ। ਤੁਸੀਂ ਆਪਣੇ ਲੱਛਣਾਂ, ਪਿਛਲੀ ਡਾਕਟਰ ਸਲਾਹ ਜਾਂ ਦਵਾਈਆਂ ਬਾਰੇ ਪੁੱਛ ਸਕਦੇ ਹੋ।",
};

const INPUT_PLACEHOLDERS: Record<string, string> = {
    en: "Ask about your doctor meeting, symptoms, or medications...",
    hi: "डॉक्टर की पिछली बातचीत, लक्षण या दवाइयों के बारे में पूछें...",
    mr: "डॉक्टरांच्या मागील सल्ल्याबद्दल, लक्षणे किंवा औषधांबद्दल विचारा...",
    ta: "மருத்துவ ஆலோசனை, அறிகுறிகள் அல்லது மருந்துகள் பற்றி கேட்கவும்...",
    te: "వైద్యుల సంప్రదింపులు, లక్షణాలు లేదా మందుల గురించి అడగండి...",
    bn: "ডাক্তারের পরামর্শ, লক্ষণ বা ওষুধ সম্পর্কে জিজ্ঞাসা করুন...",
    gu: "ડૉક્ટર મુલાકાત, લક્ષણો અથવા દવાઓ વિશે પૂછો...",
    kn: "ವೈದ್ಯರ ಸಮಾಲೋಚನೆ, ಲಕ್ಷಣಗಳು ಅಥವಾ ಔಷಧಿಗಳ ಬಗ್ಗೆ ಕೇಳಿ...",
    ml: "ഡോക്ടറുടെ കൺസൾട്ടേഷൻ, ലക്ഷണങ്ങൾ അല്ലെങ്കിൽ മരുന്നുകളെക്കുറിച്ച് ചോദിക്കുക...",
    pa: "ਡਾਕਟਰ ਸਲਾਹ, ਲੱਛਣਾਂ ਜਾਂ ਦਵਾਈਆਂ ਬਾਰੇ ਪੁੱਛੋ...",
};

function renderInlineBold(text: string): React.ReactNode[] {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, index) => {
        if (part.startsWith("**") && part.endsWith("**")) {
            return (
                <strong key={index} style={{ fontWeight: 700, color: "inherit" }}>
                    {part.slice(2, -2)}
                </strong>
            );
        }
        return part;
    });
}

function renderFormattedMessage(text: string, sender: "user" | "assistant"): React.ReactNode {
    if (!text) return null;
    if (sender === "user") {
        return <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{text}</div>;
    }

    const lines = text.split("\n");
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {lines.map((rawLine, idx) => {
                const line = rawLine.trimEnd();
                if (!line) {
                    return <div key={idx} style={{ height: "4px" }} />;
                }
                if (line.startsWith("• ") || line.startsWith("- ")) {
                    const content = line.slice(2);
                    return (
                        <div
                            key={idx}
                            style={{
                                display: "flex",
                                alignItems: "flex-start",
                                gap: "8px",
                                paddingLeft: "2px",
                                lineHeight: 1.55,
                            }}
                        >
                            <span style={{ color: "var(--an-forest, #173F35)", fontWeight: 700, userSelect: "none" }}>•</span>
                            <span style={{ flex: 1 }}>{renderInlineBold(content)}</span>
                        </div>
                    );
                }
                return (
                    <div key={idx} style={{ lineHeight: 1.55 }}>
                        {renderInlineBold(line)}
                    </div>
                );
            })}
        </div>
    );
}

const LANGUAGE_SWITCH_NOTICES: Record<string, string> = {
    en: "Language changed to English. I will now answer in English.",
    hi: "भाषा बदलकर हिन्दी कर दी गई है। अब आप आगे इसी भाषा में प्रश्न पूछ सकते हैं।",
    mr: "भाषा बदलून मराठी केली आहे. आता तुम्ही पुढे याच भाषेत बोलू शकता.",
    ta: "மொழி தமிழுக்கு மாற்றப்பட்டது. இனி உங்கள் கேள்விகளுக்கு தமிழில் பதிலளிப்பேன்.",
    te: "భాష తెలుగుకు మార్చబడింది. ఇకపై మీ ప్రశ్నలకు తెలుగులో సమాధానం ఇస్తాను.",
    bn: "ভাষা পরিবর্তন করে বাংলা করা হয়েছে। এখন থেকে বাংলায় উত্তর দেব।",
    gu: "ભાષા બદલીને ગુજરાતી કરવામાં આવી છે. હવે હું ગુજરાતીમાં જવાબ આપીશ.",
    kn: "ಭಾಷೆಯನ್ನು ಕನ್ನಡಕ್ಕೆ ಬದಲಾಯಿಸಲಾಗಿದೆ. ಇನ್ನು ಮುಂದೆ ಕನ್ನಡದಲ್ಲಿ ಉತ್ತರಿಸುತ್ತೇನೆ.",
    ml: "ഭാഷ മലയാളത്തിലേക്ക് മാറ്റി. ഇനി മലയാളത്തിൽ മറുപടി നൽകാം.",
    pa: "ਭਾਸ਼ਾ ਬਦਲ ਕੇ ਪੰਜਾਬੀ ਕਰ ਦਿੱਤੀ ਗਈ ਹੈ। ਹੁਣ ਮੈਂ ਪੰਜਾਬੀ ਵਿੱਚ ਜਵਾਬ ਦੇਵਾਂਗਾ।",
};

export default function MultilingualChatbot({ patientId }: MultilingualChatbotProps = {}) {
    const { user } = useAuth();
    const effectivePatientId = patientId || user?.id;
    const [isOpen, setIsOpen] = useState(false);
    const [selectedLanguage, setSelectedLanguage] = useState("en");
    const [messages, setMessages] = useState<ChatMessage[]>([
        {
            id: "welcome-msg",
            sender: "assistant",
            text: WELCOME_MESSAGES.en,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            language: "en",
        },
    ]);
    const [inputValue, setInputValue] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    // Multilingual Voice Input via Gnani Prisma STT
    const activeBcp47 =
        SUPPORTED_MULTILINGUAL_LANGUAGES.find((l) => l.code === selectedLanguage)?.bcp47 || "en-IN";

    // Handle language switch: immediately translates start message or adds notification in target language
    const handleLanguageChange = (newLang: string) => {
        setSelectedLanguage(newLang);
        const newWelcomeText = WELCOME_MESSAGES[newLang] || WELCOME_MESSAGES.en;

        setMessages((prev) => {
            // If only the welcome message exists (user hasn't chatted yet), immediately update start message
            if (prev.length <= 1 && (!prev[0] || prev[0].id.startsWith("welcome-msg"))) {
                return [
                    {
                        id: `welcome-msg-${newLang}`,
                        sender: "assistant",
                        text: newWelcomeText,
                        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                        language: newLang,
                    },
                ];
            }

            // If an ongoing chat exists, append a smooth in-language confirmation notice
            const langObj = SUPPORTED_MULTILINGUAL_LANGUAGES.find((l) => l.code === newLang);
            const notice =
                LANGUAGE_SWITCH_NOTICES[newLang] ||
                `Language changed to ${langObj?.label || newLang}. I will now answer in this language.`;

            return [
                ...prev,
                {
                    id: `lang_switch_${Date.now()}`,
                    sender: "assistant",
                    text: notice,
                    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                    language: newLang,
                },
            ];
        });
    };

    const {
        isListening,
        interimText,
        error: voiceError,
        startListening,
        stopListening,
    } = useGnaniVoice({
        defaultLanguage: activeBcp47,
        onTranscript: (spoken) => {
            setInputValue((prev) => (prev ? `${prev} ${spoken}` : spoken));
        },
    });

    useEffect(() => {
        if (isOpen && messagesEndRef.current) {
            messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
        }
    }, [messages, isOpen]);

    const handleSendMessage = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const text = inputValue.trim();
        if (!text || isLoading) return;

        if (isListening) {
            stopListening();
        }

        const userMsg: ChatMessage = {
            id: `usr_${Date.now()}`,
            sender: "user",
            text,
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            language: selectedLanguage,
        };

        setMessages((prev) => [...prev, userMsg]);
        setInputValue("");
        setIsLoading(true);

        try {
            const historyPayload = messages.slice(-6).map((m) => ({
                role: m.sender === "user" ? "user" : "assistant",
                content: m.text,
            }));

            const response = await askMedicalChatbot(text, selectedLanguage, historyPayload, effectivePatientId);

            const assistantMsg: ChatMessage = {
                id: `ast_${Date.now()}`,
                sender: "assistant",
                text: response.reply,
                time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                language: response.language || selectedLanguage,
                isEmergency: response.is_emergency,
                matchedTopics: response.matched_topics,
                hasPatientContext: response.has_patient_context,
            };

            setMessages((prev) => [...prev, assistantMsg]);
        } catch {
            setMessages((prev) => [
                ...prev,
                {
                    id: `err_${Date.now()}`,
                    sender: "assistant",
                    text: "Sorry, our clinical AI assistant is currently unable to reach the medical database. Please consult a doctor directly.",
                    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                },
            ]);
        } finally {
            setIsLoading(false);
        }
    };

    const handlePlayTTS = async (msg: ChatMessage) => {
        if (playingAudioId === msg.id) {
            if (audioRef.current) {
                audioRef.current.pause();
                setPlayingAudioId(null);
            }
            return;
        }

        try {
            setPlayingAudioId(msg.id);
            let url = msg.audioUrl;
            if (!url) {
                const bcp47 =
                    SUPPORTED_MULTILINGUAL_LANGUAGES.find((l) => l.code === (msg.language || selectedLanguage))
                        ?.bcp47 || "hi-IN";
                url = await fetchSpeechAudio(msg.text, bcp47);
                msg.audioUrl = url;
            }

            if (audioRef.current) {
                audioRef.current.pause();
            }

            const audio = new Audio(url);
            audioRef.current = audio;
            audio.onended = () => setPlayingAudioId(null);
            audio.onerror = () => setPlayingAudioId(null);
            audio.play();
        } catch {
            setPlayingAudioId(null);
        }
    };

    return (
        <>
            {/* Floating Trigger Button */}
            {!isOpen && (
                <button
                    onClick={() => setIsOpen(true)}
                    style={{
                        position: "fixed",
                        bottom: "20px",
                        right: "20px",
                        padding: "11px 18px",
                        borderRadius: "999px",
                        background: "var(--an-forest, #173F35)",
                        color: "var(--an-ivory, #F5F1E8)",
                        fontWeight: 600,
                        fontSize: "0.88rem",
                        border: "1px solid rgba(168, 189, 165, 0.35)",
                        boxShadow: "0 10px 24px rgba(23, 63, 53, 0.25)",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                        zIndex: 999,
                        transition: "background 0.18s ease, box-shadow 0.18s ease",
                    }}
                >
                    <span style={{ fontSize: "1.05rem" }}>🩺</span>
                    <span>AI Health Assistant</span>
                    <span
                        style={{
                            background: "rgba(196, 124, 90, 0.28)",
                            border: "1px solid rgba(196, 124, 90, 0.45)",
                            color: "#FFFFFF",
                            padding: "2px 8px",
                            borderRadius: "12px",
                            fontSize: "0.72rem",
                        }}
                    >
                        Multilingual
                    </span>
                </button>
            )}

            {/* Chatbot Window */}
            {isOpen && (
                <div
                    style={{
                        position: "fixed",
                        bottom: "16px",
                        right: "16px",
                        width: "410px",
                        maxWidth: "calc(100vw - 32px)",
                        height: "580px",
                        maxHeight: "calc(100vh - 36px)",
                        background: "var(--an-white, #FFFFFF)",
                        borderRadius: "14px",
                        boxShadow: "var(--an-shadow-lg)",
                        border: "1px solid var(--an-border, #DFE6DC)",
                        display: "flex",
                        flexDirection: "column",
                        overflow: "hidden",
                        zIndex: 1000,
                    }}
                >
                    {/* Header */}
                    <div
                        style={{
                            padding: "14px 18px",
                            background: "var(--an-forest, #173F35)",
                            color: "#FFFFFF",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                        }}
                    >
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            <div
                                style={{
                                    width: "36px",
                                    height: "36px",
                                    borderRadius: "10px",
                                    background: "rgba(245, 241, 232, 0.14)",
                                    border: "1px solid rgba(168, 189, 165, 0.3)",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    fontSize: "1.15rem",
                                }}
                            >
                                🩺
                            </div>
                            <div>
                                <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>AarogyaNote AI</div>
                                <div style={{ fontSize: "0.74rem", color: "var(--an-sage, #A8BDA5)" }}>Multilingual Health Companion</div>
                            </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            {/* Language selector */}
                            <select
                                value={selectedLanguage}
                                onChange={(e) => handleLanguageChange(e.target.value)}
                                style={{
                                    padding: "4px 8px",
                                    borderRadius: "6px",
                                    border: "1px solid rgba(168, 189, 165, 0.35)",
                                    background: "rgba(245, 241, 232, 0.14)",
                                    color: "#FFFFFF",
                                    fontSize: "0.76rem",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    outline: "none",
                                }}
                            >
                                {SUPPORTED_MULTILINGUAL_LANGUAGES.map((l) => (
                                    <option key={l.code} value={l.code} style={{ color: "#34443C" }}>
                                        {l.native}
                                    </option>
                                ))}
                            </select>

                            <button
                                onClick={() => setIsOpen(false)}
                                style={{
                                    background: "none",
                                    border: "none",
                                    color: "#FFFFFF",
                                    fontSize: "1.3rem",
                                    cursor: "pointer",
                                    lineHeight: 1,
                                    padding: "4px",
                                }}
                            >
                                ×
                            </button>
                        </div>
                    </div>

                    {/* Messages Body */}
                    <div
                        style={{
                            flex: 1,
                            padding: "16px",
                            overflowY: "auto",
                            background: "var(--an-ivory, #F5F1E8)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "12px",
                        }}
                    >
                        {messages.map((m) => (
                            <div
                                key={m.id}
                                style={{
                                    alignSelf: m.sender === "user" ? "flex-end" : "flex-start",
                                    maxWidth: "85%",
                                }}
                            >
                                <div
                                    style={{
                                        padding: "10px 14px",
                                        borderRadius: "12px",
                                        background:
                                            m.sender === "user"
                                                ? "var(--an-forest, #173F35)"
                                                : m.isEmergency
                                                ? "var(--an-error-light, #FBECEC)"
                                                : "var(--an-white, #FFFFFF)",
                                        color:
                                            m.sender === "user"
                                                ? "#FFFFFF"
                                                : m.isEmergency
                                                ? "var(--an-error, #B94A48)"
                                                : "var(--an-text, #34443C)",
                                        border:
                                            m.sender === "user"
                                                ? "none"
                                                : m.isEmergency
                                                ? "1.5px solid var(--an-error, #B94A48)"
                                                : "1px solid var(--an-border, #DFE6DC)",
                                        fontSize: "0.88rem",
                                        lineHeight: 1.5,
                                        boxShadow: "var(--an-shadow-xs)",
                                    }}
                                >
                                    {renderFormattedMessage(m.text, m.sender)}

                                    {/* Matched clinical concepts / consultation history pills */}
                                    {((m.matchedTopics && m.matchedTopics.length > 0) || m.hasPatientContext) && (
                                        <div style={{ marginTop: "8px", display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                            {m.hasPatientContext && (
                                                <span
                                                    style={{
                                                        padding: "2px 8px",
                                                        borderRadius: "10px",
                                                        background: "var(--an-sage-pale, #E8EFE5)",
                                                        color: "var(--an-forest, #173F35)",
                                                        fontSize: "0.72rem",
                                                        fontWeight: 700,
                                                        border: "1px solid var(--an-sage, #A8BDA5)",
                                                    }}
                                                >
                                                    📋 Clinical EMR Context Linked
                                                </span>
                                            )}
                                            {m.matchedTopics?.map((topic, i) => {
                                                const isHistory = topic.startsWith("Consultation:") || topic.startsWith("History:") || topic.startsWith("Previous") || topic.startsWith("Prescription");
                                                const cleanTopic = topic.startsWith("ICD-10:") || topic.startsWith("🩺") || topic.startsWith("💊") ? topic : (isHistory ? `🩺 ${topic}` : `ICD-10: ${topic}`);
                                                return (
                                                    <span
                                                        key={i}
                                                        style={{
                                                            padding: "2px 8px",
                                                            borderRadius: "10px",
                                                            background: isHistory ? "var(--an-success-light, #EAF5EF)" : "var(--an-info-light, #ECF2F6)",
                                                            color: isHistory ? "var(--an-success, #287A57)" : "var(--an-info, #547A91)",
                                                            fontSize: "0.72rem",
                                                            fontWeight: 600,
                                                            border: `1px solid ${isHistory ? "var(--an-success-border, #B8DEC9)" : "var(--an-info-border, #C2D4DF)"}`,
                                                        }}
                                                    >
                                                        {cleanTopic}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {/* TTS Voice play button for assistant messages */}
                                    {m.sender === "assistant" && (
                                        <div
                                            style={{
                                                marginTop: "6px",
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "space-between",
                                                fontSize: "0.72rem",
                                                color: "var(--an-muted, #77847B)",
                                            }}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => handlePlayTTS(m)}
                                                style={{
                                                    background: "none",
                                                    border: "none",
                                                    color: "var(--an-forest, #173F35)",
                                                    fontSize: "0.74rem",
                                                    fontWeight: 600,
                                                    cursor: "pointer",
                                                    padding: "2px 0",
                                                    display: "inline-flex",
                                                    alignItems: "center",
                                                    gap: "4px",
                                                }}
                                            >
                                                <span>{playingAudioId === m.id ? "⏸️ Pause Voice" : "🔊 Listen (TTS)"}</span>
                                            </button>
                                            <span>{m.time}</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}

                        {isLoading && (
                            <div style={{ alignSelf: "flex-start", padding: "10px 14px", background: "var(--an-white)", borderRadius: "12px", border: "1px solid var(--an-border)", fontSize: "0.84rem", color: "var(--an-muted)" }}>
                                <span style={{ animation: "pulse 1.2s infinite" }}>Analyzing symptoms &amp; translating response...</span>
                            </div>
                        )}

                        <div ref={messagesEndRef} />
                    </div>

                    {/* Voice interim display */}
                    {isListening && (
                        <div
                            style={{
                                padding: "8px 14px",
                                background: "var(--an-warning-light, #FBF3E4)",
                                borderTop: "1px solid var(--an-warning-border, #E8CFA2)",
                                fontSize: "0.78rem",
                                color: "var(--an-warning, #B77B2D)",
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                            }}
                        >
                            <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "var(--an-error, #B94A48)", animation: "pulse 1.2s infinite" }} />
                            <span>{interimText || "Listening to speech..."}</span>
                        </div>
                    )}

                    {voiceError && (
                        <div style={{ padding: "6px 14px", background: "var(--an-error-light, #FBECEC)", fontSize: "0.75rem", color: "var(--an-error, #B94A48)" }}>
                            ⚠ {voiceError}
                        </div>
                    )}

                    {/* Input form */}
                    <form
                        onSubmit={handleSendMessage}
                        style={{
                            padding: "12px 14px",
                            background: "var(--an-white, #FFFFFF)",
                            borderTop: "1px solid var(--an-border, #DFE6DC)",
                            display: "flex",
                            gap: "8px",
                            alignItems: "center",
                        }}
                    >
                        <button
                            type="button"
                            onClick={() => {
                                if (isListening) stopListening();
                                else startListening(activeBcp47);
                            }}
                            title="Speak with Gnani AI Speech-to-Text"
                            style={{
                                width: "36px",
                                height: "36px",
                                borderRadius: "50%",
                                border: "1px solid var(--an-border, #DFE6DC)",
                                background: isListening ? "var(--an-error, #B94A48)" : "var(--an-ivory-soft, #FAF7F1)",
                                color: isListening ? "#FFFFFF" : "var(--an-forest, #173F35)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                cursor: "pointer",
                                transition: "all 0.2s",
                                flexShrink: 0,
                            }}
                        >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                                <line x1="12" y1="19" x2="12" y2="23" />
                                <line x1="8" y1="23" x2="16" y2="23" />
                            </svg>
                        </button>

                        <input
                            type="text"
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            placeholder={INPUT_PLACEHOLDERS[selectedLanguage] || INPUT_PLACEHOLDERS.en}
                            disabled={isLoading}
                            style={{
                                flex: 1,
                                padding: "8px 12px",
                                borderRadius: "20px",
                                border: "1px solid var(--an-border-strong, #C9D4C5)",
                                background: "var(--an-ivory-soft, #FAF7F1)",
                                color: "var(--an-text, #34443C)",
                                outline: "none",
                                fontSize: "0.86rem",
                            }}
                        />

                        <button
                            type="submit"
                            disabled={isLoading || !inputValue.trim()}
                            style={{
                                padding: "8px 16px",
                                borderRadius: "20px",
                                background: "var(--an-forest, #173F35)",
                                color: "#FFFFFF",
                                border: "none",
                                fontWeight: 600,
                                fontSize: "0.84rem",
                                cursor: isLoading || !inputValue.trim() ? "not-allowed" : "pointer",
                                opacity: isLoading || !inputValue.trim() ? 0.6 : 1,
                            }}
                        >
                            Send
                        </button>
                    </form>
                </div>
            )}
        </>
    );
}

