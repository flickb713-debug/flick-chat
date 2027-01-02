'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const runnerTemp = process.env.RUNNER_TEMP || '/tmp';
const githubEnv = process.env.GITHUB_ENV;
const keystorePath = path.join(runnerTemp, 'flick-release.jks');

function appendEnv(key, value) {
  if (!githubEnv) return;
  const safeVal = String(value).replace(/[\r\n]/g, '');
  fs.appendFileSync(githubEnv, `${key}=${safeVal}\n`, 'utf8');
}

function decodeBase64Keystore(input) {
  let raw = String(input || '')
    .replace(/[\uFEFF\u200B-\u200D\u2060\u0000]/g, '')
    .trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  raw = raw
    .replace(/-----BEGIN[^-]*-----/g, '')
    .replace(/-----END[^-]*-----/g, '')
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const mod = raw.length % 4;
  if (mod === 2) raw += '==';
  else if (mod === 3) raw += '=';
  else if (mod === 1) return null;

  if (!raw || !/^[A-Za-z0-9+/]+=*$/.test(raw)) return null;
  const buf = Buffer.from(raw, 'base64');
  if (buf.length < 64) return null;
  return buf;
}

const b64 = process.env.ANDROID_KEYSTORE_BASE64 || '';
const storePass = process.env.ANDROID_KEYSTORE_PASSWORD || '';
const alias = process.env.ANDROID_KEY_ALIAS || '';
const keyPass = process.env.ANDROID_KEY_PASSWORD || storePass;

let valid = false;

if (b64 && storePass && alias) {
  const buf = decodeBase64Keystore(b64);
  if (buf) {
    fs.writeFileSync(keystorePath, buf, { mode: 0o600 });
    try {
      execFileSync(
        'keytool',
        ['-list', '-keystore', keystorePath, '-storepass', storePass, '-alias', alias],
        { stdio: 'pipe' }
      );
      valid = true;
      console.log('Verified release keystore from GitHub secrets.');
      appendEnv('ANDROID_KEYSTORE_PATH', keystorePath);
      appendEnv('EFFECTIVE_KEYSTORE_PASSWORD', storePass);
      appendEnv('EFFECTIVE_KEY_ALIAS', alias);
      appendEnv('EFFECTIVE_KEY_PASSWORD', keyPass);
    } catch {
      console.log('::warning::Secret keystore password or alias did not match decoded ANDROID_KEYSTORE_BASE64.');
    }
  } else {
    console.log('::warning::ANDROID_KEYSTORE_BASE64 could not be decoded as a valid keystore.');
  }
}

if (!valid) {
  console.log(
    '::warning::Using temporary generated release keystore. Re-encode your permanent keystore with base64 -w 0 flick-release.jks for Play Console updates.'
  );
  const genPass = crypto.randomBytes(24).toString('hex');
  const genAlias = 'flickchat';
  console.log(`::add-mask::${genPass}`);
  try {
    fs.unlinkSync(keystorePath);
  } catch {}
  execFileSync(
    'keytool',
    [
      '-genkeypair',
      '-keystore',
      keystorePath,
      '-alias',
      genAlias,
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-storepass',
      genPass,
      '-keypass',
      genPass,
      '-dname',
      'CN=FLICK CHAT Release, OU=FLICK CHAT, O=Flick Chat Inc, C=US',
    ],
    { stdio: 'inherit' }
  );
  fs.chmodSync(keystorePath, 0o600);
  appendEnv('ANDROID_KEYSTORE_PATH', keystorePath);
  appendEnv('EFFECTIVE_KEYSTORE_PASSWORD', genPass);
  appendEnv('EFFECTIVE_KEY_ALIAS', genAlias);
  appendEnv('EFFECTIVE_KEY_PASSWORD', genPass);
}
