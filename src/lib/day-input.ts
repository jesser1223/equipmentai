/** A date as "YYYY-MM-DD" in the browser's own time zone, for date pickers. Defaults to today. */
export function localDayInput(value?: string | Date | null) {
  const date = value == null ? new Date() : new Date(value);
  if (isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Tells the server the browser's time zone, so a picked day is saved as that day here, not in London. */
export function rememberTimeZone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) document.cookie = `tz=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    // Older browsers: the server falls back to Toronto time.
  }
}
