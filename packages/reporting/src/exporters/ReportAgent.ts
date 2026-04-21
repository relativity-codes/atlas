import { Event, EventType } from '@atlas/core/src/types/event';
import { ReportState } from '@atlas/core/src/types/state';
import { EventBus } from '@atlas/core/src/events/EventBus';
import { Task } from '@atlas/core/src/types/task';


class ReportAgent {
  private state: ReportState;
  private eventBus: EventBus;
  private snapshotInterval: number = 5000; // 5 seconds
  private snapshotTimer?: NodeJS.Timeout;
  
  constructor(eventBus: EventBus, storage: any) {
    this.eventBus = eventBus;
    this.state = this.initializeState();
    
    this.setupSubscriptions();
    this.startSnapshotTimer();
  }
  
  private setupSubscriptions(): void {
    const eventTypes: EventType[] = [
      "TASK_STARTED", "TASK_COMPLETED", "TASK_FAILED",
      "VALIDATION_PASSED", "VALIDATION_FAILED", "BUG_CREATED"
    ];
    
    for (const type of eventTypes) {
      this.eventBus.subscribe(type, (event) => this.onEvent(event));
    }
  }
  
  private async onEvent(event: Event): Promise<void> {
    // Update internal state based on event type
    switch (event.eventType) {
      case "TASK_STARTED":
        this.state.tasks[event.taskId] = {
          status: "running",
          startedAt: event.timestamp,
          logs: [],
          artifacts: []
        };
        break;
        
      case "TASK_COMPLETED":
        if (this.state.tasks[event.taskId]) {
          this.state.tasks[event.taskId].status = "success";
          this.state.tasks[event.taskId].completedAt = event.timestamp;
        }
        this.updateDashboard("task_completed", event);
        break;
        
      case "TASK_FAILED":
        if (this.state.tasks[event.taskId]) {
          this.state.tasks[event.taskId].status = "failed";
          this.state.tasks[event.taskId].completedAt = event.timestamp;
          this.state.tasks[event.taskId].error = event.payload.error;
        }
        this.updateDashboard("task_failed", event);
        await this.appendFailureLog(event);
        break;
        
      case "VALIDATION_FAILED":
        this.updateDashboard("validation_failed", event);
        await this.highlightFailure(event);
        break;
        
      case "BUG_CREATED":
        this.state.bugs.push(event.payload.bug);
        await this.updateBugReport(event.payload.bug);
        break;
    }
    
    this.state.timeline.push(event);
    
    if (this.shouldGenerateSnapshot(event)) {
      await this.generateSnapshot();
    }
  }
  
  private shouldGenerateSnapshot(event: Event): boolean {
    const triggers = [
      event.eventType === "TASK_COMPLETED",
      event.eventType === "VALIDATION_FAILED",
      event.eventType === "BUG_CREATED",
      event.eventType === "TASK_FAILED"
    ];
    return triggers.some(Boolean);
  }
  
  private async generateSnapshot(): Promise<void> {
    const snapshot = {
      ...this.state,
      lastSnapshot: new Date().toISOString()
    };
    
    // Save to storage
    // await this.storage.saveSnapshot(this.state.runId, snapshot);
    
    // Update live dashboard HTML
    await this.renderLiveDashboard(snapshot);
    
    // Update summary.json
    await this.writeSummaryJson(snapshot);
  }
  
  private startSnapshotTimer(): void {
    this.snapshotTimer = setInterval(async () => {
      await this.generateSnapshot();
    }, this.snapshotInterval);
  }
  
  async execute(task: Task, ctx: any): Promise<any> {
    if (task.tool === "snapshot") {
      await this.generateSnapshot();
      return { success: true, data: { snapshotTime: new Date().toISOString() } };
    }
    
    if (task.tool === "final_report") {
      const finalReport = await this.generateFinalReport();
      return { 
        success: true, 
        data: finalReport,
        artifacts: finalReport.artifacts 
      };
    }
    
    return { success: false, error: { message: `Unknown tool: ${task.tool}` } };
  }
  
  private async generateFinalReport(): Promise<any> {
    if (this.snapshotTimer) {
      clearInterval(this.snapshotTimer);
    }
    
    const artifacts = [];
    
    // const excelPath = await ExcelExporter.export(this.state);
    // artifacts.push({ type: "excel", path: excelPath });
    
    // const pdfPath = await PDFExporter.export(this.state);
    // artifacts.push({ type: "pdf", path: pdfPath });
    
    // const htmlPath = await this.renderFinalDashboard(this.state);
    // artifacts.push({ type: "html", path: htmlPath });
    
    // const jsonPath = await this.writeFullJson(this.state);
    // artifacts.push({ type: "json", path: jsonPath });
    
    return { artifacts, summary: this.state.metrics };
  }

  private initializeState(): ReportState {
    return {
      runId: '',
      status: 'running',
      startedAt: new Date().toISOString(),
      tasks: {},
      bugs: [],
      metrics: {},
      timeline: [],
      lastSnapshot: '',
    };
  }

  private updateDashboard(event: string, data: any) {}
  private appendFailureLog(event: any) {}
  private highlightFailure(event: any) {}
  private updateBugReport(bug: any) {}
  private renderLiveDashboard(snapshot: any) {}
  private writeSummaryJson(snapshot: any) {}
}
