"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, FileText, RotateCcw, Square } from "lucide-react";
import { Button } from "../../button/button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { chunkWords, simulateReply, suggestions } from "./agent-builder-data";
import type { AgentConfig, AgentModel, AgentTool, TestReply, ToolCall } from "./agent-builder-data";
import styles from "./agent-builder.module.css";
import { motionTokens } from "../../lib/motion-tokens";

type AgentPhase = "thinking" | "tools" | "streaming" | "done" | "stopped" | "error";
type Turn =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "agent"; phase: AgentPhase; calls: (ToolCall & { done: boolean })[]; chunks: string[]; meta?: string };

export interface AgentTestProps {
  config: AgentConfig;
  model?: AgentModel;
  tools: AgentTool[];
  active: boolean;
  reduced: boolean;
  avatar: ReactNode;
  onSend?: (message: string, config: AgentConfig, signal: AbortSignal) => Promise<TestReply>;
  announce: (message: string) => void;
}

const fade = { duration: motionTokens.duration.fast, ease: [0.22, 1, 0.36, 1] } as const;
const swapIn = { opacity: 0, y: 2 };
const swapOut = { opacity: 0, transition: { duration: motionTokens.duration.instant } };

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

/** The Test view: a compact chat that answers with the configured model and tools. Replies are simulated unless onSend is passed. */
export function AgentTest({ config, model, tools, active, reduced, avatar, onSend, announce }: AgentTestProps) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const configRef = useRef(config);
  useLayoutEffect(() => { configRef.current = config; }, [config]);

  const patchLast = useCallback((patch: (turn: Extract<Turn, { role: "agent" }>) => Extract<Turn, { role: "agent" }>) => {
    setTurns(list => {
      const last = list[list.length - 1];
      if (!last || last.role !== "agent") return list;
      return [...list.slice(0, -1), patch(last)];
    });
  }, []);

  const stop = useCallback(() => {
    if (!controller.current) return;
    controller.current.abort();
    controller.current = null;
    setRunning(false);
    patchLast(turn => (turn.phase === "done" ? turn : { ...turn, phase: "stopped", meta: "Stopped" }));
  }, [patchLast]);

  // Leaving the Test view stops a reply in flight.
  useEffect(() => { if (!active) stop(); }, [active, stop]);
  useEffect(() => () => controller.current?.abort(), []);

  const send = useCallback(async (message: string) => {
    const text = message.trim();
    if (!text) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const { signal } = abort;
    const started = performance.now();
    setDraft("");
    setRunning(true);
    setTurns(list => [...list, { id: nextId.current++, role: "user", text }, { id: nextId.current++, role: "agent", phase: "thinking", calls: [], chunks: [] }]);
    try {
      const snapshot = configRef.current;
      const [reply] = await Promise.all([
        onSend ? onSend(text, snapshot, signal) : Promise.resolve(simulateReply(text, snapshot)),
        wait(reduced ? 200 : 700, signal),
      ]);
      for (const call of reply.calls ?? []) {
        patchLast(turn => ({ ...turn, phase: "tools", calls: [...turn.calls, { ...call, done: false }] }));
        await wait(reduced ? 120 : 460, signal);
        patchLast(turn => ({ ...turn, calls: turn.calls.map((item, index) => (index === turn.calls.length - 1 ? { ...item, done: true } : item)) }));
        await wait(80, signal);
      }
      const chunks = chunkWords(reply.text);
      if (reduced) {
        patchLast(turn => ({ ...turn, phase: "streaming", chunks: [reply.text] }));
      } else {
        for (const chunk of chunks) {
          patchLast(turn => ({ ...turn, phase: "streaming", chunks: [...turn.chunks, chunk] }));
          await wait(34, signal);
        }
      }
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      patchLast(turn => ({ ...turn, phase: "done", meta: `${model?.name ?? "Model"} · ${seconds}s` }));
      const used = reply.calls?.length ?? 0;
      announce(onSend ? `Reply ready, ${used} tool ${used === 1 ? "call" : "calls"}.` : `Simulated reply, ${used} tool ${used === 1 ? "call" : "calls"}. Nothing was sent.`);
    } catch (error) {
      if (signal.aborted) return;
      patchLast(turn => ({ ...turn, phase: "error", meta: "No reply" }));
      announce(error instanceof Error && error.message ? error.message : "The test reply failed.");
    } finally {
      if (controller.current === abort) { controller.current = null; setRunning(false); }
    }
  }, [announce, model?.name, onSend, patchLast, reduced]);

  const reset = () => {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
    setTurns([]);
    announce("Conversation cleared.");
    input.current?.focus();
  };

  // Follows the reply while it streams, unless the reader scrolled up.
  const pinned = useRef(true);
  useLayoutEffect(() => {
    const node = thread.current;
    if (node && pinned.current) node.scrollTop = node.scrollHeight;
  }, [turns]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (running) stop();
    else void send(draft);
  };

  const toolCount = config.tools.length;
  const fileCount = config.files.filter(file => file.status === "ready").length;
  const markFor = (id: string) => (id === "knowledge" ? <FileText aria-hidden="true" /> : tools.find(tool => tool.id === id)?.mark);

  return (
    <div className={styles.test}>
      <div className={styles.testHead}>
        <span className={styles.testMeta}>
          <span className={styles.testModel}>{model?.mark}{model?.name ?? "No model"}</span>
          <span aria-hidden="true">·</span>
          <span className={styles.nums}>{toolCount} {toolCount === 1 ? "tool" : "tools"}</span>
          <span aria-hidden="true">·</span>
          <span className={styles.nums}>{fileCount} {fileCount === 1 ? "file" : "files"}</span>
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={!turns.length} aria-label="Clear conversation">
          <RotateCcw aria-hidden="true" />Reset
        </Button>
      </div>

      <div ref={thread} className={styles.thread} onScroll={event => { const node = event.currentTarget; pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24; }}>
        {turns.length === 0 ? (
          <div className={styles.testEmpty}>
            <p className={styles.testEmptyTitle}>Try {config.name.trim() || "your agent"}</p>
            <p className={styles.testEmptyText}>Replies use the model and tools you configured. Nothing is sent.</p>
            <div className={styles.suggestions}>
              {suggestions.map(text => (
                <button key={text} type="button" className={styles.suggestion} onClick={() => void send(text)} tabIndex={active ? 0 : -1}>{text}</button>
              ))}
            </div>
          </div>
        ) : (
          <ol className={styles.turns} aria-label="Test conversation">
            {turns.map(turn => turn.role === "user" ? (
              <motion.li key={turn.id} className={styles.userTurn} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={fade}>
                <span className={styles.bubble}>{turn.text}</span>
              </motion.li>
            ) : (
              <motion.li key={turn.id} className={styles.agentTurn} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={fade} aria-busy={turn.phase === "thinking" || turn.phase === "tools" || turn.phase === "streaming"}>
                <div className={styles.agentHead}>
                  {avatar}
                  <span className={styles.agentName}>{config.name.trim() || "Agent"}</span>
                  <span className={styles.agentMeta}>
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span key={turn.meta ?? turn.phase} initial={reduced ? false : swapIn} animate={{ opacity: 1, y: 0 }} exit={swapOut} transition={{ duration: motionTokens.duration.fast, ease: [0.22, 1, 0.36, 1] }} className={turn.phase === "error" ? styles.metaError : undefined}>
                        {turn.meta ?? <TextShimmer>{turn.phase === "thinking" ? "Thinking" : turn.phase === "tools" ? "Using tools" : "Writing"}</TextShimmer>}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </div>
                {turn.calls.length > 0 && (
                  <ul className={styles.calls} aria-label="Tool calls">
                    {turn.calls.map((call, index) => (
                      <motion.li key={index} className={styles.call} data-done={call.done || undefined} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={fade}>
                        <span className={styles.callMark}>{markFor(call.tool)}</span>
                        <span className={styles.callLabel}><TextShimmer active={!call.done} duration={1.2}>{call.label}</TextShimmer></span>
                        {call.result ? <span className={styles.callResult} aria-hidden={!call.done}>{call.result}</span> : null}
                      </motion.li>
                    ))}
                  </ul>
                )}
                {turn.chunks.length > 0 && (
                  <p className={styles.reply}>
                    {turn.chunks.map((chunk, index) => (
                      <motion.span key={index} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={fade}>{chunk}</motion.span>
                    ))}
                  </p>
                )}
                {turn.phase === "error" && <p className={styles.replyError}>Couldn&apos;t get a reply. Check the model settings and try again.</p>}
              </motion.li>
            ))}
          </ol>
        )}
      </div>

      <form className={styles.composer} onSubmit={onSubmit}>
        <input
          ref={input}
          className={styles.composerInput}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          placeholder={`Message ${config.name.trim() || "your agent"}`}
          aria-label="Test message"
                   maxLength={500}
        />
        <button type="submit" className={styles.send} data-running={running || undefined} disabled={!running && !draft.trim()} aria-label={running ? "Stop reply" : "Send message"} tabIndex={active ? 0 : -1}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={running ? "stop" : "send"} className={styles.sendIcon} initial={reduced ? false : { opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8, transition: { duration: motionTokens.duration.instant } }} transition={{ duration: motionTokens.duration.fast, ease: [0.22, 1, 0.36, 1] }}>
              {running ? <Square aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
            </motion.span>
          </AnimatePresence>
        </button>
      </form>
    </div>
  );
}
