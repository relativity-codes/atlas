import { BrowserContextManager } from "./BrowserContextManager.js";

export class BrowserActions {
  /**
   * Navigates the browser to the specified URL.
   */
  static async navigate(url: string): Promise<{ url: string; status: number }> {
    const page = await BrowserContextManager.getInstance().getPage();
    const response = await page.goto(url);
    return {
      url: page.url(),
      status: response ? response.status() : 200
    };
  }

  /**
   * Clicks on the element specified by the CSS selector.
   */
  static async click(selector: string, timeoutMs?: number): Promise<boolean> {
    const page = await BrowserContextManager.getInstance().getPage();
    await page.waitForSelector(selector, { state: "visible", timeout: timeoutMs ?? 10000 });
    await page.click(selector);
    return true;
  }

  /**
   * Clears (optional) and types text into the specified element.
   */
  static async type(selector: string, text: string, clearFirst: boolean = true, timeoutMs?: number): Promise<boolean> {
    const page = await BrowserContextManager.getInstance().getPage();
    await page.waitForSelector(selector, { state: "visible", timeout: timeoutMs ?? 10000 });
    if (clearFirst) {
      await page.fill(selector, "");
    }
    await page.type(selector, text);
    return true;
  }

  /**
   * Extracts the inner HTML of the matching element or the full page content if not specified.
   */
  static async extractDOM(selector?: string, timeoutMs?: number): Promise<string> {
    const page = await BrowserContextManager.getInstance().getPage();
    if (!selector || selector === "body") {
      return await page.content();
    }
    await page.waitForSelector(selector, { state: "attached", timeout: timeoutMs ?? 10000 });
    const element = await page.$(selector);
    if (!element) {
      throw new Error(`Element not found for selector: ${selector}`);
    }
    return await element.innerHTML();
  }

  /**
   * Takes a screenshot of the current viewport and saves it to the outputPath.
   */
  static async screenshot(outputPath: string): Promise<string> {
    const page = await BrowserContextManager.getInstance().getPage();
    await page.screenshot({ path: outputPath, fullPage: true });
    return outputPath;
  }
}
