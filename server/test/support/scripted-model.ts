// A chat model that plays a script, one turn per call, for the assistant's tests (docs/decisions/
// 0020). It keeps the messages of every call, so a test can see what the tools gave the model.
// No call leaves the process.
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';

export type ToolRequest = { name: string; args: Record<string, unknown> };

/** One call's behaviour. */
export type Turn =
  /** Words, streamed one at a time; with `thenFail`, a failure after them. */
  | { say: string; thenFail?: true }
  /** Tool calls, in one reply. */
  | { call: ToolRequest[] }
  /** A failure before any word, as a provider error with a status. */
  | { fail: true }
  /** Silence until the call is abandoned. */
  | { stall: true };

/** A provider error, its message echoing what must never reach a log. */
export class ProviderError extends Error {
  readonly status = 529;
  constructor(echo: string) {
    super(`overloaded: ${echo}`);
    this.name = 'ProviderError';
  }
}

export class ScriptedChatModel extends BaseChatModel {
  /** The messages each call received, in call order. */
  readonly seen: BaseMessage[][] = [];

  constructor(
    private readonly turns: Turn[],
    /** Text a failure's message echoes, such as the key and the question. */
    private readonly echo = '',
  ) {
    super({});
  }

  _llmType(): string {
    return 'scripted';
  }

  /** The names of the tools the model was last offered. */
  bound: string[] = [];

  /** The script decides which tools are called; only the offered names are kept. */
  override bindTools(tools: { name: string }[]): this {
    this.bound = tools.map(({ name }) => name);
    return this;
  }

  _generate(): Promise<ChatResult> {
    return Promise.reject(new Error('The scripted model only streams'));
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    options: this['ParsedCallOptions'],
    // As real chat models do, each piece is also reported to the callbacks, which is how the
    // graph's message stream sees the words while a node is still running.
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    this.seen.push([...messages]);
    const turn = this.turns[this.seen.length - 1];
    if (!turn) throw new Error(`The script has no turn ${this.seen.length}`);
    if ('fail' in turn) throw new ProviderError(this.echo);
    if ('stall' in turn) {
      await new Promise<never>((_, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('abandoned')));
      });
    }
    if ('call' in turn) {
      const tool_call_chunks = turn.call.map((request, index) => ({
        type: 'tool_call_chunk' as const,
        id: `call_${this.seen.length}_${index}`,
        name: request.name,
        args: JSON.stringify(request.args),
        index,
      }));
      yield new ChatGenerationChunk({
        text: '',
        message: new AIMessageChunk({ content: '', tool_call_chunks }),
      });
      return;
    }
    if ('say' in turn) {
      for (const word of turn.say.split(/(?<= )/)) {
        const chunk = new ChatGenerationChunk({
          text: word,
          message: new AIMessageChunk({ content: word }),
        });
        yield chunk;
        await runManager?.handleLLMNewToken(word, undefined, undefined, undefined, undefined, {
          chunk,
        });
      }
      if (turn.thenFail) throw new ProviderError(this.echo);
    }
  }
}
