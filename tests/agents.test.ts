import { describe, test, expect, vi } from "vitest";
import { OllamaClient } from "@atlas/agents";
import axios from "axios";

vi.mock("axios");

describe("OllamaClient", () => {
  test("should call local Ollama /api/generate with correct body", async () => {
    const mockedAxios = vi.mocked(axios);
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        response: "Generated response from local Gemma model."
      }
    });

    const client = new OllamaClient({
      host: "http://localhost:11434",
      model: "gemma"
    });

    const prompt = "Explain DAG schedulers";
    const system = "You are an assistant";
    const response = await client.generate(prompt, system);

    expect(response).toBe("Generated response from local Gemma model.");
    expect(mockedAxios.post).toHaveBeenCalledWith(
      "http://localhost:11434/api/generate",
      {
        model: "gemma",
        prompt: prompt,
        system: system,
        stream: false
      }
    );
  });

  test("should call local Ollama /api/chat with correct messages", async () => {
    const mockedAxios = vi.mocked(axios);
    mockedAxios.post.mockResolvedValueOnce({
      data: {
        message: {
          role: "assistant",
          content: "Hello from local chat!"
        }
      }
    });

    const client = new OllamaClient(); // uses default process.env or defaults
    const messages = [
      { role: "user", content: "Hi" }
    ];
    const response = await client.chat(messages);

    expect(response).toBe("Hello from local chat!");
    expect(mockedAxios.post).toHaveBeenCalledWith(
      "http://localhost:11434/api/chat",
      {
        model: "gemma",
        messages: messages,
        stream: false
      }
    );
  });
});
