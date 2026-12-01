// Builds trip calendar events (trip dates, task deadlines, route stops with a time)
// and turns them into an iCalendar (.ics) file or "Add to Google Calendar" links.
// Pure functions - no database access - so they are easy to unit test.

const pad = (n) => String(n).padStart(2, '0');

// 20261205T093000Z
const utcStamp = (d) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
  `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

// 20261205 (all-day events)
const dayStamp = (d) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;

const parseDay = (value) => {
  if (!value) return null;
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

export const escapeIcsText = (text) =>
  String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

// Lines longer than 75 octets must be folded (RFC 5545)
export const foldLine = (line) => {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  for (let i = 75; i < line.length; i += 74) parts.push(` ${line.slice(i, i + 74)}`);
  return parts.join('\r\n');
};

/**
 * @returns {Array<{uid, title, description, location, allDay, start: Date, end: Date, kind}>}
 */
export function buildCalendarEvents({ trip, tasks = [], stops = [], memberNames = {} }) {
  const events = [];

  const startDay = parseDay(trip?.start_date);
  const endDay = parseDay(trip?.end_date) || startDay;
  if (startDay) {
    events.push({
      uid: `trip-${trip.trip_id}@journiq`,
      title: trip.title,
      description: `Journiq trip to ${trip.destination || 'your destination'}.`,
      location: trip.destination || '',
      allDay: true,
      start: startDay,
      end: addDays(endDay, 1), // all-day end date is exclusive
      kind: 'trip',
    });
  }

  for (const task of tasks) {
    if (!task.due_date) continue;
    const due = new Date(task.due_date);
    if (Number.isNaN(due.getTime())) continue;
    const who = task.assigned_to ? memberNames[task.assigned_to] : null;
    events.push({
      uid: `task-${task.task_id}@journiq`,
      title: `Task due: ${task.title}`,
      description: [
        task.description,
        who ? `Assigned to ${who}` : 'Unassigned',
        `Status: ${String(task.status || 'pending').replace('_', ' ')}`,
      ].filter(Boolean).join('\n'),
      location: trip?.destination || '',
      allDay: false,
      start: due,
      end: new Date(due.getTime() + 60 * 60 * 1000),
      kind: 'task',
    });
  }

  for (const stop of stops) {
    if (!stop.starts_at) continue;
    const at = new Date(stop.starts_at);
    if (Number.isNaN(at.getTime())) continue;
    events.push({
      uid: `stop-${stop.event_id}@journiq`,
      title: `Stop: ${stop.title}`,
      description: `Route stop on ${trip?.title || 'your trip'}.`,
      location: stop.location || stop.title,
      allDay: false,
      start: at,
      end: new Date(at.getTime() + 60 * 60 * 1000),
      kind: 'stop',
    });
  }

  return events.sort((a, b) => a.start - b.start);
}

export function buildIcs(events, { calendarName = 'Journiq trip', now = new Date() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Journiq//Trip Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.uid}`);
    lines.push(`DTSTAMP:${utcStamp(now)}`);
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dayStamp(ev.start)}`);
      lines.push(`DTEND;VALUE=DATE:${dayStamp(ev.end)}`);
    } else {
      lines.push(`DTSTART:${utcStamp(ev.start)}`);
      lines.push(`DTEND:${utcStamp(ev.end)}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    if (ev.location) lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

// Opens Google Calendar's "new event" screen filled in - no API key / OAuth needed
export function googleCalendarUrl(ev) {
  const fmt = ev.allDay ? dayStamp : utcStamp;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${fmt(ev.start)}/${fmt(ev.end)}`,
    details: ev.description || '',
    location: ev.location || '',
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
