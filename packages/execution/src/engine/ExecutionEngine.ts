import { EventBus, Task, ExecutionPlan, AgentResult, AgentType } from "@atlas/core";
import { DAGScheduler } from "../scheduler/DAGScheduler.js";

export interface ExecutionContext {
  runId: string;
  sharedState: Record<string, any>;
}

export interface ExecutionResult {
  success: boolean;
  taskResults: Record<string, AgentResult>;
}

export type ExecutorFunction = (task: Task, ctx: ExecutionContext) => Promise<AgentResult>;

export class ExecutionEngine {
  private eventBus: EventBus;
  private executors: Map<AgentType, ExecutorFunction>;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
    this.executors = new Map();
  }

  registerExecutor(agent: AgentType, executor: ExecutorFunction): void {
    this.executors.set(agent, executor);
  }

  async execute(plan: ExecutionPlan, ctx: ExecutionContext): Promise<ExecutionResult> {
    if (DAGScheduler.hasCycle(plan.tasks)) {
      throw new Error(`Plan has circular dependencies and cannot be executed.`);
    }

    const completed = new Set<string>();
    const failed = new Set<string>();
    const active = new Set<string>();
    const taskResults: Record<string, AgentResult> = {};

    // Emit run started
    await this.eventBus.emit({
      eventType: "RUN_STARTED",
      runId: ctx.runId,
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      payload: { planId: plan.id }
    });

    while (completed.size + failed.size < plan.tasks.length) {
      const ready = DAGScheduler.getReadyTasks(plan, completed, failed)
        .filter(t => !active.has(t.id));

      if (ready.length === 0 && active.size === 0) {
        if (completed.size + failed.size < plan.tasks.length) {
          throw new Error("Execution stalled (unresolved dependencies or deadlock).");
        }
        break;
      }

      if (ready.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 20));
        continue;
      }

      // Execute ready tasks in parallel
      const executionPromises = ready.map(async (task) => {
        active.add(task.id);
        try {
          const result = await this.executeWithRetry(task, ctx);
          taskResults[task.id] = result;
          if (result.success) {
            completed.add(task.id);
          } else {
            failed.add(task.id);
          }
        } catch (err: any) {
          const errMsg = err instanceof Error ? err.message : String(err);
          taskResults[task.id] = {
            success: false,
            error: { message: errMsg }
          };
          failed.add(task.id);
        } finally {
          active.delete(task.id);
        }
      });

      // Wait for at least one of the running tasks to complete to avoid hot-looping
      await Promise.race(executionPromises);
    }

    const runSuccess = failed.size === 0;

    // Emit run completed
    await this.eventBus.emit({
      eventType: "RUN_COMPLETED",
      runId: ctx.runId,
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      payload: { 
        status: runSuccess ? "success" : "failed",
        metrics: {
          total: plan.tasks.length,
          passed: completed.size,
          failed: failed.size
        }
      }
    });

    return { success: runSuccess, taskResults };
  }

  private async executeWithRetry(task: Task, ctx: ExecutionContext): Promise<AgentResult> {
    const maxAttempts = task.retry?.attempts || 1;
    const backoffMs = task.retry?.backoffMs || 1000;
    
    let lastResult: AgentResult = { success: false, error: { message: "Task not executed" } };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.eventBus.emit({
          eventType: "TASK_STARTED",
          runId: ctx.runId,
          taskId: task.id,
          agent: task.agent,
          timestamp: new Date().toISOString(),
          payload: { attempt, input: task.input }
        });

        const executor = this.executors.get(task.agent);
        if (!executor) {
          throw new Error(`No executor registered for agent: ${task.agent}`);
        }

        const timeoutMs = task.timeoutMs || 30000;
        const resultPromise = executor(task, ctx);
        const timeoutPromise = new Promise<never>((_, reject) => 
          setTimeout(() => reject(new Error(`Task timed out after ${timeoutMs}ms`)), timeoutMs)
        );

        const result = await Promise.race([resultPromise, timeoutPromise]);
        lastResult = result;

        if (result.success) {
          await this.eventBus.emit({
            eventType: "TASK_COMPLETED",
            runId: ctx.runId,
            taskId: task.id,
            agent: task.agent,
            timestamp: new Date().toISOString(),
            payload: { output: result.data, artifacts: result.artifacts }
          });
          return result;
        }

        await this.eventBus.emit({
          eventType: "TASK_FAILED",
          runId: ctx.runId,
          taskId: task.id,
          agent: task.agent,
          timestamp: new Date().toISOString(),
          payload: { attempt, error: result.error }
        });

        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, backoffMs * Math.pow(2, attempt - 1)));
        }
      } catch (err: any) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        lastResult = { success: false, error: { message: errorMsg } };

        await this.eventBus.emit({
          eventType: "TASK_FAILED",
          runId: ctx.runId,
          taskId: task.id,
          agent: task.agent,
          timestamp: new Date().toISOString(),
          payload: { attempt, error: { message: errorMsg } }
        });

        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, backoffMs * Math.pow(2, attempt - 1)));
        }
      }
    }

    if (!lastResult.success) {
      const remediationExecutor = this.executors.get("remediation");
      if (remediationExecutor && task.agent !== "remediation" && task.agent !== "bug") {
        const remediationAttempt = (task.input.remediationAttempt as number) || 0;
        const previousFixes = (task.input.previousFixes as string[]) || [];

        const remediationTask: Task = {
          id: `remediation_${task.id}`,
          agent: "remediation",
          tool: "propose_fix",
          input: {
            failure: {
              taskId: task.id,
              agent: task.agent,
              tool: task.tool,
              error: lastResult.error || { message: "Task execution failed", code: "EXECUTION_ERROR" },
              context: {
                attempt: remediationAttempt + 1,
                previousFixes
              }
            },
            originalTaskInput: task.input
          }
        };

        try {
          const remResult = await remediationExecutor(remediationTask, ctx);
          if (remResult.success && remResult.data.remediationWorked) {
            const fix = remResult.data.fix;
            const nextTasks = remResult.data.nextTasks as Task[];

            await this.eventBus.emit({
              eventType: "REMEDIATION_PROPOSED",
              runId: ctx.runId,
              taskId: task.id,
              agent: "remediation",
              timestamp: new Date().toISOString(),
              payload: { fix }
            });

            if (nextTasks && nextTasks.length > 0) {
              const retryTask = nextTasks[0];
              if (fix.type === "selector") {
                previousFixes.push(fix.action.selector);
              }
              retryTask.input.remediationAttempt = remediationAttempt + 1;
              retryTask.input.previousFixes = previousFixes;

              await this.eventBus.emit({
                eventType: "REMEDIATION_EXECUTED",
                runId: ctx.runId,
                taskId: task.id,
                agent: "remediation",
                timestamp: new Date().toISOString(),
                payload: { fix, retryTaskId: retryTask.id }
              });

              const retryResult = await this.executeWithRetry(retryTask, ctx);
              if (retryResult.success) {
                return retryResult;
              }
            }
          }
        } catch (remErr) {
          console.error("Self-healing remediation failed with error:", remErr);
        }
      }
    }

    return lastResult;
  }
}
