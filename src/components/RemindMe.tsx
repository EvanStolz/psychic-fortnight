'use client';

import { useState } from 'react';
import { download } from '@/lib/ui/download';
import { reminderFile } from '@/lib/ui/reminder';

/** Saves a repeating event for the visitor's own calendar. */
export function RemindMe() {
  const [months, setMonths] = useState(1);
  return (
    <div className="panel">
      <p>Adds a repeating event to your own calendar. It is a small file you open, so we never learn about it.</p>
      <select aria-label="How often" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
        <option value={1}>Every month</option>
        <option value={3}>Every 3 months</option>
      </select>
      <button type="button" className="try" onClick={() => download('crx-sniffer-reminder.ics', reminderFile(months, window.location.origin, new Date()), 'text/calendar')}>
        Add to calendar
      </button>
    </div>
  );
}
