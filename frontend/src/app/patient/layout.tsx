import AppShell from "@/components/AppShell";
import MultilingualChatbot from "@/components/MultilingualChatbot";

export default function PatientLayout({ children }: { children: React.ReactNode }) {
    return (
        <AppShell>
            <div style={{ paddingBottom: "84px" }}>{children}</div>
            <MultilingualChatbot />
        </AppShell>
    );
}
