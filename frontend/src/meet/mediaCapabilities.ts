/**
 * Runtime detector for camera & microphone availability inside a Google Meet
 * side-panel iframe vs. a standalone browser tab.
 *
 * Meet embeds add-ons in a cross-origin iframe without camera/microphone
 * Permissions-Policy delegation, so we check policy passively on load and
 * support an explicit one-click live getUserMedia() verification probe.
 */

export type MediaAccessState =
  | "available"
  | "blocked"
  | "unsupported"
  | "unknown";

export interface MediaCapabilities {
  inIframe: boolean;
  secureContext: boolean;
  camera: MediaAccessState;
  microphone: MediaAccessState;
  /** Primary capture switches to "upload" whenever camera is blocked or in Meet iframe. */
  primaryCapture: "upload" | "camera";
  reason: string;
}

interface FeaturePolicyLike {
  allowsFeature?: (feature: string) => boolean;
}

interface DocumentWithPolicy extends Document {
  featurePolicy?: FeaturePolicyLike;
  permissionsPolicy?: FeaturePolicyLike;
}

export function detectInIframe(win?: Window): boolean {
  const target = win ?? (typeof window !== "undefined" ? window : undefined);
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    // Cross-origin parent throws SecurityError when accessing window.top
    return true;
  }
}

function checkPolicyFeature(
  doc: DocumentWithPolicy,
  feature: "camera" | "microphone",
): boolean | null {
  const policy = doc.permissionsPolicy ?? doc.featurePolicy;
  if (!policy || typeof policy.allowsFeature !== "function") {
    return null;
  }
  try {
    return policy.allowsFeature(feature);
  } catch {
    return null;
  }
}

/**
 * Passive, zero-prompt inspection safe to run on initial page mount.
 */
export function inspectMediaPolicy(
  win: Window = window,
  doc: DocumentWithPolicy = document as DocumentWithPolicy,
  nav: Navigator = navigator,
): MediaCapabilities {
  const inIframe = detectInIframe(win);
  const secureContext = Boolean(win.isSecureContext);
  const hasGetUserMedia = Boolean(nav.mediaDevices?.getUserMedia);

  if (!secureContext || !hasGetUserMedia) {
    return {
      inIframe,
      secureContext,
      camera: "unsupported",
      microphone: "unsupported",
      primaryCapture: "upload",
      reason: !secureContext
        ? "Requires HTTPS (secure context); using photo upload."
        : "Browser mediaDevices API unavailable; using photo upload.",
    };
  }

  const camPolicy = checkPolicyFeature(doc, "camera");
  const micPolicy = checkPolicyFeature(doc, "microphone");

  const camera: MediaAccessState =
    camPolicy === false ? "blocked" : camPolicy === true ? "available" : "unknown";
  const microphone: MediaAccessState =
    micPolicy === false ? "blocked" : micPolicy === true ? "available" : "unknown";

  // Photo upload is always primary inside an iframe or whenever camera is blocked.
  const primaryCapture: "upload" | "camera" =
    inIframe || camera === "blocked" ? "upload" : "upload";

  let reason = "Photo upload & paste ready.";
  if (camera === "blocked" || microphone === "blocked") {
    reason =
      "Meet iframe Permissions-Policy blocks camera/mic; photo upload & typed questions are primary.";
  } else if (inIframe) {
    reason =
      "Running inside iframe — photo upload is primary. Click Verify to test live camera/mic.";
  }

  return {
    inIframe,
    secureContext,
    camera,
    microphone,
    primaryCapture,
    reason,
  };
}

async function probeSingleDevice(
  nav: Navigator,
  kind: "video" | "audio",
): Promise<{ state: MediaAccessState; error?: string }> {
  if (!nav.mediaDevices?.getUserMedia) {
    return { state: "unsupported", error: "mediaDevices unavailable" };
  }
  try {
    const stream = await nav.mediaDevices.getUserMedia(
      kind === "video" ? { video: true } : { audio: true },
    );
    // Immediately release hardware so the camera/mic indicator turns off.
    stream.getTracks().forEach((t) => t.stop());
    return { state: "available" };
  } catch (err) {
    const name = err instanceof Error ? err.name : "Error";
    const msg = err instanceof Error ? err.message : String(err);
    if (name === "NotAllowedError" || name === "SecurityError") {
      return { state: "blocked", error: `${name}: ${msg}` };
    }
    return { state: "unsupported", error: `${name}: ${msg}` };
  }
}

/**
 * Active user-triggered verification probe: tests camera and mic independently
 * via getUserMedia() and releases any acquired tracks immediately.
 */
export async function probeLiveMedia(
  win: Window = window,
  doc: DocumentWithPolicy = document as DocumentWithPolicy,
  nav: Navigator = navigator,
): Promise<MediaCapabilities> {
  const base = inspectMediaPolicy(win, doc, nav);
  if (!base.secureContext || !nav.mediaDevices?.getUserMedia) {
    return base;
  }

  const [camRes, micRes] = await Promise.all([
    base.camera === "blocked"
      ? Promise.resolve({ state: "blocked" as MediaAccessState })
      : probeSingleDevice(nav, "video"),
    base.microphone === "blocked"
      ? Promise.resolve({ state: "blocked" as MediaAccessState })
      : probeSingleDevice(nav, "audio"),
  ]);

  const anyBlocked = camRes.state === "blocked" || micRes.state === "blocked";
  const reason = anyBlocked
    ? "Camera/mic blocked in this frame — photo upload and typed questions are primary."
    : camRes.state === "available" && micRes.state === "available"
      ? "Camera and microphone verified available."
      : `Camera: ${camRes.state}, Mic: ${micRes.state}. Photo upload remains primary.`;

  return {
    ...base,
    camera: camRes.state,
    microphone: micRes.state,
    primaryCapture: anyBlocked || base.inIframe ? "upload" : "camera",
    reason,
  };
}
