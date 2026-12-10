// @vitest-environment node
// After sign-in on a browser that has never opened this account (e.g. Safari
// after a password-reset link): the app loads the existing household and says
// "Welcome back, <name>" — it never shows onboarding or an empty "new" account
// first. Onboarding only appears when the account truly has no household.
// The real App in headless Chrome (tests/visual/harness), new look; fresh=1
// clears this browser's data; hhsync=1 routes household calls to the dev
// server's in-memory row (/__hh).
// Skipped when no Chrome binary is found (set CHROME_PATH).
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startServer, captureScreen, CHROME } from "../visual/capture.mjs";
import { householdData, BETA_HH } from "../visual/fixtures.js";

describe.skipIf(!CHROME)("sign-in on a fresh browser", function () {
  var srv, base, existing, newAcct, offline, rowNew;
  var opts = { redesign: true, plus: true, scope: "root", fresh: true };
  async function reset(row) { await fetch(base + "/__hh/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(row) }); }

  beforeAll(async function () {
    srv = await startServer();
    base = srv.url.replace(/\/$/, "");
    // Existing account: the household is on the server.
    var data = householdData(BETA_HH, {});
    data.onboardingState = { complete: true, version: 1 };
    await reset({ id: BETA_HH, owner_id: "u_harness", data: data, updated_at: "2026-11-13T15:00:00.000Z" });
    existing = await captureScreen(srv.url, "anchor", [["loaded", "!wait:3000"]], Object.assign({ hhsync: true }, opts));
    // Genuinely new account: nothing on the server.
    await reset(null);
    newAcct = await captureScreen(srv.url, "anchor", [["loaded", "!wait:3000"]], Object.assign({ hhsync: true }, opts));
    rowNew = await (await fetch(base + "/__hh/row")).json();
    // Household lookup can't complete (network down).
    offline = await captureScreen(srv.url, "anchor", [["waiting", "!wait:1500"]], opts);
  }, 400000);
  afterAll(async function () { if (srv) await srv.server.close(); });

  it("existing account: household loads, greeted by name, no onboarding", function () {
    var h = existing.loaded;
    expect(h).toContain("Welcome back, Lindsey");
    expect(h).not.toContain("Let's get you set up");
    expect(h).not.toContain('data-testid="household-loading"');
    expect(h).toContain("Soccer practice"); // the real household's data is there
  });

  it("new account: a household is created and onboarding opens, no welcome back", function () {
    expect(rowNew && rowNew.id).toBeTruthy();
    expect(newAcct.loaded).toContain("Let's get you set up");
    expect(newAcct.loaded).not.toContain("Welcome back");
  });

  it("while the household hasn't loaded: a loading screen, never onboarding or an empty account", function () {
    expect(offline.waiting).toContain('data-testid="household-loading"');
    expect(offline.waiting).toContain("Loading your household");
    expect(offline.waiting).not.toContain("Let's get you set up");
  });
});
