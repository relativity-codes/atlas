import { Task, ExecutionPlan } from "@atlas/core";

export class DAGScheduler {
  /**
   * Checks if the task list contains any circular dependencies using DFS.
   */
  static hasCycle(tasks: Task[]): boolean {
    const adj = new Map<string, string[]>();
    for (const t of tasks) {
      adj.set(t.id, t.dependencies || []);
    }

    const visited = new Set<string>();
    const recStack = new Set<string>();

    const dfs = (node: string): boolean => {
      visited.add(node);
      recStack.add(node);

      const neighbors = adj.get(node) || [];
      for (const neighbor of neighbors) {
        // Since dependencies are tasks that must execute BEFORE,
        // if t2 depends on t1, the dependency list of t2 has t1.
        // We model directed edges: task -> depends_on -> task.
        // A cycle in this dependency graph represents a deadlock.
        if (!visited.has(neighbor)) {
          if (dfs(neighbor)) return true;
        } else if (recStack.has(neighbor)) {
          return true;
        }
      }

      recStack.delete(node);
      return false;
    };

    for (const t of tasks) {
      if (!visited.has(t.id)) {
        if (dfs(t.id)) return true;
      }
    }

    return false;
  }

  /**
   * Identifies which tasks are ready for execution (i.e. all dependencies satisfied).
   */
  static getReadyTasks(plan: ExecutionPlan, completed: Set<string>, failed: Set<string>): Task[] {
    return plan.tasks.filter(task => {
      if (completed.has(task.id) || failed.has(task.id)) {
        return false;
      }
      const deps = task.dependencies || [];
      return deps.every(dep => completed.has(dep));
    });
  }
}
