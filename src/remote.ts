import type { RemoteTarget } from "./types";

export const STUDIO2_REMOTE_DEFAULT: RemoteTarget = {
  sshHost: "studio2",
  remoteCwd: "/Users/studio2/viral-moment",
  label: "studio2 · viral-moment",
};

const REMOTE_STORAGE_KEY = "prime-agent-remote";
const LOCAL_STORAGE_KEY = "prime-agent-project";
const WORKSPACE_STORAGE_KEY = "prime-agent-workspace";
const LEGACY_OBSERVE_KEY = "prime-agent-observe-id";
const OBSERVE_PREFIX = "prime-agent-observe:";

export type WorkspaceId = "local" | "remote";

export function loadRemoteTarget(): RemoteTarget | null {
  const raw = localStorage.getItem(REMOTE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RemoteTarget;
    if (!parsed?.sshHost || !parsed?.remoteCwd) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveRemoteTarget(target: RemoteTarget | null) {
  if (!target) {
    localStorage.removeItem(REMOTE_STORAGE_KEY);
    return;
  }
  localStorage.setItem(REMOTE_STORAGE_KEY, JSON.stringify(target));
}

export function loadLocalProjectPath(): string {
  return localStorage.getItem(LOCAL_STORAGE_KEY) ?? "";
}

export function saveLocalProjectPath(path: string | null) {
  if (!path) {
    localStorage.removeItem(LOCAL_STORAGE_KEY);
    return;
  }
  localStorage.setItem(LOCAL_STORAGE_KEY, path);
}

export function loadActiveWorkspace(): WorkspaceId | null {
  const value = localStorage.getItem(WORKSPACE_STORAGE_KEY);
  return value === "local" || value === "remote" ? value : null;
}

export function saveActiveWorkspace(workspace: WorkspaceId) {
  localStorage.setItem(WORKSPACE_STORAGE_KEY, workspace);
}

export function workspaceKey(workspace: WorkspaceId, localPath: string, remote: RemoteTarget | null): string {
  if (workspace === "remote" && remote) {
    return `remote:${remote.sshHost}:${remote.remoteCwd}`;
  }
  if (workspace === "local" && localPath) {
    return `local:${localPath}`;
  }
  return "";
}

export function loadObserveAgentId(workspace: WorkspaceId, localPath: string, remote: RemoteTarget | null): string {
  const key = workspaceKey(workspace, localPath, remote);
  if (!key) return "";
  return localStorage.getItem(`${OBSERVE_PREFIX}${key}`) ?? "";
}

export function saveObserveAgentId(
  workspace: WorkspaceId,
  localPath: string,
  remote: RemoteTarget | null,
  agentId: string | null,
) {
  const key = workspaceKey(workspace, localPath, remote);
  if (!key) return;
  const storageKey = `${OBSERVE_PREFIX}${key}`;
  if (agentId) {
    localStorage.setItem(storageKey, agentId);
  } else {
    localStorage.removeItem(storageKey);
  }
}

export function migrateLegacyObserveId(remote: RemoteTarget | null) {
  const legacy = localStorage.getItem(LEGACY_OBSERVE_KEY);
  if (!legacy || !remote) return;
  const key = workspaceKey("remote", "", remote);
  if (!localStorage.getItem(`${OBSERVE_PREFIX}${key}`)) {
    localStorage.setItem(`${OBSERVE_PREFIX}${key}`, legacy);
  }
  localStorage.removeItem(LEGACY_OBSERVE_KEY);
}

export function remoteProjectLabel(target: RemoteTarget) {
  return target.label || `${target.sshHost} · ${target.remoteCwd.split("/").filter(Boolean).at(-1) ?? "remote"}`;
}

export function pickInitialWorkspace(localPath: string, remote: RemoteTarget | null): WorkspaceId | null {
  const saved = loadActiveWorkspace();
  if (saved === "local" && localPath) return "local";
  if (saved === "remote" && remote) return "remote";
  if (remote) return "remote";
  if (localPath) return "local";
  return null;
}
