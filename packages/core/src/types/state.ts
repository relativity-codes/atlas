interface ReportState {
  runId: string;
  status: "running" | "failed" | "completed" | "partial";
  startedAt: string;
  completedAt?: string;
  
  tasks: Record<string, any>;
  bugs: any[];
  metrics: any;
  timeline: any[];
  lastSnapshot: string;
}

interface TaskState {
  status: "pending" | "running" | "success" | "failed";
  startedAt?: string;
  completedAt?: string;
  logs: any[];
  artifacts: any[];
  error?: string;
}