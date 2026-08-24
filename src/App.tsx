import { FileDiff, Monitor, Plus, Radio, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AttachSessionDialog } from "./components/AttachSessionDialog";
import { Composer } from "./components/Composer";
import { Inspector, type InspectorTab } from "./components/Inspector";
import { Sidebar } from "./components/Sidebar";
import { SettingsCenter } from "./components/SettingsCenter";
import { Timeline } from "./components/Timeline";
import { TopBar } from "./components/TopBar";
import { agents, initialTimeline, memories, projects, refinements, schedules as initialSchedules } from "./data/demo";
import type { AgentAdapter } from "./runtime/AgentAdapter";
import { MockAgentAdapter } from "./runtime/MockAgentAdapter";
import { PrimeRpcAdapter } from "./runtime/PrimeRpcAdapter";
import type { ExtensionUiRequest, LiveAgent, Project, RemoteTarget, ScheduleEntry, TimelineEvent } from "./types";
import {
  loadLocalProjectPath,
  loadObserveAgentId,
  loadRemoteTarget,
  migrateLegacyObserveId,
  pickInitialWorkspace,
  remoteProjectLabel,
  saveActiveWorkspace,
  saveLocalProjectPath,
  saveObserveAgentId,
  saveRemoteTarget,
  STUDIO2_REMOTE_DEFAULT,
  type WorkspaceId,
} from "./remote";

type RuntimeStatus = "disconnected" | "connecting" | "idle" | "running" | "waiting" | "error";
type SessionMode = "pending" | "new" | "observe";

const isTauri = "__TAURI_INTERNALS__" in window;

const bootRemoteTarget = isTauri ? loadRemoteTarget() : null;
if (isTauri && bootRemoteTarget) {
  migrateLegacyObserveId(bootRemoteTarget);
}
const bootLocalPath = isTauri ? loadLocalProjectPath() : "";
const bootWorkspace = isTauri ? pickInitialWorkspace(bootLocalPath, bootRemoteTarget) : null;
const bootObserveAgentId = isTauri && bootWorkspace
  ? loadObserveAgentId(bootWorkspace, bootLocalPath, bootRemoteTarget)
  : "";
const bootSessionMode: SessionMode = isTauri
  ? (bootWorkspace && bootObserveAgentId ? "observe" : bootWorkspace ? "pending" : "pending")
  : "new";

function displayError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function folderName(path: string) {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? "Local project";
}

