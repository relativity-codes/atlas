interface Task {
  id: string;
  agent: any;
  tool: string;
  input: Record<string, unknown>;
  dependencies?: string[];
  retry?: any;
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