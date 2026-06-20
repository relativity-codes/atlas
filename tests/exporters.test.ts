import { describe, test, expect } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { ReportState } from "@atlas/core";
import { ExcelExporter, PDFExporter, HTMLExporter } from "@atlas/reporting";

describe("Exporters Package", () => {
  const mockState: ReportState = {
    runId: "run-mock-123",
    status: "completed",
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    tasks: {
      "task-1": {
        status: "success",
        agent: "navigator",
        tool: "click",
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        logs: [],
        artifacts: []
      },
      "task-2": {
        status: "failed",
        agent: "validator",
        tool: "assert",
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        logs: [],
        artifacts: [],
        error: "Expected text to match"
      }
    },
    bugs: [
      {
        id: "BUG-1001",
        fingerprint: "abc-def",
        title: "Assertion failed",
        description: "Expected text to match",
        severity: "medium",
        impactScore: 50,
        steps: [
          {
            step: 1,
            action: "Verify text",
            expected: "Welcome",
            actual: "Error"
          }
        ],
        attachments: [],
        metadata: {
          createdAt: new Date().toISOString(),
          runId: "run-mock-123",
          environment: "local"
        }
      }
    ],
    metrics: {
      total: 2,
      passed: 1,
      failed: 1,
      pending: 0,
      running: 0,
      passRate: 50,
      durationMs: 1200
    },
    timeline: [],
    lastSnapshot: new Date().toISOString()
  };

  test("should export Excel, PDF, and HTML report files", async () => {
    const tmpDir = path.resolve("./.atlas/tmp-tests");
    await fs.mkdir(tmpDir, { recursive: true });

    const excelPath = path.join(tmpDir, "test-report.xlsx");
    const pdfPath = path.join(tmpDir, "test-report.pdf");
    const htmlPath = path.join(tmpDir, "test-report.html");

    // Clean up if exist
    await fs.rm(excelPath, { force: true });
    await fs.rm(pdfPath, { force: true });
    await fs.rm(htmlPath, { force: true });

    // Execute exports
    const resExcel = await ExcelExporter.export(mockState, excelPath);
    const resPdf = await PDFExporter.export(mockState, pdfPath);
    const resHtml = await HTMLExporter.export(mockState, htmlPath);

    expect(resExcel).toBe(excelPath);
    expect(resPdf).toBe(pdfPath);
    expect(resHtml).toBe(htmlPath);

    // Verify files exist and are non-empty
    const statExcel = await fs.stat(excelPath);
    const statPdf = await fs.stat(pdfPath);
    const statHtml = await fs.stat(htmlPath);

    expect(statExcel.size).toBeGreaterThan(0);
    expect(statPdf.size).toBeGreaterThan(0);
    expect(statHtml.size).toBeGreaterThan(0);

    // Clean up
    await fs.rm(excelPath, { force: true });
    await fs.rm(pdfPath, { force: true });
    await fs.rm(htmlPath, { force: true });
  });
});
