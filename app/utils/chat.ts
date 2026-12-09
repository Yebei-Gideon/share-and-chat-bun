// app/utils/chat.ts
export function formatMessageTimestamp(isoString: string): string {
  if (!isoString)
    return ''

  const date = new Date(isoString)
  if (Number.isNaN(date.getTime()))
    return ''

  const now = new Date()
  const isToday = date.toDateString() === now.toDateString()
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  if (isToday)
    return `Today at ${timeStr}`

  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' })
  return `${dateStr} at ${timeStr}`
}
