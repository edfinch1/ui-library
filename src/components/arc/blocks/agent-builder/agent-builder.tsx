"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { AlertCircle, Check, ChevronDown, CircleDot, FileText, Plus, RotateCw, X } from "lucide-react";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Switch } from "../../switch/switch";
import { AgentTest } from "./agent-builder-test";
import { defaultInstructions, fileKind, formatSize } from "./agent-builder-data";
import type { AgentConfig, AgentModel, AgentTint, AgentTool, KnowledgeFile, TestReply } from "./agent-builder-data";
import { ClaudeMark, GeminiColorMark, GmailMark, GoogleCalendarMark, LinearMark, NotionMark, OpenaiMark, SlackMark, StripeMark } from "./agent-builder-marks";
import styles from "./agent-builder.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { AgentConfig, AgentModel, AgentTint, AgentTool, KnowledgeFile, KnowledgeStatus, TestReply, ToolCall } from "./agent-builder-data";
export { simulateReply } from "./agent-builder-data";

export type AgentBuilderMode = "configure" | "test";

export interface AgentBuilderProps {
  /** Controlled config. Pair with onConfigChange. */
  config?: AgentConfig;
  /** Starting config when uncontrolled. Defaults to the Lumen billing assistant sample. */
  defaultConfig?: AgentConfig;
  onConfigChange?: (config: AgentConfig) => void;
  /** The config that is live now. Unsaved changes are measured against it. Defaults to the starting config. */
  publishedConfig?: AgentConfig;
  /** Models in the picker. Defaults to current Claude, OpenAI and Gemini models. */
  models?: AgentModel[];
  /** Tools the agent can be given. Defaults to Gmail, Slack, Linear, Notion, Google Calendar and Stripe. */
  tools?: AgentTool[];
  /** Saves and ships the config. Reject to show the error state. Simulated when left out. */
  onPublish?: (config: AgentConfig, signal: AbortSignal) => Promise<void>;
  /** Uploads one knowledge file. Call report with 0 to 1 as it goes; reject to mark the file failed. Simulated when left out. */
  onUpload?: (file: File, report: (progress: number) => void, signal: AbortSignal) => Promise<void>;
  /** Answers a test message with the current config. Simulated replies that follow the enabled tools are used when left out. */
  onSend?: (message: string, config: AgentConfig, signal: AbortSignal) => Promise<TestReply>;
  /** Published version number shown under the name. Defaults to 12 and counts up on each publish. */
  version?: number;
  /** Short line under the name, such as the workspace. Defaults to "Lumen support". */
  workspace?: string;
  /** Instruction length limit. Defaults to 2000. */
  maxInstructions?: number;
  /** Accepted knowledge file types for the file picker. */
  accept?: string;
  mode?: AgentBuilderMode;
  defaultMode?: AgentBuilderMode;
  onModeChange?: (mode: AgentBuilderMode) => void;
  className?: string;
}

const MB = 1024 * 1024;

export const defaultModels: AgentModel[] = [
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", note: "Balanced", mark: <ClaudeMark className={styles.claude} /> },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", note: "Most capable", mark: <ClaudeMark className={styles.claude} /> },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", note: "Fastest", mark: <ClaudeMark className={styles.claude} /> },
  { id: "gpt-6-1-sol", name: "GPT-6.1 Sol", note: "OpenAI", mark: <OpenaiMark /> },
  { id: "gemini-4-argon", name: "Gemini 4 Argon", note: "Google", mark: <GeminiColorMark /> },
];

export const defaultTools: AgentTool[] = [
  { id: "gmail", name: "Gmail", description: "Read threads and draft replies", mark: <GmailMark /> },
  { id: "slack", name: "Slack", description: "Post in #support-escalations", mark: <SlackMark /> },
  { id: "linear", name: "Linear", description: "Create and update issues", mark: <LinearMark /> },
  { id: "notion", name: "Notion", description: "Search the help center", mark: <NotionMark /> },
  { id: "calendar", name: "Google Calendar", description: "Book calls with the sales team", mark: <GoogleCalendarMark /> },
  { id: "stripe", name: "Stripe", description: "Look up customers and charges", mark: <StripeMark /> },
];

