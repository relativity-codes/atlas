import { Task, AgentResult, Bug } from "@atlas/core";
import { BugClassifier, BugDeduplicator } from "@atlas/bug-system";

export class BugAgent {
  /**
   * Translates unrecoverable failures into structured, duplicate-checked bug reports.
   */
  static async execute(task: Task): Promise<AgentResult> {
    const { tool, input } = task;
    if (tool !== "create_bug") {
      return { success: false, error: { message: `Unsupported tool: ${tool}`, code: "UNSUPPORTED_TOOL" } };
    }

    const failure = input.failure;
    const previousBugs = (input.previousBugs as Bug[]) || [];

    if (!failure) {
      return { success: false, error: { message: "Missing required param: failure", code: "INVALID_PARAM" } };
    }

    const { error, taskId, agent } = failure;
    const errorCode = error.code || "UNKNOWN_ERROR";
    const selector = error.selector || null;
    const errorMessage = error.message || "No error details";

    // 1. Generate fingerprint and check for duplicates
    const fingerprint = BugDeduplicator.generateFingerprint(errorCode, selector, taskId);
    const existingBugId = BugDeduplicator.findDuplicate(fingerprint, previousBugs);

    if (existingBugId) {
      return {
        success: true,
        data: {
          action: "linked",
          existingBugId,
          fingerprint
        }
      };
    }

    // 2. Classify bug and compute impact score
    const severity = BugClassifier.classifySeverity(errorMessage);
    const impactScore = BugClassifier.calculateImpactScore(severity);

    // 3. Formulate reproduction steps from trace
    const steps = [
      {
        step: 1,
        action: `Execute task ${taskId} using agent ${agent}`,
        expected: "Task completes successfully",
        actual: `Task failed with error code ${errorCode}`
      }
    ];

    const bug: Bug = {
      id: `BUG-${Math.floor(1000 + Math.random() * 9000)}`,
      fingerprint,
      title: `${agent.toUpperCase()}: Fails during ${failure.tool} on ${taskId}`,
      description: errorMessage,
      severity,
      impactScore,
      steps,
      attachments: [],
      metadata: {
        createdAt: new Date().toISOString(),
        runId: input.runId || "unknown",
        environment: "local"
      }
    };

    return {
      success: true,
      data: {
        action: "created",
        bug
      }
    };
  }
}
