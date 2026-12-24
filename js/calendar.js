/* dealium: calendar.js
   The calendar button on each countdown: the exact time and its time zone (index.html, countdowns.js),
   and "add to calendar": Google Calendar, or an .ics file
   (Apple Calendar, Outlook, most others). What it adds comes from countdowns.js. */

(() => {
  "use strict";
  const { make, countdowns } = window.dealium;

  const CALENDAR_ICON =
    '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">' +
    '<rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke-linecap="round"/></svg>';

  /** 20261217T180000Z: the date format both Google Calendar and .ics files use. */
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

  /** Text in an .ics file: backslashes, commas, semicolons and line breaks escaped. */
  const icsText = (text) => String(text).replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");

  function googleUrl(event) {
    const params = new URLSearchParams({
      action: "TEMPLATE",
      text: event.title,
      dates: `${stamp(event.start)}/${stamp(event.end)}`,
      details: `${event.details}\n${event.url}`,
    });
    return `https://calendar.google.com/calendar/render?${params}`;
  }

  function icsFile(event) {
    const alarm = event.reminder === "last day"
      ? ["TRIGGER;RELATED=END:-P1D", `DESCRIPTION:${icsText(`Last day of the ${event.title}`)}`]
      : ["TRIGGER:PT0S", `DESCRIPTION:${icsText(event.title)}`];
    return [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//dealium//countdowns//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${event.key}@dealium`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(event.start)}`,
      `DTEND:${stamp(event.end)}`,
      `SUMMARY:${icsText(event.title)}`,
      `DESCRIPTION:${icsText(event.details)}`,
      `URL:${event.url}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", ...alarm, "END:VALARM",
      "END:VEVENT", "END:VCALENDAR", "",
    ].join("\r\n");
  }

  function downloadIcs(event) {
    const blob = new Blob([icsFile(event)], { type: "text/calendar;charset=utf-8" });
    const link = make("a");
    link.href = URL.createObjectURL(blob);
    const name = event.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    link.download = `${name || "Dealium"}.ics`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  /** One "Add to calendar" menu. Its items are made when it opens, so they always match the countdown. */
  function setUp(menu) {
    const id = menu.dataset.calendarFor;
    const summary = make("summary", "calendar-button");
    summary.innerHTML = CALENDAR_ICON;
    summary.title = "Exact time, add to calendar";
    summary.appendChild(make("span", "sr-only", summary.title));
    const list = make("div");
    const panel = make("div", "calendar-menu");
    panel.append(menu.querySelector(".calendar-when"), list);
    menu.append(summary, panel);

    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      const event = countdowns.calendarEvent(id);
      if (!event) {
        list.replaceChildren(make("span", "calendar-empty", "Nothing scheduled yet"));
        return;
      }
      const google = make("a", "calendar-item", "Add to Google Calendar");
      google.href = googleUrl(event);
      google.target = "_blank";
      google.rel = "noopener noreferrer";
      google.addEventListener("click", () => { menu.open = false; });

      const ics = make("button", "calendar-item", "Add to Apple or Outlook (.ics)");
      ics.type = "button";
      ics.addEventListener("click", () => { downloadIcs(event); menu.open = false; });

      list.replaceChildren(google, ics);
    });
  }

  const menus = [...document.querySelectorAll("[data-calendar-for]")];
  menus.forEach(setUp);

  // Close on a click outside, or with Escape.
  document.addEventListener("click", (event) => {
    for (const menu of menus) if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const menu of menus) {
      if (menu.open) { menu.open = false; menu.querySelector("summary").focus(); }
    }
  });
})();
