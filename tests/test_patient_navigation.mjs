import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const frontendDir = path.join(repoRoot, "frontend");
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "aarogyanote-nav-test-"));

const tscBin = path.join(frontendDir, "node_modules", "typescript", "bin", "tsc");
execFileSync(
    process.execPath,
    [
        tscBin,
        "--module",
        "commonjs",
        "--moduleResolution",
        "node",
        "--target",
        "es2022",
        "--esModuleInterop",
        "--strict",
        "--outDir",
        outDir,
        path.join(frontendDir, "src", "lib", "navigationConfig.ts"),
    ],
    { cwd: frontendDir, stdio: "pipe" }
);

const require = createRequire(import.meta.url);
const nav = require(path.join(outDir, "navigationConfig.js"));

test("every Patient and Doctor navigation href resolves to an existing Next.js page.tsx", () => {
    const allRoutes = [
        ...nav.PATIENT_PRIMARY_ROUTES,
        ...nav.PATIENT_ACCOUNT_ROUTES,
        ...nav.DOCTOR_PRIMARY_ROUTES,
        ...nav.DOCTOR_ACCOUNT_ROUTES,
    ];

    for (const item of allRoutes) {
        const pageFile = path.join(frontendDir, "src", "app", item.href.replace(/^\//, ""), "page.tsx");
        assert.equal(
            fs.existsSync(pageFile),
            true,
            `Missing Next.js page for route ${item.label}: ${pageFile}`
        );
    }
    // Root /patient also redirects cleanly
    assert.equal(fs.existsSync(path.join(frontendDir, "src", "app", "patient", "page.tsx")), true);
});

test("workspace role detection and active nav matching work for patient and doctor routes", () => {
    assert.equal(nav.isPatientWorkspacePath("/patient/dashboard", "patient"), true);
    assert.equal(nav.isPatientWorkspacePath("/patient/records", undefined), true);
    assert.equal(nav.isPatientWorkspacePath("/doctor/dashboard", "doctor"), false);
    assert.equal(nav.isPatientWorkspacePath("/doctor/patients/123", "doctor"), false);

    assert.equal(nav.isNavItemActive("/patient/dashboard", "/patient/dashboard"), true);
    assert.equal(nav.isNavItemActive("/patient/records", "/patient/records"), true);
    assert.equal(nav.isNavItemActive("/patient/records", "/patient/history"), false);
    assert.equal(nav.isNavItemActive("/doctor/patients/42", "/doctor/patients"), true);
});

test("Sidebar, TopBar, PatientLayout, and Middleware enforce patient/doctor routing & isolation", () => {
    const sidebar = fs.readFileSync(path.join(frontendDir, "src", "components", "Sidebar.tsx"), "utf8");
    const topbar = fs.readFileSync(path.join(frontendDir, "src", "components", "TopBar.tsx"), "utf8");
    const patientLayout = fs.readFileSync(path.join(frontendDir, "src", "app", "patient", "layout.tsx"), "utf8");
    const middleware = fs.readFileSync(path.join(frontendDir, "src", "middleware.ts"), "utf8");

    assert.match(sidebar, /PATIENT_PRIMARY_ROUTES/);
    assert.match(sidebar, /PATIENT_ACCOUNT_ROUTES/);
    assert.match(sidebar, /DOCTOR_PRIMARY_ROUTES/);
    assert.match(sidebar, /isPatientWorkspacePath/);

    assert.match(topbar, /\/patient\/records\?q=/);
    assert.match(topbar, /\/patient\/consultation/);
    assert.match(topbar, /\/patient\/profile/);

    assert.match(patientLayout, /AppShell/);

    assert.match(middleware, /\/patient\/:path\*/);
    assert.match(middleware, /\/doctor\/:path\*/);
    assert.match(middleware, /isPatientRoute && role === "doctor"/);
    assert.match(middleware, /isDoctorRoute && role === "patient"/);
});

test("MultilingualChatbot is mounted once in PatientLayout and removed from individual pages and DoctorLayout", () => {
    const patientLayout = fs.readFileSync(path.join(frontendDir, "src", "app", "patient", "layout.tsx"), "utf8");
    const doctorLayout = fs.readFileSync(path.join(frontendDir, "src", "app", "doctor", "layout.tsx"), "utf8");
    const patientDash = fs.readFileSync(path.join(frontendDir, "src", "app", "patient", "dashboard", "page.tsx"), "utf8");
    const patientConsult = fs.readFileSync(path.join(frontendDir, "src", "app", "patient", "consultation", "page.tsx"), "utf8");

    assert.match(patientLayout, /<MultilingualChatbot\s*\/>/);
    assert.doesNotMatch(doctorLayout, /MultilingualChatbot/);
    assert.doesNotMatch(patientDash, /<MultilingualChatbot/);
    assert.doesNotMatch(patientConsult, /<MultilingualChatbot/);
});

test("fetchRegisteredDoctorsResult formats diagnostics safely and avoids fake doctor specializations", () => {
    const serviceSrc = fs.readFileSync(path.join(frontendDir, "src", "lib", "consultationService.ts"), "utf8");
    const consultSrc = fs.readFileSync(path.join(frontendDir, "src", "app", "patient", "consultation", "page.tsx"), "utf8");

    assert.match(serviceSrc, /formatSupabaseErrorDetails/);
    assert.match(serviceSrc, /fetchRegisteredDoctorsResult/);
    assert.match(serviceSrc, /\.eq\("role", "doctor"\)/);
    assert.doesNotMatch(serviceSrc, /years exp\./);
    assert.match(consultSrc, /doctorsError/);
});

test.after(() => {
    fs.rmSync(outDir, { recursive: true, force: true });
});
