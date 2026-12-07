// Traces of the assistant's runs (AI-4, docs/decisions/0020). With both Langfuse keys set, each run
// is sent to Langfuse as one trace: the graph, every model round and every tool call, tagged with
// the token's user, conversation text included. This is the one place that text leaves the server.
// Without the keys nothing here is built, so nothing is recorded or sent.
import type { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import { CallbackHandler } from '@langfuse/langchain';
import { isLangfuseSpan, LangfuseSpanProcessor } from '@langfuse/otel';
import { context, propagation, trace } from '@opentelemetry/api';
import { NodeTracerProvider, type SpanExporter } from '@opentelemetry/sdk-trace-node';
import type { AppConfig } from '../config';
import type { Asker } from './chat';

export type Tracing = {
  /**
   * The callbacks that record one run of `asker`'s as one trace; by default grouped as the
   * assistant's conversation (`user:<id>`) and tagged `banking-assistant`.
   */
  handlersFor(asker: Asker, run?: { sessionId?: string; tags?: string[] }): BaseCallbackHandler[];
  /** Sends what is still waiting. */
  flush(): Promise<void>;
  /** Sends what is still waiting and stops recording. */
  close(): Promise<void>;
};

/**
 * Langfuse tracing when its settings are set, else none. Langfuse's processor stamps every span
 * with the run's user; `exporter` replaces only the last step, the one that sends to Langfuse:
 * tests pass one that keeps the spans in memory, so they never send anything.
 */
export function startTracing(
  settings: AppConfig['tracing'],
  exporter?: SpanExporter,
): Tracing | undefined {
  if (!settings) return undefined;
  const provider = new NodeTracerProvider({
    spanProcessors: [
      new LangfuseSpanProcessor({
        publicKey: settings.publicKey,
        secretKey: settings.secretKey,
        baseUrl: settings.baseUrl,
        // Only the runs' own spans. Langfuse's default also exports any span with GenAI
        // attributes, and @anthropic-ai/sdk records one per API call once a tracer provider is
        // registered: each model call would show twice, once as a trace with no user.
        shouldExportSpan: ({ otelSpan }) => isLangfuseSpan(otelSpan),
        ...(exporter && { exporter }),
      }),
    ],
  });
  // Langfuse's handler records through the process's tracer provider, one per process, and
  // carries the user's id to every span of the run in the async context, which register() keeps.
  provider.register();
  return {
    handlersFor: (asker, run = {}) => [
      new CallbackHandler({
        userId: asker.userId,
        // One user, one conversation (AI-3): Langfuse groups its runs as one session.
        sessionId: run.sessionId ?? `user:${asker.userId}`,
        tags: run.tags ?? ['banking-assistant'],
      }),
    ],
    flush: () => provider.forceFlush(),
    async close() {
      await provider.shutdown();
      trace.disable();
      context.disable();
      propagation.disable();
    },
  };
}
