import { Radio, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { LiveAgent, RemoteTarget } from "../types";

type AttachSessionDialogProps = {
  projectPath: string;
  remote?: RemoteTarget | null;
  observeOnly?: boolean;
  onAttach: (agent: LiveAgent) => void;
  onNewSession: () => void;
  onClose: () => void;
};

function displayError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function AttachSessionDialog({ projectPath, remote, observeOnly = false, onAttach, onNewSession, onClose }: AttachSessionDialogProps) {
  const [agents, setAgents] = useState<LiveAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void invoke<LiveAgent[]>("prime_list_agents", {
      projectCwd: remote?.remoteCwd ?? projectPath,
      remote: remote ?? null,
    })
      .then((items) => {
        if (cancelled) return;
        setAgents(items);
        if (observeOnly && items.length === 1) {
          onAttach(items[0]);
        }
      })
      .catch((reason) => {
        if (cancelled) return;
        setError(displayError(reason));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectPath, remote]);

  const locationLabel = remote
    ? `${remote.sshHost}:${remote.remoteCwd}`
    : projectPath;

  return (
    <div className="onboarding-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section aria-labelledby="attach-title" aria-modal="true" className="onboarding-card attach-card" role="dialog">
        <span className="eyebrow">LIVE SESSION</span>
        <h1 id="attach-title">Attach to a running agent</h1>
        <p>
          Watch and steer an existing Prime Agent worker without starting a new session. Uses the daemon observer — no extra Composer windows.
          {remote && <> Remote host: <code>{locationLabel}</code>.</>}
        </p>

        {loading && <p className="attach-state">Scanning for live agents{remote ? " on the remote host" : " in this project"}…</p>}
        {!loading && error && <p className="attach-state attach-error">{error}</p>}

        {!loading && !error && agents.length > 0 && (
          <div className="attach-agent-list">
            {agents.map((agent) => (
              <button className="attach-agent-row" key={agent.id} onClick={() => onAttach(agent)} type="button">
                <span className="attach-agent-icon"><Radio size={15} /></span>
                <span className="attach-agent-copy">
                  <strong>{agent.summary || agent.id}</strong>
                  <small>
                    {agent.model} · {agent.messageCount} messages
                    {agent.isStreaming ? " · streaming" : ""}
                    {agent.taskState ? ` · ${agent.taskState}` : ""}
                  </small>
                  {agent.firstMessage && <em>{agent.firstMessage}</em>}
                </span>
              </button>
            ))}
          </div>
        )}

        {!loading && !error && agents.length === 0 && (
          <p className="attach-state">No live agents in this project folder. Start a new session instead.</p>
        )}

        <div className="attach-actions">
          <button className="secondary-button" onClick={onClose} type="button">Cancel</button>
          {!observeOnly && (
            <button className="primary-button" onClick={onNewSession} type="button">
              <Sparkles size={14} />
              Start new session
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
