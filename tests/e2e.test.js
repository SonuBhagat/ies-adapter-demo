const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Readable } = require('node:stream');
const path = require('node:path');

const { generateHesCsv } = require('../generator/generate_hes_csv');
const { mapHesToMeterData } = require('../mapper/map_to_ies');
const { validateMeterData } = require('../validator/validate_meterdata');
const { signMeterDataCredential, verifyMeterDataCredential } = require('../signer/vc_signer');
const { handleRequest } = require('../api/server');

const GENUS_YAML = fs.readFileSync(path.join(__dirname, '..', 'mapper', 'configs', 'genus_hes.yaml'), 'utf8');
const INTELLISMART_YAML = fs.readFileSync(path.join(__dirname, '..', 'mapper', 'configs', 'intellismart.yaml'), 'utf8');

test('1. Genus HES CSV -> MeterData v0.6 -> Official OBIS Validation -> Signed VC verifies', () => {
  const { intervalCsv, eventCsv } = generateHesCsv({ meters: 2, days: 2, style: 'genus' });
  const mapped = mapHesToMeterData({ intervalCsv, eventCsv, yamlConfigText: GENUS_YAML });

  assert.equal(mapped.meterCount, 2);
  const validation = validateMeterData(mapped.profiles);
  assert.equal(validation.valid, true, `Expected valid MeterData, got errors: ${validation.errors.join('; ')}`);
  assert.equal(validation.stats.usedOfficialIesCodes, true, 'Should load official IES codes.json from ies-accelerator');

  const vc = signMeterDataCredential({ profiles: mapped.profiles });
  const verified = verifyMeterDataCredential(vc);
  assert.equal(verified.verified, true);
  assert.equal(verified.checks.signatureValid, true);
  assert.equal(verified.checks.schemaValid, true);
});

test('2. IntelliSmart HES CSV maps with zero code changes (YAML swap only)', () => {
  const { intervalCsv } = generateHesCsv({ meters: 2, days: 2, style: 'intellismart' });
  const mapped = mapHesToMeterData({ intervalCsv, yamlConfigText: INTELLISMART_YAML });

  const validation = validateMeterData(mapped.profiles);
  assert.equal(validation.valid, true, `Errors: ${validation.errors.join('; ')}`);
  const vc = signMeterDataCredential({ profiles: mapped.profiles });
  assert.equal(verifyMeterDataCredential(vc).verified, true);
});

test('3. Semantic validator rejects decreasing cumulative register in DAILY profile', () => {
  const { intervalCsv } = generateHesCsv({ meters: 1, days: 3, style: 'genus' });
  const mapped = mapHesToMeterData({ intervalCsv, yamlConfigText: GENUS_YAML });
  const daily = mapped.profiles.find((p) => p.profileType === 'DAILY');
  // Corrupt day 2 cumulative import to be lower than day 1
  daily.intervals[1].payloads[0] = daily.intervals[0].payloads[0] - 50;

  const validation = validateMeterData(mapped.profiles);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e.includes('cumulative register decreased')));
});

test('4. Cryptographic verifier detects 0.001 kWh tampering after signing', () => {
  const { intervalCsv } = generateHesCsv({ meters: 1, days: 1, style: 'genus' });
  const mapped = mapHesToMeterData({ intervalCsv, yamlConfigText: GENUS_YAML });
  const vc = signMeterDataCredential({ profiles: mapped.profiles });

  // Tamper 1 reading by 0.001 kWh
  const intervalProfile = vc.credentialSubject.meterData.find((p) => p.profileType === 'INTERVAL');
  intervalProfile.intervals[0].payloads[0] += 0.001;

  const result = verifyMeterDataCredential(vc);
  assert.equal(result.verified, false);
  assert.equal(result.checks.signatureValid, false);
  assert.ok(result.errors.some((e) => e.includes('Tampering detected')));
});

