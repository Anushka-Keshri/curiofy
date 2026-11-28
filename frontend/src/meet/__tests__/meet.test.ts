import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonSession, MeetSidePanelClient } from "@googleworkspace/meet-addons";
import { inspectMediaPolicy, probeLiveMedia } from "../mediaCapabilities";
import {
  initMeetAddon,
  resetMeetClientCache,
  type MeetSdkLike,
} from "../meetClient";

function fakeWindow(inIframe: boolean, isSecureContext = true): Window {
  const selfObj = {};
  const topObj = inIframe ? {} : selfObj;
  return { self: selfObj, top: topObj, isSecureContext } as unknown as Window;
}

function fakeNavigator(
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
): Navigator {
  return (
    getUserMedia ? { mediaDevices: { getUserMedia } } : {}
  ) as unknown as Navigator;
}

describe("Meet iframe media capabilities", () => {
  it("flags camera/mic blocked and sets upload primary when iframe Permissions-Policy denies", () => {
    const win = fakeWindow(true, true);
    const doc = {
      featurePolicy: {
        allowsFeature: (f: string) => (f === "camera" || f === "microphone" ? false : true),
      },
    } as unknown as Document;
    const nav = fakeNavigator(vi.fn());

    const caps = inspectMediaPolicy(win, doc, nav);
    expect(caps.inIframe).toBe(true);
    expect(caps.camera).toBe("blocked");
    expect(caps.microphone).toBe("blocked");
    expect(caps.primaryCapture).toBe("upload");
  });

  it("handles NotAllowedError during live probe cleanly and keeps upload primary", async () => {
    const win = fakeWindow(true, true);
    const doc = {} as Document;
    const denied = Object.assign(new Error("Permission denied by policy"), {
      name: "NotAllowedError",
    });
    const nav = fakeNavigator(vi.fn().mockRejectedValue(denied));

    const caps = await probeLiveMedia(win, doc, nav);
    expect(caps.camera).toBe("blocked");
    expect(caps.microphone).toBe("blocked");
    expect(caps.primaryCapture).toBe("upload");
  });

  it("releases media tracks immediately when live probe succeeds in standalone browser", async () => {
    const win = fakeWindow(false, true);
    const doc = {} as Document;
    const stopSpy = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopSpy }] } as unknown as MediaStream;
    const nav = fakeNavigator(vi.fn().mockResolvedValue(fakeStream));

    const caps = await probeLiveMedia(win, doc, nav);
    expect(caps.camera).toBe("available");
    expect(caps.microphone).toBe("available");
    expect(stopSpy).toHaveBeenCalledTimes(2);
  });
});

describe("Meet Add-ons SDK wrapper", () => {
  beforeEach(() => {
    resetMeetClientCache();
  });

  it("falls back cleanly to standalone mode when project number is unset", async () => {
    const ctx = await initMeetAddon("");
    expect(ctx.mode).toBe("standalone");
    expect(ctx.sidePanelClient).toBeNull();
  });

  it("connects to Meet SIDE_PANEL, fetches meetingInfo, and caches session against double-init", async () => {
    const getMeetingInfo = vi.fn().mockResolvedValue({
      meetingId: "space-123",
      meetingCode: "abc-defg-hij",
    });
    const fakeSidePanel = { getMeetingInfo } as unknown as MeetSidePanelClient;
    const createSidePanelClient = vi.fn().mockResolvedValue(fakeSidePanel);
    const createAddonSession = vi.fn().mockResolvedValue({
      createSidePanelClient,
    } as unknown as AddonSession);

    const sdk: MeetSdkLike = {
      addon: {
        getFrameType: () => "SIDE_PANEL",
        createAddonSession,
      },
    };

    const first = await initMeetAddon("123456789012", sdk);
    const second = await initMeetAddon("123456789012", sdk);

    expect(first.mode).toBe("meet");
    expect(first.frameType).toBe("SIDE_PANEL");
    expect(first.meetingInfo?.meetingCode).toBe("abc-defg-hij");
    expect(second).toBe(first);
    expect(createAddonSession).toHaveBeenCalledTimes(1);
    expect(createAddonSession).toHaveBeenCalledWith({
      cloudProjectNumber: "123456789012",
    });
  });

  it("degrades gracefully to standalone mode if Meet SDK throws NotSupportedInStandalone", async () => {
    const sdk: MeetSdkLike = {
      addon: {
        getFrameType: () => {
          throw new Error("NotSupportedInStandalone");
        },
        createAddonSession: vi.fn(),
      },
    };

    const ctx = await initMeetAddon("123456789012", sdk);
    expect(ctx.mode).toBe("standalone");
    expect(ctx.statusMessage).toContain("NotSupportedInStandalone");
  });
});

