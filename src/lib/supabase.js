import { createClient } from "@supabase/supabase-js"

const SUPABASE_URL = "https://sbgbyptkunvyxjfpzght.supabase.co"
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNiZ2J5cHRrdW52eXhqZnB6Z2h0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ0Njk2MDYsImV4cCI6MjA5MDA0NTYwNn0.jbrKplCdnPeqS3QEKMDMClsIVBvQYgph_U5xK5iCxY0"

// A sign-in or password-reset link that failed (expired, already used, or
// replaced by a newer email) comes back as #error=…&error_code=… in the URL.
// The client below clears the URL while it checks it, so note the reason
// first; AuthScreen explains it and offers a new link (authLinkError()).
function captureAuthLinkError() {
  try {
    var raw = (window.location.hash || "").replace(/^#/, "") + "&" + (window.location.search || "").replace(/^\?/, "")
    var q = new URLSearchParams(raw)
    var code = q.get("error_code") || (q.get("error") ? q.get("error") : "")
    if (!code) return
    sessionStorage.setItem("af_authLinkError", JSON.stringify({ code: code, at: Date.now() }))
  } catch { /* no window / storage */ }
}
captureAuthLinkError()

// Coming back from a sign-in, Google or password-reset link: remember it for
// this tab so the app greets the person once their household has loaded
// ("Welcome back, …"). AuthScreen's own sign-in sets the same flag.
export function markJustSignedIn() { try { sessionStorage.setItem("af_justSignedIn", "1") } catch { /* storage blocked */ } }
try {
  var _h = window.location.hash || "", _q = window.location.search || ""
  if (/(^|[#&])access_token=/.test(_h) || /[?&]code=/.test(_q)) markJustSignedIn()
} catch { /* no window */ }

// Friendly line for a failed link, or null. Read once (cleared on read).
export function authLinkError() {
  try {
    var v = JSON.parse(sessionStorage.getItem("af_authLinkError") || "null")
    sessionStorage.removeItem("af_authLinkError")
    if (!v || !v.code) return null
    if (v.code === "otp_expired") return "That link has expired or was already used. Each new email replaces the one before it, so use the newest one, or send a fresh link below."
    return "That link didn't work. Send a fresh link below and use the newest email."
  } catch { return null }
}

// Password-reset and sign-in links always go to the main site address, so
// they never depend on which address (www or not, a preview link) the
// request was made from. Local development keeps its own address.
export function authRedirectUrl() {
  try {
    var h = window.location.hostname
    if (h === "localhost" || h === "127.0.0.1") return window.location.origin
  } catch { /* no window */ }
  return "https://www.anchorandflowapp.com"
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: "af_supabase_session",
  }
})
