import { useEffect, useRef, useState } from "react";
import type { Envelope } from "@shared/types/envelope";
import {
  fetchSharedSimulation,
  postSharedSimulation,
  type SharedSimulationState,
} from "../api/client";
import type { MeetContextState } from "../meet/meetClient";

interface TeacherBarProps {
  session: string;
  envelope: Envelope;
  explanation: string;
  meetCtx: MeetContextState;
  onReceiveShared: (shared: SharedSimulationState) => void;
}

/**
 * Teacher Mode bar: shares the live simulation with every student in the class
 * via both Google Meet Add-ons startActivity() (when in Meet) and the backend
 * session sync endpoint (for cross-tab / standalone classroom sync).
 */
export function TeacherBar({
  session,
  envelope,
  explanation,
  meetCtx,
  onReceiveShared,
}: TeacherBarProps) {
  const [role, setRole] = useState<"student" | "teacher">("student");
  const [followTeacher, setFollowTeacher] = useState(false);
  const [autoShare, setAutoShare] = useState(false);
  const [status, setStatus] = useState("");
  const lastVersionRef = useRef<number>(0);

  const shareNow = async () => {
    try {
      const saved = await postSharedSimulation(session, {
        envelope,
        explanation,
        teacher_name: "Teacher",
      });
      lastVersionRef.current = saved.version;

      // Also broadcast via Meet Add-ons SDK startActivity when running inside Meet
      const client = meetCtx.sidePanelClient ?? meetCtx.mainStageClient;
      if (client) {
        const additionalData = JSON.stringify({
          session,
          version: saved.version,
          title: envelope.title,
        }).slice(0, 4000);
        await client.startActivity({
          sidePanelUrl: window.location.href,
          additionalData,
        });
      }
      setStatus(`Shared v${saved.version} with class (${session}).`);
    } catch (err) {
      setStatus(err instanceof Error ? `Share failed: ${err.message}` : "Share failed.");
    }
  };

  // Auto-broadcast edits when teacher enables live sync
  useEffect(() => {
    if (role !== "teacher" || !autoShare) return;
    const t = setTimeout(() => {
      void shareNow();
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, autoShare, envelope]);

  // Student polling for teacher's shared simulation
  useEffect(() => {
    if (role !== "student" || !followTeacher) return;
    let active = true;
    const poll = async () => {
      try {
        const shared = await fetchSharedSimulation(session);
        if (active && shared && shared.version > lastVersionRef.current) {
          lastVersionRef.current = shared.version;
          onReceiveShared(shared);
          setStatus(`Synced with Teacher: "${shared.envelope.title}" (v${shared.version})`);
        }
      } catch {
        // Ignore transient poll errors
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 2500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [role, followTeacher, session, onReceiveShared]);

  return (
    <section className="meet-bar" aria-label="Classroom sharing mode">
      <div className="meet-bar-row">
        <button
          type="button"
          className={`fixture-btn ${role === "student" ? "fixture-btn--active" : ""}`}
          onClick={() => setRole("student")}
        >
          Student Mode
        </button>
        <button
          type="button"
          className={`fixture-btn ${role === "teacher" ? "fixture-btn--active" : ""}`}
          onClick={() => {
            setRole("teacher");
            setFollowTeacher(false);
          }}
        >
          Teacher Mode
        </button>

        {role === "teacher" ? (
          <>
            <button
              type="button"
              className="fixture-btn fixture-btn--primary-upload"
              onClick={() => void shareNow()}
            >
              Share with Class
            </button>
            <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
              <input
                type="checkbox"
                checked={autoShare}
                onChange={(e) => setAutoShare(e.target.checked)}
              />
              Auto-sync edits
            </label>
          </>
        ) : (
          <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="checkbox"
              checked={followTeacher}
              onChange={(e) => setFollowTeacher(e.target.checked)}
            />
            Follow Teacher ({session})
          </label>
        )}

        {status && <span className="pill pill--live">{status}</span>}
      </div>
    </section>
  );
}

