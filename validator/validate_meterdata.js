const fs = require('node:fs');
const path = require('node:path');

const REPO_IES_CODES_PATH = path.resolve(__dirname, '..', '..', 'ies-accelerator', 'schemas', 'MeterData', 'v0.6', 'IES codes.json');
const BUNDLED_IES_CODES_PATH = path.join(__dirname, 'ies_codes.json');
const CWD_PARENT_IES_CODES_PATH = path.resolve(process.cwd(), '..', 'validator', 'ies_codes.json');

let cachedObisMap = null;

function loadObisMapping() {
  if (cachedObisMap) return cachedObisMap;
  const byObis = new Map();
  const byLabel = new Map();

  const codesPath = [REPO_IES_CODES_PATH, BUNDLED_IES_CODES_PATH, CWD_PARENT_IES_CODES_PATH].find((p) => fs.existsSync(p)) || null;

  if (codesPath) {
    const raw = JSON.parse(fs.readFileSync(codesPath, 'utf8'));
    for (const entry of raw.codes || []) {
      byObis.set(entry.obis, entry);
      if (entry.shortLabel) byLabel.set(entry.shortLabel, entry);
    }
  }
  cachedObisMap = { byObis, byLabel, loadedFromRepo: byObis.size > 0, count: byObis.size };
  return cachedObisMap;
}

function resolveReadingType(rt, obisMap) {
  if (obisMap.byObis.has(rt)) return obisMap.byObis.get(rt);
  if (obisMap.byLabel.has(rt)) return obisMap.byLabel.get(rt);
  return null;
}

/**
 * Validates a MeterData v0.6 payload (array of profiles) for:
 *  1. Structural conformance (required fields, DID refs, descriptor/sequence refs)
 *  2. Canonical OBIS & profileType rules against IES codes.json
 *  3. Semantic integrity (payload array lengths, non-negative energy, cumulative register monotonicity)
 */
