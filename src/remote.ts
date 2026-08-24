import type { RemoteTarget } from "./types";

export const STUDIO2_REMOTE_DEFAULT: RemoteTarget = {
  sshHost: "studio2",
  remoteCwd: "/Users/studio2/viral-moment",
  label: "studio2 · viral-moment",
};

const STORAGE_KEY = "prime-agent-remote";

export function loadRemoteTarget(): RemoteTarget | null {
  const raw = localStorage.getItem(STORAGE_KEY);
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
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(target));
}

export function remoteProjectLabel(target: RemoteTarget) {
  return target.label || `${target.sshHost} · ${target.remoteCwd.split("/").filter(Boolean).at(-1) ?? "remote"}`;
}
