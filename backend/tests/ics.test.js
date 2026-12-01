import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendarEvents, buildIcs, googleCalendarUrl, escapeIcsText, foldLine } from '../src/utils/ics.js';

const trip = { trip_id: 't1', title: 'Ella Family Trip', destination: 'Ella, Sri Lanka', start_date: '2026-12-05', end_date: '2026-12-08' };

test('trip becomes an all-day event whose end date is exclusive', () => {
  const [ev] = buildCalendarEvents({ trip });
  assert.equal(ev.allDay, true);
  const ics = buildIcs([ev], { now: new Date('2026-12-01T00:00:00Z') });
  assert.match(ics, /DTSTART;VALUE=DATE:20261205/);
  assert.match(ics, /DTEND;VALUE=DATE:20261209/);
});

test('tasks with a due date are exported, tasks without are skipped', () => {
  const tasks = [
    { task_id: 'a', title: 'Book tuk-tuk', due_date: '2026-12-03T09:00:00Z', status: 'pending', assigned_to: 'm1' },
    { task_id: 'b', title: 'No date', due_date: null },
  ];
  const events = buildCalendarEvents({ trip, tasks, memberNames: { m1: 'Asheni' } });
  assert.equal(events.filter((e) => e.kind === 'task').length, 1);
  const task = events.find((e) => e.kind === 'task');
  assert.match(task.description, /Assigned to Asheni/);
});

test('events are sorted by start time', () => {
  const tasks = [{ task_id: 'a', title: 'Early', due_date: '2026-12-01T09:00:00Z' }];
  const events = buildCalendarEvents({ trip, tasks });
  assert.equal(events[0].kind, 'task');
});

test('route stops only export when they have a time', () => {
  const stops = [
    { event_id: 's1', title: 'Nine Arches Bridge', starts_at: '2026-12-06T04:00:00Z' },
    { event_id: 's2', title: 'Little Adam\'s Peak', starts_at: null },
  ];
  const events = buildCalendarEvents({ trip, stops });
  assert.equal(events.filter((e) => e.kind === 'stop').length, 1);
});

test('ICS text is escaped and uses CRLF line endings', () => {
  assert.equal(escapeIcsText('a, b; c\nd'), 'a\\, b\\; c\\nd');
  const ics = buildIcs(buildCalendarEvents({ trip }));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

test('long lines are folded to 75 characters', () => {
  const folded = foldLine(`SUMMARY:${'x'.repeat(200)}`);
  for (const line of folded.split('\r\n')) assert.ok(line.length <= 75);
});

test('google calendar link carries title and dates', () => {
  const [ev] = buildCalendarEvents({ trip });
  const url = googleCalendarUrl(ev);
  assert.match(url, /^https:\/\/calendar\.google\.com\/calendar\/render\?/);
  assert.match(url, /dates=20261205%2F20261209/);
});
