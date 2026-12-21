// Permission rules for HANIEL's window: only its own page, and only the microphone.

/** True when `url` (any form Chromium passes: bare origin, trailing slash, full URL) is our origin. */
export function sameOrigin(url: string, origin: string): boolean {
  try { return new URL(url).origin === origin } catch { return false }
}
