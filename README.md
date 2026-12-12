<div align="center">
  <img src="./logo.svg" alt="CipherShare Logo" />
  <h1>
    <a href="https://share-and-chat.onrender.com" target="_blank" rel="noopener noreferrer">
      CipherShare
    </a>
  </h1>
</div>

**Direct Browser-to-Browser End-to-End Encrypted Chat & File Sharing.**

CipherShare is a zero-cloud, peer-to-peer workspace built with **Nuxt 4**, **Nuxt UI**, **Bun**, and **WebRTC**. Messages, direct messages, files, and entire directory trees are encrypted directly in your browser using **ECDH + AES-256-GCM** and streamed straight between connected peers-never stored on a central server.

## Key Features

- **True End-to-End Encryption (ECDH + AES-256-GCM)**
  - Ephemeral key pairs are generated locally in the browser via the Web Crypto API.
  - Every peer-to-peer `RTCDataChannel` derives a shared AES-256-GCM key and exposes human-readable **safety key fingerprints** for out-of-band verification.
- **Direct File & Folder Streaming**
  - Streams individual files and nested folders (`webkitRelativePath`) in 64 KB encrypted binary chunks with `bufferedAmountLow` backpressure control.
  - Automatically bundles folders into downloadable `.zip` archives on the client and caches transferred files locally in **IndexedDB**.
- **Moderated & Open Channels**
  - Create **Approval Required** rooms (where incoming peers wait in a lobby until admitted by the host) or **Open Link** rooms.
  - Host controls include locking/unlocking channels, switching entry policies live, approving/denying knocks, and kicking/banning peers.
- **1-on-1 Direct Messages & Mentions**
  - Switch between room-wide channels and private 1-on-1 peer DMs inside any room.
  - Supports `@username`, `@all` / `@everyone` highlights, message replies, jump-to-quoted-message, and synchronized message deletion.
- **Resilient Multiplexed Signaling**
  - Multiplexes all saved channels over a single WebSocket connection (`/ws`) with 20-second ping/pong heartbeats, foreground visibility recovery, Web Locks background tab retention, an 8-second server-side reconnect grace period, and WebRTC ICE restart / glare handling.
- **Local Vault & Notification Preferences**
  - Inspect IndexedDB storage usage, prune orphaned blobs, export vault backups as JSON, or wipe room/global data at any time.
  - Granular global and per-channel mute controls with Web Audio API chimes and desktop notifications.

---

## Tech Stack

- **Framework:** Nuxt 4 (`ssr: false`) + Vue 3 + TypeScript (`strict: true`)
- **UI & Styling:** Nuxt UI + Tailwind CSS + VueUse
- **Runtime & Signaling:** Bun + Nitro Experimental WebSockets (`server/routes/ws.ts`)
- **Transport & Crypto:** WebRTC (`RTCPeerConnection` + `RTCDataChannel`) & Web Crypto API (`ECDH`, `AES-GCM`)
- **Client Persistence:** IndexedDB (messages & file blobs) + `localStorage` (profile, saved rooms, notification preferences)

---

## Project Structure

```text
├── app/
│   ├── components/
│   │   ├── AppLogo.vue                  # Adaptive SVG logo & wordmark
│   │   ├── profile/                     # Identity, notifications, & IndexedDB vault manager
│   │   └── room/                        # Message list, composer, peer bar, mod drawer, security modal
│   ├── composables/
│   │   ├── p2p/
│   │   │   ├── types.ts                 # Signaling & encrypted DataChannel protocol types
│   │   │   ├── useP2PMessaging.ts       # Encrypted chat, history sync, typing, & notifications
│   │   │   ├── useP2PSignaling.ts       # WebRTC peer lifecycle, ICE restart, & offer glare handling
│   │   │   ├── useP2PTransfer.ts        # Chunked encrypted binary file/folder streaming
│   │   │   ├── useSharedSignalingSocket.ts # Single multiplexed WS with heartbeat & reconnect queue
│   │   │   └── utils.ts                 # Payload sanitization & encryption helpers
│   │   ├── useNotificationPrefs.ts      # Global/channel mute state & desktop alert permissions
│   │   ├── useP2P.ts                    # Room-scoped reactive P2P facade
│   │   └── useP2PManager.ts             # Multi-room session registry & background connections
│   ├── layouts/
│   │   ├── default.vue                  # Lobby layout
│   │   └── room.vue                     # Multi-channel dashboard sidebar & Cmd+K command palette
│   ├── pages/
│   │   ├── index.vue                    # Landing & room creation/join lobby
│   │   ├── profile.vue                  # Identity, alert rules, & storage vault page
│   │   └── room/[id].vue                # Active encrypted channel & DM workspace
│   └── utils/
│       ├── chat.ts                      # Timestamp & message formatting
│       ├── crypto.ts                    # ECDH keygen, AES-GCM JSON/binary encrypt & decrypt
│       ├── file.ts                      # IndexedDB download, ZIP bundling, & file icons
│       ├── notifications.ts             # Mention/reply evaluator & synthesized Web Audio chimes
│       └── storage.ts                   # IndexedDB & localStorage vault persistence
├── public/
│   └── icons/                           # Favicons, Apple touch icons, manifest.json, browserconfig.xml
└── server/
    ├── api/
    │   ├── health.get.ts                # Lightweight keep-alive health check endpoint
    │   └── turn.get.ts                  # STUN/TURN ICE server configuration endpoint
    └── routes/
        └── ws.ts                        # Multiplexed WebSocket signaling & room moderation relay
```
