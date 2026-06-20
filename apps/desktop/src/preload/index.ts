import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("electron", {
  runWorkflow: (plan: any, options?: any) => ipcRenderer.invoke("run-workflow", plan, options),
  onEvent: (callback: (event: any) => void) => {
    const subscription = (_: any, event: any) => callback(event);
    ipcRenderer.on("run-event", subscription);
    return () => {
      ipcRenderer.removeListener("run-event", subscription);
    };
  },
  getRuns: () => ipcRenderer.invoke("get-runs"),
  getBugs: () => ipcRenderer.invoke("get-bugs"),
  generateReport: (runId: string, format: string) => ipcRenderer.invoke("generate-report", runId, format),
  generatePlan: (url: string, scenario: string) => ipcRenderer.invoke("generate-plan", url, scenario),
  openRunFolder: (runId: string) => ipcRenderer.invoke("open-run-folder", runId),
  checkOllama: (endpoint: string) => ipcRenderer.invoke("check-ollama", endpoint),
  getConfig: () => ipcRenderer.invoke("get-config"),
  setConfig: (config: any) => ipcRenderer.invoke("set-config", config)
});
