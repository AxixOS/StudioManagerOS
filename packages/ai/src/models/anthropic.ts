/**
 * Claude, through the official SDK. This is the only file in the repository
 * that imports it (lint), and so the only place a model is ever called.
 *
 * One request, one answer in the shape the purpose asks for. The SDK turns the
 * purpose's schema into the model's answer format and parses the answer back;
 * whether that answer is believed is decided by the caller.
 */
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { ChatAnswer, ChatBlock, ChatTurn, Model, ModelAnswer } from '../model.ts';

export interface AnthropicOptions {
  apiKey: string;
  /** Where inference may run. Left out, the API decides (plan decision 7). */
  inferenceGeo?: 'global' | 'us';
}

export function anthropicModel(options: AnthropicOptions): Model {
  const client = new Anthropic({
    apiKey: options.apiKey,
    // A page of text in, a few thousand tokens out: two minutes is generous. The job retries beyond that.
    timeout: 120_000,
    maxRetries: 2,
  });

  return {
    async complete(request): Promise<ModelAnswer> {
      const response = await client.messages.parse({
        model: request.model,
        max_tokens: request.maxOutputTokens,
        system: [
          // The brief is the same for every call and comes first, so it can be kept between calls.
          ...(request.brief === null
            ? []
            : [
                {
                  type: 'text' as const,
                  text: request.brief,
                  cache_control: { type: 'ephemeral' as const },
                },
              ]),
          { type: 'text' as const, text: request.instructions },
        ],
        messages: [
          {
            role: 'user',
            content:
              request.pictures.length === 0
                ? request.message
                : [
                    // The pictures first, then what is asked about them.
                    ...request.pictures.map((picture) => ({
                      type: 'image' as const,
                      source: {
                        type: 'base64' as const,
                        media_type: picture.mediaType,
                        data: picture.base64,
                      },
                    })),
                    { type: 'text' as const, text: request.message },
                  ],
          },
        ],
        // Claude Opus 5.5 always thinks, and how deeply follows from the effort.
        output_config: { effort: request.effort, format: zodOutputFormat(request.schema) },
        ...(options.inferenceGeo === undefined ? {} : { inference_geo: options.inferenceGeo }),
      });

      return {
        model: response.model,
        stop:
          response.stop_reason === 'refusal'
            ? 'refusal'
            : response.stop_reason === 'max_tokens'
              ? 'max_tokens'
              : 'end',
        output: response.parsed_output,
        tokens: tokensOf(response.usage),
      };
    },

    async converse(request): Promise<ChatAnswer> {
      const response = await client.messages.create({
        model: request.model,
        max_tokens: request.maxOutputTokens,
        // The same system prompt and tools for the whole conversation (ADR 0056), and so cached.
        system: [{ type: 'text', text: request.instructions }],
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.inputSchema as Anthropic.Tool.InputSchema,
        })),
        messages: messagesOf(request.turns),
        cache_control: { type: 'ephemeral' },
        // Claude Opus 5.5 always thinks, and how deeply follows from the effort.
        output_config: { effort: request.effort },
        ...(options.inferenceGeo === undefined ? {} : { inference_geo: options.inferenceGeo }),
      });
      return {
        model: response.model,
        stop:
          response.stop_reason === 'tool_use'
            ? 'tool_use'
            : response.stop_reason === 'refusal'
              ? 'refusal'
              : response.stop_reason === 'max_tokens'
                ? 'max_tokens'
                : 'end',
        blocks: response.content.flatMap((block): ChatBlock[] => {
          if (block.type === 'text') return [{ type: 'text', text: block.text }];
          if (block.type === 'tool_use') {
            return [{ type: 'tool_use', id: block.id, name: block.name, input: block.input }];
          }
          return [];
        }),
        // Kept as written, thinking and all, and sent back unchanged in the next request.
        content: JSON.stringify(response.content),
        tokens: tokensOf(response.usage),
      };
    },
  };
}

function tokensOf(usage: Anthropic.Usage): ModelAnswer['tokens'] {
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    cacheWrite: usage.cache_creation_input_tokens ?? 0,
  };
}

/**
 * The turns as the API takes them. An answer goes back exactly as the model
 * wrote it; results go back as the user's turn. Two turns of the person's side
 * in a row (a question after one that got no answer) are sent as one.
 */
function messagesOf(turns: readonly ChatTurn[]): Anthropic.MessageParam[] {
  const messages: Anthropic.MessageParam[] = [];
  const add = (role: 'user' | 'assistant', content: Anthropic.ContentBlockParam[]) => {
    const last = messages.at(-1);
    if (last?.role === role && Array.isArray(last.content)) last.content.push(...content);
    else messages.push({ role, content });
  };
  for (const turn of turns) {
    switch (turn.role) {
      case 'question':
        add('user', [{ type: 'text', text: turn.text }]);
        break;
      case 'answer':
        add('assistant', JSON.parse(turn.content) as Anthropic.ContentBlockParam[]);
        break;
      case 'results':
        add(
          'user',
          turn.results.map((result) => ({
            type: 'tool_result' as const,
            tool_use_id: result.toolUseId,
            content: result.content,
            is_error: result.isError,
          })),
        );
        break;
    }
  }
  return messages;
}
