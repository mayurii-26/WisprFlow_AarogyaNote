import { redirect } from "next/navigation";
export default function PatientPageRedirect() {
    redirect("/doctor/dashboard");
}
