const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

/** `YYYYMMDDHHmmss` in the time zone of the browser, for seconds since 1970. */
export function localTimeString(seconds: number): string {
  const time = new Date(seconds * 1000);
  if (Number.isNaN(time.getTime())) return 'Invalid date'; // as moment.js, which did this before
  return pad(time.getFullYear(), 4) + [time.getMonth() + 1, time.getDate(), time.getHours(), time.getMinutes(), time.getSeconds()].map((value) => pad(value)).join('');
}
