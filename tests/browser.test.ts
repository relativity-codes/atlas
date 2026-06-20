import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { BrowserContextManager, BrowserActions } from "@atlas/tools";
import { NavigatorAgent, ValidatorAgent } from "@atlas/agents";
import { EventBus, ExecutionPlan } from "@atlas/core";
import { ExecutionEngine, ExecutionContext } from "@atlas/execution";

describe("Browser Tools & Agents Integration", () => {
  let server: any;
  let serverUrl: string;

  beforeAll(async () => {
    // Spin up local test HTTP server
    server = createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Test Page</title>
        </head>
        <body>
          <h1 id="welcome">Guest</h1>
          <input id="username-field" type="text" />
          <button id="login-btn" onclick="document.getElementById('welcome').innerText = 'Welcome ' + document.getElementById('username-field').value">Login</button>
        </body>
        </html>
      `);
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        serverUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await BrowserContextManager.getInstance().close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  test("BrowserActions should perform navigate, type, click and extract correctly", async () => {
    const navResult = await BrowserActions.navigate(serverUrl);
    expect(navResult.status).toBe(200);

    const typeResult = await BrowserActions.type("#username-field", "Alice");
    expect(typeResult).toBe(true);

    const clickResult = await BrowserActions.click("#login-btn");
    expect(clickResult).toBe(true);

    const text = await BrowserActions.extractDOM("#welcome");
    expect(text).toBe("Welcome Alice");
  });

  test("Navigator and Validator Agents should coordinate through ExecutionEngine", async () => {
    const eventBus = new EventBus();
    const engine = new ExecutionEngine(eventBus);

    // Register Executors
    engine.registerExecutor("navigator", NavigatorAgent.execute);
    engine.registerExecutor("validator", ValidatorAgent.execute);

    const plan: ExecutionPlan = {
      id: "browser-plan-1",
      tasks: [
        {
          id: "step-1-nav",
          agent: "navigator",
          tool: "navigate",
          input: { url: serverUrl }
        },
        {
          id: "step-2-assert-title",
          agent: "validator",
          tool: "assert",
          input: {
            assertion: "text",
            expected: { selector: "#welcome", value: "Guest", matchType: "exact" }
          },
          dependencies: ["step-1-nav"]
        },
        {
          id: "step-3-type",
          agent: "navigator",
          tool: "type",
          input: { selector: "#username-field", text: "Bob" },
          dependencies: ["step-2-assert-title"]
        },
        {
          id: "step-4-click",
          agent: "navigator",
          tool: "click",
          input: { selector: "#login-btn" },
          dependencies: ["step-3-type"]
        },
        {
          id: "step-5-assert-welcome",
          agent: "validator",
          tool: "assert",
          input: {
            assertion: "text",
            expected: { selector: "#welcome", value: "Welcome Bob", matchType: "contains" }
          },
          dependencies: ["step-4-click"]
        }
      ],
      metadata: { createdBy: "manager", createdAt: new Date().toISOString(), version: "1.0.0" }
    };

    const ctx: ExecutionContext = {
      runId: "browser-run-1",
      sharedState: {}
    };

    const result = await engine.execute(plan, ctx);
    expect(result.success).toBe(true);
    expect(result.taskResults["step-1-nav"].success).toBe(true);
    expect(result.taskResults["step-5-assert-welcome"].success).toBe(true);
  });
});
