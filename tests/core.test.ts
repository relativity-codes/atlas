import { describe, test, expect, vi } from "vitest";
import { EventBus, Event } from "@atlas/core";

describe("EventBus", () => {
  test("should assign sequence numbers and trigger subscribers", async () => {
    const eventBus = new EventBus();
    const mockHandler = vi.fn().mockResolvedValue(undefined);

    eventBus.subscribe("TASK_STARTED", mockHandler);

    const event: Event = {
      eventType: "TASK_STARTED",
      runId: "run-1",
      taskId: "task-1",
      agent: "navigator",
      timestamp: new Date().toISOString(),
      payload: { url: "https://example.com" }
    };

    await eventBus.emit(event);

    expect(mockHandler).toHaveBeenCalledTimes(1);
    expect(mockHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        sequence: 0,
        runId: "run-1",
        taskId: "task-1"
      })
    );
  });

  test("should support event replaying in-memory", async () => {
    const eventBus = new EventBus();
    const event1: Event = {
      eventType: "RUN_STARTED",
      runId: "run-2",
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      payload: {}
    };
    const event2: Event = {
      eventType: "RUN_COMPLETED",
      runId: "run-2",
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      payload: {}
    };

    await eventBus.emit(event1);
    await eventBus.emit(event2);

    const replayed = await eventBus.replay("run-2");
    expect(replayed).toHaveLength(2);
    expect(replayed[0].eventType).toBe("RUN_STARTED");
    expect(replayed[1].eventType).toBe("RUN_COMPLETED");
  });
});
