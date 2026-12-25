// A repeating event for the visitor's own calendar, so they come back without an account or an email address. The file is
// built in the browser and nothing about it is sent.

/** `months` between reminders, the first one that long after `now`. */
export function reminderFile(months: number, site: string, now: Date): string {
  // Every month has a 28th. A later day would be skipped in some.
  const first = new Date(now.getFullYear(), now.getMonth() + months, Math.min(now.getDate(), 28));
  const date = first.toLocaleDateString('sv').replaceAll('-', '');
  return `${[
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CRX Sniffer//Reminder//EN',
    'BEGIN:VEVENT',
    // Always the same, so adding it again changes the event instead of making a second one.
    'UID:check-extensions@crxsniffer.com',
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART;VALUE=DATE:${date}`,
    `RRULE:FREQ=MONTHLY;INTERVAL=${months}`,
    'SUMMARY:Check browser extensions for changes',
    `DESCRIPTION:${site}`,
    `URL:${site}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')}\r\n`;
}