export function App() {
  const [remoteTarget, setRemoteTarget] = useState<RemoteTarget | null>(bootRemoteTarget);
  const [localProjectPath, setLocalProjectPath] = useState(bootLocalPath);
  const [selectedProject, setSelectedProject] = useState<WorkspaceId | "dashboard">(
    isTauri ? (bootWorkspace ?? "local") : "dashboard",
  );
  const [sessionMode, setSessionMode] = useState<SessionMode>(bootSessionMode);
  const [observeAgentId, setObserveAgentId] = useState(bootObserveAgentId);
  const [observeLabel, setObserveLabel] = useState(bootObserveAgentId);
  const [showAttachDialog, setShowAttachDialog] = useState(
    isTauri && Boolean(bootWorkspace) && !bootObserveAgentId,
  );
  const [showAddWorkspaceDialog, setShowAddWorkspaceDialog] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("agents");
  const [timeline, setTimeline] = useState<TimelineEvent[]>(isTauri ? [] : initialTimeline);
  const [approvalState, setApprovalState] = useState<"pending" | "approved" | "rejected">("pending");
  const [pendingRequest, setPendingRequest] = useState<ExtensionUiRequest | null>(null);
  const [diffExpanded, setDiffExpanded] = useState(true);
  const [schedules, setSchedules] = useState<ScheduleEntry[]>(initialSchedules);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>(
    isTauri && bootWorkspace && sessionMode !== "pending" ? "connecting" : "disconnected",
  );
  const [runtimeLabel, setRuntimeLabel] = useState(isTauri ? "Prime Agent" : "Demo runtime");
  const [runtimeDetail, setRuntimeDetail] = useState(isTauri ? "Choose a workspace to connect" : "Interactive preview");
  const [taskTitle, setTaskTitle] = useState(
    isTauri
      ? (bootObserveAgentId
        ? `Live · ${bootObserveAgentId}`
        : bootWorkspace === "remote" && bootRemoteTarget
          ? remoteProjectLabel(bootRemoteTarget)
          : bootWorkspace === "local" && bootLocalPath
            ? folderName(bootLocalPath)
            : "New Prime Agent session")
      : "Fix the flaky billing tests",
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [runtimeRevision, setRuntimeRevision] = useState(0);
  const [confirmNewTask, setConfirmNewTask] = useState(false);

  const activeWorkspace = selectedProject === "local" || selectedProject === "remote" ? selectedProject : null;
  const activeRemote = activeWorkspace === "remote" ? remoteTarget : null;
  const effectiveCwd = activeRemote?.remoteCwd ?? (activeWorkspace === "local" ? localProjectPath : "");

  const projectList = useMemo<Project[]>(() => {
    if (!isTauri) return projects;
    const items: Project[] = [];
    if (remoteTarget) {
      items.push({
        id: "remote",
        name: remoteProjectLabel(remoteTarget),
        branch: `ssh ${remoteTarget.sshHost}`,
        status: activeWorkspace === "remote" ? "active" : "idle",
        path: remoteTarget.remoteCwd,
        remote: remoteTarget,
      });
    }
    if (localProjectPath) {
      items.push({
        id: "local",
        name: folderName(localProjectPath),
        branch: "this Mac",
        status: activeWorkspace === "local" ? "active" : "idle",
        path: localProjectPath,
      });
    }
    return items;
  }, [activeWorkspace, localProjectPath, remoteTarget]);

  const project = useMemo(
    () => projectList.find((item) => item.id === selectedProject) ?? projectList[0] ?? { id: "empty", name: "Choose a workspace", branch: "—", status: "idle" as const },
    [projectList, selectedProject],
  );

  const adapter = useMemo<AgentAdapter>(() => {
    if (!isTauri || !effectiveCwd || sessionMode === "pending") return new MockAgentAdapter();
    return new PrimeRpcAdapter({
      cwd: effectiveCwd,
      observeAgentId: sessionMode === "observe" ? observeAgentId : undefined,
      remote: activeRemote,
    });
  }, [activeRemote, effectiveCwd, observeAgentId, runtimeRevision, sessionMode]);

  const visibleAgents = useMemo(() => isTauri ? [{
    id: sessionMode === "observe" ? observeAgentId || "prime-agent" : "prime-agent",
    name: sessionMode === "observe" ? `Live · ${observeLabel || observeAgentId}` : "Prime Agent",
    detail: sessionMode === "observe"
      ? activeRemote
        ? `Observing ${activeRemote.sshHost} via SSH`
        : "Observing a resident worker via daemon RPC"
      : runtimeStatus === "running"
        ? "Working in the selected project"
        : runtimeStatus === "waiting"
          ? "Waiting for your response"
          : runtimeStatus === "idle"
            ? "RPC session ready"
            : "Runtime unavailable",
    status: runtimeStatus === "running" ? "live" as const : runtimeStatus === "waiting" ? "waiting" as const : "done" as const,
    depth: 0,
  }] : timeline.length > 0 ? agents : [], [activeRemote, observeAgentId, observeLabel, runtimeStatus, sessionMode, timeline.length]);

  useEffect(() => {
    if (!isTauri || !effectiveCwd || sessionMode === "pending") return;
    let disposed = false;
    const unsubscribe = adapter.subscribe((event) => {
      if (event.type === "timeline") {
        setTimeline((current) => {
          if (event.operation !== "replace") return [...current, event.event];
          const index = current.findIndex((item) => item.id === event.event.id);
          if (index < 0) return [...current, event.event];
          return current.map((item, itemIndex) => itemIndex === index ? event.event : item);
        });
      }
      if (event.type === "connected") {
        setRuntimeLabel(`Prime Agent · ${event.version}`);
        setRuntimeDetail(event.configured === false ? "RPC connected · model setup required" : sessionMode === "observe" ? "Live observer connected" : "Connected over local RPC");
        setRuntimeStatus("idle");
      }
      if (event.type === "status") setRuntimeStatus(event.value);
      if (event.type === "ui-request") {
        setPendingRequest(event.request);
        if (event.request) setApprovalState("pending");
      }
      if (event.type === "runtime-error") setRuntimeDetail(event.message);
    });
    setTimeline([]);
    setRuntimeStatus("connecting");
    setRuntimeDetail(sessionMode === "observe" ? "Attaching to live session…" : "Starting local RPC process…");
    void adapter.connect().catch((error) => {
      if (disposed) return;
      const message = displayError(error);
      setRuntimeStatus("error");
      setRuntimeDetail(message);
      setTimeline((current) => [...current, { id: `connect-error-${Date.now()}`, time: new Date().toLocaleTimeString([], { hour12: false }), type: "checkpoint", title: "Could not connect Prime Agent", detail: message, status: "failed" }]);
    });
    return () => {
      disposed = true;
      unsubscribe();
      void adapter.disconnect();
    };
  }, [adapter, effectiveCwd, sessionMode]);

  useEffect(() => {
    if (!confirmNewTask) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmNewTask(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmNewTask]);

  function switchWorkspace(
    workspace: WorkspaceId,
    context?: { localPath?: string; remote?: RemoteTarget | null },
  ) {
    const localPath = context?.localPath ?? localProjectPath;
    const remote = context?.remote !== undefined ? context.remote : remoteTarget;
    const observeId = loadObserveAgentId(workspace, localPath, remote);
    setSelectedProject(workspace);
    saveActiveWorkspace(workspace);
    if (context?.localPath !== undefined) setLocalProjectPath(context.localPath);
    if (context?.remote !== undefined) setRemoteTarget(context.remote);
    setSessionMode(observeId ? "observe" : "pending");
    setObserveAgentId(observeId);
    setObserveLabel(observeId);
    setTaskTitle(
      observeId
        ? `Live · ${observeId}`
        : workspace === "remote" && remote
          ? remoteProjectLabel(remote)
          : localPath
            ? folderName(localPath)
            : "New Prime Agent session",
    );
    setTimeline([]);
    setPendingRequest(null);
    setApprovalState("pending");
    setDiffExpanded(true);
    setShowAttachDialog(!observeId);
    setRuntimeRevision((value) => value + 1);
  }

  function beginSession(mode: SessionMode, agent?: LiveAgent) {
    if (!activeWorkspace) return;
    if (mode === "observe" && agent) {
      setSessionMode("observe");
      setObserveAgentId(agent.id);
      setObserveLabel(agent.summary || agent.id);
      setTaskTitle(agent.summary || agent.firstMessage || agent.id);
      saveObserveAgentId(activeWorkspace, localProjectPath, remoteTarget, agent.id);
    } else {
      setSessionMode("new");
      setObserveAgentId("");
      setObserveLabel("");
      setTaskTitle("New Prime Agent session");
      saveObserveAgentId(activeWorkspace, localProjectPath, remoteTarget, null);
    }
    setShowAttachDialog(false);
    setRuntimeRevision((value) => value + 1);
  }

  async function chooseProject() {
    if (!isTauri) return;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({ directory: true, multiple: false, title: "Choose a local project for Prime Agent" });
    if (typeof selected !== "string") return;
    saveLocalProjectPath(selected);
    setShowAddWorkspaceDialog(false);
    switchWorkspace("local", { localPath: selected });
  }

  async function connectStudio2Remote(target: RemoteTarget = STUDIO2_REMOTE_DEFAULT) {
    if (!isTauri) return;
    saveRemoteTarget(target);
    setShowAddWorkspaceDialog(false);
    switchWorkspace("remote", { remote: target });
  }

  const inspectorMemories = useMemo(() => {
    if (!isTauri) return memories;
    return timeline
      .filter((event) => event.meta === "goal_context" || event.title === "Goal heartbeat")
      .slice(-8)
      .map((event) => ({
        id: event.id,
        time: event.time,
        title: event.title,
        detail: event.detail ?? "",
        context: event.meta ?? "session",
      }));
  }, [isTauri, timeline]);

  const inspectorRefinements = useMemo(() => {
    if (!isTauri) return refinements;
    return timeline
      .filter((event) => event.type === "tool" || event.title.toLowerCase().includes("compact"))
      .slice(-6)
      .map((event) => ({
        id: event.id,
        time: event.time,
        type: "skill" as const,
        title: event.title,
        detail: event.detail ?? event.meta ?? "",
        additions: 0,
        removals: 0,
      }));
  }, [isTauri, timeline]);

  function openAttachDialog() {
    if (!effectiveCwd) {
      setShowAddWorkspaceDialog(true);
      return;
    }
    setShowAttachDialog(true);
  }

  function handleSelectProject(id: string) {
    if (id === "local" || id === "remote") {
      switchWorkspace(id);
    }
  }

  function toggleSchedule(id: string) {
    setSchedules((items) => items.map((item) => item.id === id ? { ...item, enabled: !item.enabled } : item));
  }

  async function handleApprove() {
    if (!pendingRequest) return;
    try {
      await adapter.approve(pendingRequest.id);
      setApprovalState("approved");
    } catch (error) {
      setRuntimeDetail(displayError(error));
    }
  }

  async function handleReject() {
    if (!pendingRequest) return;
    try {
      await adapter.reject(pendingRequest.id);
      setApprovalState("rejected");
    } catch (error) {
      setRuntimeDetail(displayError(error));
    }
  }

  async function handleRespond(value: string) {
    if (!pendingRequest) return;
    try {
      await adapter.respond(pendingRequest.id, value);
      setApprovalState("approved");
    } catch (error) {
      setRuntimeDetail(displayError(error));
    }
  }

  async function handleSend(message: string) {
    try {
      if (pendingRequest && (pendingRequest.method === "input" || pendingRequest.method === "editor")) {
        await handleRespond(message);
        return;
      }
      if (timeline.filter((event) => event.type === "user").length === 0) setTaskTitle(message.length > 58 ? `${message.slice(0, 55)}…` : message);
      await adapter.sendPrompt(message);
    } catch (error) {
      setRuntimeStatus("error");
      setRuntimeDetail(displayError(error));
    }
  }

  function resetSession() {
    if (!activeWorkspace) return;
    if (activeRemote) {
      setSessionMode("pending");
      setObserveAgentId("");
      setObserveLabel("");
      setTaskTitle(remoteProjectLabel(activeRemote));
      saveObserveAgentId(activeWorkspace, localProjectPath, remoteTarget, null);
      setShowAttachDialog(true);
    } else {
      beginSession("new");
    }
    setTimeline([]);
    setPendingRequest(null);
    setApprovalState("pending");
    setDiffExpanded(true);
    setActiveTab("agents");
    setConfirmNewTask(false);
    setRuntimeRevision((value) => value + 1);
  }

  function handleNewTask() {
    if (!localProjectPath && !remoteTarget && isTauri) {
      setShowAddWorkspaceDialog(true);
      return;
    }
    if (activeRemote && sessionMode !== "observe") {
      setShowAttachDialog(true);
      return;
    }
    if (runtimeStatus === "running" || runtimeStatus === "waiting") {
      setConfirmNewTask(true);
      return;
    }
    resetSession();
  }

  function reconnect() {
    setRuntimeStatus("connecting");
    setRuntimeDetail(sessionMode === "observe" ? "Re-attaching to live session…" : "Restarting local RPC process…");
    setRuntimeRevision((value) => value + 1);
  }

  function reviewChanges() {
    setActiveTab("changes");
    window.setTimeout(() => document.querySelector(".diff-card")?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
  }

  const hasChanges = timeline.some((event) => event.type === "diff");
  const composerDisabled = isTauri && (
    sessionMode === "pending"
    || (runtimeStatus !== "idle" && runtimeStatus !== "running" && !(runtimeStatus === "waiting" && pendingRequest && ["input", "editor"].includes(pendingRequest.method)))
  );
  const hasWorkspace = Boolean(localProjectPath || remoteTarget);

  return (
    <main className="app-shell">
      <Sidebar
        onAddProject={() => setShowAddWorkspaceDialog(true)}
        onNewTask={handleNewTask}
        onOpenSettings={() => setSettingsOpen(true)}
        onReconnect={reconnect}
        onSelectProject={handleSelectProject}
        projects={projectList}
        runtimeDetail={runtimeDetail}
        runtimeLabel={runtimeLabel}
        runtimeStatus={runtimeStatus}
        selectedProject={selectedProject}
      />
      <section className="workspace">
        <TopBar onNewTask={handleNewTask} onOpenSettings={() => setSettingsOpen(true)} onReconnect={reconnect} project={project} runtimeStatus={runtimeStatus} />
        <div className="workspace-columns">
          <section className="task-panel">
            <header className="task-header">
              <div><h1>{taskTitle}</h1><span className={`task-status status-${runtimeStatus}`}>{runtimeStatus === "running" ? "Working" : runtimeStatus === "waiting" ? "Needs input" : runtimeStatus === "error" ? "Interrupted" : runtimeStatus === "connecting" ? "Connecting" : sessionMode === "observe" ? "Observing" : "Ready"}</span></div>
              <nav>
                {runtimeStatus === "error" && <button className="task-action" onClick={reconnect} type="button"><RotateCcw size={14} />Reconnect</button>}
                {isTauri && effectiveCwd && <button className="task-action" onClick={openAttachDialog} type="button"><Radio size={14} />Attach live</button>}
                {hasChanges && <button className="task-action" onClick={reviewChanges} type="button"><FileDiff size={14} />Review changes</button>}
                <button className="task-action" onClick={handleNewTask} type="button"><Plus size={15} />New task</button>
              </nav>
            </header>
            <div className="task-scroll">
              <Timeline
                approvalState={approvalState}
                diffExpanded={diffExpanded}
                events={timeline}
                onApprove={handleApprove}
                onReject={handleReject}
                onRespond={(value) => void handleRespond(value)}
                onToggleDiff={() => setDiffExpanded((value) => !value)}
                onPromptSuggestion={(prompt) => void handleSend(prompt)}
                pendingRequest={pendingRequest}
              />
            </div>
            <Composer
              disabled={composerDisabled}
              modeLabel={pendingRequest && ["input", "editor"].includes(pendingRequest.method) ? "Reply" : runtimeStatus === "running" ? "Steer" : sessionMode === "observe" ? "Steer live" : "Default"}
              onSend={(message) => void handleSend(message)}
              placeholder={
                sessionMode === "pending"
                  ? "Choose how to connect…"
                  : pendingRequest && ["input", "editor"].includes(pendingRequest.method)
                    ? pendingRequest.placeholder ?? pendingRequest.title
                    : runtimeStatus === "connecting"
                      ? sessionMode === "observe" ? "Attaching to live session…" : "Connecting to Prime Agent…"
                      : runtimeStatus === "error"
                        ? "Reconnect or attach to a live session"
                        : sessionMode === "observe"
                          ? "Steer the running agent in this project"
                          : "Ask Prime Agent to work in this project"
              }
            />
          </section>
          <Inspector
            activeTab={activeTab}
            agents={visibleAgents}
            memories={inspectorMemories}
            events={timeline}
            onReviewChanges={reviewChanges}
            onTabChange={setActiveTab}
            onToggleSchedule={toggleSchedule}
            refinements={inspectorRefinements}
            schedules={isTauri ? [] : schedules}
          />
        </div>
      </section>
      {isTauri && !hasWorkspace && (
        <div className="onboarding-backdrop">
          <section className="onboarding-card">
            <span className="eyebrow">CONNECT</span>
            <h1>Monitor Prime Agent workspaces</h1>
            <p>Add local sessions on this Mac and studio2 factory sessions over Tailscale SSH. Switch between them in the sidebar anytime.</p>
            <div className="onboarding-actions">
              <button className="primary-button" onClick={() => void connectStudio2Remote()} type="button">
                <Monitor size={14} />
                studio2 factory (remote)
              </button>
              <button className="secondary-button" onClick={() => void chooseProject()} type="button">Local project folder</button>
            </div>
            <small>Remote observe uses SSH to studio2&apos;s prime-agent daemon. Attach only — never start a new session on studio2 from here.</small>
          </section>
        </div>
      )}
      {isTauri && showAddWorkspaceDialog && (
        <div className="onboarding-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setShowAddWorkspaceDialog(false)}>
          <section aria-labelledby="add-workspace-title" aria-modal="true" className="onboarding-card" role="dialog">
            <span className="eyebrow">ADD WORKSPACE</span>
            <h1 id="add-workspace-title">Connect a workspace</h1>
            <p>Local folders run Prime Agent on this Mac. studio2 connects over Tailscale SSH for observe-only factory sessions.</p>
            <div className="onboarding-actions">
              <button className="primary-button" onClick={() => void connectStudio2Remote()} type="button">
                <Monitor size={14} />
                studio2 factory (remote)
              </button>
              <button className="secondary-button" onClick={() => void chooseProject()} type="button">Local project folder</button>
            </div>
            <small>You can keep both workspaces and switch in the sidebar.</small>
          </section>
        </div>
      )}
      {isTauri && showAttachDialog && effectiveCwd && (
        <AttachSessionDialog
          observeOnly={Boolean(activeRemote)}
          onAttach={(agent) => beginSession("observe", agent)}
          onClose={() => {
            setShowAttachDialog(false);
          }}
          onNewSession={() => beginSession("new")}
          projectPath={effectiveCwd}
          remote={activeRemote}
        />
      )}
      <SettingsCenter
        onClose={() => setSettingsOpen(false)}
        onConfigurationChanged={() => setRuntimeRevision((value) => value + 1)}
        open={settingsOpen}
      />
      {confirmNewTask && (
        <div className="confirm-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setConfirmNewTask(false)}>
          <section aria-labelledby="new-task-title" aria-modal="true" className="confirm-card" role="dialog">
            <span className="confirm-icon"><Plus size={18} /></span>
            <h2 id="new-task-title">Start a new task?</h2>
            <p>The current run will stop and its timeline will be cleared from this window. Files already changed in the project stay untouched.</p>
            <div><button autoFocus className="secondary-button" onClick={() => setConfirmNewTask(false)} type="button">Keep working</button><button className="primary-button" onClick={resetSession} type="button">Start new task</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
