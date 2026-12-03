// Dev helper: writes a sample prescription PDF to /tmp to check the layout.
import fs from "node:fs";
import { renderPdf } from "../src/features/prescriptions/prescriptions";

const pdf = await renderPdf({
  verificationCode: "AB12CD34EF",
  issuedAt: new Date(),
  doctorName: "Dr. Selamawit Tesfaye",
  licenseNumber: "EFDA-MH-10037",
  patientName: "አበበች ታደሰ",
  items: [
    { medicine: "Sertraline 50 mg", dose: "1 tablet", frequency: "Once daily, morning", durationDays: 30 },
    { medicine: "Hydroxyzine 25 mg", dose: "1 tablet", frequency: "At night if needed", durationDays: 14 },
  ],
  notes: "ከምግብ በኋላ ይውሰዱ። Follow-up in 4 weeks.",
});
fs.writeFileSync("/tmp/sample-rx.pdf", pdf);
console.warn("wrote /tmp/sample-rx.pdf", pdf.length);
process.exit(0);
