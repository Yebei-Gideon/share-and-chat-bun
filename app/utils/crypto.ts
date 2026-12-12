/** app/utils/crypto.ts */
export interface EphemeralIdentityKeys {
  keyPair: CryptoKeyPair;
  publicKeyJwk: JsonWebKey;
  fingerprint: string;
}

export async function generateEphemeralKeys(): Promise<EphemeralIdentityKeys> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey'],
  );

  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const rawPub = await crypto.subtle.exportKey('raw', keyPair.publicKey);
  const hashBuffer = await crypto.subtle.digest('SHA-256', rawPub);
  const hashArray = Array.from(new Uint8Array(hashBuffer));

  // 8-byte grouped hex fingerprint for human verification
  const fingerprint = hashArray
    .slice(0, 8)
    .map(b => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');

  return { keyPair, publicKeyJwk, fingerprint };
}

export async function deriveSharedAesKey(
  localPrivateKey: CryptoKey,
  remotePublicKeyJwk: JsonWebKey,
): Promise<CryptoKey> {
  const remotePublicKey = await crypto.subtle.importKey(
    'jwk',
    remotePublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: remotePublicKey },
    localPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptJsonPayload(aesKey: CryptoKey, payload: unknown): Promise<{ iv: string; ciphertext: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payload));

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded,
  );

  return {
    iv: bufferToBase64(iv.buffer),
    ciphertext: bufferToBase64(encrypted),
  };
}

export async function decryptJsonPayload<T = any>(
  aesKey: CryptoKey,
  ivBase64: string,
  ciphertextBase64: string,
): Promise<T> {
  const iv = new Uint8Array(base64ToBuffer(ivBase64));
  const ciphertext = base64ToBuffer(ciphertextBase64);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    ciphertext,
  );

  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

export async function encryptBinaryChunk(aesKey: CryptoKey, chunk: ArrayBuffer): Promise<ArrayBuffer> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    chunk,
  );

  // Frame: [12-byte IV][encrypted bytes]
  const combined = new Uint8Array(12 + encrypted.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(encrypted), 12);
  return combined.buffer;
}

export async function decryptBinaryChunk(aesKey: CryptoKey, frame: ArrayBuffer): Promise<ArrayBuffer> {
  const iv = new Uint8Array(frame, 0, 12);
  const ciphertext = frame.slice(12);

  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    ciphertext,
  );
}

function bufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}
