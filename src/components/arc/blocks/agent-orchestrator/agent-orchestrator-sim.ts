/**
 * The built in run hook: a scripted, local simulation of a lead agent fanning a goal out to worker lanes.
 * Nothing leaves the browser. Replace it with your own `run` hook that yields the same events from your orchestrator.
 */
import {
  fallbackScript, samplePlanUsage, samplePrices, sampleScripts, sampleSummary, sampleSummaryUsage,
  type OrchestratorEvent, type OrchestratorSubtask,
} from "./agent-orchestrator-data";

export interface OrchestratorRunContext {
  goal: string;
  /** The plan passed to the component, if any. A real orchestrator may write its own. */
  plan: OrchestratorSubtask[];
  workers: { id: string; name: string }[];
  /** The current concurrency limit. Read it before each dispatch; people can change it during a run. */
  concurrency: () => number;
  /** Aborted when someone presses Stop, starts again, or the component unmounts. */
  signal: AbortSignal;
}

/** A run hook yields orchestration events. An async generator is the simplest way to write one. */
export type OrchestratorRun = (context: OrchestratorRunContext) => AsyncIterable<OrchestratorEvent>;

/** How long a dispatch or return pulse takes to travel a connector. The simulation waits for it, so cause comes before effect. */
export const PULSE_MS = 460;

const RETRY_MS = 2000;

class Stopped extends Error {}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new Stopped()); return; }
    const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
    function stop() { clearTimeout(timer); reject(new Stopped()); }
    signal.addEventListener("abort", stop, { once: true });
  });
}

/** A small async queue: the scheduler pushes from many timers, the component pulls one event at a time. */
function channel<T>() {
  const items: T[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  const flush = () => { const resume = wake; wake = null; resume?.(); };
  return {
    push(item: T) { if (!closed) { items.push(item); flush(); } },
    close() { closed = true; flush(); },
    async *[Symbol.asyncIterator]() {
      while (true) {
        if (items.length) { yield items.shift()!; continue; }
        if (closed) return;
        await new Promise<void>(resolve => { wake = resolve; });
      }
    },
  };
}

const costOf = (price: { input: number; output: number }, input: number, output: number) => (input * price.input + output * price.output) / 1e6;

/** Splits text into a few bursts, the way a model's tokens arrive over the network. The component smooths them into a steady stream. */
function bursts(text: string, size = 48) {
  const words = text.match(/\S+\s*/g) ?? [];
  const parts: string[] = [];
  let current = "";
  for (const word of words) {
    current += word;
    if (current.length >= size) { parts.push(current); current = ""; }
  }
  if (current) parts.push(current);
  return parts;
}

export const simulateOrchestration: OrchestratorRun = ({ plan, workers, concurrency, signal }) => {
  const events = channel<OrchestratorEvent>();
  const emit = (event: OrchestratorEvent) => { if (!signal.aborted) events.push(event); };
  const wait = (ms: number) => sleep(ms, signal);
  const lead = samplePrices.opus!;
  const workerFor = (subtask: OrchestratorSubtask, index: number) => subtask.workerId ?? workers[index]?.id ?? "";

  async function runLane(subtask: OrchestratorSubtask, index: number) {
    const script = sampleScripts[subtask.id] ?? fallbackScript;
    const price = samplePrices[workerFor(subtask, index)] ?? { input: 1, output: 5 };
    const id = subtask.id;
    await wait(PULSE_MS);
    let attempt = 1;
    for (const step of script.steps) {
      let failing = Boolean(step.failsWith);
      while (true) {
        emit({ type: "tool", subtaskId: id, tool: step.tool, target: step.target });
        const slices = 4;
        let failed = false;
        for (let slice = 0; slice < slices; slice++) {
          await wait(step.ms / slices);
          if (failing && slice === 2) {
            emit({ type: "usage", subtaskId: id, tokens: Math.round(step.input * .3), cost: costOf(price, step.input * .3, 0) });
            emit({ type: "error", subtaskId: id, message: step.failsWith!, retryInMs: RETRY_MS });
            failed = true;
            break;
          }
          const input = step.input / slices, output = step.outputTokens / slices;
          emit({ type: "usage", subtaskId: id, tokens: Math.round(input + output), cost: costOf(price, input, output) });
          if (slice === 0) for (const [part, delta] of bursts(step.output).entries()) emit({ type: "output", subtaskId: id, delta, newLine: part === 0 });
        }
        if (!failed) { emit({ type: "toolResult", subtaskId: id, detail: step.detail }); break; }
        await wait(RETRY_MS);
        attempt += 1;
        failing = false;
        emit({ type: "retry", subtaskId: id, attempt });
      }
    }
    emit({ type: "result", subtaskId: id, text: script.result });
  }

  async function drive() {
    // Planning: a short think, then the subtasks land one by one.
    await wait(520);
    for (const [index, subtask] of plan.entries()) {
      emit({ type: "plan", subtask: { ...subtask, workerId: workerFor(subtask, index) } });
      const share = 1 / plan.length;
      emit({ type: "usage", tokens: Math.round((samplePlanUsage.input + samplePlanUsage.output) * share), cost: costOf(lead, samplePlanUsage.input * share, samplePlanUsage.output * share) });
      await wait(index === plan.length - 1 ? 360 : 230);
    }

    // Fan out: dispatch while there is a free slot. The limit is read live, so raising it releases queued lanes at once.
    const queue = plan.map((subtask, index) => ({ subtask, index }));
    const lanes: Promise<void>[] = [];
    let active = 0;
    let nudge: () => void = () => {};
    while (queue.length || active) {
      if (queue.length && active < Math.max(1, concurrency())) {
        const { subtask, index } = queue.shift()!;
        active += 1;
        emit({ type: "dispatch", subtaskId: subtask.id });
        lanes.push(runLane(subtask, index).catch(() => {}).finally(() => { active -= 1; nudge(); }));
        await wait(110);
        continue;
      }
      await Promise.race([new Promise<void>(resolve => { nudge = resolve; }), wait(150)]);
    }
    await Promise.all(lanes);
    if (signal.aborted) return;

    // Fan in: wait for the last return pulse to land, then stream the synthesis.
    await wait(PULSE_MS + 140);
    const parts = bursts(sampleSummary, 36);
    for (const [index, delta] of parts.entries()) {
      emit({ type: "summary", delta });
      const share = 1 / parts.length;
      emit({ type: "usage", tokens: Math.round((sampleSummaryUsage.input + sampleSummaryUsage.output) * share), cost: costOf(lead, sampleSummaryUsage.input * share, sampleSummaryUsage.output * share) });
      if (index < parts.length - 1) await wait(70);
    }
    emit({ type: "done" });
  }

  drive().catch(() => {}).finally(() => events.close());
  return events;
};
