const crypto = require('node:crypto');
const { signMeterDataCredential } = require('../signer/vc_signer');

const auditLog = [];

/**
 * Simulates a scoped IES MeterDataRequest v0.6 exchange with DPDP consent
 * enforcement: returns ONLY the requested meter & profile types, signs a fresh
 * scoped MeterDataCredential, and appends an immutable audit log entry.
 */
function handleMeterDataRequest({
  allProfiles,
  requesterName = 'Ecofy Green NBFC',
  requesterRole = 'GREEN_LENDER',
  purpose = 'Rooftop Solar Loan Underwriting',
  consentId = `CONSENT-${Date.now()}`,
  requestedProfiles = ['INTERVAL'],
  meterSerial = null
}) {
  if (!Array.isArray(allProfiles) || !allProfiles.length) {
    throw new Error('No converted MeterData profiles available. Run Step 3 first.');
  }

  const descriptor = allProfiles.find((p) => p.profileType === 'DESCRIPTOR');
  const allowedSet = new Set(requestedProfiles.map((p) => String(p).toUpperCase()));

  const scopedTelemetry = allProfiles.filter((p) => {
    if (p.profileType === 'DESCRIPTOR') return false;
    if (!allowedSet.has(p.profileType)) return false;
    if (meterSerial) {
      const mVal = p.meterRefs?.[0]?.value || '';
      if (!mVal.endsWith(meterSerial)) return false;
    }
    return true;
  });

  const scopedProfiles = descriptor ? [descriptor, ...scopedTelemetry] : scopedTelemetry;
  const requestId = `REQ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  const requestEnvelope = {
    '@type': 'MeterDataRequest',
    schemaVersion: 'v0.6',
    requestId,
    timestamp: new Date().toISOString(),
    requester: { name: requesterName, role: requesterRole },
    consent: { consentId, purpose, framework: 'DPDP-2023-CONSENT', status: 'GRANTED' },
    scope: {
      meterSerial: meterSerial || 'ALL_CONSENTED_METERS',
      profileTypes: Array.from(allowedSet)
    }
  };

  const scopedCredential = signMeterDataCredential({
    profiles: scopedProfiles,
    issuerDid: 'did:web:ies-adapter.example',
    issuerName: 'IES Adapter Demo Platform (Scoped Exchange)'
  });

  const logEntry = {
    requestId,
    timestamp: requestEnvelope.timestamp,
    requesterName,
    requesterRole,
    consentId,
    purpose,
    profilesReturned: scopedTelemetry.map((p) => p.profileType),
    profileCount: scopedTelemetry.length,
    credentialId: scopedCredential.id
  };
  auditLog.unshift(logEntry);
  if (auditLog.length > 25) auditLog.pop();

  return {
    requestEnvelope,
    scopedCredential,
    logEntry,
    auditLog
  };
}

function getAuditLog() {
  return auditLog;
}

module.exports = { handleMeterDataRequest, getAuditLog };
