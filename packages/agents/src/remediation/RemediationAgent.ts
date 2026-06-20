import { Task, AgentResult } from "@atlas/core";

export interface FailureDetail {
  taskId: string;
  agent: string;
  tool: string;
  error: {
    code: string;
    message: string;
    selector?: string;
    originalSelector?: string;
  };
  context: {
    attempt: number;
    previousFixes: string[];
  };
}

export class RemediationAgent {
  /**
   * Executes remediation reasoning to resolve execution failures (self-healing).
   */
  static async execute(task: Task): Promise<AgentResult> {
    const { tool, input } = task;
    if (tool !== "propose_fix") {
      return { success: false, error: { message: `Unsupported tool: ${tool}`, code: "UNSUPPORTED_TOOL" } };
    }

    const failure = input.failure as FailureDetail;
    if (!failure) {
      return { success: false, error: { message: "Missing required input: failure detail", code: "INVALID_PARAM" } };
    }

    const { error, context, taskId } = failure;
    const attempt = context.attempt || 1;

    // Strict ceiling: max 3 attempts
    if (attempt > 3) {
      return {
        success: true,
        data: {
          remediationWorked: false,
          confidence: 0,
          escalate: true,
          description: "Max remediation attempts exceeded. Escalating to human."
        }
      };
    }

    // Heuristic 1: Selector failed (ELEMENT_NOT_FOUND)
    if (error.code === "ELEMENT_NOT_FOUND" && error.selector) {
      const original = error.selector;

      // Falling back through a list of untried alternative selectors
      const fallbackOptions = [
        `button[type='submit']`,
        `button:has-text("Login")`,
        `[data-testid='submit-btn']`,
        `input[type='button']`
      ];

      const untriedIndex = context.previousFixes.length;
      if (untriedIndex < fallbackOptions.length) {
        const proposedSelector = fallbackOptions[untriedIndex];
        return {
          success: true,
          data: {
            remediationWorked: true,
            confidence: 0.8,
            fix: {
              type: "selector",
              description: `Selector '${original}' not found. Trying alternative selector: '${proposedSelector}'`,
              action: {
                selector: proposedSelector,
                originalSelector: original
              }
            },
            nextTasks: [
              {
                id: `${taskId}_retry_attempt_${attempt}`,
                agent: failure.agent,
                tool: failure.tool,
                input: { ...input.originalTaskInput, selector: proposedSelector, attempt: attempt + 1 },
                retry: { attempts: 1, backoffMs: 0 }
              }
            ],
            escalate: false
          }
        };
      }
    }

    // Heuristic 2: Timeouts or Network Errors
    if (error.code === "TIMEOUT" || error.code === "NETWORK_ERROR") {
      const delayMs = 1000 * Math.pow(2, attempt - 1);
      return {
        success: true,
        data: {
          remediationWorked: true,
          confidence: 0.7,
          fix: {
            type: "retry",
            description: `Transient ${error.code} encountered. Retrying with delay of ${delayMs}ms`,
            action: {
              attempt,
              delayMs
            }
          },
          nextTasks: [
            {
              id: `${taskId}_retry_attempt_${attempt}`,
              agent: failure.agent,
              tool: failure.tool,
              input: { ...input.originalTaskInput, attempt: attempt + 1 },
              retry: { attempts: 1, backoffMs: 0 }
            }
          ],
          escalate: false
        }
      };
    }

    return {
      success: true,
      data: {
        remediationWorked: false,
        confidence: 0,
        escalate: true,
        description: `Unrecognized error code: ${error.code}. Escalating to human.`
      }
    };
  }
}
