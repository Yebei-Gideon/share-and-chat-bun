// app/utils/chat.ts
import { formatDate } from '@vueuse/core';

export function formatMessageTimestamp(isoString: string): string {
  if (!isoString)
    return '';

  const date = new Date(isoString);
  if (Number.isNaN(date.getTime()))
    return '';

  const now = new Date();
  const timeStr = formatDate(date, 'HH:mm');

  if (date.toDateString() === now.toDateString())
    return `Today at ${timeStr}`;

  return `${formatDate(date, 'MMM D')} at ${timeStr}`;
}
