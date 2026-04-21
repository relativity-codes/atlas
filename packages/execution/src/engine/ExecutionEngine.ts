import { EventBus } from '@atlas/core/src/events/EventBus';
import { ExecutionPlan, Task } from '@atlas/core/src/types/task';



class ExecutionEngine {
  private eventBus: EventBus;
  private workerPool: any;
  private retryHandler: any;
  
  async execute(plan: ExecutionPlan, ctx: any): Promise<any> {
    const completed = new Set<string>();
    const failed = new Set<string>();
    const taskResults = new Map<string, any>();
    
    // Emit run started event
    await this.eventBus.emit({
      eventType: "TASK_STARTED",
      runId: ctx.runId,
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      sequence: 0,
      payload: { planId: plan.id }
    });
    
    while (completed.size + failed.size < plan.tasks.length) {
      // Find ready tasks (dependencies satisfied, not completed/failed)
      const ready = plan.tasks.filter(task => 
        !completed.has(task.id) && 
        !failed.has(task.id) &&
        (!task.dependencies || task.dependencies.every(d => completed.has(d)))
      );
      
      if (ready.length === 0 && completed.size + failed.size < plan.tasks.length) {
        // Deadlock detected
        throw new Error(`Deadlock detected. Completed: ${completed.size}, Failed: ${failed.size}`);
      }
      
      // Execute ready tasks in parallel
      const results = await Promise.allSettled(
        ready.map(task => this.executeWithRetry(task, ctx))
      );
      
      // Process results
      for (let i = 0; i < ready.length; i++) {
        const task = ready[i];
        const result = results[i];
        
        if (result.status === "fulfilled" && result.value.success) {
          completed.add(task.id);
          taskResults.set(task.id, result.value);
        } else {
          failed.add(task.id);
          await this.eventBus.emit({
            eventType: "TASK_FAILED",
            runId: ctx.runId,
            taskId: task.id,
            agent: task.agent,
            timestamp: new Date().toISOString(),
            sequence: 0, // This will be set by the event bus
            payload: { 
              error: result.status === "rejected" ? result.reason : result.value.error 
            }
          });
        }
      }
    }
    
    // Emit run completed
    await this.eventBus.emit({
      eventType: "TASK_COMPLETED",
      runId: ctx.runId,
      taskId: "root",
      agent: "manager",
      timestamp: new Date().toISOString(),
      sequence: 0, // This will be set by the event bus
      payload: { 
        status: failed.size === 0 ? "success" : "failed",
        taskResults: Object.fromEntries(taskResults)
      }
    });
    
    return { success: failed.size === 0, taskResults };
  }
  
  private async executeWithRetry(task: Task, ctx: any): Promise<any> {
    const maxAttempts = task.retry?.attempts || 1;
    const backoffMs = task.retry?.backoffMs || 1000;
    
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const agent = null;
        
        await this.eventBus.emit({
          eventType: "TASK_STARTED",
          runId: ctx.runId,
          taskId: task.id,
          agent: task.agent,
          timestamp: new Date().toISOString(),
          sequence: 0, // This will be set by the event bus
          payload: { attempt, input: task.input }
        });
        
        const result = await agent.execute(task, ctx);
        
        if (result.success) {
          await this.eventBus.emit({
            eventType: "TASK_COMPLETED",
            runId: ctx.runId,
            taskId: task.id,
            agent: task.agent,
            timestamp: new Date().toISOString(),
            sequence: 0, // This will be set by the event bus
            payload: { output: result.data }
          });
          return result;
        }
        
        // Task failed but we can retry
        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, backoffMs * Math.pow(2, attempt - 1)));
          continue;
        }
        
        return result;
      } catch (error) {
        if (attempt === maxAttempts) throw error;
        await new Promise(resolve => setTimeout(resolve, backoffMs * Math.pow(2, attempt - 1)));
      }
    }
    
    throw new Error(`Task ${task.id} failed after ${maxAttempts} attempts`);
  }
}
