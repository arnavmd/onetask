'use strict';
// Release signatures (Ed25519). The release pipeline signs each update package
// with a private key that never leaves it (a GitHub secret); OneTask carries
// only the public key (config/update-key.pem) and installs nothing whose
// signature doesn't check out. The signature covers the package's version and
// SHA-256, so a changed file or a relabelled old version is refused too.
const crypto = require('crypto');
const fs = require('fs');

const message = (version, sha256) => Buffer.from(`onetask-update\n${version}\n${String(sha256).toLowerCase()}\n`, 'utf8');

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function sign(version, sha256, privateKeyPem) {
  return crypto.sign(null, message(version, sha256), crypto.createPrivateKey(privateKeyPem)).toString('base64');
}

function verify(version, sha256, signature, publicKeyPem) {
  try {
    return crypto.verify(null, message(version, sha256), crypto.createPublicKey(publicKeyPem), Buffer.from(String(signature || ''), 'base64'));
  } catch { return false; }
}

function newKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

module.exports = { sign, verify, sha256File, newKeyPair, message };
