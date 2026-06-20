import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { EventBus, Event } from "@atlas/core";
import { SQLiteStorageAdapter } from "@atlas/storage";
import { ReportAgent } from "@atlas/reporting";
import * as fs from "node:fs/promises";
import * as path from "node:path";

describe("ReportAgent & Streaming Dashboard", () => {
  const testBaseDir = "./.atlas-test-runs";

  beforeAll(async () => {
    await fs.mkdir(testBaseDir, { recursive: true });
  });

  afterAll(async () => {
    await fs.rm(testBaseDir, { recursive: true, force: true }).catch(() => {});
  });

  test("should update state in real-time, generate files, and recover via event replay", async () => {
    const dbPath = path.join(testBaseDir, "test-run-events.db");
    const storage = new SQLiteStorageAdapter(dbPath);
    await storage.initialize();
    
    const eventBus = new EventBus(storage);
    const agent = new ReportAgent(eventBus, testBaseDir, 10000);

    const runId = "test-run-123";

    // Emit RUN_STARTED
    const startEvent: Event = {
      eventType: "RUN_STARTED",
      runId,
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      payload: { planId: "plan-abc" }
    };
    await eventBus.emit(startEvent);

    // Emit TASK_STARTED
    const taskStartedEvent: Event = {
      eventType: "TASK_STARTED",
      runId,
      taskId: "task-1",
      agent: "navigator",
      timestamp: new Date().toISOString(),
      payload: { attempt: 1, input: { tool: "navigate", url: "http://example.com" } }
    };
    await eventBus.emit(taskStartedEvent);

    // Emit TASK_FAILED
    const taskFailedEvent: Event = {
      eventType: "TASK_FAILED",
      runId,
      taskId: "task-1",
      agent: "navigator",
      timestamp: new Date().toISOString(),
      payload: { attempt: 1, error: { message: "Selector not found" } }
    };
    await eventBus.emit(taskFailedEvent);

    // Emit RUN_COMPLETED
    const completeEvent: Event = {
      eventType: "RUN_COMPLETED",
      runId,
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      payload: { status: "failed" }
    };
    await eventBus.emit(completeEvent);

    // Verify state
    const state = agent.getState();
    expect(state.runId).toBe(runId);
    expect(state.status).toBe("failed");
    expect(state.metrics.total).toBe(1);
    expect(state.metrics.failed).toBe(1);
    expect(state.metrics.passed).toBe(0);
    expect(state.metrics.passRate).toBe(0);

    // Verify files exist on disk
    const runDir = path.join(testBaseDir, "runs", runId);
    const summaryExists = await fs.stat(path.join(runDir, "summary.json")).then(() => true).catch(() => false);
    const htmlExists = await fs.stat(path.join(runDir, "live.html")).then(() => true).catch(() => false);
    const logExists = await fs.stat(path.join(runDir, "failures.log")).then(() => true).catch(() => false);

    expect(summaryExists).toBe(true);
    expect(htmlExists).toBe(true);
    expect(logExists).toBe(true);

    const logContent = await fs.readFile(path.join(runDir, "failures.log"), "utf-8");
    expect(logContent).toContain("Selector not found");

    // Verify state replay recovery
    const newAgent = new ReportAgent(eventBus, testBaseDir, 10000);
    await newAgent.rebuildState(runId);
    const recoveredState = newAgent.getState();

    expect(recoveredState.runId).toBe(runId);
    expect(recoveredState.status).toBe("failed");
    expect(recoveredState.metrics.total).toBe(1);
    expect(recoveredState.metrics.failed).toBe(1);
    expect(recoveredState.metrics.passed).toBe(0);
    expect(recoveredState.timeline).toHaveLength(4);

    storage.close();
  });
});
