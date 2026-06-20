import { describe, test, expect } from "vitest";
import { DAGScheduler, ExecutionEngine, ExecutionContext } from "@atlas/execution";
import { EventBus, Task, ExecutionPlan } from "@atlas/core";

describe("DAGScheduler", () => {
  test("should detect simple cycle in dependencies", () => {
    const tasks: Task[] = [
      { id: "task-1", agent: "navigator", tool: "navigate", input: {}, dependencies: ["task-2"] },
      { id: "task-2", agent: "validator", tool: "assert", input: {}, dependencies: ["task-1"] }
    ];
    expect(DAGScheduler.hasCycle(tasks)).toBe(true);
  });

  test("should detect no cycle in clean DAG dependencies", () => {
    const tasks: Task[] = [
      { id: "task-1", agent: "navigator", tool: "navigate", input: {}, dependencies: [] },
      { id: "task-2", agent: "validator", tool: "assert", input: {}, dependencies: ["task-1"] }
    ];
    expect(DAGScheduler.hasCycle(tasks)).toBe(false);
  });

  test("should retrieve only ready tasks whose dependencies are satisfied", () => {
    const plan: ExecutionPlan = {
      id: "plan-1",
      tasks: [
        { id: "task-1", agent: "navigator", tool: "navigate", input: {}, dependencies: [] },
        { id: "task-2", agent: "validator", tool: "assert", input: {}, dependencies: ["task-1"] }
      ],
      metadata: { createdBy: "manager", createdAt: new Date().toISOString(), version: "1.0.0" }
    };

    const completed = new Set<string>();
    const failed = new Set<string>();

    const ready1 = DAGScheduler.getReadyTasks(plan, completed, failed);
    expect(ready1).toHaveLength(1);
    expect(ready1[0].id).toBe("task-1");

    completed.add("task-1");
    const ready2 = DAGScheduler.getReadyTasks(plan, completed, failed);
    expect(ready2).toHaveLength(1);
    expect(ready2[0].id).toBe("task-2");
  });
});

describe("ExecutionEngine", () => {
  test("should execute a workflow plan with success and emit core events", async () => {
    const eventBus = new EventBus();
    const engine = new ExecutionEngine(eventBus);

    const emittedEvents: string[] = [];
    eventBus.subscribe("RUN_STARTED", async () => { emittedEvents.push("RUN_STARTED"); });
    eventBus.subscribe("TASK_STARTED", async () => { emittedEvents.push("TASK_STARTED"); });
    eventBus.subscribe("TASK_COMPLETED", async () => { emittedEvents.push("TASK_COMPLETED"); });
    eventBus.subscribe("RUN_COMPLETED", async () => { emittedEvents.push("RUN_COMPLETED"); });

    engine.registerExecutor("navigator", async () => {
      return { success: true, data: { status: "navigated" } };
    });
    engine.registerExecutor("validator", async () => {
      return { success: true, data: { status: "validated" } };
    });

    const plan: ExecutionPlan = {
      id: "plan-run-1",
      tasks: [
        { id: "task-1", agent: "navigator", tool: "navigate", input: { url: "https://example.com" } },
        { id: "task-2", agent: "validator", tool: "assert", input: { text: "Example" }, dependencies: ["task-1"] }
      ],
      metadata: { createdBy: "manager", createdAt: new Date().toISOString(), version: "1.0.0" }
    };

    const ctx: ExecutionContext = {
      runId: "run-exec-1",
      sharedState: {}
    };

    const result = await engine.execute(plan, ctx);
    expect(result.success).toBe(true);
    expect(result.taskResults["task-1"].success).toBe(true);
    expect(result.taskResults["task-2"].success).toBe(true);

    expect(emittedEvents).toContain("RUN_STARTED");
    expect(emittedEvents).toContain("TASK_STARTED");
    expect(emittedEvents).toContain("TASK_COMPLETED");
    expect(emittedEvents).toContain("RUN_COMPLETED");
  });
});
