import { describe, test, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { BrowserContextManager, BrowserActions } from "@atlas/tools";
import { NavigatorAgent, ValidatorAgent, RemediationAgent } from "@atlas/agents";
import { EventBus, ExecutionPlan } from "@atlas/core";
import { ExecutionEngine, ExecutionContext } from "@atlas/execution";

describe("ExecutionEngine Self-Healing Remediation", () => {
  let server: any;
  let serverUrl: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`
        <!DOCTYPE html>
        <html>
        <body>
          <h1 id="welcome">Guest</h1>
          <button type="submit" id="submit-btn" onclick="document.getElementById('welcome').innerText = 'LoggedIn'">Submit</button>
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

  test("should successfully recover from a broken selector using RemediationAgent", async () => {
    const eventBus = new EventBus();
    const engine = new ExecutionEngine(eventBus);

    const emittedEvents: string[] = [];
    eventBus.subscribe("REMEDIATION_PROPOSED", async () => emittedEvents.push("REMEDIATION_PROPOSED"));
    eventBus.subscribe("REMEDIATION_EXECUTED", async () => emittedEvents.push("REMEDIATION_EXECUTED"));

    engine.registerExecutor("navigator", NavigatorAgent.execute);
    engine.registerExecutor("validator", ValidatorAgent.execute);
    engine.registerExecutor("remediation", RemediationAgent.execute);

    const plan: ExecutionPlan = {
      id: "remediation-plan-1",
      tasks: [
        {
          id: "step-1-nav",
          agent: "navigator",
          tool: "navigate",
          input: { url: serverUrl }
        },
        {
          id: "step-2-broken-click",
          agent: "navigator",
          tool: "click",
          input: { selector: "#wrong-submit-id", timeoutMs: 1000 },
          dependencies: ["step-1-nav"]
        },
        {
          id: "step-3-assert-welcome",
          agent: "validator",
          tool: "assert",
          input: {
            assertion: "text",
            expected: { selector: "#welcome", value: "LoggedIn", matchType: "exact" }
          },
          dependencies: ["step-2-broken-click"]
        }
      ],
      metadata: { createdBy: "manager", createdAt: new Date().toISOString(), version: "1.0.0" }
    };

    const ctx: ExecutionContext = {
      runId: "remediation-run-1",
      sharedState: {}
    };

    const result = await engine.execute(plan, ctx);
    expect(result.success).toBe(true);
    expect(emittedEvents).toContain("REMEDIATION_PROPOSED");
    expect(emittedEvents).toContain("REMEDIATION_EXECUTED");
  });
});
