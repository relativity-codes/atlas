import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Event, EventBus, EventType, ReportState, TaskState } from "@atlas/core";
import { DashboardRenderer } from "../dashboard/DashboardRenderer.js";

export class ReportAgent {
  private state!: ReportState;
  private eventBus: EventBus;
  private baseDir: string;
  private snapshotIntervalMs: number;
  private timer: NodeJS.Timeout | null = null;

  constructor(eventBus: EventBus, baseDir: string = "./.atlas", snapshotIntervalMs: number = 5000) {
    this.eventBus = eventBus;
    this.baseDir = baseDir;
    this.snapshotIntervalMs = snapshotIntervalMs;

    this.setupSubscriptions();
  }

  private setupSubscriptions(): void {
    const eventTypes: EventType[] = [
      "RUN_STARTED",
      "RUN_COMPLETED",
      "TASK_STARTED",
      "TASK_COMPLETED",
      "TASK_FAILED",
      "VALIDATION_PASSED",
      "VALIDATION_FAILED",
      "BUG_CREATED"
    ];

    for (const type of eventTypes) {
      this.eventBus.subscribe(type, async (e) => this.handleEvent(e));
    }
  }

  getState(): ReportState {
    return this.state;
  }

  /**
   * Rebuilds the current report state by replaying historical events.
   */
  async rebuildState(runId: string): Promise<void> {
    const events = await this.eventBus.replay(runId);
    this.initializeState(runId);
    for (const event of events) {
      await this.updateState(event);
    }
  }

  private initializeState(runId: string): void {
    this.state = {
      runId,
      status: "running",
      startedAt: new Date().toISOString(),
      tasks: {},
      bugs: [],
      metrics: {
        total: 0,
        passed: 0,
        failed: 0,
        pending: 0,
        running: 0,
        passRate: 0,
        durationMs: 0
      },
      timeline: [],
      lastSnapshot: new Date().toISOString()
    };
  }

  private async handleEvent(event: Event): Promise<void> {
    if (event.eventType === "RUN_STARTED") {
      this.initializeState(event.runId);
      this.startSnapshotTimer();
    }

    if (!this.state || this.state.runId !== event.runId) {
      return;
    }

    await this.updateState(event);
    
    if (this.shouldTriggerImmediateSnapshot(event)) {
      await this.saveSnapshot();
    }

    if (event.eventType === "RUN_COMPLETED") {
      this.stopSnapshotTimer();
      await this.saveSnapshot();
    }
  }

