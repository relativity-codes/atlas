import { AgentType } from "./event.js";

export interface RetryPolicy {
  attempts: number;
  backoffMs: number;
}

export interface Task {
  id: string;
  agent: AgentType;
  tool: string;
  input: Record<string, any>;
  dependencies?: string[];
  retry?: RetryPolicy;
  timeoutMs?: number;
}

export interface ExecutionPlan {
  id: string;
  tasks: Task[];
  metadata: {
    createdBy: string;
    createdAt: string;
    version: string;
    assumptions?: string[];
  };
}

export interface AgentResult {
  success: boolean;
  data?: any;
  error?: { message: string; code?: string };
  artifacts?: Array<{ type: string; path: string; timestamp: string }>;
  nextTasks?: Task[];
}
