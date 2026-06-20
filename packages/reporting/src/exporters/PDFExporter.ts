import fs from "node:fs";
import PDFDocument from "pdfkit";
import { ReportState } from "@atlas/core";

export class PDFExporter {
  /**
   * Exports the execution run report state to a PDF file.
   */
  static async export(state: ReportState, outputPath: string): Promise<string> {
    const doc = new PDFDocument({ margin: 50 });
    const stream = fs.createWriteStream(outputPath);
    doc.pipe(stream);

    // Title / Header
    doc.fillColor("#1a202c")
       .font("Helvetica-Bold")
       .fontSize(24)
       .text("ATLAS RUN REPORT", { align: "center" });

    doc.moveDown(0.5);
    doc.strokeColor("#e2e8f0")
       .lineWidth(1)
       .moveTo(50, doc.y)
       .lineTo(562, doc.y)
       .stroke();

    doc.moveDown(1.5);

    // Metadata Grid
    doc.font("Helvetica-Bold").fontSize(12).fillColor("#2d3748").text("Execution Summary");
    doc.moveDown(0.5);

    const startY = doc.y;
    doc.font("Helvetica").fontSize(10).fillColor("#4a5568");
    doc.text(`Run ID: ${state.runId}`);
    doc.text(`Status: ${state.status.toUpperCase()}`);
    doc.text(`Started At: ${state.startedAt}`);
    doc.text(`Completed At: ${state.completedAt || "N/A"}`);
    doc.text(`Duration: ${state.metrics.durationMs} ms`);

    // Draw a box for metrics on the right side
    doc.rect(350, startY - 10, 212, 85)
       .fillAndStroke("#f7fafc", "#e2e8f0");

    doc.fillColor("#2d3748").font("Helvetica-Bold").fontSize(11);
    doc.text("Metrics", 365, startY);
    doc.font("Helvetica").fontSize(10).fillColor("#4a5568");
    doc.text(`Total Tasks: ${state.metrics.total}`, 365, startY + 18);
    doc.text(`Passed Tasks: ${state.metrics.passed}`, 365, startY + 32);
    doc.text(`Failed Tasks: ${state.metrics.failed}`, 365, startY + 46);
    doc.text(`Pass Rate: ${state.metrics.passRate}%`, 365, startY + 60);

    // Reset cursor below grid
    doc.y = startY + 95;

    // Task details
    doc.font("Helvetica-Bold").fontSize(12).fillColor("#2d3748").text("Task Results");
    doc.moveDown(0.5);

    Object.entries(state.tasks).forEach(([id, t]) => {
      const isFailed = t.status === "failed";
      const statusColor = isFailed ? "#e53e3e" : "#38a169";

      doc.font("Helvetica-Bold").fontSize(10).fillColor("#2d3748").text(`Task: ${id}`);
      doc.font("Helvetica").fontSize(9).fillColor("#718096");
      doc.text(`Agent: ${t.agent} | Tool: ${t.tool || "N/A"}`);
      doc.fillColor(statusColor).font("Helvetica-Bold").text(`Status: ${t.status.toUpperCase()}`);
      
      if (t.error) {
        doc.fillColor("#e53e3e").font("Helvetica-Oblique").text(`Error: ${t.error}`);
      }
      doc.moveDown(0.8);

      // Add a page if we are getting close to the bottom margin
      if (doc.y > doc.page.height - 100) {
        doc.addPage();
      }
    });

    // Bugs section if any
    const bugs = state.bugs || [];
    if (bugs.length > 0) {
      doc.addPage();
      doc.font("Helvetica-Bold").fontSize(14).fillColor("#2d3748").text("Captured Bugs / Failures Summary", { align: "center" });
      doc.moveDown(1.0);

      bugs.forEach((b) => {
        doc.rect(50, doc.y, 512, 85).fillAndStroke("#fff5f5", "#fed7d7");
        const bugY = doc.y + 10;
        doc.fillColor("#c53030").font("Helvetica-Bold").fontSize(11).text(`[${b.id}] ${b.title}`, 65, bugY);
        doc.fillColor("#4a5568").font("Helvetica").fontSize(9);
        doc.text(`Severity: ${b.severity.toUpperCase()} | Impact Score: ${b.impactScore}`, 65, bugY + 18);
        doc.text(`Fingerprint: ${b.fingerprint}`, 65, bugY + 32);
        doc.text(`Description: ${b.description.substring(0, 80)}${b.description.length > 80 ? "..." : ""}`, 65, bugY + 46);
        const stepsStr = (b.steps || []).map((s: any) => s && typeof s === 'object' ? s.action : String(s)).join(" -> ");
        doc.text(`Steps to Reproduce: ${stepsStr}`, 65, bugY + 60);

        doc.y = bugY + 85;
        doc.moveDown(1.0);

        if (doc.y > doc.page.height - 120) {
          doc.addPage();
        }
      });
    }

    doc.end();

    return new Promise((resolve, reject) => {
      stream.on("finish", () => resolve(outputPath));
      stream.on("error", (err) => reject(err));
    });
  }
}
