import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { SQLiteStorageAdapter } from "@atlas/storage";
import { Event, ReportState } from "@atlas/core";

describe("SQLiteStorageAdapter", () => {
  let adapter: SQLiteStorageAdapter;

  beforeAll(async () => {
    adapter = new SQLiteStorageAdapter(":memory:");
    await adapter.initialize();
  });

  afterAll(() => {
    adapter.close();
  });

  test("should append and retrieve events", async () => {
    const event: Event = {
      eventType: "TASK_STARTED",
      runId: "run-abc",
      sequence: 0,
      taskId: "task-1",
      agent: "navigator",
      timestamp: new Date().toISOString(),
      payload: { test: true }
    };

    await adapter.appendEvent(event);
    const events = await adapter.getEvents("run-abc");
    expect(events).toHaveLength(1);
    expect(events[0].runId).toBe("run-abc");
    expect(events[0].payload.test).toBe(true);
  });

  test("should save and retrieve snapshots", async () => {
    const state: ReportState = {
      runId: "run-abc",
      status: "running",
      startedAt: new Date().toISOString(),
      tasks: {},
      bugs: [],
      metrics: {
        total: 1,
        passed: 0,
        failed: 0,
        pending: 1,
        running: 0,
        passRate: 0,
        durationMs: 0
      },
      timeline: [],
      lastSnapshot: new Date().toISOString()
    };

    await adapter.saveSnapshot("run-abc", state);
    const retrieved = await adapter.getLatestSnapshot("run-abc");
    expect(retrieved).not.toBeNull();
    expect(retrieved?.runId).toBe("run-abc");
    expect(retrieved?.status).toBe("running");
  });
});
