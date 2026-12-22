#!/usr/bin/env node
/**
 * Makes a new notary signing key (prompt 31, 6.4). Run by .github/workflows/notary-key.yml.
 * stdout: the private key (PKCS#8, base64) and nothing else, to be piped straight into the secret store.
 * stderr: the public key, for src/domain/notary/publishedKeys.ts.
 */
import { createHash, webcrypto } from 'node:crypto';

if (process.stdout.isTTY) {
  process.stderr.write('Refusing to print a private key on a screen; pipe it into the secret store.\n');
  process.exit(1);
}
const pair = await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
const publicHex = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
const keyId = `cnk_${createHash('sha256').update(`CAELUS-NOTARY-KEY-V1\n${publicHex}`).digest('hex').slice(0, 24)}`;
process.stderr.write(`${JSON.stringify({ key_id: keyId, public_key_hex: publicHex, valid_from_utc: new Date().toISOString() })}\n`);
process.stdout.write(Buffer.from(await webcrypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64'));
