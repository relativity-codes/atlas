
interface Event {
  eventType: EventType;
  taskId: string;
  agent: AgentType;
  timestamp: string;
  runId: string;
  sequence: number;  // For replay and ordering
  payload: Record<string, unknown>;
}

type EventType = 
  | "TASK_STARTED"
  | "TASK_COMPLETED" 
  | "TASK_FAILED"
  | "VALIDATION_PASSED"
  | "VALIDATION_FAILED"
  | "BUG_CREATED"
  | "REPORT_SNAPSHOT";

type AgentType =
    | "manager"
    | "navigator"
    | "validator"
    | "scribe"
    | "remediation"
    | "bug"
    | "report";
