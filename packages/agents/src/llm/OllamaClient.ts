import axios from "axios";

export interface OllamaConfig {
  host?: string;
  model?: string;
}

export class OllamaClient {
  private host: string;
  private model: string;

  constructor(config: OllamaConfig = {}) {
    this.host = config.host || process.env.ATLAS_OLLAMA_HOST || "http://localhost:11434";
    this.model = config.model || process.env.ATLAS_LLM_MODEL || "gemma";
  }

  /**
   * Generates text using Ollama's /api/generate endpoint.
   */
  async generate(prompt: string, systemPrompt?: string): Promise<string> {
    try {
      const response = await axios.post(`${this.host}/api/generate`, {
        model: this.model,
        prompt: prompt,
        system: systemPrompt,
        stream: false
      });
      return response.data.response;
    } catch (error: any) {
      throw new Error(`Failed to generate from local Ollama: ${error.message}`);
    }
  }

  /**
   * Performs chat completion using Ollama's /api/chat endpoint.
   */
  async chat(messages: Array<{ role: string; content: string }>): Promise<string> {
    try {
      const response = await axios.post(`${this.host}/api/chat`, {
        model: this.model,
        messages: messages,
        stream: false
      });
      return response.data.message.content;
    } catch (error: any) {
      throw new Error(`Failed to query local Ollama chat: ${error.message}`);
    }
  }
}