const sampleFiles: KnowledgeFile[] = [
  { id: "refund-policy", name: "Refund policy 2026.pdf", size: 248 * 1024, status: "ready" },
  { id: "pricing", name: "Plans and pricing, October 2026.md", size: 36 * 1024, status: "ready" },
  { id: "macros", name: "Support macros.csv", size: 1.4 * MB, status: "uploading", progress: 0 },
];

export const sampleAgentConfig: AgentConfig = {
  name: "Billing assistant",
  tint: 1,
  modelId: "claude-sonnet-5-5",
  instructions: defaultInstructions,
  tools: ["gmail", "slack", "linear", "notion", "stripe"],
  files: sampleFiles,
};

/** What counts toward unsaved changes: files still uploading or failed are not part of the agent yet. */
function signature(config: AgentConfig) {
  return JSON.stringify([config.name.trim(), config.tint, config.modelId, config.instructions.trim(), [...config.tools].sort(), config.files.filter(file => file.status === "ready").map(file => file.id)]);
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

/** Simulated upload: uneven steps like a real network, about 1.6s per MB with a floor. */
async function simulateUpload(size: number, report: (progress: number) => void, signal: AbortSignal) {
  if (size > 20 * MB) { await wait(500, signal); throw new Error("Over the 20 MB limit"); }
  const steps = 14;
  for (let step = 1; step <= steps; step += 1) {
    await wait(70 + ((step * 37) % 90), signal);
    report(Math.min(1, step / steps + ((step * 13) % 5) / 100));
  }
  report(1);
}

const swap = {
  initial: { opacity: 0, y: 2 },
  animate: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease: motionTokens.ease.standard } },
  exit: { opacity: 0, transition: { duration: motionTokens.duration.instant } },
} as const;

/** The agent's mark next to its replies in the Test view. */
function Avatar({ name, tint }: { name: string; tint: AgentTint }) {
  return <span className={styles.avatar} data-tint={tint} aria-hidden="true">{(name.trim()[0] ?? "A").toUpperCase()}</span>;
}

