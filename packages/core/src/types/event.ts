export type AgentType = 
  | "manager"
  | "navigator"
  | "validator"
  | "scribe"
  | "remediation"
  | "bug"
  | "report";

export type EventType = 
  | "RUN_STARTED"
  | "RUN_COMPLETED"
  | "TASK_STARTED"
  | "TASK_COMPLETED" 
  | "TASK_FAILED"
  | "VALIDATION_PASSED"
  | "VALIDATION_FAILED"
  | "BUG_CREATED"
  | "REPORT_SNAPSHOT"
  | "PLAN_CREATED"
  | "PLAN_UPDATED"
  | "REMEDIATION_PROPOSED"
  | "REMEDIATION_EXECUTED";

export interface Event {
  eventType: EventType;
  taskId: string;
  agent: AgentType;
  timestamp: string;
  runId: string;
  sequence?: number;  // For replay and ordering
  payload: Record<string, any>;
}

export type EventHandler = (event: Event) => Promise<void>;
