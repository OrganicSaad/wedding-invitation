import { publicEvent } from '@/lib/server';
import Invitation from './invitation';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const { event, available } = await publicEvent();
  const start = new Date(`${event.date}T${(event.start_time || '00:00').slice(0, 5)}:00+03:00`);
  const timeZone = 'Asia/Kuwait';
  const labels = (locale: string) => ({
    date: new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone }).format(start),
    time: event.start_time ? new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone }).format(start) : null,
  });

  return <Invitation event={event} available={available} timestamp={start.getTime()}
    dateLabels={{ ar: labels('ar-KW'), en: labels('en-GB') }} />;
}
