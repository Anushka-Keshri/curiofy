import { useEffect, useRef, useState } from "react";
import type { Envelope, SimulationResult } from "@shared/types/envelope";
import {
  fetchHealth,
  fetchMoments,
  postAsk,
  postExplain,
  postGenericSim,
  postMoment,
  postSnap,
  type HealthResponse,
  type MomentRecord,
} from "./api/client";
import { LiveLabView } from "./components/LiveLabView";
import { MeetStatusBar } from "./components/MeetStatusBar";
import { RevisionLab } from "./components/RevisionLab";
import { cloneEnvelope, defaultFixtureForDomain, FIXTURES } from "./fixtures";
import {
  inspectMediaPolicy,
  probeLiveMedia,
  type MediaCapabilities,
} from "./meet/mediaCapabilities";
import { initMeetAddon, type MeetContextState } from "./meet/meetClient";
import { getPlugin } from "./plugins";
import "./App.css";

const INITIAL_MEET: MeetContextState = {
  mode: "standalone",
  inIframe: false,
  frameType: null,
  meetingInfo: null,
  addonSession: null,
  sidePanelClient: null,
  mainStageClient: null,
  statusMessage: "Initializing...",
};

export function App() {
  const [tab, setTab] = useState<"lab" | "revision">("lab");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [meetCtx, setMeetCtx] = useState<MeetContextState>(INITIAL_MEET);
  const [media, setMedia] = useState<MediaCapabilities>(() => inspectMediaPolicy());
  const [probingMedia, setProbingMedia] = useState(false);

  const [selectedKey, setSelectedKey] = useState<string>("circuit-single-bulb");
  const [envelope, setEnvelope] = useState<Envelope>(() =>
    cloneEnvelope(FIXTURES["circuit-single-bulb"]),
  );
  const [language, setLanguage] = useState<string>("en");
  const [edited, setEdited] = useState(false);
  const [lastSnapImage, setLastSnapImage] = useState<{
    base64?: string;
    mimeType?: string;
  }>({});

  const [snapBusy, setSnapBusy] = useState(false);
  const [askBusy, setAskBusy] = useState(false);
  const [explainBusy, setExplainBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [askNote, setAskNote] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string>("");

  const [genericHtml, setGenericHtml] = useState<string | null>(null);
  const lastReadyGenericHtmlRef = useRef<string | null>(null);
  const [genericGenKey, setGenericGenKey] = useState(0);
  const [moments, setMoments] = useState<MomentRecord[]>([]);

  const sessionId = meetCtx.meetingInfo?.meetingCode || "demo-class-101";

  useEffect(() => {
    fetchHealth().then(setHealth).catch(() => setHealth(null));
    initMeetAddon().then(setMeetCtx);
  }, []);

  useEffect(() => {
    fetchMoments(sessionId).then(setMoments).catch(() => {});
  }, [sessionId]);

  const isSidePanel =
    meetCtx.frameType === "SIDE_PANEL" ||
    window.location.pathname.startsWith("/side-panel");

  const handleVerifyMedia = async () => {
    setProbingMedia(true);
    try {
      setMedia(await probeLiveMedia());
    } finally {
      setProbingMedia(false);
    }
  };

  const runExplain = async (env: Envelope, sim: SimulationResult<unknown>, lang: string) => {
    setExplainBusy(true);
    setApiError(null);
    try {
      const res = await postExplain({
        envelope: env,
        simulation_result: sim,
        issues: sim.issues,
        language: lang,
      });
      setExplanation(res.explanation);
      return res.explanation;
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Failed to get explanation");
      return "";
    } finally {
      setExplainBusy(false);
    }
  };

  const saveCurrentMoment = async (
    env: Envelope = envelope,
    exp: string = explanation,
    img?: { base64?: string; mimeType?: string },
  ) => {
    setSaveBusy(true);
    setApiError(null);
    try {
      const saved = await postMoment({
        session: sessionId,
        envelope: env,
        explanation: exp,
        image_base64: img?.base64 ?? lastSnapImage.base64,
        image_mime_type: img?.mimeType ?? lastSnapImage.mimeType,
        meeting_code: meetCtx.meetingInfo?.meetingCode,
      });
      setMoments((prev) => [...prev, saved]);
      setAskNote("Saved moment to Revision Lab.");
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Failed to save moment");
    } finally {
      setSaveBusy(false);
    }
  };

  const selectFixture = (key: string) => {
    const next = cloneEnvelope(FIXTURES[key]);
    setSelectedKey(key);
    setEnvelope(next);
    setEdited(false);
    setAskNote("");
    setExplanation("");
    setApiError(null);
    setGenericHtml(null);
    setGenericGenKey((k) => k + 1);
  };

  const handleSnap = async (input: {
    imageBase64?: string;
    mimeType?: string;
    question: string;
  }) => {
    setSnapBusy(true);
    setApiError(null);
    setAskNote("");
    setGenericHtml(null);
    setLastSnapImage({ base64: input.imageBase64, mimeType: input.mimeType });
    try {
      const nextEnv = await postSnap({
        image_base64: input.imageBase64,
        mime_type: input.mimeType,
        question: input.question || undefined,
        language,
        fixture: health?.mock_gemini ? selectedKey : undefined,
      });
      setEnvelope(nextEnv);
      setEdited(false);
      setGenericGenKey((k) => k + 1);

      const nextPlugin = getPlugin(nextEnv.domain);
      const nextExp = nextPlugin
        ? await runExplain(nextEnv, nextPlugin.simulate(nextEnv.spec), language)
        : "";
      await saveCurrentMoment(nextEnv, nextExp, {
        base64: input.imageBase64,
        mimeType: input.mimeType,
      });
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Snap request failed");
    } finally {
      setSnapBusy(false);
    }
  };

  const handleAsk = async (input: {
    questionText?: string;
    audioBase64?: string;
    audioMimeType?: string;
  }) => {
    setAskBusy(true);
    setApiError(null);
    try {
      if (!getPlugin(envelope.domain)) {
        const res = await postGenericSim({
          envelope,
          question: input.questionText,
          audio_base64: input.audioBase64,
          audio_mime_type: input.audioMimeType,
          previous_code: lastReadyGenericHtmlRef.current ?? genericHtml ?? undefined,
          language,
        });
        lastReadyGenericHtmlRef.current = res.html;
        setGenericHtml(res.html);
        setGenericGenKey((k) => k + 1);
        setAskNote("Regenerated sandbox simulation.");
        return;
      }

      const res = await postAsk({
        envelope,
        question_text: input.questionText,
        audio_base64: input.audioBase64,
        audio_mime_type: input.audioMimeType,
        language,
      });
      setAskNote(res.note);

      if (res.action === "switch_domain" && res.target_domain) {
        const switched = defaultFixtureForDomain(res.target_domain);
        setEnvelope(switched);
        setEdited(true);
        setGenericHtml(null);
        setGenericGenKey((k) => k + 1);
        const nextPlugin = getPlugin(switched.domain);
        if (nextPlugin) {
          await runExplain(switched, nextPlugin.simulate(switched.spec), language);
        }
        return;
      }

      const activePlugin = getPlugin(envelope.domain);
      if (activePlugin && res.ops.length > 0) {
        const nextSpec = activePlugin.applyPatch(envelope.spec, res.ops);
        const nextEnv: Envelope = { ...envelope, spec: nextSpec };
        setEnvelope(nextEnv);
        setEdited(true);
        await runExplain(nextEnv, activePlugin.simulate(nextSpec), language);
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Ask request failed");
    } finally {
      setAskBusy(false);
    }
  };

  return (
    <main className={`app-shell ${isSidePanel ? "app-shell--sidepanel" : ""}`}>
      <header className="app-header">
        <div>
          <h1 className="app-title">Curiofy</h1>
          <p className="app-subtitle">
            {isSidePanel ? "Google Meet Side Panel" : "Interactive Science Lab"}
          </p>
        </div>
        <div className="app-pills">
          <button
            type="button"
            className={`fixture-btn ${tab === "lab" ? "fixture-btn--active" : ""}`}
            onClick={() => setTab("lab")}
          >
            Live Lab
          </button>
          <button
            type="button"
            className={`fixture-btn ${tab === "revision" ? "fixture-btn--active" : ""}`}
            onClick={() => setTab("revision")}
          >
            Revision Lab ({moments.length})
          </button>
        </div>
      </header>

      <MeetStatusBar
        meet={meetCtx}
        media={media}
        probing={probingMedia}
        onVerifyMedia={handleVerifyMedia}
      />

      {tab === "revision" ? (
        <RevisionLab
          session={sessionId}
          meetingCode={meetCtx.meetingInfo?.meetingCode ?? null}
          language={language}
          moments={moments}
          onMomentUpdated={(updated) =>
            setMoments((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
          }
          onOpenInLab={(m) => {
            setEnvelope(cloneEnvelope(m.envelope));
            setExplanation(m.explanation);
            setGenericHtml(null);
            setGenericGenKey((k) => k + 1);
            setTab("lab");
          }}
        />
      ) : (
        <LiveLabView
          health={health}
          media={media}
          language={language}
          selectedKey={selectedKey}
          envelope={envelope}
          edited={edited}
          snapBusy={snapBusy}
          askBusy={askBusy}
          explainBusy={explainBusy}
          saveBusy={saveBusy}
          askNote={askNote}
          apiError={apiError}
          explanation={explanation}
          genericHtml={genericHtml}
          genericGenKey={genericGenKey}
          lastSnapImageBase64={lastSnapImage.base64}
          lastSnapImageMimeType={lastSnapImage.mimeType}
          onLanguageChange={setLanguage}
          onSelectFixture={selectFixture}
          onSnap={(input) => void handleSnap(input)}
          onAsk={(input) => void handleAsk(input)}
          onSaveMoment={() => void saveCurrentMoment()}
          onApplyEnvelope={(next) => {
            setEnvelope(next);
            setEdited(true);
            setGenericHtml(null);
            setGenericGenKey((k) => k + 1);
          }}
          onSpecChange={(nextSpec) => {
            setEnvelope({ ...envelope, spec: nextSpec });
            setEdited(true);
          }}
          onGenericHtmlReady={(html) => {
            lastReadyGenericHtmlRef.current = html;
          }}
          onExplain={(env, sim, lang) => void runExplain(env, sim, lang)}
        />
      )}
    </main>
  );
}
