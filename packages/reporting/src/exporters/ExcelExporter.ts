import ExcelJS from "exceljs";
import { ReportState } from "@atlas/core";

export class ExcelExporter {
  /**
   * Exports the execution run report state to a multi-sheet Excel file.
   */
  static async export(state: ReportState, outputPath: string): Promise<string> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Atlas QA Platform";
    workbook.created = new Date();

    // 1. Summary Sheet
    const summarySheet = workbook.addWorksheet("Summary");
    summarySheet.columns = [
      { header: "Metric", key: "metric", width: 25 },
      { header: "Value", key: "value", width: 40 }
    ];
    summarySheet.getRow(1).font = { bold: true };

    summarySheet.addRows([
      { metric: "Run ID", value: state.runId },
      { metric: "Status", value: state.status.toUpperCase() },
      { metric: "Started At", value: state.startedAt },
      { metric: "Completed At", value: state.completedAt || "N/A" },
      { metric: "Duration (ms)", value: state.metrics.durationMs },
      { metric: "Total Tasks", value: state.metrics.total },
      { metric: "Passed Tasks", value: state.metrics.passed },
      { metric: "Failed Tasks", value: state.metrics.failed },
      { metric: "Pass Rate", value: `${state.metrics.passRate}%` }
    ]);

    // Apply some styles to summary sheet
    summarySheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF4F81BD" }
        };
        row.font = { color: { argb: "FFFFFFFF" }, bold: true };
      }
    });

    // 2. Tasks Sheet
    const tasksSheet = workbook.addWorksheet("Tasks");
    tasksSheet.columns = [
      { header: "Task ID", key: "id", width: 25 },
      { header: "Agent", key: "agent", width: 15 },
      { header: "Tool", key: "tool", width: 15 },
      { header: "Status", key: "status", width: 15 },
      { header: "Started At", key: "startedAt", width: 25 },
      { header: "Completed At", key: "completedAt", width: 25 },
      { header: "Error Message", key: "error", width: 40 }
    ];

    Object.entries(state.tasks).forEach(([id, t]) => {
      tasksSheet.addRow({
        id,
        agent: t.agent,
        tool: t.tool,
        status: t.status.toUpperCase(),
        startedAt: t.startedAt,
        completedAt: t.completedAt || "",
        error: t.error || ""
      });
    });

    tasksSheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF4F81BD" }
        };
        row.font = { color: { argb: "FFFFFFFF" }, bold: true };
      }
    });

    // 3. Bugs Sheet
    const bugsSheet = workbook.addWorksheet("Bugs");
    bugsSheet.columns = [
      { header: "Bug ID", key: "id", width: 15 },
      { header: "Title", key: "title", width: 30 },
      { header: "Severity", key: "severity", width: 15 },
      { header: "Impact Score", key: "impactScore", width: 15 },
      { header: "Fingerprint", key: "fingerprint", width: 35 },
      { header: "Description", key: "description", width: 40 },
      { header: "Status", key: "status", width: 15 }
    ];

    (state.bugs || []).forEach((b) => {
      bugsSheet.addRow({
        id: b.id,
        title: b.title,
        severity: b.severity.toUpperCase(),
        impactScore: b.impactScore,
        fingerprint: b.fingerprint,
        description: b.description,
        status: (b as any).status || "OPEN"
      });
    });

    bugsSheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF4F81BD" }
        };
        row.font = { color: { argb: "FFFFFFFF" }, bold: true };
      }
    });

    // 4. Timeline Sheet
    const timelineSheet = workbook.addWorksheet("Timeline");
    timelineSheet.columns = [
      { header: "Timestamp", key: "timestamp", width: 25 },
      { header: "Event Type", key: "eventType", width: 20 },
      { header: "Task ID", key: "taskId", width: 25 },
      { header: "Agent", key: "agent", width: 15 },
      { header: "Payload", key: "payload", width: 50 }
    ];

    (state.timeline || []).forEach((e) => {
      timelineSheet.addRow({
        timestamp: e.timestamp,
        eventType: e.eventType,
        taskId: e.taskId,
        agent: e.agent,
        payload: JSON.stringify(e.payload)
      });
    });

    timelineSheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) {
        row.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF4F81BD" }
        };
        row.font = { color: { argb: "FFFFFFFF" }, bold: true };
      }
    });

    await workbook.xlsx.writeFile(outputPath);
    return outputPath;
  }
}
