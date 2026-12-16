/**
 * "Add to my calendar" links for a private .ics feed: Google and Outlook on the web subscribe from a
 * page of theirs; Apple Calendar (and desktop Outlook) open a webcal:// link.
 */
export function calendarLinks(feedUrl: string, name: string): { google: string; apple: string; outlook: string } {
  const webcal = feedUrl.replace(/^https?:/, "webcal:");
  return {
    google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
    apple: webcal,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl)}&name=${encodeURIComponent(name)}`,
  };
}
