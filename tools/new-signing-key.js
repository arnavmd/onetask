#!/usr/bin/env node
'use strict';
// Makes the release signing key pair, once:
//   private: ~/.config/onetask-release/signing-key.pem (only you can read it; becomes the
//            ONETASK_SIGNING_KEY secret of the GitHub repository)
//   public:  config/update-key.pem (committed; every OneTask checks updates against it)
// Replacing the key means installed copies refuse updates signed with the new one until they
// have a version that carries the new public key, so do it only if the private key leaked.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { newKeyPair } = require('../electron/signing');
const dir = path.join(os.homedir(), '.config', 'onetask-release');
const priv = path.join(dir, 'signing-key.pem');
if (fs.existsSync(priv) && !process.argv.includes('--replace')) { console.error(`${priv} already exists (use --replace only if it leaked)`); process.exit(1); }
const k = newKeyPair();
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
fs.writeFileSync(priv, k.privateKey, { mode: 0o600 });
fs.writeFileSync(path.join(__dirname, '..', 'config', 'update-key.pem'), k.publicKey);
console.log(`Private key: ${priv}\nPublic key:  config/update-key.pem (commit it)`);
