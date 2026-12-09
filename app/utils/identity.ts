// app/utils/identity.ts

export interface AvatarProviderOption {
  id: string
  label: string
  category: 'DiceBear' | 'RoboHash' | 'Monogram'
  buildUrl: (seed: string, color?: string) => string
}

const ADJECTIVES = [
  'Quantum', 'Cosmic', 'Neon', 'Cyber', 'Stellar', 'Lunar', 'Solar', 'Hyper',
  'Silent', 'Velvet', 'Obsidian', 'Cobalt', 'Electric', 'Phantom', 'Glacial', 'Atomic'
]

const NOUNS = [
  'Falcon', 'Nomad', 'Pulse', 'Spark', 'Vector', 'Orbit', 'Prism', 'Cipher',
  'Beacon', 'Vertex', 'Mirage', 'Zenith', 'Specter', 'Kestrel', 'Drifter', 'Nexus'
]

export const ACCENT_COLORS = [
  { id: 'primary', label: 'Primary', hex: '#6366f1' },
  { id: 'indigo', label: 'Indigo', hex: '#4f46e5' },
  { id: 'cyan', label: 'Cyan', hex: '#06b6d4' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e' },
  { id: 'violet', label: 'Violet', hex: '#8b5cf6' },
  { id: 'teal', label: 'Teal', hex: '#14b8a6' }
] as const

export const AVATAR_PROVIDERS: AvatarProviderOption[] = [
  {
    id: 'dicebear-thumbs',
    label: 'Thumbs',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/thumbs/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-bottts',
    label: 'Bottts',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/bottts-neutral/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-pixel',
    label: 'Pixel Art',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/pixel-art/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-notionists',
    label: 'Notionists',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-lorelei',
    label: 'Lorelei',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/lorelei/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-avataaars',
    label: 'Avataaars',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-identicon',
    label: 'Identicon',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/identicon/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-shapes',
    label: 'Shapes',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-rings',
    label: 'Rings',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/rings/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'dicebear-fun-emoji',
    label: 'Fun Emoji',
    category: 'DiceBear',
    buildUrl: seed => `https://api.dicebear.com/9.x/fun-emoji/svg?seed=${encodeURIComponent(seed)}`
  },
  {
    id: 'robohash-robots',
    label: 'RoboHash Bot',
    category: 'RoboHash',
    buildUrl: seed => `https://robohash.org/${encodeURIComponent(seed)}.png?set=set1&size=160x160`
  },
  {
    id: 'robohash-monsters',
    label: 'RoboHash Monster',
    category: 'RoboHash',
    buildUrl: seed => `https://robohash.org/${encodeURIComponent(seed)}.png?set=set2&size=160x160`
  },
  {
    id: 'robohash-cats',
    label: 'RoboHash Cat',
    category: 'RoboHash',
    buildUrl: seed => `https://robohash.org/${encodeURIComponent(seed)}.png?set=set4&size=160x160`
  },
  {
    id: 'ui-avatars',
    label: 'Initials Badge',
    category: 'Monogram',
    buildUrl: (seed, color = '4f46e5') => {
      const hex = ACCENT_COLORS.find(c => c.id === color)?.hex.replace('#', '') || '4f46e5'
      return `https://ui-avatars.com/api/?name=${encodeURIComponent(seed)}&background=${hex}&color=ffffff&bold=true&size=160`
    }
  }
]

/**
 * Guaranteed offline SVG data-URI fallback if external avatar CDNs are blocked/offline.
 */
export function buildFallbackAvatarDataUrl(label: string, colorId = 'indigo'): string {
  const initials = (label || 'U')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 2)
    .toUpperCase() || 'U'
  const bg = ACCENT_COLORS.find(c => c.id === colorId)?.hex || '#4f46e5'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <rect width="128" height="128" fill="${bg}"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="monospace" font-weight="bold" font-size="48">${initials}</text>
  </svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export function generateLocalRandomUsername(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)] ?? 'Quantum'
  const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)] ?? 'Falcon'
  const num = Math.floor(10 + Math.random() * 89)
  return `${adj}${noun}${num}`
}

function capitalize(word: string): string {
  return word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ''
}

/**
 * Fetches a random username from public APIs (RandomUser & Datamuse) with fast timeout
 * and seamless local fallback.
 */
export async function fetchRandomUsername(): Promise<{ username: string, source: string }> {
  // 1. Try Datamuse public word-association API (adjective + noun)
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2200)
    const [adjRes, nounRes] = await Promise.all([
      fetch('https://api.datamuse.com/words?rel_jjb=future&max=30', { signal: controller.signal }),
      fetch('https://api.datamuse.com/words?ml=spacecraft&max=30', { signal: controller.signal })
    ])
    clearTimeout(timer)

    if (adjRes.ok && nounRes.ok) {
      const adjs = (await adjRes.json()) as Array<{ word: string }>
      const nouns = (await nounRes.json()) as Array<{ word: string }>
      const cleanAdjs = adjs.map(a => a.word).filter(w => /^[a-z]{4,10}$/i.test(w))
      const cleanNouns = nouns.map(n => n.word).filter(w => /^[a-z]{4,10}$/i.test(w))

      if (cleanAdjs.length > 0 && cleanNouns.length > 0) {
        const a = capitalize(cleanAdjs[Math.floor(Math.random() * cleanAdjs.length)]!)
        const n = capitalize(cleanNouns[Math.floor(Math.random() * cleanNouns.length)]!)
        const num = Math.floor(10 + Math.random() * 89)
        return { username: `${a}${n}${num}`, source: 'Datamuse API' }
      }
    }
  } catch {
    // Fall through to next provider
  }

  // 2. Try RandomUser.me public login username API
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2200)
    const res = await fetch('https://randomuser.me/api/?inc=login&noinfo', { signal: controller.signal })
    clearTimeout(timer)

    if (res.ok) {
      const json = (await res.json()) as { results?: Array<{ login?: { username?: string } }> }
      const raw = json.results?.[0]?.login?.username
      if (raw) {
        const formatted = raw
          .split(/[^a-z0-9]/i)
          .filter(Boolean)
          .map(capitalize)
          .join('')
        if (formatted.length >= 4) {
          return { username: formatted, source: 'RandomUser API' }
        }
      }
    }
  } catch {
    // Fall through to local generator
  }

  // 3. Offline deterministic fallback
  return { username: generateLocalRandomUsername(), source: 'Local Generator' }
}
