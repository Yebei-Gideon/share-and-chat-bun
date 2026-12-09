// server/api/turn.get.ts
export default defineEventHandler(() => {
  const config = useRuntimeConfig()

  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]

  if (config.turnUrls && config.turnUsername && config.turnCredential) {
    const urls = config.turnUrls
      .split(',')
      .map(u => u.trim())
      .filter(Boolean)

    if (urls.length > 0) {
      iceServers.push({
        urls,
        username: config.turnUsername,
        credential: config.turnCredential
      })
    }
  }

  return { iceServers }
})
