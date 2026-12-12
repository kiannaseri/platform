import type { AnalysisMode, AnalysisRun, AutomatedAnalysisBundle, DataChangeEvent } from "./analysisTypes";
import type { AnalysisRunRepository } from "./analysisStore";

export interface AnalysisEngine {
  generate(event: DataChangeEvent): Promise<{ bundle: AutomatedAnalysisBundle; mode: AnalysisMode }>;
}

interface AnalysisAgentOptions {
  currentDataVersion?: () => string | null;
  repository: AnalysisRunRepository;
  engine: AnalysisEngine;
  id?: () => string;
  now?: () => string;
  onStart?: (event: DataChangeEvent, run: AnalysisRun) => void | Promise<void>;
  onComplete?: (event: DataChangeEvent, run: AnalysisRun) => void | Promise<void>;
  onError?: (event: DataChangeEvent, run: AnalysisRun) => void | Promise<void>;
}

export interface AnalysisAgent {
  enqueue(event: DataChangeEvent): AnalysisRun;
  whenIdle(): Promise<void>;
  resume(): void;
}

const SAFE_FAILURE_MESSAGE = "تحلیل خودکار داده کامل نشد.";

export function createAnalysisAgent(options: AnalysisAgentOptions): AnalysisAgent {
  const now = options.now ?? (() => new Date().toISOString());
  let tail: Promise<void> = Promise.resolve();

  function process(pending: AnalysisRun, event: DataChangeEvent): void {
    tail = tail.catch(() => undefined).then(async () => {
      const running = options.repository.markRunning(pending.id, now());
      try {
        await options.onStart?.(event, running);
        if (event.dataVersion && options.currentDataVersion && event.dataVersion !== options.currentDataVersion()) throw new Error("obsolete-analysis-version");
        const result = await options.engine.generate(event);
        if (event.dataVersion && options.currentDataVersion && event.dataVersion !== options.currentDataVersion()) throw new Error("obsolete-analysis-version");
        const completed = options.repository.complete(pending.id, result.bundle, result.mode, now());
        await options.onComplete?.(event, completed);
      } catch (error) {
        console.error(`[analysis-agent] run ${pending.id} failed`, error);
        const failed = options.repository.fail(pending.id, SAFE_FAILURE_MESSAGE, now());
        await options.onError?.(event, failed);
      }
    });
  }
  function enqueue(event: DataChangeEvent): AnalysisRun {
    const pending = options.repository.createPending(event, { id: options.id?.(), createdAt: now() });
    process(pending, event);
    return pending;
  }
  return { enqueue, whenIdle: () => tail, resume() { for (const run of options.repository.interrupted()) process(run, { source: run.source, actor: run.actor, datasets: run.datasets, dataVersion: run.dataVersion }); } };
}
