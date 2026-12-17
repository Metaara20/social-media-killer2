import { describe, expect, test } from "bun:test";
import { gmailConfigured, gmailSignIn, gmailStatus } from "../src/lib/guard";
import { initialGate, nextGate } from "../src/lib/gateFlow";

describe("mail way without a Google client ID", () => {
  test("the build reports no client ID and no connection, without a crash", async () => {
    // The test build has no VITE_GMAIL_CLIENT_ID: the way must stay hidden.
    expect(gmailConfigured()).toBe(false);
    const status = await gmailStatus();
    expect(status.configured).toBe(false);
    expect(status.connected).toBe(false);
    expect(await gmailSignIn()).toBeNull();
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
});
