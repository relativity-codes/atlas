import { chromium, Browser, BrowserContext, Page } from "playwright";

export class BrowserContextManager {
  private static instance: BrowserContextManager;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  private constructor() {}

  static getInstance(): BrowserContextManager {
    if (!BrowserContextManager.instance) {
      BrowserContextManager.instance = new BrowserContextManager();
    }
    return BrowserContextManager.instance;
  }

  async getPage(): Promise<Page> {
    if (this.page) {
      return this.page;
    }

    if (!this.browser) {
      const headless = process.env.ATLAS_BROWSER_HEADLESS !== "false";
      this.browser = await chromium.launch({
        headless: headless,
        args: ["--no-sandbox", "--disable-setuid-sandbox"]
      });
    }

    if (!this.context) {
      const viewportWidth = parseInt(process.env.ATLAS_BROWSER_VIEWPORT_WIDTH || "1920", 10);
      const viewportHeight = parseInt(process.env.ATLAS_BROWSER_VIEWPORT_HEIGHT || "1080", 10);
      this.context = await this.browser.newContext({
        viewport: { width: viewportWidth, height: viewportHeight }
      });
    }

    this.page = await this.context.newPage();
    return this.page;
  }

  async close(): Promise<void> {
    if (this.page) {
      await this.page.close().catch(() => {});
      this.page = null;
    }
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}
