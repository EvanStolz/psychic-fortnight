// CRX3 container: protobuf header, then a zip. Verifies every signature and that the ID comes from a signing key.
// Format: https://source.chromium.org/chromium/chromium/src/+/main:components/crx_file/crx3.proto

import { concat } from './helpers';
import type { Signature } from './types';

const MAGIC = 0x34327243; // "Cr24", little-endian
const SIGNED_DATA_PREFIX = new TextEncoder().encode('CRX3 SignedData\x00');
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' };

interface KeyProof {
  publicKey: Uint8Array;
  signature: Uint8Array;
}

interface CrxHeader {
  rsa: KeyProof[];
  ecdsa: KeyProof[];
  signedHeaderData: Uint8Array | null;
  /** The 16-byte ID from the signed header, as Chrome's a-p letters. */
  declaredId: string | null;
  archive: Uint8Array;
}

export type Container = { kind: 'crx3'; header: CrxHeader } | { kind: 'crx2' } | { kind: 'zip'; archive: Uint8Array };

export class PackageError extends Error {}

/** Splits a download into its header and zip archive. Plain zips (Firefox, unpacked uploads) pass through. */
export function readContainer(bytes: Uint8Array): Container {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) return { kind: 'zip', archive: bytes };
  if (bytes.length < 12) throw new PackageError('File is too short to be an extension package.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) throw new PackageError('Not a CRX or zip file.');
  const version = view.getUint32(4, true);
  if (version === 2) return { kind: 'crx2' };
  if (version !== 3) throw new PackageError(`Unknown CRX version ${version}.`);
  const headerEnd = 12 + view.getUint32(8, true);
  if (headerEnd > bytes.length) throw new PackageError('CRX header runs past the end of the file.');

  const header: CrxHeader = { rsa: [], ecdsa: [], signedHeaderData: null, declaredId: null, archive: bytes.subarray(headerEnd) };
  readProto(bytes.subarray(12, headerEnd), (num, field) => {
    if (num === 2) header.rsa.push(readProof(field));
    if (num === 3) header.ecdsa.push(readProof(field));
    if (num === 10000) header.signedHeaderData = field;
  });
  readProto(header.signedHeaderData ?? new Uint8Array(), (num, field) => {
    if (num === 1 && field.length === 16) header.declaredId = idFromBytes(field);
  });
  return { kind: 'crx3', header };
}

/** Checks every proof in the header and that the declared ID belongs to one of the RSA keys. */
export async function verifyCrx({ signedHeaderData, declaredId, rsa, ecdsa, archive }: CrxHeader): Promise<Signature> {
  const failed = (detail: string): Signature => ({ status: 'failed', detail });
  if (!signedHeaderData || !declaredId) return failed('The package has no signed ID.');
  if (rsa.length + ecdsa.length === 0) return failed('The package carries no signatures.');

  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, signedHeaderData.length, true);
  const message = concat([SIGNED_DATA_PREFIX, size, signedHeaderData, archive]);
  for (const proof of rsa) if (!(await verifies(RSA, proof.publicKey, proof.signature, message))) return failed('An RSA signature does not match the contents.');
  for (const proof of ecdsa) if (!(await verifies(ECDSA, proof.publicKey, derToRaw(proof.signature, 32), message))) return failed('An ECDSA signature does not match the contents.');

  const keyIds = await Promise.all(rsa.map((proof) => idFromPublicKey(proof.publicKey)));
  if (!keyIds.includes(declaredId)) return failed('The extension ID does not come from any signing key.');
  return { status: 'verified', detail: `${rsa.length + ecdsa.length} signatures match, ID matches its key.` };
}

async function verifies(algorithm: typeof RSA, publicKey: Uint8Array, signature: Uint8Array | null, message: Uint8Array<ArrayBuffer>): Promise<boolean> {
  if (!signature) return false;
  try {
    const key = await crypto.subtle.importKey('spki', new Uint8Array(publicKey), algorithm, false, ['verify']);
    return await crypto.subtle.verify(algorithm, key, new Uint8Array(signature), message);
  } catch {
    return false;
  }
}

/** Chrome's extension ID: the first 16 bytes of SHA-256 of the public key, as letters a-p. */
export async function idFromPublicKey(spki: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(spki));
  return idFromBytes(new Uint8Array(hash, 0, 16));
}

export function idFromBytes(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => String.fromCharCode(97 + (b >> 4), 97 + (b & 15))).join('');
}

/** CRX stores ECDSA signatures as DER; WebCrypto wants the raw r||s pair. */
export function derToRaw(der: Uint8Array, size: number): Uint8Array | null {
  if (der[0] !== 0x30) return null;
  const length = der[1] ?? 0;
  let at = length & 0x80 ? 2 + (length & 0x7f) : 2;
  const out = new Uint8Array(size * 2);
  for (const end of [size, size * 2]) {
    if (der[at] !== 0x02) return null;
    const from = at + 2;
    at = from + (der[at + 1] ?? 0);
    if (at > der.length) return null;
    let number = der.subarray(from, at);
    while (number.length > size && number[0] === 0) number = number.subarray(1);
    if (number.length > size) return null;
    out.set(number, end - number.length);
  }
  return out;
}

function readProof(bytes: Uint8Array): KeyProof {
  const proof: KeyProof = { publicKey: new Uint8Array(), signature: new Uint8Array() };
  readProto(bytes, (num, field) => {
    if (num === 1) proof.publicKey = field;
    if (num === 2) proof.signature = field;
  });
  return proof;
}

/** Reads a protobuf message, calling `take` with each length-prefixed field. CRX headers use no other kind. */
function readProto(bytes: Uint8Array, take: (num: number, field: Uint8Array) => void): void {
  let at = 0;
  const varint = (): number => {
    let result = 0;
    for (let shift = 0; shift <= 49; shift += 7) {
      const b = bytes[at++];
      if (b === undefined) throw new PackageError('Truncated CRX header.');
      result += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) return result;
    }
    throw new PackageError('Malformed CRX header.');
  };
  while (at < bytes.length) {
    const key = varint();
    const wire = key & 7;
    if (wire === 0) varint();
    else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else if (wire === 2) {
      const end = varint() + at;
      if (end > bytes.length) throw new PackageError('Truncated CRX header.');
      take(Math.floor(key / 8), bytes.subarray(at, end));
      at = end;
    } else throw new PackageError('Malformed CRX header.');
  }
}
