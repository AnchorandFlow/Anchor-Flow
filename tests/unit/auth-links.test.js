// Password-reset / sign-in links: a failed link (expired, already used, or
// replaced by a newer email) is explained instead of silently showing the
// sign-in screen; links always point at the main site address; coming back
// from a link flags the greeting.
import { describe, it, expect, beforeEach, vi } from "vitest";

async function load(url) {
  window.history.replaceState(null, "", url);
  vi.resetModules();
  return import("../../src/lib/supabase.js");
}

describe("auth links", function () {
  beforeEach(function () { sessionStorage.clear(); });

  it("an expired / used link is explained, once", async function () {
    var m = await load("/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
    var msg = m.authLinkError();
    expect(msg).toMatch(/expired or was already used/);
    expect(msg).toMatch(/newest/);
    expect(m.authLinkError()).toBeNull();
  });

  it("any other link error gets a general line", async function () {
    var m = await load("/?error=server_error&error_description=x");
    expect(m.authLinkError()).toMatch(/didn't work/);
  });

  it("no error, no message", async function () {
    var m = await load("/");
    expect(m.authLinkError()).toBeNull();
  });

  it("reset links go to the main site address (local dev keeps its own)", async function () {
    var m = await load("/");
    // jsdom runs on localhost
    expect(m.authRedirectUrl()).toBe(window.location.origin);
    var src = (await import("node:fs")).readFileSync("src/lib/supabase.js", "utf8");
    expect(src).toContain('return "https://www.anchorandflowapp.com"');
  });

  it("coming back from a sign-in link flags the welcome-back greeting", async function () {
    await load("/#access_token=abc&type=recovery&refresh_token=def");
    expect(sessionStorage.getItem("af_justSignedIn")).toBe("1");
  });

  it("the forgot-password button can't send twice in a row", function () {
    var src = require("node:fs").readFileSync("src/components/AuthScreen.jsx", "utf8");
    expect(src).toContain("if (resetBusy) return");
    expect(src).toContain("redirectTo: authRedirectUrl()");
    expect(src).not.toContain("alert(");
  });
});
