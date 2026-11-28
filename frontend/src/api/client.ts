import type {
  DomainId,
  Envelope,
  SimulationIssue,
  SimulationResult,
} from "@shared/types/envelope";

// Empty base uses Vite's dev proxy (/api -> FastAPI); set VITE_API_BASE_URL only for cross-origin APIs.
function resolveApiBase(): string {
  const configured = (
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ""
  ).trim();
  if (!configured) return "";
  // Guard against localhost URLs breaking HTTPS previews like Cloud Shell Web Preview
  if (
    typeof window !== "undefined" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1" &&
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(configured)
  ) {
    return "";
  }
  return configured.replace(/\/$/, "");
}

const API_BASE = resolveApiBase();

export interface HealthResponse {
  status: string;
  mock_gemini: boolean;
  models: { runtime: string; codegen: string };
  registered_schemas: string[];
  storage?: { moments: string; media: string; gcs_bucket: string | null };
}

export interface SnapPayload {
  image_base64?: string;
  mime_type?: string;
  question?: string;
  language?: string;
  fixture?: string;
}

export interface AskPayload {
  envelope: Envelope;
  question_text?: string;
  audio_base64?: string;
  audio_mime_type?: string;
  language: string;
}

export interface AskResponse {
  action: "patch" | "switch_domain";
  ops: Record<string, unknown>[];
  target_domain?: DomainId | null;
  note: string;
}

export interface ExplainPayload {
  envelope: Envelope;
  simulation_result: SimulationResult<unknown>;
  issues: SimulationIssue[];
  language: string;
}

export interface ExplainResponse {
  explanation: string;
  language: string;
}

export interface GenericSimPayload {
  envelope?: Envelope;
  question?: string;
  image_base64?: string;
  image_mime_type?: string;
  audio_base64?: string;
  audio_mime_type?: string;
  previous_code?: string;
  error_message?: string;
  language: string;
}

export interface GenericSimResponse {
  html: string;
}

export interface PracticeQuestion {
  question: string;
  options: string[];
  answer: string;
  explanation: string;
}

export interface RevisionLabData {
  recap: string;
  language: string;
  questions: PracticeQuestion[];
  audio_url: string | null;
  audio_provider: string;
  teacher_note: string;
  aligned_transcript: string;
  transcript_warning: string | null;
  video_url: string | null;
  video_template?: string | null;
  video_params?: Record<string, unknown>;
  video_status?: string;
}

export interface MomentRecord {
  id: string;
  created_at: string;
  session: string;
  envelope: Envelope;
  explanation: string;
  image_url: string | null;
  teacher_note: string;
  meeting_code: string | null;
  aligned_transcript: string;
  revision: RevisionLabData | null;
}

export interface MomentCreatePayload {
  session: string;
  envelope: Envelope;
  explanation?: string;
  image_base64?: string;
  image_mime_type?: string;
  teacher_note?: string;
  meeting_code?: string;
}

export interface RevisionGeneratePayload {
  language: string;
  teacher_note?: string;
  meeting_code?: string;
  meet_access_token?: string;
}

async function handleJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!res.ok) {
    let detail = text || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text) as { detail?: string };
      if (parsed.detail) detail = parsed.detail;
    } catch {
      // Keep raw text when not JSON
    }
    throw new Error(detail);
  }
  return JSON.parse(text) as T;
}

export function resolveMediaUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
    return url;
  }
  return `${API_BASE}${url}`;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/health`);
  return handleJson<HealthResponse>(res);
}

export async function postSnap(payload: SnapPayload): Promise<Envelope> {
  const res = await fetch(`${API_BASE}/api/snap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<Envelope>(res);
}

export async function postAsk(payload: AskPayload): Promise<AskResponse> {
  const res = await fetch(`${API_BASE}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<AskResponse>(res);
}

export async function postTranscribe(payload: {
  audio_base64: string;
  audio_mime_type: string;
  language: string;
}): Promise<{ transcript: string }> {
  const res = await fetch(`${API_BASE}/api/transcribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<{ transcript: string }>(res);
}

export async function postExplain(
  payload: ExplainPayload,
): Promise<ExplainResponse> {
  const res = await fetch(`${API_BASE}/api/explain`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<ExplainResponse>(res);
}

export async function postGenericSim(
  payload: GenericSimPayload,
  signal?: AbortSignal,
): Promise<GenericSimResponse> {
  const res = await fetch(`${API_BASE}/api/generic-sim`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  return handleJson<GenericSimResponse>(res);
}

export async function postMoment(
  payload: MomentCreatePayload,
): Promise<MomentRecord> {
  const res = await fetch(`${API_BASE}/api/moments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<MomentRecord>(res);
}

export async function fetchMoments(session: string): Promise<MomentRecord[]> {
  const res = await fetch(
    `${API_BASE}/api/moments?session=${encodeURIComponent(session)}`,
  );
  return handleJson<MomentRecord[]>(res);
}

export async function postGenerateRevision(
  momentId: string,
  payload: RevisionGeneratePayload,
): Promise<MomentRecord> {
  const res = await fetch(`${API_BASE}/api/moments/${momentId}/revision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<MomentRecord>(res);
}

export async function postRenderVideo(momentId: string): Promise<MomentRecord> {
  const res = await fetch(`${API_BASE}/api/moments/${momentId}/video`, {
    method: "POST",
  });
  return handleJson<MomentRecord>(res);
}

export interface SharedSimulationState {
  session: string;
  version: number;
  updated_at: string;
  envelope: Envelope;
  explanation: string;
  teacher_name: string;
}

export async function postSharedSimulation(
  session: string,
  payload: { envelope: Envelope; explanation?: string; teacher_name?: string },
): Promise<SharedSimulationState> {
  const res = await fetch(
    `${API_BASE}/api/sessions/${encodeURIComponent(session)}/shared`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  return handleJson<SharedSimulationState>(res);
}

export async function fetchSharedSimulation(
  session: string,
): Promise<SharedSimulationState | null> {
  const res = await fetch(
    `${API_BASE}/api/sessions/${encodeURIComponent(session)}/shared`,
  );
  return handleJson<SharedSimulationState | null>(res);
}
