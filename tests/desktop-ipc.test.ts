process.env.ELECTRON_OVERRIDE_DIST_PATH = __dirname;

import { describe, test, expect, vi, beforeAll } from "vitest";
import * as path from "node:path";

// Mock Electron - variable name must start with 'mock' for Vitest hoisting
const mockHandlers = new Map<string, Function>();

const mockElectron = {
  app: {
    whenReady: () => Promise.resolve(),
    on: vi.fn(),
    isPackaged: false
  },
  BrowserWindow: class {
    loadURL = vi.fn();
    loadFile = vi.fn();
    on = vi.fn();
  },
  ipcMain: {
    handle: vi.fn((channel, fn) => {
      mockHandlers.set(channel, fn);
    }),
    on: vi.fn()
  },
  shell: {
    openPath: vi.fn().mockResolvedValue(true)
  }
};

// Mock standard electron
vi.mock("electron", () => mockElectron);

describe("Electron Desktop IPC integration", () => {
  beforeAll(async () => {
    // Resolve absolute nested path inside monorepo and mock it dynamically
    try {
      const electronPath = require.resolve("electron", {
        paths: [path.resolve(__dirname, "../apps/desktop")]
      });
      vi.doMock(electronPath, () => mockElectron);
    } catch (err) {
      console.warn("Could not dynamically resolve nested electron path:", err);
    }

    // Import the main index module to register handlers
    await import("../apps/desktop/src/main/index.ts");
  });

  test("should register all expected IPC API handles", () => {
    expect(mockHandlers.has("check-ollama")).toBe(true);
    expect(mockHandlers.has("get-config")).toBe(true);
    expect(mockHandlers.has("set-config")).toBe(true);
    expect(mockHandlers.has("get-runs")).toBe(true);
    expect(mockHandlers.has("get-bugs")).toBe(true);
    expect(mockHandlers.has("generate-report")).toBe(true);
    expect(mockHandlers.has("open-run-folder")).toBe(true);
    expect(mockHandlers.has("run-workflow")).toBe(true);
  });

  test("get-config and set-config should handle state updates", async () => {
    const getConfig = mockHandlers.get("get-config")!;
    const setConfig = mockHandlers.get("set-config")!;

    const initial = await getConfig();
    expect(initial).toBeDefined();
    expect(initial.browser.headless).toBeDefined();

    const mockConfig = {
      browser: { headless: false, viewport: "1024x768" },
      llm: { endpoint: "http://localhost:11434", model: "llama3" }
    };

    const saved = await setConfig(null, mockConfig);
    expect(saved.browser.headless).toBe(false);
    expect(saved.browser.viewport).toBe("1024x768");

    const retrieved = await getConfig();
    expect(retrieved.browser.viewport).toBe("1024x768");
  });

  test("check-ollama should verify server status via fetch", async () => {
    const checkOllama = mockHandlers.get("check-ollama")!;
    const originalFetch = global.fetch;

    // Simulate success
    global.fetch = vi.fn().mockResolvedValue({ status: 200, ok: true });
    const success = await checkOllama(null, "http://localhost:11434");
    expect(success).toBe(true);

    // Simulate connection failure
    global.fetch = vi.fn().mockRejectedValue(new Error("Connection refused"));
    const fail = await checkOllama(null, "http://localhost:11434");
    expect(fail).toBe(false);

    global.fetch = originalFetch;
  });

  test("open-run-folder should execute native directory triggers", async () => {
    const openRunFolder = mockHandlers.get("open-run-folder")!;
    const result = await openRunFolder(null, "run-mock-123");
    // Should return false if folder doesn't exist, which is expected as this is a mock ID
    expect(result).toBe(false);
  });
});