async function invokeRoute(method, urlPath, bodyObj = null) {
  const payload = bodyObj ? JSON.stringify(bodyObj) : '';
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : []);
  req.method = method;
  req.url = urlPath;
  req.headers = { host: '127.0.0.1:3000' };

  return new Promise((resolve) => {
    let statusCode = 200;
    const chunks = [];
    const res = {
      writeHead(code) { statusCode = code; },
      end(data) {
        if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: statusCode, text, json: text.startsWith('{') ? JSON.parse(text) : null });
      }
    };
    handleRequest(req, res);
  });
}

test('5. HTTP API routes (/, /.well-known/did.json, /api/generate, /api/convert, /api/verify) work end-to-end', async () => {
  const uiRes = await invokeRoute('GET', '/');
  assert.equal(uiRes.status, 200);
  assert.ok(uiRes.text.includes('India Energy Stack'));

  const didRes = await invokeRoute('GET', '/.well-known/did.json');
  assert.equal(didRes.status, 200);
  assert.equal(didRes.json.id, 'did:web:ies-adapter.example');

  const genRes = await invokeRoute('POST', '/api/generate', { meters: 1, days: 1, style: 'genus' });
  assert.equal(genRes.status, 200);

  const convRes = await invokeRoute('POST', '/api/convert', {
    intervalCsv: genRes.json.intervalCsv,
    eventCsv: genRes.json.eventCsv,
    yamlConfig: GENUS_YAML
  });
  assert.equal(convRes.status, 200);
  assert.equal(convRes.json.validation.valid, true);
  assert.ok(convRes.json.credential.proof.proofValue);

  const verRes = await invokeRoute('POST', '/api/verify', { credential: convRes.json.credential });
  assert.equal(verRes.status, 200);
  assert.equal(verRes.json.verified, true);
});

test('6. Auto-Mapper detects unknown legacy DISCOM CSV and maps to valid MeterData v0.6', async () => {
  const genRes = await invokeRoute('POST', '/api/generate', { meters: 2, days: 2, style: 'unknown_legacy' });
  assert.equal(genRes.status, 200);

  const autoRes = await invokeRoute('POST', '/api/auto-map', { csv: genRes.json.intervalCsv });
  assert.equal(autoRes.status, 200);
  assert.ok(autoRes.json.avgConfidence >= 90, `Expected >=90% confidence, got ${autoRes.json.avgConfidence}`);

  const convRes = await invokeRoute('POST', '/api/convert', {
    intervalCsv: genRes.json.intervalCsv,
    eventCsv: genRes.json.eventCsv,
    yamlConfig: autoRes.json.yaml
  });
  assert.equal(convRes.status, 200);
  assert.equal(convRes.json.validation.valid, true);
  assert.ok(convRes.json.analysis.audit.avgQualityScore > 0);
  assert.ok(convRes.json.analysis.valueUnlock.solarSizing.recommendedSolarKw >= 1);
  assert.ok(convRes.json.analysis.valueUnlock.greenFinance.eligibleLoanInr > 0);
});

test('7. Scoped MeterDataRequest v0.6 releases only requested profiles and logs DPDP audit', async () => {
  const genRes = await invokeRoute('POST', '/api/generate', { meters: 2, days: 2, style: 'genus' });
  const convRes = await invokeRoute('POST', '/api/convert', {
    intervalCsv: genRes.json.intervalCsv,
    eventCsv: genRes.json.eventCsv,
    yamlConfig: GENUS_YAML
  });

  const exRes = await invokeRoute('POST', '/api/exchange', {
    meterData: convRes.json.meterData,
    requesterName: 'Ecofy Green NBFC',
    requesterRole: 'GREEN_LENDER',
    purpose: 'Solar Loan Underwriting',
    requestedProfiles: ['INTERVAL']
  });
  assert.equal(exRes.status, 200);
  const returnedTypes = exRes.json.logEntry.profilesReturned;
  assert.ok(returnedTypes.length > 0 && returnedTypes.every((t) => t === 'INTERVAL'));
  assert.equal(verifyMeterDataCredential(exRes.json.scopedCredential).verified, true);
});
