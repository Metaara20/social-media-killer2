import { describe, expect, test } from "bun:test";
import {
  gmailConfigured,
  gmailError,
  gmailSignIn,
  gmailStatus,
  gmailWayVisible,
  gmailWebClientId,
} from "../src/lib/guard";
import { initialGate, nextGate } from "../src/lib/gateFlow";

describe("gmail web client ID from the build", () => {
  test("reads VITE_GMAIL_WEB_CLIENT_ID and trims it", () => {
    expect(gmailWebClientId({ VITE_GMAIL_WEB_CLIENT_ID: " 123-web.apps.googleusercontent.com " })).toBe(
      "123-web.apps.googleusercontent.com",
    );
  });

  test("still reads the old VITE_GMAIL_CLIENT_ID as a fallback", () => {
    expect(gmailWebClientId({ VITE_GMAIL_CLIENT_ID: "123-old.apps.googleusercontent.com" })).toBe(
      "123-old.apps.googleusercontent.com",
    );
  });

  test("the new variable wins when both are set", () => {
    expect(
      gmailWebClientId({
        VITE_GMAIL_WEB_CLIENT_ID: "new-id",
        VITE_GMAIL_CLIENT_ID: "old-id",
      }),
    ).toBe("new-id");
    expect(gmailWebClientId({ VITE_GMAIL_WEB_CLIENT_ID: "  ", VITE_GMAIL_CLIENT_ID: "old-id" })).toBe("old-id");
  });

  test("empty or missing values mean no client ID", () => {
    expect(gmailWebClientId({})).toBe("");
    expect(gmailWebClientId({ VITE_GMAIL_WEB_CLIENT_ID: "", VITE_GMAIL_CLIENT_ID: "" })).toBe("");
  });
});

describe("mail way without a Google client ID", () => {
  test("the build reports no client ID and no connection, without a crash", async () => {
    // The test build has no VITE_GMAIL_WEB_CLIENT_ID: the way must stay hidden.
    expect(gmailConfigured()).toBe(false);
    const status = await gmailStatus();
    expect(status.configured).toBe(false);
    expect(status.connected).toBe(false);
    expect(await gmailSignIn()).toBeNull();
  });

  test("the way stays hidden without a client ID, even when connected is claimed", () => {
    expect(gmailWayVisible({ configured: false, connected: false })).toBe(false);
    expect(gmailWayVisible({ configured: false, connected: true })).toBe(false);
  });

  test("the way is hidden with a client ID but no linked account", () => {
    expect(gmailWayVisible({ configured: true, connected: false })).toBe(false);
  });

  test("the way appears when a client ID exists and Google is connected", () => {
    expect(gmailWayVisible({ configured: true, connected: true })).toBe(true);
  });

  test("the gate refuses the mail step when no mail way exists", () => {
    const gate = nextGate(initialGate(), "ENTER", { pauseEnabled: false, whyEnabled: false });
    expect(gate.phase).toBe("gate");
    const refused = nextGate(gate, "CHOOSE_MAIL", { mailEnabled: false, whyEnabled: false });
    expect(refused.phase).toBe("gate");
  });

  test("the gate offers the mail step only when mail is enabled", () => {
    const gate = nextGate(initialGate(), "ENTER", { pauseEnabled: false, whyEnabled: false });
    const chosen = nextGate(gate, "CHOOSE_MAIL", { mailEnabled: true, whyEnabled: false });
    expect(chosen.phase).toBe("mail");
  });

  test("error reasons name the Google codes in plain words", () => {
    expect(gmailError(new Error("10: Developer Error"))).toContain("SHA-1");
    expect(gmailError(new Error("12500: Something"))).toContain("12500");
    expect(gmailError(new Error("403 access not configured"))).toContain("Gmail API");
  });
});
