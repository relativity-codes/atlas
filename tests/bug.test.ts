import { describe, test, expect } from "vitest";
import { BugClassifier, BugDeduplicator } from "@atlas/bug-system";
import { BugAgent } from "@atlas/agents";
import { Task, Bug } from "@atlas/core";

describe("BugClassifier & BugDeduplicator & BugAgent", () => {
  test("should classify severity and calculate impact scores correctly", () => {
    // 1. Severity Classification
    const criticalSev = BugClassifier.classifySeverity("Permission denied on auth endpoint");
    expect(criticalSev).toBe("critical");

    const highSev = BugClassifier.classifySeverity("Connection timed out waiting for server response");
    expect(highSev).toBe("high");

    const mediumSev = BugClassifier.classifySeverity("Assertion failed: expected welcome, got guest");
    expect(mediumSev).toBe("medium");

    const lowSev = BugClassifier.classifySeverity("CSS alignment layout shift");
    expect(lowSev).toBe("low");

    // 2. Impact Score Calculations
    const scoreCritical = BugClassifier.calculateImpactScore("critical", true, "always");
    expect(scoreCritical).toBe(100);

    const scoreHigh = BugClassifier.calculateImpactScore("high", true, "often");
    expect(scoreHigh).toBe(76);
  });

  test("should generate fingerprints and detect duplicate bug entries", () => {
    const fp1 = BugDeduplicator.generateFingerprint("ELEMENT_NOT_FOUND", "#login-btn", "task-1");
    const fp2 = BugDeduplicator.generateFingerprint("ELEMENT_NOT_FOUND", "#login-btn", "task-1");
    const fp3 = BugDeduplicator.generateFingerprint("TIMEOUT", null, "task-2");

    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fp3);

    const openBugs: Bug[] = [
      {
        id: "BUG-1001",
        fingerprint: fp1,
        title: "Submit error",
        description: "Error",
        severity: "medium",
        impactScore: 50,
        steps: [],
        attachments: [],
        metadata: { createdAt: new Date().toISOString(), runId: "run-1", environment: "local" }
      }
    ];

    const dupId = BugDeduplicator.findDuplicate(fp1, openBugs);
    expect(dupId).toBe("BUG-1001");

    const noDupId = BugDeduplicator.findDuplicate(fp3, openBugs);
    expect(noDupId).toBeNull();
  });

  test("should execute BugAgent, creating new bugs or linking duplicates", async () => {
    const failureInput = {
      taskId: "task-nav-click",
      agent: "navigator",
      tool: "click",
      error: {
        code: "ELEMENT_NOT_FOUND",
        message: "Selector '#submit-button' not found in DOM after 10s",
        selector: "#submit-button"
      }
    };

    const task: Task = {
      id: "bug-task-1",
      agent: "bug",
      tool: "create_bug",
      input: {
        failure: failureInput,
        previousBugs: [],
        runId: "run-abc"
      }
    };

    // 1. Create a new bug
    const res1 = await BugAgent.execute(task);
    expect(res1.success).toBe(true);
    expect(res1.data.action).toBe("created");
    expect(res1.data.bug).toBeDefined();
    expect(res1.data.bug.severity).toBe("low");
    expect(res1.data.bug.impactScore).toBe(64);

    // 2. Link as duplicate when re-run with same fingerprint
    const previousBugsList: Bug[] = [res1.data.bug];
    const taskDup: Task = {
      ...task,
      input: {
        ...task.input,
        previousBugs: previousBugsList
      }
    };

    const res2 = await BugAgent.execute(taskDup);
    expect(res2.success).toBe(true);
    expect(res2.data.action).toBe("linked");
    expect(res2.data.existingBugId).toBe(res1.data.bug.id);
  });
});
