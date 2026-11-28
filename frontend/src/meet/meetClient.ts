import {
  meet,
  type AddonSession,
  type FrameType,
  type MeetMainStageClient,
  type MeetSidePanelClient,
  type MeetingInfo,
} from "@googleworkspace/meet-addons";
import { detectInIframe } from "./mediaCapabilities";

export interface MeetSdkLike {
  addon: {
    getFrameType: () => FrameType;
    createAddonSession: (opts: {
      cloudProjectNumber: string;
    }) => Promise<AddonSession>;
  };
}

export interface MeetContextState {
  mode: "meet" | "standalone";
  inIframe: boolean;
  frameType: FrameType | null;
  meetingInfo: MeetingInfo | null;
  addonSession: AddonSession | null;
  sidePanelClient: MeetSidePanelClient | null;
  mainStageClient: MeetMainStageClient | null;
  statusMessage: string;
}

// Module-level promise cache prevents React 19 StrictMode double-init from
// triggering Meet SDK's "AddonSessionAlreadyCreated" error.
let cachedInitPromise: Promise<MeetContextState> | null = null;

export function resetMeetClientCache(): void {
  cachedInitPromise = null;
}

/**
 * Initializes the official @googleworkspace/meet-addons SDK when running inside
 * Google Meet, and degrades cleanly to standalone mode outside Meet.
 */
export function initMeetAddon(
  cloudProjectNumber: string = (import.meta.env
    .VITE_GCP_PROJECT_NUMBER as string | undefined) ?? "",
  sdk: MeetSdkLike = meet,
): Promise<MeetContextState> {
  if (cachedInitPromise) return cachedInitPromise;

  cachedInitPromise = (async (): Promise<MeetContextState> => {
    const inIframe = detectInIframe();
    const projectNum = cloudProjectNumber.trim();

    if (!projectNum) {
      return {
        mode: "standalone",
        inIframe,
        frameType: null,
        meetingInfo: null,
        addonSession: null,
        sidePanelClient: null,
        mainStageClient: null,
        statusMessage: inIframe
          ? "Running in iframe without VITE_GCP_PROJECT_NUMBER set."
          : "Standalone mode (set VITE_GCP_PROJECT_NUMBER to connect inside Meet).",
      };
    }

    try {
      const frameType = sdk.addon.getFrameType();
      const session = await sdk.addon.createAddonSession({
        cloudProjectNumber: projectNum,
      });

      let sidePanelClient: MeetSidePanelClient | null = null;
      let mainStageClient: MeetMainStageClient | null = null;
      let meetingInfo: MeetingInfo | null = null;

      if (frameType === "SIDE_PANEL") {
        sidePanelClient = await session.createSidePanelClient();
        meetingInfo = await sidePanelClient.getMeetingInfo();
      } else {
        mainStageClient = await session.createMainStageClient();
        meetingInfo = await mainStageClient.getMeetingInfo();
      }

      return {
        mode: "meet",
        inIframe: true,
        frameType,
        meetingInfo,
        addonSession: session,
        sidePanelClient,
        mainStageClient,
        statusMessage: `Connected to Google Meet (${frameType.replace("_", " ")}).`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        mode: "standalone",
        inIframe,
        frameType: null,
        meetingInfo: null,
        addonSession: null,
        sidePanelClient: null,
        mainStageClient: null,
        statusMessage: `Standalone browser mode (${msg}).`,
      };
    }
  })();

  return cachedInitPromise;
}

