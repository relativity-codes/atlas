interface Task {
  id: string;
  agent: AgentType;
  tool: string;
  input: Record<string, unknown>;
  dependencies?: string[];
  retry?: RetryPolicy;
  timeoutMs?: number;
}

interface ExecutionPlan {
  id: string;
  tasks: Task[];
  metadata: {
    createdBy: string;
    createdAt: string;
    version: string;
  };
}