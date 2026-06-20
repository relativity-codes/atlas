import { Task, AgentResult } from "@atlas/core";
import { BrowserActions } from "@atlas/tools";

export class NavigatorAgent {
  /**
   * Executes navigator tasks using Playwright-backed BrowserActions.
   */
  static async execute(task: Task): Promise<AgentResult> {
    const { tool, input } = task;
    try {
      switch (tool) {
        case "navigate": {
          const url = input.url as string;
          if (!url) {
            return { success: false, error: { message: "Missing required param: url", code: "INVALID_PARAM" } };
          }
          const result = await BrowserActions.navigate(url);
          return { success: true, data: result };
        }

        case "click": {
          const selector = input.selector as string;
          const timeoutMs = input.timeoutMs as number | undefined;
          if (!selector) {
            return { success: false, error: { message: "Missing required param: selector", code: "INVALID_PARAM" } };
          }
          await BrowserActions.click(selector, timeoutMs);
          return { success: true, data: { selector, clicked: true } };
        }

        case "type": {
          const selector = input.selector as string;
          const text = input.text as string;
          const clearFirst = input.clearFirst !== false;
          const timeoutMs = input.timeoutMs as number | undefined;
          if (!selector || text === undefined) {
            return { success: false, error: { message: "Missing required params: selector or text", code: "INVALID_PARAM" } };
          }
          await BrowserActions.type(selector, text, clearFirst, timeoutMs);
          return { success: true, data: { selector, typed: true, textLength: text.length } };
        }

        case "extract": {
          const selector = input.selector as string | undefined;
          const timeoutMs = input.timeoutMs as number | undefined;
          const content = await BrowserActions.extractDOM(selector, timeoutMs);
          return { success: true, data: { value: content } };
        }

        case "screenshot": {
          const path = input.path as string;
          if (!path) {
            return { success: false, error: { message: "Missing required param: path", code: "INVALID_PARAM" } };
          }
          const savedPath = await BrowserActions.screenshot(path);
          return {
            success: true,
            data: { path: savedPath },
            artifacts: [{ type: "screenshot", path: savedPath, timestamp: new Date().toISOString() }]
          };
        }

        default:
          return { success: false, error: { message: `Unsupported tool by Navigator: ${tool}`, code: "UNSUPPORTED_TOOL" } };
      }
    } catch (err: any) {
      const artifacts: any[] = [];
      try {
        if (input.screenshotOnFailure) {
          const failurePath = `artifacts/failure-${Date.now()}.png`;
          await BrowserActions.screenshot(failurePath);
          artifacts.push({ type: "screenshot", path: failurePath, timestamp: new Date().toISOString() });
        }
      } catch (screenshotErr) {
        console.error("Failed to capture screenshot on error:", screenshotErr);
      }

      const isSelectorTool = ["click", "type", "extract"].includes(tool);
      const selector = input.selector as string | undefined;
      const isElementNotFound = isSelectorTool && selector;

      return {
        success: false,
        error: { 
          message: err.message || String(err), 
          code: isElementNotFound ? "ELEMENT_NOT_FOUND" : "EXECUTION_ERROR",
          ...(isElementNotFound ? { selector } : {})
        },
        artifacts
      };
    }
  }
}