/** Configure an AI agent in one card: name, model, instructions, tools and knowledge, with a Test view that answers using that setup. */
export function AgentBuilder({
  config: controlled,
  defaultConfig,
  onConfigChange,
  publishedConfig,
  models = defaultModels,
  tools = defaultTools,
  onPublish,
  onUpload,
  onSend,
  version: versionProp = 12,
  workspace = "Lumen support",
  maxInstructions = 2000,
  accept = ".pdf,.md,.txt,.csv,.docx,.html",
  mode: modeProp,
  defaultMode = "configure",
  onModeChange,
  className,
}: AgentBuilderProps) {
  const reduced = Boolean(useReducedMotion());
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const inView = useInView(root, { margin: "0px 0px -10% 0px" });
  const demo = !controlled && !defaultConfig && !onUpload;

  const [internal, setInternal] = useState<AgentConfig>(() => defaultConfig ?? sampleAgentConfig);
  const config = controlled ?? internal;
  const configRef = useRef(config);
  useLayoutEffect(() => { configRef.current = config; }, [config]);
  const update = useCallback((next: AgentConfig | ((current: AgentConfig) => AgentConfig)) => {
    const value = typeof next === "function" ? next(configRef.current) : next;
    configRef.current = value;
    if (!controlled) setInternal(value);
    onConfigChange?.(value);
  }, [controlled, onConfigChange]);

  // The live signature and version follow their props when those change, and move forward on each publish.
  const [liveState, setLiveState] = useState(() => ({ source: publishedConfig, sig: signature(publishedConfig ?? defaultConfig ?? { ...sampleAgentConfig, files: sampleFiles.filter(file => file.status === "ready") }) }));
  if (publishedConfig && publishedConfig !== liveState.source) setLiveState({ source: publishedConfig, sig: signature(publishedConfig) });
  const live = liveState.sig;
  const [versionState, setVersionState] = useState({ prop: versionProp, value: versionProp });
  if (versionProp !== versionState.prop) setVersionState({ prop: versionProp, value: versionProp });
  const version = versionState.value;
  const [publish, setPublish] = useState<"idle" | "publishing" | "error">("idle");
  const [failedAt, setFailedAt] = useState<string | null>(null);
  const [mode, setMode] = useState<AgentBuilderMode>(modeProp ?? defaultMode);
  const currentMode = modeProp ?? mode;
  const nameAtFocus = useRef("");
  const [notice, setNotice] = useState("");
  const announce = useCallback((message: string) => setNotice(message), []);

  const dirty = signature(config) !== live;
  const missing = !config.name.trim() ? "Add a name to publish" : !config.instructions.trim() ? "Add instructions to publish" : !config.modelId ? "Choose a model to publish" : null;
  const model = models.find(item => item.id === config.modelId);

  // Uploads: one controller per file, so removing a file cancels its upload.
  const uploads = useRef(new Map<string, AbortController>());
  const sources = useRef(new Map<string, File>());
  useEffect(() => { const map = uploads.current; return () => map.forEach(controller => controller.abort()); }, []);

  const patchFile = useCallback((fileId: string, patch: Partial<KnowledgeFile>) => {
    update(current => ({ ...current, files: current.files.map(file => (file.id === fileId ? { ...file, ...patch } : file)) }));
  }, [update]);

  const runUpload = useCallback(async (fileId: string, size: number, file?: File) => {
    uploads.current.get(fileId)?.abort();
    const controller = new AbortController();
    uploads.current.set(fileId, controller);
    patchFile(fileId, { status: "uploading", progress: 0, error: undefined });
    let last = 0;
    const report = (progress: number) => {
      const next = Math.max(last, Math.min(1, progress));
      if (next - last < 0.01 && next < 1) return;
      last = next;
      patchFile(fileId, { progress: next });
    };
    try {
      if (onUpload && file) await onUpload(file, report, controller.signal);
      else await simulateUpload(size, report, controller.signal);
      if (controller.signal.aborted) return;
      patchFile(fileId, { status: "ready", progress: 1 });
      const name = configRef.current.files.find(item => item.id === fileId)?.name ?? "File";
      announce(onUpload ? `${name} uploaded.` : `${name} added. Simulated, nothing was uploaded.`);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error && error.message ? error.message : "Upload failed";
      patchFile(fileId, { status: "error", error: message });
      announce(`Upload failed. ${message}.`);
    } finally {
      if (uploads.current.get(fileId) === controller) uploads.current.delete(fileId);
    }
  }, [announce, onUpload, patchFile]);

  // The sample's third file finishes uploading once the card is on screen, so the demo shows progress and the unsaved state.
  const demoStarted = useRef(false);
  useEffect(() => {
    if (!demo || !inView || demoStarted.current) return;
    const pending = configRef.current.files.find(file => file.id === "macros" && file.status === "uploading");
    if (!pending) return;
    demoStarted.current = true;
    const timer = window.setTimeout(() => void runUpload(pending.id, pending.size), 500);
    return () => window.clearTimeout(timer);
  }, [demo, inView, runUpload]);

  const picker = useRef<HTMLInputElement>(null);
  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    const added = Array.from(list).map(file => ({ file, entry: { id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`, name: file.name, size: file.size, status: "uploading" as const, progress: 0 } }));
    update(current => ({ ...current, files: [...current.files, ...added.map(item => item.entry)] }));
    added.forEach(({ file, entry }) => { sources.current.set(entry.id, file); void runUpload(entry.id, entry.size, file); });
  };
  const removeFile = (file: KnowledgeFile) => {
    uploads.current.get(file.id)?.abort();
    uploads.current.delete(file.id);
    sources.current.delete(file.id);
    update(current => ({ ...current, files: current.files.filter(item => item.id !== file.id) }));
    announce(file.status === "uploading" ? `Upload of ${file.name} canceled.` : `${file.name} removed.`);
  };

  const toggleTool = (toolId: string, on: boolean) => {
    update(current => ({ ...current, tools: on ? [...current.tools.filter(item => item !== toolId), toolId] : current.tools.filter(item => item !== toolId) }));
  };

  const publishController = useRef<AbortController | null>(null);
  useEffect(() => () => publishController.current?.abort(), []);
  const runPublish = async () => {
    if (!dirty || missing || publish === "publishing") return;
    publishController.current?.abort();
    const controller = new AbortController();
    publishController.current = controller;
    const snapshot = configRef.current;
    setPublish("publishing");
    try {
      if (onPublish) await onPublish(snapshot, controller.signal);
      else await wait(900, controller.signal);
      if (controller.signal.aborted) return;
      setLiveState(state => ({ ...state, sig: signature(snapshot) }));
      setVersionState(state => ({ ...state, value: state.value + 1 }));
      setPublish("idle");
      announce(onPublish ? `Published version ${version + 1}.` : `Published version ${version + 1}. Simulated, nothing was deployed.`);
    } catch (error) {
      if (controller.signal.aborted) return;
      setPublish("error");
      setFailedAt(signature(snapshot));
      announce(error instanceof Error && error.message ? `Couldn't publish. ${error.message}` : "Couldn't publish. Try again.");
    }
  };
  // Editing after a failed publish clears the error.
  const failed = publish === "error" && failedAt === signature(config);

  const changeMode = (next: string) => {
    const value = next as AgentBuilderMode;
    if (!modeProp) setMode(value);
    onModeChange?.(value);
  };

  const status = useMemo((): { key: string; icon: ReactNode; label: string; tone: "muted" | "warning" | "danger" | "success" } => {
    if (publish === "publishing") return { key: "publishing", icon: <CircleDot aria-hidden="true" />, label: "Publishing", tone: "muted" };
    if (failed) return { key: "error", icon: <AlertCircle aria-hidden="true" />, label: "Couldn't publish. Try again", tone: "danger" };
    if (dirty && missing) return { key: `missing-${missing}`, icon: <AlertCircle aria-hidden="true" />, label: missing, tone: "warning" };
    if (dirty) return { key: "dirty", icon: <CircleDot aria-hidden="true" />, label: "Unsaved changes", tone: "warning" };
    return { key: `saved-${version}`, icon: <Check aria-hidden="true" />, label: "All changes published", tone: "success" };
  }, [dirty, failed, missing, publish, version]);

  const count = config.instructions.length;
  const near = count > maxInstructions * 0.9;
  const enabled = config.tools.filter(toolId => tools.some(tool => tool.id === toolId)).length;
  const avatarSmall = <Avatar name={config.name} tint={config.tint} />;

  return (
    <div className={styles.root}>
    <section ref={root} className={[styles.card, className].filter(Boolean).join(" ")} aria-labelledby={`${id}-name-label`}>
      <header className={styles.head}>
        <div className={styles.identity}>
          <label id={`${id}-name-label`} htmlFor={`${id}-title`} className={styles.srOnly}>Agent name</label>
          {/* The sizer mirrors the text, so the field hugs the name instead of reading as a full width input. */}
          <span className={styles.nameField}>
            <span className={styles.nameSizer} aria-hidden="true">{config.name || "Untitled agent"}</span>
            <input
              id={`${id}-title`}
              className={styles.nameInput}
              value={config.name}
              onChange={event => update(current => ({ ...current, name: event.target.value }))}
              onFocus={event => { nameAtFocus.current = event.currentTarget.value; }}
              onKeyDown={event => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") { update(current => ({ ...current, name: nameAtFocus.current })); event.currentTarget.blur(); }
              }}
              placeholder="Untitled agent"
              maxLength={40}
              spellCheck={false}
              autoComplete="off"
              data-1p-ignore=""
              data-lpignore="true"
              data-bwignore=""
              data-form-type="other"
            />
          </span>
          <span className={styles.identityMeta}>
            <span className={styles.truncate}>{workspace}</span>
            <span aria-hidden="true">·</span>
            <span className={styles.versionSlot}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={version} className={styles.nums} {...(reduced ? {} : swap)}>v{version}</motion.span>
              </AnimatePresence>
            </span>
          </span>
        </div>
        <SegmentedControl
          className={styles.modeSwitch}
          label="Agent builder view"
          value={currentMode}
          onValueChange={changeMode}
          options={[{ value: "configure", label: "Configure" }, { value: "test", label: "Test" }]}
        />
      </header>

      <div className={styles.body}>
        <motion.div
          className={styles.configure}
          initial={false}
          animate={{ opacity: currentMode === "configure" ? 1 : 0 }}
          transition={reduced ? { duration: 0 } : { duration: currentMode === "configure" ? motionTokens.duration.fast : motionTokens.duration.instant }}
          inert={currentMode !== "configure"}
          aria-hidden={currentMode !== "configure"}
        >
          <div className={styles.modelRow}>
            <div className={styles.rowText}>
              <span className={styles.sectionTitle} id={`${id}-model`}>Model</span>
              <span className={styles.metaText}>Answers every conversation</span>
            </div>
            <Menu.Root modal={false}>
              <Menu.Trigger className={styles.modelTrigger} aria-labelledby={`${id}-model ${id}-model-value`}>
                <span className={styles.modelMark}>{model?.mark}</span>
                <span className={styles.modelValue} id={`${id}-model-value`}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span key={model?.id ?? "none"} className={styles.truncate} {...(reduced ? {} : swap)}>{model?.name ?? "Choose a model"}</motion.span>
                  </AnimatePresence>
                </span>
                <ChevronDown className={styles.chevron} aria-hidden="true" />
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content className={styles.menu} align="end" sideOffset={6} collisionPadding={16}>
                  <Menu.RadioGroup value={config.modelId} onValueChange={value => update(current => ({ ...current, modelId: value }))}>
                    {models.map(item => (
                      <Menu.RadioItem key={item.id} value={item.id} className={styles.menuItem}>
                        <span className={styles.modelMark}>{item.mark}</span>
                        <span className={styles.menuName}>{item.name}</span>
                        {item.note ? <span className={styles.menuNote}>{item.note}</span> : null}
                        <span className={styles.menuCheck}><Menu.ItemIndicator><Check aria-hidden="true" /></Menu.ItemIndicator></span>
                      </Menu.RadioItem>
                    ))}
                  </Menu.RadioGroup>
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionHead}>
              <label className={styles.sectionTitle} htmlFor={`${id}-instructions`}>Instructions</label>
              <span className={styles.count} data-near={near || undefined} id={`${id}-count`}>
                {count.toLocaleString("en-US")} / {maxInstructions.toLocaleString("en-US")}
              </span>
            </div>
            <textarea
              id={`${id}-instructions`}
              className={styles.instructions}
              value={config.instructions}
              onChange={event => update(current => ({ ...current, instructions: event.target.value.slice(0, maxInstructions) }))}
              maxLength={maxInstructions}
              placeholder="Describe the agent's job, tone and the rules it must follow."
              aria-describedby={`${id}-count`}
              rows={5}
            />
          </div>

          <div className={styles.section}>
            <div className={styles.sectionHead}>
              <span className={styles.sectionTitle} id={`${id}-tools`}>Tools</span>
              <span className={`${styles.meta} ${styles.nums}`}>{enabled} of {tools.length} on</span>
            </div>
            <ul className={`${styles.list} ${styles.toolGrid}`} aria-labelledby={`${id}-tools`}>
              {tools.map(tool => {
                const on = config.tools.includes(tool.id);
                return (
                  <li key={tool.id} className={styles.row} data-off={!on || undefined}>
                    <label className={styles.rowLabel} htmlFor={`${id}-tool-${tool.id}`}>
                      <span className={styles.rowMark}>{tool.mark}</span>
                      <span className={styles.rowText}>
                        <span className={styles.rowName}>{tool.name}</span>
                        <span className={styles.metaText}>{tool.description}</span>
                      </span>
                    </label>
                    <Switch id={`${id}-tool-${tool.id}`} checked={on} onCheckedChange={value => toggleTool(tool.id, value)} aria-label={tool.name} />
                  </li>
                );
              })}
            </ul>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionHead}>
              <span className={styles.sectionTitle} id={`${id}-files`}>Knowledge</span>
              <Button type="button" variant="ghost" size="sm" className={styles.addFile} onClick={() => picker.current?.click()}>
                <Plus aria-hidden="true" />Add file
              </Button>
              <input ref={picker} type="file" multiple accept={accept} className={styles.srOnly} tabIndex={-1} aria-hidden="true" onChange={event => { addFiles(event.target.files); event.target.value = ""; }} />
            </div>
            {config.files.length === 0 ? (
              <p className={styles.empty}>No files yet. Add policies, docs or CSVs the agent can cite.</p>
            ) : (
              <ul className={styles.list} aria-labelledby={`${id}-files`}>
                <AnimatePresence initial={false}>
                  {config.files.map(file => (
                    <motion.li
                      key={file.id}
                      className={styles.fileItem}
                      initial={reduced ? false : { height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0 }}
                      transition={{ height: { ...motionTokens.spring.snappy }, opacity: { duration: motionTokens.duration.fast } }}
                    >
                      <div className={styles.row} data-status={file.status}>
                        <span className={styles.rowMark}>
                          {file.status === "error" ? <AlertCircle className={styles.fileError} aria-hidden="true" /> : <FileText aria-hidden="true" />}
                        </span>
                        <span className={styles.rowText}>
                          <span className={`${styles.rowName} ${styles.truncate}`}>{file.name}</span>
                          <FileMeta file={file} />
                        </span>
                        {file.status === "error" ? (
                          <button type="button" className={styles.iconButton} onClick={() => void runUpload(file.id, file.size, sources.current.get(file.id))} aria-label={`Retry ${file.name}`}>
                            <RotateCw aria-hidden="true" />
                          </button>
                        ) : null}
                        <button type="button" className={styles.iconButton} onClick={() => removeFile(file)} aria-label={file.status === "uploading" ? `Cancel upload of ${file.name}` : `Remove ${file.name}`}>
                          <X aria-hidden="true" />
                        </button>
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </div>
        </motion.div>

        <motion.div
          className={styles.testView}
          initial={false}
          animate={{ opacity: currentMode === "test" ? 1 : 0 }}
          transition={reduced ? { duration: 0 } : { duration: currentMode === "test" ? motionTokens.duration.fast : motionTokens.duration.instant }}
          inert={currentMode !== "test"}
          aria-hidden={currentMode !== "test"}
        >
          <AgentTest config={config} model={model} tools={tools} active={currentMode === "test"} reduced={reduced} avatar={avatarSmall} onSend={onSend} announce={announce} />
        </motion.div>
      </div>

      <footer className={styles.foot}>
        <span className={styles.status} data-tone={status.tone}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={status.key} className={styles.statusInner} {...(reduced ? {} : swap)}>
              {status.icon}
              <span className={styles.truncate}>{status.label}</span>
            </motion.span>
          </AnimatePresence>
        </span>
        <Button type="button" variant="primary" size="sm" onClick={() => void runPublish()} disabled={!dirty || Boolean(missing)} loading={publish === "publishing"}>
          Publish
        </Button>
      </footer>

      <p className={styles.srOnly} aria-live="polite">{notice}</p>
    </section>
    </div>
  );
}

function FileMeta({ file }: { file: KnowledgeFile }) {
  if (file.status === "error") return <span className={`${styles.meta} ${styles.metaError}`}>{file.error ?? "Upload failed"}</span>;
  if (file.status === "uploading") {
    const percent = Math.round((file.progress ?? 0) * 100);
    return (
      <span className={styles.meta}>
        <span className={styles.progress} role="progressbar" aria-label={`Uploading ${file.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span className={styles.progressFill} style={{ transform: `scaleX(${(file.progress ?? 0).toFixed(3)})` }} />
        </span>
        <span className={`${styles.nums} ${styles.percent}`}>{percent}%</span>
      </span>
    );
  }
  return <span className={styles.meta}><span className={styles.nums}>{formatSize(file.size)}</span><span aria-hidden="true">·</span>{fileKind(file.name)}</span>;
}

export default AgentBuilder;
