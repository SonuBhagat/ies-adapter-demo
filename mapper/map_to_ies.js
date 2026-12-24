const { parseSimpleYaml } = require('./yaml_parser');

function parseCsv(csvText) {
  const lines = csvText.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const parts = line.split(',').map((v) => v.trim());
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = parts[idx] ?? ''; });
    return obj;
  });
}

/**
 * Maps raw HES CSV + YAML client config into IES MeterData v0.6 compliant profiles:
 *  - PayloadDescriptorProfile (DESCRIPTOR)
 *  - IntervalProfile (INTERVAL)
 *  - DailyProfile (DAILY)
 *  - EventProfile (EVENT, if eventCsv is provided)
 */
function mapHesToMeterData({ intervalCsv, eventCsv = '', yamlConfigText, meterFilter = null }) {
  const cfg = typeof yamlConfigText === 'string' ? parseSimpleYaml(yamlConfigText) : yamlConfigText;
  const cols = cfg.columns || {};
  const domain = cfg.discom_domain || 'discom.example';
  const duration = cfg.interval_duration || 'PT15M';

  const rows = parseCsv(intervalCsv);
  if (!rows.length) throw new Error('Interval CSV has no data rows.');

  // Group rows by meter serial
  const byMeter = new Map();
  for (const r of rows) {
    const serial = r[cols.meter_serial];
    if (!serial) continue;
    if (meterFilter && serial !== meterFilter) continue;
    if (!byMeter.has(serial)) byMeter.set(serial, []);
    byMeter.get(serial).push(r);
  }

  if (!byMeter.size) {
    throw new Error(`No rows matched column '${cols.meter_serial}'. Check your YAML config.`);
  }

  // Canonical Descriptor Profile matching IES codes.json & MeterData v0.6
  const descriptorProfile = {
    '@type': 'PayloadDescriptorProfile',
    profileType: 'DESCRIPTOR',
    id: 'DESC-IES-ADAPTER-V06',
    payloadDescriptorSets: [
      {
        name: 'IntervalLoadSurveySet',
        payloadDescriptors: [
          {
            name: 'Active energy import - block incremental (kWh)',
            readingType: 'kWh imp block',
            unit: 'kWh',
            flowDirection: 'IMPORT',
            reportedMode: 'USAGE',
            obis: '1.0.1.29.0.255',
            multiplier: 1.0,
            accuracy: 0.5
          },
          {
            name: 'Active energy export - block incremental (kWh)',
            readingType: 'kWh exp block',
            unit: 'kWh',
            flowDirection: 'EXPORT',
            reportedMode: 'USAGE',
            obis: '1.0.2.29.0.255',
            multiplier: 1.0,
            accuracy: 0.5
          }
        ],
        compactSequences: [
          {
            name: 'IntervalEnergySeq',
            sequenceItems: [
              { readingType: 'kWh imp block', attribute: 'value' },
              { readingType: 'kWh exp block', attribute: 'value' }
            ]
          }
        ]
      },
      {
        name: 'DailyLoadSurveySet',
        payloadDescriptors: [
          {
            name: 'Active energy import - cumulative (kWh)',
            readingType: 'kWh imp',
            unit: 'kWh',
            flowDirection: 'IMPORT',
            reportedMode: 'READING',
            obis: '1.0.1.8.0.255',
            multiplier: 1.0,
            accuracy: 0.5
          },
          {
            name: 'Active energy export - cumulative (kWh)',
            readingType: 'kWh exp',
            unit: 'kWh',
            flowDirection: 'EXPORT',
            reportedMode: 'READING',
            obis: '1.0.2.8.0.255',
            multiplier: 1.0,
            accuracy: 0.5
          },
          {
            name: 'Maximum demand (kW) - current billing period',
            readingType: 'MD kW',
            unit: 'kW',
            flowDirection: 'IMPORT',
            reportedMode: 'USAGE',
            obis: '1.0.1.6.0.255',
            multiplier: 1.0,
            accuracy: 0.5
          }
        ],
        compactSequences: [
          {
            name: 'DailyEnergySeq',
            sequenceItems: [
              { readingType: 'kWh imp', attribute: 'value' },
              { readingType: 'kWh exp', attribute: 'value' },
              { readingType: 'MD kW', attribute: 'value' },
              { readingType: 'MD kW', attribute: 'occurredAt' }
            ]
          }
        ]
      },
      {
        name: 'EventSet',
        payloadDescriptors: []
      }
    ]
  };

  const profiles = [descriptorProfile];
  const eventRows = eventCsv ? parseCsv(eventCsv) : [];

  for (const [serial, mRows] of byMeter.entries()) {
    mRows.sort((a, b) => new Date(a[cols.timestamp]) - new Date(b[cols.timestamp]));
    const sdpId = mRows[0][cols.sdp_id] || `SDP-${serial}`;
    const meterDid = `did:web:${domain}:assets:meter:${serial}`;
    const sdpDid = `did:web:${domain}:connections:${sdpId}`;

    // 1. INTERVAL profile
    const intervals = mRows.map((r, idx) => ({
      id: idx,
      payloads: [
        Number(r[cols.kwh_imp_block] || 0),
        Number(r[cols.kwh_exp_block] || 0)
      ]
    }));

    profiles.push({
      '@type': 'IntervalProfile',
      profileType: 'INTERVAL',
      serviceDeliveryPointRefs: [{ value: sdpDid, scheme: 'DID' }],
      meterRefs: [{ value: meterDid, scheme: 'DID' }],
      payloadDescriptorSetRef: 'IntervalLoadSurveySet',
      intervalPeriod: {
        start: mRows[0][cols.timestamp],
        duration
      },
      intervals,
      compactSequenceRef: 'IntervalEnergySeq'
    });

    // 2. DAILY profile (aggregate by IST date)
    const byDay = new Map();
    for (const r of mRows) {
      const ts = r[cols.timestamp];
      const dayKey = ts.slice(0, 10);
      if (!byDay.has(dayKey)) {
        byDay.set(dayKey, {
          cumImp: Number(r[cols.kwh_imp_cum] || 0),
          cumExp: Number(r[cols.kwh_exp_cum] || 0),
          maxMd: Number(r[cols.md_kw] || 0),
          maxMdTs: ts
        });
      } else {
        const d = byDay.get(dayKey);
        d.cumImp = Number(r[cols.kwh_imp_cum] || d.cumImp);
        d.cumExp = Number(r[cols.kwh_exp_cum] || d.cumExp);
        const md = Number(r[cols.md_kw] || 0);
        if (md > d.maxMd) {
          d.maxMd = md;
          d.maxMdTs = ts;
        }
      }
    }

    const sortedDays = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    profiles.push({
      '@type': 'DailyProfile',
      profileType: 'DAILY',
      meterRefs: [{ value: meterDid, scheme: 'DID' }],
      payloadDescriptorSetRef: 'DailyLoadSurveySet',
      intervalPeriod: {
        start: `${sortedDays[0][0]}T00:00:00+05:30`,
        duration: 'P1D'
      },
      intervals: sortedDays.map(([, d], idx) => ({
        id: idx,
        payloads: [d.cumImp, d.cumExp, d.maxMd, d.maxMdTs]
      })),
      compactSequenceRef: 'DailyEnergySeq'
    });

    // 3. EVENT profile (if any events for this meter)
    const mEvents = eventRows.filter((e) => e.METER_SR_NO === serial);
    if (mEvents.length > 0) {
      profiles.push({
        '@type': 'EventProfile',
        profileType: 'EVENT',
        meterRefs: [{ value: meterDid, scheme: 'DID' }],
        payloadDescriptorSetRef: 'EventSet',
        timePeriod: {
          start: mRows[0][cols.timestamp],
          duration: `P${sortedDays.length}D`
        },
        events: mEvents.map((e) => {
          const ev = {
            timestamp: e.EVENT_TS,
            eventId: Number(e.EVENT_ID),
            eventName: e.EVENT_NAME,
            sequence: Number(e.SEQUENCE)
          };
          if (e.MAGNITUDE !== '' && e.MAGNITUDE !== undefined) {
            ev.magnitude = Number(e.MAGNITUDE);
          }
          return ev;
        })
      });
    }
  }

  return {
    configUsed: cfg,
    meterCount: byMeter.size,
    profileCount: profiles.length,
    profiles
  };
}

module.exports = { mapHesToMeterData, parseCsv };
