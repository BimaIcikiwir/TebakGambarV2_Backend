import OpenAI from "openai";
// Evolves the existing Chat Completions + private image data-URI integration.
export function createOpenAIService(config, client) {
  const openai =
    client ||
    new OpenAI({
      apiKey: config.OPENAI_API_KEY,
      maxRetries: 0,
      timeout: config.AI_TIMEOUT_MS,
    });
  return {
    async *stream(messages, signal) {
      const stream = await openai.chat.completions.create(
        {
          model: config.model,
          messages,
          stream: true,
          stream_options: { include_usage: true },
          max_completion_tokens: config.AI_MAX_OUTPUT_TOKENS,
          store: false,
        },
        { signal },
      );
      for await (const c of stream) {
        const choice = c.choices[0];
        if (choice?.delta?.content)
          yield { type: "delta", text: choice.delta.content };
        if (choice?.delta?.refusal)
          yield { type: "delta", text: choice.delta.refusal };
        if (choice?.finish_reason)
          yield { type: "finish", reason: choice.finish_reason };
        if (c.usage) yield { type: "usage", usage: c.usage };
      }
    },
  };
}
