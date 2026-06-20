import { Task, AgentResult } from "@atlas/core";
import { BrowserContextManager } from "@atlas/tools";

export class ValidatorAgent {
  /**
   * Executes validator assertions directly against the active browser context.
   */
  static async execute(task: Task): Promise<AgentResult> {
    const { input } = task;
    try {
      const page = await BrowserContextManager.getInstance().getPage();
      const assertion = input.assertion as string;
      const expected = input.expected as any;
      const timeoutMs = input.timeoutMs || 5000;

      if (!assertion || !expected) {
        return { success: false, error: { message: "Missing required params: assertion or expected", code: "INVALID_PARAM" } };
      }

      switch (assertion) {
        case "visible": {
          const selector = expected.selector;
          try {
            await page.waitForSelector(selector, { state: "visible", timeout: timeoutMs });
            return {
              success: true,
              data: { confidence: 1.0, details: { assertion, expected, actual: "visible" } }
            };
          } catch (err: any) {
            return {
              success: false,
              error: { message: `Element ${selector} is not visible: ${err.message}`, code: "ASSERTION_FAILED" },
              data: { confidence: 1.0, details: { assertion, expected, actual: "hidden/missing" } }
            };
          }
        }

        case "hidden": {
          const selector = expected.selector;
          try {
            await page.waitForSelector(selector, { state: "hidden", timeout: timeoutMs });
            return {
              success: true,
              data: { confidence: 1.0, details: { assertion, expected, actual: "hidden" } }
            };
          } catch (err: any) {
            return {
              success: false,
              error: { message: `Element ${selector} did not become hidden: ${err.message}`, code: "ASSERTION_FAILED" },
              data: { confidence: 1.0, details: { assertion, expected, actual: "visible" } }
            };
          }
        }

        case "text": {
          const selector = expected.selector;
          const expectedValue = expected.value as string;
          const matchType = expected.matchType || "contains";

          await page.waitForSelector(selector, { state: "attached", timeout: timeoutMs });
          const actualValue = (await page.textContent(selector)) || "";
          
          let success = false;
          if (matchType === "exact") {
            success = actualValue.trim() === expectedValue.trim();
          } else if (matchType === "contains") {
            success = actualValue.includes(expectedValue);
          } else if (matchType === "regex") {
            const regex = new RegExp(expectedValue);
            success = regex.test(actualValue);
          }

          if (success) {
            return {
              success: true,
              data: { confidence: 1.0, details: { assertion, expected, actual: actualValue } }
            };
          } else {
            return {
              success: false,
              error: { message: `Text assertion failed on ${selector}. Expected: "${expectedValue}", Actual: "${actualValue}"`, code: "ASSERTION_FAILED" },
              data: { confidence: 1.0, details: { assertion, expected, actual: actualValue, difference: `Expected matchType ${matchType} of "${expectedValue}" not found in "${actualValue}"` } }
            };
          }
        }

        case "url": {
          const expectedUrl = expected.url as string;
          const matchType = expected.matchType || "contains";
          const actualUrl = page.url();

          let success = false;
          if (matchType === "exact") {
            success = actualUrl === expectedUrl;
          } else if (matchType === "contains") {
            success = actualUrl.includes(expectedUrl);
          }

          if (success) {
            return {
              success: true,
              data: { confidence: 1.0, details: { assertion, expected, actual: actualUrl } }
            };
          } else {
            return {
              success: false,
              error: { message: `URL assertion failed. Expected: "${expectedUrl}", Actual: "${actualUrl}"`, code: "ASSERTION_FAILED" },
              data: { confidence: 1.0, details: { assertion, expected, actual: actualUrl } }
            };
          }
        }

        default:
          return { success: false, error: { message: `Unsupported assertion type: ${assertion}`, code: "UNSUPPORTED_ASSERTION" } };
      }
    } catch (err: any) {
      return {
        success: false,
        error: { message: err.message || String(err), code: "EXECUTION_ERROR" }
      };
    }
  }
}