function validateMeterData(profiles) {
  const errors = [];
  const warnings = [];
  const obisMap = loadObisMapping();

  if (!Array.isArray(profiles) || profiles.length === 0) {
    return { valid: false, errors: ['Payload must be a non-empty array of IES MeterData v0.6 profiles.'], warnings, stats: {} };
  }

  const descriptorProfiles = profiles.filter((p) => p.profileType === 'DESCRIPTOR');
  const telemetryProfiles = profiles.filter((p) => p.profileType !== 'DESCRIPTOR' && p.profileType !== 'CUSTOMER');

  if (telemetryProfiles.length > 0 && descriptorProfiles.length === 0) {
    errors.push("At least one 'DESCRIPTOR' profileType (PayloadDescriptorProfile) must be present.");
  }

  // Index descriptor sets and compact sequences
  const descriptorSets = new Map();
  for (const dp of descriptorProfiles) {
    for (const ds of dp.payloadDescriptorSets || []) {
      if (!ds.name) {
        errors.push('PayloadDescriptorSet is missing required field "name".');
        continue;
      }
      descriptorSets.set(ds.name, ds);

      // Verify each descriptor against canonical IES codes.json
      for (const desc of ds.payloadDescriptors || []) {
        const info = resolveReadingType(desc.readingType, obisMap);
        if (obisMap.loadedFromRepo && !info) {
          errors.push(`DescriptorSet '${ds.name}': readingType '${desc.readingType}' not found in canonical IES codes.json.`);
          continue;
        }
        if (info) {
          if (desc.obis && desc.obis !== info.obis) {
            errors.push(`DescriptorSet '${ds.name}' '${desc.readingType}': OBIS '${desc.obis}' does not match canonical '${info.obis}'.`);
          }
          for (const prop of ['flowDirection', 'unit']) {
            if (desc[prop] && info[prop] && desc[prop] !== info[prop]) {
              errors.push(`DescriptorSet '${ds.name}' '${desc.readingType}': ${prop} '${desc[prop]}' mismatches canonical '${info[prop]}'.`);
            }
          }
        }
      }
    }
  }

  let totalIntervals = 0;
  let totalEvents = 0;

  profiles.forEach((profile, idx) => {
    const pType = profile.profileType;
    if (!pType) {
      errors.push(`Profile[${idx}]: missing 'profileType'.`);
      return;
    }
    if (pType === 'DESCRIPTOR') return;

    // Check meterRefs DID format
    if (!Array.isArray(profile.meterRefs) || profile.meterRefs.length === 0) {
      errors.push(`Profile[${idx}] (${pType}): missing 'meterRefs'.`);
    } else {
      for (const ref of profile.meterRefs) {
        if (ref.scheme === 'DID' && (!ref.value || !ref.value.startsWith('did:'))) {
          errors.push(`Profile[${idx}] (${pType}): invalid DID '${ref.value}'.`);
        }
      }
    }

    // Check descriptor set reference
    const dsRef = profile.payloadDescriptorSetRef;
    const ds = descriptorSets.get(dsRef);
    if (!ds) {
      errors.push(`Profile[${idx}] (${pType}): payloadDescriptorSetRef '${dsRef}' is not defined in any DESCRIPTOR profile.`);
      return;
    }

    if (pType === 'INTERVAL' || pType === 'DAILY' || pType === 'MONTHLY') {
      if (!profile.intervalPeriod || !profile.intervalPeriod.start || !profile.intervalPeriod.duration) {
        errors.push(`Profile[${idx}] (${pType}): missing valid 'intervalPeriod' (start, duration).`);
      }

      const seqRef = profile.compactSequenceRef;
      const seq = (ds.compactSequences || []).find((s) => s.name === seqRef);
      if (!seq) {
        errors.push(`Profile[${idx}] (${pType}): compactSequenceRef '${seqRef}' not found in descriptor set '${dsRef}'.`);
        return;
      }

      const seqItems = seq.sequenceItems || [];

      // Check readingTypes are permitted in this profileType
      if (obisMap.loadedFromRepo) {
        for (const item of seqItems) {
          const info = resolveReadingType(item.readingType, obisMap);
          if (info && Array.isArray(info.profiles) && !info.profiles.includes(pType)) {
            errors.push(`Profile[${idx}] (${pType}): readingType '${item.readingType}' is not permitted in ${pType} (allowed: ${info.profiles.join(', ')}).`);
          }
        }
      }

      const prevCumulative = new Map();
      const intervals = profile.intervals || [];
      totalIntervals += intervals.length;

      for (const iv of intervals) {
        if (!Array.isArray(iv.payloads) || iv.payloads.length !== seqItems.length) {
          errors.push(`Profile[${idx}] (${pType}) interval ${iv.id}: expected ${seqItems.length} payload values, got ${iv.payloads ? iv.payloads.length : 0}.`);
          continue;
        }

        seqItems.forEach((item, colIdx) => {
          const val = iv.payloads[colIdx];
          if (item.attribute === 'value') {
            if (typeof val !== 'number' || Number.isNaN(val)) {
              errors.push(`Profile[${idx}] (${pType}) interval ${iv.id} '${item.readingType}': value must be numeric.`);
              return;
            }
            if (val < 0) {
              errors.push(`Profile[${idx}] (${pType}) interval ${iv.id} '${item.readingType}': negative energy value (${val}) is invalid.`);
            }
            const info = resolveReadingType(item.readingType, obisMap);
            const isCumulative = info ? info.accumulationBehaviour === 'CUMULATIVE' : item.readingType === 'kWh imp' || item.readingType === 'kWh exp';
            if (isCumulative && pType === 'DAILY') {
              if (prevCumulative.has(colIdx) && val < prevCumulative.get(colIdx)) {
                errors.push(
                  `Profile[${idx}] (${pType}) interval ${iv.id} '${item.readingType}': cumulative register decreased from ${prevCumulative.get(colIdx)} to ${val}.`
                );
              }
              prevCumulative.set(colIdx, val);
            }
          }
        });
      }
    } else if (pType === 'EVENT') {
      const events = profile.events || [];
      totalEvents += events.length;
      for (const ev of events) {
        if (!ev.timestamp || ev.eventId === undefined || !ev.eventName) {
          errors.push(`Profile[${idx}] (EVENT): event missing required fields (timestamp, eventId, eventName).`);
        }
      }
    }
  });

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      profilesChecked: profiles.length,
      descriptorSets: descriptorSets.size,
      totalIntervals,
      totalEvents,
      obisRegistryCount: obisMap.count,
      usedOfficialIesCodes: obisMap.loadedFromRepo
    }
  };
}

module.exports = { validateMeterData, loadObisMapping };
