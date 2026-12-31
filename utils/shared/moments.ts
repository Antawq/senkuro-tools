export const LOCALE = 'ru-RU';

const isSameDate = (one: Date, other: Date): boolean => one.toDateString() === other.toDateString();

export function formatMoment(date: Date, now: Date = new Date()): string {
  const timeOfDay = date.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  if (isSameDate(date, now)) return `сегодня, ${timeOfDay}`;
  if (isSameDate(date, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return `вчера, ${timeOfDay}`;
  const isSameYear = date.getFullYear() === now.getFullYear();
  return `${date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', ...(isSameYear ? {} : { year: 'numeric' }) })}, ${timeOfDay}`;
}