  private async updateState(event: Event): Promise<void> {
    this.state.timeline.push(event);
    this.state.lastSnapshot = new Date().toISOString();

    switch (event.eventType) {
      case "RUN_STARTED":
        this.state.status = "running";
        this.state.startedAt = event.timestamp;
        break;

      case "RUN_COMPLETED":
        this.state.status = event.payload.status === "success" ? "completed" : "failed";
        this.state.completedAt = event.timestamp;
        this.state.metrics.durationMs = 
          new Date(event.timestamp).getTime() - new Date(this.state.startedAt).getTime();
        break;

      case "TASK_STARTED": {
        const taskId = event.taskId;
        const taskState: TaskState = {
          status: "running",
          agent: event.agent,
          tool: event.payload.input ? String(event.payload.input.tool || "") : "",
          startedAt: event.timestamp,
          logs: [{ timestamp: event.timestamp, level: "info", message: `Task started: attempt ${event.payload.attempt || 1}` }],
          artifacts: []
        };
        this.state.tasks[taskId] = taskState;
        this.state.metrics.running++;
        this.state.metrics.total = Object.keys(this.state.tasks).length;
        break;
      }

      case "TASK_COMPLETED": {
        const taskId = event.taskId;
        if (this.state.tasks[taskId]) {
          const task = this.state.tasks[taskId];
          task.status = "success";
          task.completedAt = event.timestamp;
          task.logs.push({ timestamp: event.timestamp, level: "info", message: "Task completed successfully" });
          if (event.payload.artifacts) {
            task.artifacts.push(...(event.payload.artifacts as any[]));
          }
        }
        this.state.metrics.running = Math.max(0, this.state.metrics.running - 1);
        this.state.metrics.passed++;
        this.updatePassRate();
        break;
      }

      case "TASK_FAILED": {
        const taskId = event.taskId;
        const errMsg = event.payload.error ? String((event.payload.error as any).message || "") : "Unknown error";
        if (this.state.tasks[taskId]) {
          const task = this.state.tasks[taskId];
          task.status = "failed";
          task.completedAt = event.timestamp;
          task.error = errMsg;
          task.logs.push({ timestamp: event.timestamp, level: "error", message: `Task failed: ${errMsg}` });
        }
        this.state.metrics.running = Math.max(0, this.state.metrics.running - 1);
        this.state.metrics.failed++;
        this.updatePassRate();
        await this.appendFailureLog(event.runId, taskId, errMsg, event.timestamp);
        break;
      }

      case "VALIDATION_FAILED": {
        const taskId = event.taskId;
        const errMsg = event.payload.error ? String((event.payload.error as any).message || "") : "Validation assertion failed";
        if (this.state.tasks[taskId]) {
          this.state.tasks[taskId].logs.push({
            timestamp: event.timestamp,
            level: "warn",
            message: `Validation failed: ${errMsg}`
          });
        }
        break;
      }

      case "BUG_CREATED": {
        const bug = event.payload.bug as any;
        if (bug) {
          // Prevent duplicates in state
          if (!this.state.bugs.some(b => b.id === bug.id)) {
            this.state.bugs.push(bug);
          }
        }
        break;
      }
    }
  }

  private updatePassRate(): void {
    const total = this.state.metrics.passed + this.state.metrics.failed;
    this.state.metrics.passRate = total > 0 
      ? Math.round((this.state.metrics.passed / total) * 100)
      : 0;
  }

  private shouldTriggerImmediateSnapshot(event: Event): boolean {
    return [
      "TASK_COMPLETED",
      "TASK_FAILED",
      "VALIDATION_FAILED",
      "BUG_CREATED"
    ].includes(event.eventType);
  }

  private startSnapshotTimer(): void {
    this.stopSnapshotTimer();
    this.timer = setInterval(async () => {
      await this.saveSnapshot();
    }, this.snapshotIntervalMs);
  }

  private stopSnapshotTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async ensureDir(dirPath: string): Promise<void> {
    await fs.mkdir(dirPath, { recursive: true });
  }

  /**
   * Saves the current ReportState snapshot to disk as JSON and HTML.
   */
  async saveSnapshot(): Promise<void> {
    if (!this.state) return;
    const runId = this.state.runId;
    const runDir = path.join(this.baseDir, "runs", runId);

    try {
      await this.ensureDir(runDir);

      // 1. Write summary.json
      await fs.writeFile(
        path.join(runDir, "summary.json"),
        JSON.stringify(this.state, null, 2),
        "utf-8"
      );

      // 2. Write live.html
      const htmlContent = DashboardRenderer.render(this.state);
      await fs.writeFile(
        path.join(runDir, "live.html"),
        htmlContent,
        "utf-8"
      );
    } catch (err) {
      console.error(`ReportAgent failed to save snapshot for run ${runId}:`, err);
    }
  }

  private async appendFailureLog(runId: string, taskId: string, error: string, timestamp: string): Promise<void> {
    const runDir = path.join(this.baseDir, "runs", runId);
    try {
      await this.ensureDir(runDir);
      const logLine = `[${timestamp}] TASK: ${taskId} - FAILED: ${error}\n`;
      await fs.appendFile(path.join(runDir, "failures.log"), logLine, "utf-8");
    } catch (err) {
      console.error(`ReportAgent failed to append to failures.log for run ${runId}:`, err);
    }
  }
}
