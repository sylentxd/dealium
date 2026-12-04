/* dealium: time.js
   Dates and time zones. Humble Choice drops on the first Tuesday of each month, 10:00 Pacific. */

(() => {
  "use strict";

  // Time zones offered in the dropdown under each countdown.
  // An empty id means "whatever this device uses".
  const TIME_ZONES = [
    { id: "",                    label: "Local time" },
    { id: "UTC",                 label: "UTC" },
    { id: "America/Los_Angeles", label: "Pacific (US)" },
    { id: "America/New_York",    label: "Eastern (US)" },
    { id: "Europe/London",       label: "London" },
    { id: "Europe/Berlin",       label: "Central Europe" },
    { id: "Asia/Tokyo",          label: "Tokyo" },
    { id: "Australia/Sydney",    label: "Sydney" },
  ];

  /** How many minutes Pacific time is behind UTC at a given moment (480 in winter, 420 in summer). */
  function pacificMinutesBehindUtc(ms) {
    const wholeMinute = Math.floor(ms / 60000) * 60000;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hourCycle: "h23",
      year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
    }).formatToParts(new Date(wholeMinute));

    const p = {};
    for (const part of parts) p[part.type] = Number(part.value);
    return (wholeMinute - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)) / 60000;
  }

  /** Turn a Pacific wall-clock time into a real moment (month is 0-11). */
  function pacificToUtc(year, month, day, hour) {
    const guess = Date.UTC(year, month, day, hour);
    const firstTry = guess + pacificMinutesBehindUtc(guess) * 60000;
    return guess + pacificMinutesBehindUtc(firstTry) * 60000;   // second pass handles daylight-saving edges
  }

  /** The next Humble Choice drop after `now` (milliseconds), or null. */
  function nextHumbleDrop(now) {
    const today = new Date(now);
    for (let monthsAhead = 0; monthsAhead < 4; monthsAhead++) {
      const firstOfMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + monthsAhead, 1));
      const daysToTuesday = (2 - firstOfMonth.getUTCDay() + 7) % 7;   // Tuesday is day 2
      const drop = pacificToUtc(firstOfMonth.getUTCFullYear(), firstOfMonth.getUTCMonth(), 1 + daysToTuesday, 10);
      if (drop > now) return drop;
    }
    return null;
  }

  /** "Thu, Dec 17, 06:00 PM UTC" in the chosen time zone ("" = local). */
  function formatTargetTime(ms, timeZone) {
    try {
      const options = {
        weekday: "short", day: "numeric", month: "short",
        hour: "2-digit", minute: "2-digit", timeZoneName: "short",
      };
      if (timeZone) options.timeZone = timeZone;
      return new Date(ms).toLocaleString(undefined, options);
    } catch {
      return "";
    }
  }

  Object.assign(window.dealium, { TIME_ZONES, nextHumbleDrop, formatTargetTime });
})();
