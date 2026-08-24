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
import { loadRemoteTarget, remoteProjectLabel, saveRemoteTarget, STUDIO2_REMOTE_DEFAULT } from "./remote";

type RuntimeStatus = "disconnected" | "connecting" | "idle" | "running" | "waiting" | "error";
type SessionMode = "pending" | "new" | "observe";

const isTauri = "__TAURI_INTERNALS__" in window;
const savedRemoteTarget = isTauri ? loadRemoteTarget() : null;
const savedProjectPath = isTauri
  ? localStorage.getItem("prime-agent-project") ?? savedRemoteTarget?.remoteCwd ?? ""
  : "";
const savedObserveAgentId = isTauri ? localStorage.getItem("prime-agent-observe-id") ?? "" : "";

function displayError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function folderName(path: string) {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? "Local project";
}

export function App() {
  const [remoteTarget, setRemoteTarget] = useState<RemoteTarget | null>(savedRemoteTarget);
  const [projectPath, setProjectPath] = useState(savedProjectPath);
  const [selectedProject, setSelectedProject] = useState(isTauri ? (savedRemoteTarget ? "remote" : "local") : "dashboard");
  const [sessionMode, setSessionMode] = useState<SessionMode>(isTauri && savedProjectPath ? "pending" : "new");
  const [observeAgentId, setObserveAgentId] = useState(savedObserveAgentId);
  const [observeLabel, setObserveLabel] = useState(savedObserveAgentId);
  const [showAttachDialog, setShowAttachDialog] = useState(isTauri && Boolean(savedProjectPath));
  const [activeTab, setActiveTab] = useState<InspectorTab>("agents");
  const [timeline, setTimeline] = useState<TimelineEvent[]>(isTauri ? [] : initialTimeline);
  const [approvalState, setApprovalState] = useState<"pending" | "approved" | "rejected">("pending");
  const [pendingRequest, setPendingRequest] = useState<ExtensionUiRequest | null>(null);
  const [diffExpanded, setDiffExpanded] = useState(true);
  const [schedules, setSchedules] = useState<ScheduleEntry[]>(initialSchedules);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>(isTauri && projectPath && sessionMode !== "pending" ? "connecting" : "disconnected");
  const [runtimeLabel, setRuntimeLabel] = useState(isTauri ? "Prime Agent" : "Demo runtime");
  const [runtimeDetail, setRuntimeDetail] = useState(isTauri ? "Choose a project to connect" : "Interactive preview");
  const [taskTitle, setTaskTitle] = useState(isTauri ? "New Prime Agent session" : "Fix the flaky billing tests");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [runtimeRevision, setRuntimeRevision] = useState(0);
  const [confirmNewTask, setConfirmNewTask] = useState(false);

  const projectList = useMemo<Project[]>(() => {
    if (!isTauri) return projects;
    const items: Project[] = [];
    if (remoteTarget) {
      items.push({
        id: "remote",
        name: remoteProjectLabel(remoteTarget),
        branch: `ssh ${remoteTarget.sshHost}`,
        status: "active",
        path: remoteTarget.remoteCwd,
        remote: remoteTarget,
      });
    }
    if (projectPath && !remoteTarget) {
      items.push({ id: "local", name: folderName(projectPath), branch: "working tree", status: "active", path: projectPath });
    }
    return items;
  }, [projectPath, remoteTarget]);

  const project = useMemo(
    () => projectList.find((item) => item.id === selectedProject) ?? projectList[0] ?? { id: "empty", name: "Choose a project", branch: "—", status: "idle" as const },
    [projectList, selectedProject],
  );

  const adapter = useMemo<AgentAdapter>(() => {
    if (!isTauri || !projectPath || sessionMode === "pending") return new MockAgentAdapter();
    return new PrimeRpcAdapter({
      cwd: remoteTarget?.remoteCwd ?? projectPath,
      observeAgentId: sessionMode === "observe" ? observeAgentId : undefined,
      remote: remoteTarget,
    });
  }, [observeAgentId, projectPath, remoteTarget, runtimeRevision, sessionMode]);

  const visibleAgents = useMemo(() => isTauri ? [{
    id: sessionMode === "observe" ? observeAgentId || "prime-agent" : "prime-agent",
    name: sessionMode === "observe" ? `Live · ${observeLabel || observeAgentId}` : "Prime Agent",
    detail: sessionMode === "observe"
      ? remoteTarget
        ? `Observing ${remoteTarget.sshHost} via SSH`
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
  }] : timeline.length > 0 ? agents : [], [observeAgentId, observeLabel, remoteTarget, runtimeStatus, sessionMode, timeline.length]);

  useEffect(() => {
    if (!isTauri || !projectPath || sessionMode === "pending") return;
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
  }, [adapter, projectPath, sessionMode]);

  useEffect(() => {
    if (!confirmNewTask) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmNewTask(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmNewTask]);

  function beginSession(mode: SessionMode, agent?: LiveAgent) {
    if (mode === "observe" && agent) {
      setSessionMode("observe");
      setObserveAgentId(agent.id);
      setObserveLabel(agent.summary || agent.id);
      setTaskTitle(agent.summary || agent.firstMessage || agent.id);
      localStorage.setItem("prime-agent-observe-id", agent.id);
    } else {
      setSessionMode("new");
      setObserveAgentId("");
      setObserveLabel("");
      setTaskTitle("New Prime Agent session");
      localStorage.removeItem("prime-agent-observe-id");
    }
    setShowAttachDialog(false);
    setRuntimeRevision((value) => value + 1);
  }

  async function chooseProject() {
    if (!isTauri) return;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({ directory: true, multiple: false, title: "Choose a project for Prime Agent" });
    if (typeof selected !== "string") return;
    saveRemoteTarget(null);
    setRemoteTarget(null);
    localStorage.setItem("prime-agent-project", selected);
    setSelectedProject("local");
    setProjectPath(selected);
    setSessionMode("pending");
    setShowAttachDialog(true);
  }

  async function connectStudio2Remote(target: RemoteTarget = STUDIO2_REMOTE_DEFAULT) {
    if (!isTauri) return;
    saveRemoteTarget(target);
    setRemoteTarget(target);
    localStorage.removeItem("prime-agent-project");
    setSelectedProject("remote");
    setProjectPath(target.remoteCwd);
    setSessionMode("pending");
    setShowAttachDialog(true);
  }

  function openAttachDialog() {
    if (!projectPath) {
      void chooseProject();
      return;
    }
    setShowAttachDialog(true);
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
    if (remoteTarget) {
      setSessionMode("pending");
      setObserveAgentId("");
      setObserveLabel("");
      setTaskTitle(remoteProjectLabel(remoteTarget));
      localStorage.removeItem("prime-agent-observe-id");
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
    if (!projectPath && !remoteTarget && isTauri) {
      void chooseProject();
      return;
    }
    if (remoteTarget && sessionMode !== "observe") {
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

  return (
    <main className="app-shell">
      <Sidebar
        onAddProject={() => void chooseProject()}
        onNewTask={handleNewTask}
        onOpenSettings={() => setSettingsOpen(true)}
        onReconnect={reconnect}
        onSelectProject={setSelectedProject}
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
                {isTauri && projectPath && <button className="task-action" onClick={openAttachDialog} type="button"><Radio size={14} />Attach live</button>}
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
            memories={isTauri || timeline.length === 0 ? [] : memories}
            events={timeline}
            onReviewChanges={reviewChanges}
            onTabChange={setActiveTab}
            onToggleSchedule={toggleSchedule}
            refinements={isTauri || timeline.length === 0 ? [] : refinements}
            schedules={isTauri || timeline.length === 0 ? [] : schedules}
          />
        </div>
      </section>
      {isTauri && !projectPath && !remoteTarget && (
        <div className="onboarding-backdrop">
          <section className="onboarding-card">
            <span className="eyebrow">CONNECT</span>
            <h1>Monitor a Prime Agent workspace</h1>
            <p>Attach to a running worker without spawning extra Composer windows. Local folders run on this Mac; studio2 connects over Tailscale SSH.</p>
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
      {isTauri && showAttachDialog && (projectPath || remoteTarget) && (
        <AttachSessionDialog
          observeOnly={Boolean(remoteTarget)}
          onAttach={(agent) => beginSession("observe", agent)}
          onClose={() => {
            setShowAttachDialog(false);
            if (sessionMode === "pending" && !remoteTarget) beginSession("new");
          }}
          onNewSession={() => beginSession("new")}
          projectPath={remoteTarget?.remoteCwd ?? projectPath}
          remote={remoteTarget}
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
