const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { validateMeterData } = require('../validator/validate_meterdata');

const os = require('node:os');
const KEY_DIR = path.join(__dirname, 'keys');
const PRIV_PATH = path.join(KEY_DIR, 'ed25519_private.pem');
const PUB_PATH = path.join(KEY_DIR, 'ed25519_public.pem');

let cachedKeypair = null;

/**
 * Deterministic JSON canonicalization (sorted keys recursively) so signatures
 * verify reliably across serialization round-trips.
 */
function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(value[k])).join(',') + '}';
}

function ensureKeypair() {
  if (cachedKeypair) return cachedKeypair;

  // 1. Optional stable key from environment variable (ideal for Vercel production)
  if (process.env.IES_ED25519_PRIVATE_KEY) {
    const privateKey = crypto.createPrivateKey(process.env.IES_ED25519_PRIVATE_KEY.replace(/\\n/g, '\n'));
    const publicKey = crypto.createPublicKey(privateKey);
    cachedKeypair = { privateKey, publicKey };
    return cachedKeypair;
  }

  // 2. Local persisted keypair (or /tmp on serverless read-only filesystems like Vercel)
  const tmpDir = path.join(os.tmpdir(), 'ies-adapter-keys');
  const candidates = [
    { dir: KEY_DIR, priv: PRIV_PATH, pub: PUB_PATH },
    { dir: tmpDir, priv: path.join(tmpDir, 'ed25519_private.pem'), pub: path.join(tmpDir, 'ed25519_public.pem') }
  ];

  for (const loc of candidates) {
    try {
      if (fs.existsSync(loc.priv) && fs.existsSync(loc.pub)) {
        cachedKeypair = {
          privateKey: crypto.createPrivateKey(fs.readFileSync(loc.priv, 'utf8')),
          publicKey: crypto.createPublicKey(fs.readFileSync(loc.pub, 'utf8'))
        };
        return cachedKeypair;
      }
    } catch {
      // ignore read errors
    }
  }

  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  for (const loc of candidates) {
    try {
      fs.mkdirSync(loc.dir, { recursive: true });
      fs.writeFileSync(loc.priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), 'utf8');
      fs.writeFileSync(loc.pub, publicKey.export({ type: 'spki', format: 'pem' }), 'utf8');
      break;
    } catch {
      // Fall through to /tmp or pure in-memory on read-only FS
    }
  }

  cachedKeypair = { privateKey, publicKey };
  return cachedKeypair;
}

function getDidDocument(issuerDid = 'did:web:ies-adapter.example') {
  const { publicKey } = ensureKeypair();
  const jwk = publicKey.export({ format: 'jwk' });
  const keyId = `${issuerDid}#key-1`;
  return {
    '@context': [
      'https://www.w3.org/ns/did/v1',
      'https://w3id.org/security/suites/jws-2020/v1'
    ],
    id: issuerDid,
    verificationMethod: [
      {
        id: keyId,
        type: 'JsonWebKey2020',
        controller: issuerDid,
        publicKeyJwk: {
          kty: jwk.kty,
          crv: jwk.crv,
          x: jwk.x
        }
      }
    ],
    authentication: [keyId],
    assertionMethod: [keyId]
  };
}

/**
 * Signs a MeterData v0.6 profile array into a W3C MeterDataCredential v0.6
 * using real Ed25519 cryptography.
 */
