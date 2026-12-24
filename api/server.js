const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { generateHesCsv } = require('../generator/generate_hes_csv');
const { mapHesToMeterData } = require('../mapper/map_to_ies');
const { autoMapCsv } = require('../mapper/auto_mapper');
const { validateMeterData } = require('../validator/validate_meterdata');
const { analyzeMeterData } = require('../analyzer/quality_and_insights');
const { handleMeterDataRequest, getAuditLog } = require('../exchange/request_handler');
const { getDidDocument, signMeterDataCredential, verifyMeterDataCredential } = require('../signer/vc_signer');

const CONFIG_DIR = path.join(__dirname, '..', 'mapper', 'configs');
const WEB_INDEX = path.join(__dirname, '..', 'web', 'index.html');
const PORT = Number(process.env.PORT || 3000);

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON request body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers?.host || 'localhost'}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  try {
    // Serve Web Demo UI
    if (req.method === 'GET' && url.pathname === '/') {
      const html = fs.readFileSync(WEB_INDEX, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }

    // Serve W3C did:web document
    if (req.method === 'GET' && url.pathname === '/.well-known/did.json') {
      const did = url.searchParams.get('did') || 'did:web:ies-adapter.example';
      return sendJson(res, 200, getDidDocument(did));
    }

    // List available YAML client configs
    if (req.method === 'GET' && url.pathname === '/api/configs') {
      const files = fs.readdirSync(CONFIG_DIR).filter((f) => f.endsWith('.yaml'));
      const configs = files.map((file) => ({
        id: file.replace(/\.yaml$/, ''),
        filename: file,
        yaml: fs.readFileSync(path.join(CONFIG_DIR, file), 'utf8')
      }));
      return sendJson(res, 200, { configs });
    }

    // Generate fake HES export CSVs
    if (req.method === 'POST' && url.pathname === '/api/generate') {
      const body = await readBody(req);
      const meters = Math.min(20, Math.max(1, Number(body.meters || 2)));
      const days = Math.min(14, Math.max(1, Number(body.days || 2)));
      const style = ['intellismart', 'unknown_legacy'].includes(body.style) ? body.style : 'genus';
      const data = generateHesCsv({ meters, days, style });
      return sendJson(res, 200, data);
    }

    // Auto-detect YAML field mapping from any unknown CSV
    if (req.method === 'POST' && url.pathname === '/api/auto-map') {
      const body = await readBody(req);
      if (!body.csv) return sendJson(res, 400, { error: 'csv is required.' });
      return sendJson(res, 200, autoMapCsv(body.csv));
    }

    // Map CSV + YAML -> Validate MeterData v0.6 -> Analyze -> Sign MeterDataCredential
    if (req.method === 'POST' && url.pathname === '/api/convert') {
      const body = await readBody(req);
      if (!body.intervalCsv || !body.yamlConfig) {
        return sendJson(res, 400, { error: 'intervalCsv and yamlConfig are required.' });
      }
      const mapped = mapHesToMeterData({
        intervalCsv: body.intervalCsv,
        eventCsv: body.eventCsv || '',
        yamlConfigText: body.yamlConfig,
        meterFilter: body.meterFilter || null
      });
      const validation = validateMeterData(mapped.profiles);
      const analysis = analyzeMeterData(mapped.profiles);
      let credential = null;
      if (validation.valid) {
        credential = signMeterDataCredential({
          profiles: mapped.profiles,
          issuerDid: mapped.configUsed.issuer_did || 'did:web:ies-adapter.example',
          issuerName: mapped.configUsed.issuer_name || 'IES Adapter Demo Platform',
          issuerLicense: mapped.configUsed.issuer_license || 'SERC-AMISP-2026-DEMO'
        });
      }
      return sendJson(res, 200, {
        summary: {
          client: mapped.configUsed.client_name,
          meterCount: mapped.meterCount,
          profileCount: mapped.profileCount
        },
        validation,
        analysis,
        meterData: mapped.profiles,
        credential
      });
    }

    // Scoped IES MeterDataRequest v0.6 Exchange Simulator + DPDP Consent Audit Log
    if (req.method === 'POST' && url.pathname === '/api/exchange') {
      const body = await readBody(req);
      const result = handleMeterDataRequest({
        allProfiles: body.meterData,
        requesterName: body.requesterName,
        requesterRole: body.requesterRole,
        purpose: body.purpose,
        consentId: body.consentId,
        requestedProfiles: body.requestedProfiles,
        meterSerial: body.meterSerial || null
      });
      return sendJson(res, 200, result);
    }

    if (req.method === 'GET' && url.pathname === '/api/audit-log') {
      return sendJson(res, 200, { auditLog: getAuditLog() });
    }

    // Independently verify any MeterDataCredential JSON
    if (req.method === 'POST' && url.pathname === '/api/verify') {
      const body = await readBody(req);
      const result = verifyMeterDataCredential(body.credential);
      return sendJson(res, 200, result);
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    return sendJson(res, 500, { error: err.message });
  }
}

function createServer() {
  return http.createServer(handleRequest);
}

if (require.main === module) {
  const HOST = process.env.HOST || '0.0.0.0';
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`IES Adapter Demo running at http://127.0.0.1:${PORT}`);
    console.log(`DID Document available at   http://127.0.0.1:${PORT}/.well-known/did.json`);
  });
}

module.exports = { createServer, handleRequest };
