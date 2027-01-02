'use strict';
// A place whose clock changes twice a year, whatever the PC that runs this test is set to.
process.env.TZ = 'Europe/Berlin';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanWhen, nextRun, whenText } = require('../electron/schedule-time.mjs');

const at = text => new Date(text).getTime(), shown = ms => ms === null ? null : new Date(ms).toLocaleString('sv-SE').slice(0, 16);
/** The next runs one after the other, as Paddock works them out after each run. */
const runs = (when, from, count) => { const found = []; let last = at(from); for (let i = 0; i < count; i++) { last = nextRun(when, last); found.push(shown(last)); if (last === null) break; } return found; };
const WEEK = [1, 2, 3, 4, 5], ALL = [0, 1, 2, 3, 4, 5, 6];

test('a schedule runs on its days and at its time, and never twice for the same moment', () => {
  assert.equal(new Date(2027, 0, 1).getTimezoneOffset(), -60, 'this test needs the time of Berlin');
  const weekdays = cleanWhen({ kind: 'days', days: WEEK, time: '09:00' });
  // 1 January 2027 is a Friday.
  assert.deepEqual(runs(weekdays, '2027-01-01T08:59:00', 3), ['2027-01-01 09:00', '2027-01-04 09:00', '2027-01-05 09:00']);
  assert.deepEqual(runs(weekdays, '2027-01-01T09:00:00', 1), ['2027-01-04 09:00']);
  assert.deepEqual(runs(cleanWhen({ kind: 'days', days: [5], time: '00:00' }), '2027-01-01T00:00:00', 2), ['2027-01-08 00:00', '2027-01-15 00:00']);
});

test('once means one run, and a date that is over has none', () => {
  const once = cleanWhen({ kind: 'once', date: '2027-02-28', time: '23:30' });
  assert.deepEqual(runs(once, '2027-01-01T12:00:00', 2), ['2027-02-28 23:30', null]);
  assert.equal(nextRun(once, at('2027-02-28T23:30:00')), null);
});

test('it can run again every few hours until a time, also past midnight and through the whole day', () => {
  assert.deepEqual(runs(cleanWhen({ kind: 'days', days: WEEK, time: '08:00', hours: 4, to: '18:00' }), '2027-01-01T13:00:00', 4), ['2027-01-01 16:00', '2027-01-04 08:00', '2027-01-04 12:00', '2027-01-04 16:00']);
  // The night from Friday to Saturday belongs to Friday.
  assert.deepEqual(runs(cleanWhen({ kind: 'days', days: [5], time: '22:00', hours: 3, to: '05:00' }), '2027-01-01T21:00:00', 4), ['2027-01-01 22:00', '2027-01-02 01:00', '2027-01-02 04:00', '2027-01-08 22:00']);
  assert.deepEqual(runs(cleanWhen({ kind: 'days', days: [5], time: '22:00', hours: 3, to: '05:00' }), '2027-01-02T02:00:00', 1), ['2027-01-02 04:00']);
  assert.deepEqual(runs(cleanWhen({ kind: 'days', days: ALL, time: '08:15', hours: 8, to: '08:14' }), '2027-01-01T00:00:00', 4), ['2027-01-01 00:15', '2027-01-01 08:15', '2027-01-01 16:15', '2027-01-02 00:15']);
});

test('the clock time stays the same when summer time begins and ends', () => {
  const daily = cleanWhen({ kind: 'days', days: ALL, time: '09:00' });
  assert.deepEqual(runs(daily, '2027-03-27T10:00:00', 2), ['2027-03-28 09:00', '2027-03-29 09:00']);
  assert.deepEqual(runs(daily, '2027-10-30T10:00:00', 2), ['2027-10-31 09:00', '2027-11-01 09:00']);
  // 02:30 does not exist on the first of these days, and it comes twice on the second one.
  const night = cleanWhen({ kind: 'days', days: ALL, time: '02:30' });
  assert.deepEqual(runs(night, '2027-03-27T10:00:00', 2), ['2027-03-28 03:30', '2027-03-29 02:30']);
  assert.deepEqual(runs(night, '2027-10-30T10:00:00', 2), ['2027-10-31 02:30', '2027-11-01 02:30']);
  const hourly = cleanWhen({ kind: 'days', days: ALL, time: '00:00', hours: 1, to: '23:59' });
  assert.deepEqual(runs(hourly, '2027-03-28T00:30:00', 3), ['2027-03-28 01:00', '2027-03-28 03:00', '2027-03-28 04:00']);
});

test('what does not make sense is refused with what to do', () => {
  const refused = (raw, words) => assert.throws(() => cleanWhen(raw), words);
  for (const raw of [null, {}, { kind: 'cron', time: '09:00' }]) refused(raw, /once or on certain days/);
  for (const time of [undefined, 9, '9:00', '24:00', '09:60', '09:00\n']) refused({ kind: 'days', days: ALL, time }, /Choose a time/);
  for (const date of [undefined, '2027-02-31', '2027-13-01', '2027-00-10', '1.1.2027']) refused({ kind: 'once', date, time: '09:00' }, /Choose a date/);
  for (const days of [undefined, [], [7], ['1'], 'Monday']) refused({ kind: 'days', days, time: '09:00' }, /at least one day/);
  refused({ kind: 'days', days: ALL, time: '09:00', hours: 5, to: '18:00' }, /every 1, 2, 3, 4, 6, 8 or 12 hours/);
  refused({ kind: 'days', days: ALL, time: '09:00', hours: 2 }, /until when/);
  refused({ kind: 'days', days: ALL, time: '09:00', hours: 2, to: '10:30' }, /at least 2 hours after/);
  refused({ kind: 'days', days: ALL, time: '09:00', hours: 1, to: '09:00' }, /at least an hour after/);
  // Nothing else comes in with it.
  assert.deepEqual(cleanWhen({ kind: 'days', days: [3, 1, 3, 9], time: '09:00', date: '2027-01-01', hours: 0, to: '10:00', command: 'evil' }), { kind: 'days', days: [1, 3], time: '09:00' });
});

test('the words say when it runs', () => {
  const said = raw => whenText(cleanWhen({ kind: 'days', time: '09:00', ...raw }));
  assert.equal(said({ days: ALL }), 'Every day at 09:00');
  assert.equal(said({ days: WEEK }), 'Weekdays at 09:00');
  assert.equal(said({ days: [0, 6] }), 'Weekends at 09:00');
  assert.equal(said({ days: [1] }), 'Mondays at 09:00');
  assert.equal(said({ days: [0, 1, 3] }), 'Mon, Wed and Sun at 09:00');
  assert.equal(said({ days: ALL, hours: 2, to: '18:00' }), 'Every 2 hours from 09:00 to 18:00');
  assert.equal(said({ days: WEEK, hours: 1, to: '18:00' }), 'Weekdays every hour from 09:00 to 18:00');
  assert.equal(said({ days: ALL, hours: 6, to: '08:59' }), 'Every 6 hours from 09:00, day and night');
  assert.equal(said({ kind: 'once', date: '2027-01-03' }), '3 January 2027 at 09:00');
});
