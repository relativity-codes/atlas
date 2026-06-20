import { describe, test, expect } from "vitest";
import { performance } from "node:perf_hooks";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { EventBus, ReportState, Task } from "@atlas/core";
import { ReportAgent, ExcelExporter, PDFExporter } from "@atlas/reporting";
import { DAGScheduler } from "@atlas/execution";

describe("Atlas Performance Benchmarks", () => {
  
  test("Event emission latency should be under 10ms", async () => {
    const eventBus = new EventBus();
    const count = 1000;
    const start = performance.now();

    for (let i = 0; i < count; i++) {
      await eventBus.emit({
        eventType: "TASK_STARTED",
        runId: "bench-run-1",
        sequence: i,
        taskId: `task-${i}`,
        agent: "navigator",
        timestamp: new Date().toISOString(),
        payload: { step: i }
      });
    }

    const duration = performance.now() - start;
    const avgLatency = duration / count;
    console.log(`[Benchmark] Avg event emission latency: ${avgLatency.toFixed(4)}ms`);
    expect(avgLatency).toBeLessThan(10);
  });

  test("Snapshot generation should be under 500ms", async () => {
    const eventBus = new EventBus();
    const reportAgent = new ReportAgent(eventBus, "./.atlas");
    const taskCount = 100;
    const start = performance.now();

    await eventBus.emit({
      eventType: "RUN_STARTED",
      runId: "bench-run-2",
      sequence: 0,
      timestamp: new Date().toISOString(),
      payload: { plan: { id: "bench-plan", tasks: [] } }
    });

    for (let i = 0; i < taskCount; i++) {
      await eventBus.emit({
        eventType: "TASK_STARTED",
        runId: "bench-run-2",
        sequence: i * 2 + 1,
        taskId: `task-${i}`,
        agent: "navigator",
        timestamp: new Date().toISOString(),
        payload: {}
      });
      await eventBus.emit({
        eventType: "TASK_COMPLETED",
        runId: "bench-run-2",
        sequence: i * 2 + 2,
        taskId: `task-${i}`,
        agent: "navigator",
        timestamp: new Date().toISOString(),
        payload: { success: true }
      });
    }

    const snapshot = reportAgent.getState();
    const duration = performance.now() - start;
    console.log(`[Benchmark] Snapshot generation overhead for 100 tasks: ${duration.toFixed(2)}ms`);
    
    expect(snapshot).toBeDefined();
    expect(duration).toBeLessThan(500);
  });

  test("DAG scheduling resolution of 100 tasks should be under 100ms", () => {
    const tasks: Task[] = [];
    for (let i = 0; i < 100; i++) {
      tasks.push({
        id: `task-${i}`,
        agent: "navigator",
        tool: "navigate",
        input: { url: "https://example.com" },
        dependencies: i > 0 ? [`task-${i - 1}`] : []
      });
    }

    const plan = { id: "bench-plan", tasks };
    const start = performance.now();
    const hasCycle = DAGScheduler.hasCycle(tasks);
    expect(hasCycle).toBe(false);

    const completed = new Set<string>();
    const failed = new Set<string>();
    const order: string[] = [];

    while (order.length < 100) {
      const ready = DAGScheduler.getReadyTasks(plan, completed, failed);
      if (ready.length === 0) break;
      for (const t of ready) {
        completed.add(t.id);
        order.push(t.id);
      }
    }

    const duration = performance.now() - start;
    console.log(`[Benchmark] DAG Scheduling order resolution of 100 tasks: ${duration.toFixed(2)}ms`);
    
    expect(order).toHaveLength(100);
    expect(duration).toBeLessThan(100);
  });

  test("Excel and PDF export should complete within budget limits", async () => {
    const state: ReportState = {
      runId: "bench-run-3",
      status: "completed",
      startedAt: new Date(Date.now() - 60000).toISOString(),
      completedAt: new Date().toISOString(),
      tasks: {},
      bugs: [
        {
          id: "BUG-1",
          title: "Broken click element",
          description: "Selector failed to resolve target",
          severity: "high",
          impactScore: 75,
          fingerprint: "abc123hash",
          runId: "bench-run-3",
          taskId: "task-5",
          reproductionSteps: ["Navigate to URL", "Click selector #wrong-id"]
        }
      ],
      metrics: {
        total: 100,
        passed: 99,
        failed: 1,
        pending: 0,
        running: 0,
        passRate: 99,
        durationMs: 60000
      },
      timeline: [],
      lastSnapshot: new Date().toISOString()
    };

    for (let i = 0; i < 100; i++) {
      state.tasks[`task-${i}`] = {
        id: `task-${i}`,
        agent: "navigator",
        tool: "navigate",
        status: i === 5 ? "failed" : "completed",
        error: i === 5 ? { code: "ELEMENT_NOT_FOUND", message: "Selector not found" } : undefined
      };
    }

    const outDir = "./.atlas/runs/bench-run-3";
    await fs.mkdir(outDir, { recursive: true });

    // Excel Export: Target < 5s
    const excelStart = performance.now();
    const xlsxPath = path.join(outDir, "report.xlsx");
    await ExcelExporter.export(state, xlsxPath);
    const excelDuration = performance.now() - excelStart;
    console.log(`[Benchmark] Excel export overhead (100 tasks): ${excelDuration.toFixed(2)}ms`);
    expect(excelDuration).toBeLessThan(5000);

    // PDF Export: Target < 10s
    const pdfStart = performance.now();
    const pdfPath = path.join(outDir, "report.pdf");
    await PDFExporter.export(state, pdfPath);
    const pdfDuration = performance.now() - pdfStart;
    console.log(`[Benchmark] PDF export overhead (100 tasks): ${pdfDuration.toFixed(2)}ms`);
    expect(pdfDuration).toBeLessThan(10000);

    // Clean up
    await fs.rm(xlsxPath, { force: true });
    await fs.rm(pdfPath, { force: true });
    await fs.rm(outDir, { recursive: true, force: true });
  });

  test("Memory heap usage should be within targets", () => {
    const memory = process.memoryUsage();
    const heapMb = memory.heapUsed / 1024 / 1024;
    console.log(`[Benchmark] Active Node Heap Used: ${heapMb.toFixed(2)}MB`);
    expect(heapMb).toBeLessThan(250);
  });
});