function signMeterDataCredential({
  profiles,
  issuerDid = 'did:web:ies-adapter.example',
  issuerName = 'IES Adapter Demo Platform',
  issuerLicense = 'SERC-AMISP-2026-DEMO',
  consumerDid = 'did:web:discom.example:consumers:RR-1234'
}) {
  const { privateKey } = ensureKeypair();
  const now = new Date();
  const nextYear = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  const credentialWithoutProof = {
    '@context': [
      'https://www.w3.org/ns/credentials/v2',
      'https://schema.nfh.global/EnergyCredential/v2.0/context.jsonld',
      'https://india-energy-stack.github.io/ies-accelerator/schemas/MeterDataCredential/v0.6/context.jsonld'
    ],
    id: `urn:uuid:${crypto.randomUUID()}`,
    type: ['VerifiableCredential', 'MeterDataCredential'],
    issuer: {
      id: issuerDid,
      name: issuerName,
      licenseNumber: issuerLicense
    },
    validFrom: now.toISOString(),
    validUntil: nextYear.toISOString(),
    credentialStatus: {
      id: `https://dedi.global/dedi/query/${issuerDid}/vc-revocation-registry`,
      type: 'dediregistry',
      statusPurpose: 'revocation',
      statusListCredential: `https://dedi.global/dedi/lookup/${issuerDid}/vc-revocation-registry`
    },
    credentialSubject: {
      id: consumerDid,
      meterData: profiles.map((p) => ({
        '@context': 'https://india-energy-stack.github.io/ies-accelerator/schemas/MeterData/v0.6/context.jsonld',
        ...p
      }))
    }
  };

  const payloadBytes = Buffer.from(canonicalize(credentialWithoutProof), 'utf8');
  const sigBytes = crypto.sign(null, payloadBytes, privateKey);

  return {
    ...credentialWithoutProof,
    proof: {
      type: 'Ed25519Signature2020',
      created: now.toISOString(),
      verificationMethod: `${issuerDid}#key-1`,
      proofPurpose: 'assertionMethod',
      proofValue: sigBytes.toString('base64url')
    }
  };
}

/**
 * Independently verifies a MeterDataCredential:
 *  1. Issuer DID & verificationMethod check
 *  2. MeterData v0.6 schema & semantic validation
 *  3. Ed25519 cryptographic signature check (detects any 1-character tampering)
 */
function verifyMeterDataCredential(credential) {
  const checks = {
    structureValid: false,
    issuerResolved: false,
    schemaValid: false,
    signatureValid: false
  };
  const errors = [];

  if (!credential || typeof credential !== 'object') {
    return { verified: false, checks, errors: ['Credential must be a JSON object.'] };
  }

  // 1. Structure
  const hasVcType = Array.isArray(credential.type) && credential.type.includes('VerifiableCredential') && credential.type.includes('MeterDataCredential');
  if (hasVcType && credential.issuer?.id && credential.credentialSubject?.meterData && credential.proof?.proofValue) {
    checks.structureValid = true;
  } else {
    errors.push('Missing required MeterDataCredential fields (type, issuer, credentialSubject.meterData, or proof).');
  }

  // 2. Resolve DID document
  const issuerDid = credential.issuer?.id || '';
  const didDoc = getDidDocument(issuerDid);
  const vm = didDoc.verificationMethod.find((m) => m.id === credential.proof?.verificationMethod);
  if (vm && vm.publicKeyJwk) {
    checks.issuerResolved = true;
  } else {
    errors.push(`Verification method '${credential.proof?.verificationMethod}' not found in DID document for '${issuerDid}'.`);
  }

  // 3. Validate embedded MeterData v0.6
  const mdValidation = validateMeterData(credential.credentialSubject?.meterData || []);
  checks.schemaValid = mdValidation.valid;
  if (!mdValidation.valid) {
    errors.push(...mdValidation.errors);
  }

  // 4. Verify Ed25519 signature
  if (checks.structureValid && checks.issuerResolved) {
    try {
      const { proof, ...unsigned } = credential;
      const pubKey = crypto.createPublicKey({ key: vm.publicKeyJwk, format: 'jwk' });
      const payloadBytes = Buffer.from(canonicalize(unsigned), 'utf8');
      const sigBytes = Buffer.from(proof.proofValue, 'base64url');
      checks.signatureValid = crypto.verify(null, payloadBytes, pubKey, sigBytes);
      if (!checks.signatureValid) {
        errors.push('SIGNATURE MISMATCH: Tampering detected! One or more values were modified after signing.');
      }
    } catch (err) {
      errors.push(`Signature verification error: ${err.message}`);
    }
  }

  return {
    verified: checks.structureValid && checks.issuerResolved && checks.schemaValid && checks.signatureValid,
    checks,
    errors,
    validationStats: mdValidation.stats,
    didDocument: didDoc
  };
}

module.exports = { ensureKeypair, getDidDocument, signMeterDataCredential, verifyMeterDataCredential, canonicalize };
