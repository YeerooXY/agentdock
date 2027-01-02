// When a schedule runs, in the clock time of this PC: 09:00 stays 09:00 after the change to summer time. The window
// uses this as well, to show the next run while the form is filled in.
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Only what divides a day, so that it can go on at the same times through the night.
export const EVERY = [1, 2, 3, 4, 6, 8, 12];
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/, DATE = /^20\d\d-\d\d-\d\d$/, DAY_MINUTES = 24 * 60;

const minutesOf = time => time.split(':').reduce((hours, minutes) => hours * 60 + Number(minutes), 0);
function moment(date, time) {
  const [year, month, day] = date.split('-').map(Number), at = new Date(year, month - 1, day, 0, minutesOf(time));
  // The 31st of February would become a day in March.
  return new Date(year, month - 1, day).getMonth() === month - 1 ? at.getTime() : NaN;
}
/** The runs of one day, in minutes after its midnight. An end before the start is on the next morning. */
function starts({ time, hours, to }) {
  const first = minutesOf(time); if (!hours) return [first];
  const span = (minutesOf(to) - first + DAY_MINUTES) % DAY_MINUTES;
  return Array.from({ length: Math.floor(span / (hours * 60)) + 1 }, (_, step) => first + step * hours * 60);
}
const allDay = when => starts(when).length === 24 / when.hours;

/** The checked form of what a person or an agent chose: `once` on a date, or on `days` at a time and, when wanted,
 *  again every few `hours` until the time `to`. */
export function cleanWhen(raw) {
  const { kind, time } = raw || {}, known = value => typeof value === 'string' && TIME.test(value);
  if (!['once', 'days'].includes(kind)) throw new Error('Choose whether it runs once or on certain days.');
  if (!known(time)) throw new Error('Choose a time, for example 09:00.');
  if (kind === 'once') {
    if (typeof raw.date !== 'string' || !DATE.test(raw.date) || Number.isNaN(moment(raw.date, time))) throw new Error('Choose a date.');
    return { kind, date: raw.date, time };
  }
  const days = Array.isArray(raw.days) ? DAYS.map((_, day) => day).filter(day => raw.days.includes(day)) : [];
  if (!days.length) throw new Error('Choose at least one day.');
  if (!raw.hours) return { kind, days, time };
  if (!EVERY.includes(raw.hours)) throw new Error(`It can run again every ${EVERY.slice(0, -1).join(', ')} or ${EVERY.at(-1)} hours.`);
  if (!known(raw.to)) throw new Error('Choose until when it runs again, for example 18:00.');
  const when = { kind, days, time, hours: raw.hours, to: raw.to };
  if (starts(when).length < 2) throw new Error(`The last time has to be at least ${raw.hours === 1 ? 'an hour' : `${raw.hours} hours`} after the first one.`);
  return when;
}

/** The first run after this moment, or null when there is none any more. */
export function nextRun(when, after) {
  if (when.kind === 'once') { const at = moment(when.date, when.time); return at > after ? at : null; }
  const now = new Date(after), at = (day, minutes) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, 0, minutes).getTime();
  // Yesterday's can still go on this morning.
  for (let day = -1; day <= 8; day++) {
    if (!when.days.includes(new Date(at(day, DAY_MINUTES / 2)).getDay())) continue;
    for (const start of starts(when)) if (at(day, start) > after) return at(day, start);
  }
  return null;
}

const listed = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
/** "Weekdays at 09:00", the same words on the PC and the phone. */
export function whenText(when) {
  const { kind, time, hours } = when;
  if (kind === 'once') return `${new Date(moment(when.date, time)).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} at ${time}`;
  const names = [...when.days].sort((a, b) => (a || 7) - (b || 7)).map(day => DAYS[day]);
  const which = { '0,1,2,3,4,5,6': 'Every day', '1,2,3,4,5': 'Weekdays', '0,6': 'Weekends' }[when.days.join()] || (names.length === 1 ? `${names[0]}s` : listed(names.map(name => name.slice(0, 3))));
  if (!hours) return `${which} at ${time}`;
  const again = `very ${hours === 1 ? 'hour' : `${hours} hours`} from ${time}${allDay(when) ? ', day and night' : ` to ${when.to}`}`;
  return when.days.length === 7 ? `E${again}` : `${which} e${again}`;
}
