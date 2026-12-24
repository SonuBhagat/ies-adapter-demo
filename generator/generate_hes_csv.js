const fs = require('node:fs');
const path = require('node:path');

/**
 * Generates realistic Indian smart-meter HES export CSVs:
 *  - 15-minute interval load survey (kWh import, kWh export for solar prosumers, kW demand, voltage, PF)
 *  - Occasional IS 15959 events (POWER_FAIL, POWER_UP, TAMPER_COVER_OPEN, VOLTAGE_MISSING)
 */
function generateHesCsv({ meters = 5, days = 7, style = 'genus', startDate = '2026-05-04' } = {}) {
  const intervalRows = [];
  const eventRows = [];

  const cols = style === 'intellismart'
    ? ['METER_ID', 'CONSUMER_NO', 'TS_IST', 'IMP_KWH_BLK', 'EXP_KWH_BLK', 'CUM_IMP_KWH', 'CUM_EXP_KWH', 'MD_KW', 'VOLT_V', 'PF']
    : style === 'unknown_legacy'
      ? ['MTR_NO', 'ACCT_REF', 'DT_TIME', 'IMP_ENG', 'EXP_ENG', 'TOT_IMP', 'TOT_EXP', 'PEAK_KW', 'V_RMS', 'PF_VAL']
      : ['METER_SR_NO', 'SDP_ID', 'RTC', 'KWH_IMP', 'KWH_EXP', 'CUM_KWH_IMP', 'CUM_KWH_EXP', 'MAX_DEMAND_KW', 'VOLTAGE', 'POWER_FACTOR'];

  intervalRows.push(cols.join(','));
  eventRows.push('METER_SR_NO,EVENT_TS,EVENT_ID,EVENT_NAME,SEQUENCE,MAGNITUDE');

  const baseDate = new Date(`${startDate}T00:00:00+05:30`);
  let seq = 1200;

  for (let m = 1; m <= meters; m++) {
    const meterSerial = `DISCOM-SM-2026-${String(650000 + m).padStart(6, '0')}`;
    const sdpId = `SDP-BLR-A-${String(12340 + m)}`;
    const hasSolar = m % 2 === 1; // Odd meters are rooftop solar prosumers
    let cumImp = 1000.0 + m * 125.5;
    let cumExp = hasSolar ? 240.0 + m * 30.0 : 0.0;

    const totalSlots = days * 96; // 96 x 15-min blocks per day
    for (let slot = 0; slot < totalSlots; slot++) {
      const ts = new Date(baseDate.getTime() + slot * 15 * 60 * 1000);
      const ist = toIstIso(ts);
      const hour = (slot % 96) / 4;

      // Realistic Indian household/commercial load curve (morning + evening peaks)
      const morningPeak = Math.exp(-Math.pow((hour - 8.5) / 2.2, 2)) * 0.85;
      const eveningPeak = Math.exp(-Math.pow((hour - 20.0) / 2.6, 2)) * 1.45;
      const baseLoad = 0.22 + (m * 0.04);
      const jitter = ((Math.sin(slot * 1.7 + m * 3.1) + 1) * 0.08);
      const kwhImp = round3(baseLoad + morningPeak + eveningPeak + jitter);

      // Solar export between 07:00 and 17:30 for prosumers
      let kwhExp = 0.0;
      if (hasSolar && hour >= 7 && hour <= 17.5) {
        const sunCurve = Math.sin(((hour - 7) / 10.5) * Math.PI);
        kwhExp = round3(Math.max(0, sunCurve * 1.35 - 0.15 + jitter * 0.5));
      }

      cumImp = round3(cumImp + kwhImp);
      cumExp = round3(cumExp + kwhExp);
      const mdKw = round3(kwhImp * 4 * (1.05 + (slot % 3) * 0.03));
      const voltage = round1(229.5 + Math.sin(slot * 0.3 + m) * 4.5);
      const pf = round3(Math.min(0.99, 0.91 + Math.cos(slot * 0.2) * 0.05));

      intervalRows.push([
        meterSerial, sdpId, ist, kwhImp, kwhExp, cumImp, cumExp, mdKw, voltage, pf
      ].join(','));

      // Inject realistic events
      if (slot === 15 + m * 7) {
        eventRows.push([meterSerial, ist, 101, 'POWER_FAIL', ++seq, ''].join(','));
        const upTs = toIstIso(new Date(ts.getTime() + 18 * 60 * 1000));
        eventRows.push([meterSerial, upTs, 102, 'POWER_UP', ++seq, ''].join(','));
      }
      if (m === 2 && slot === 140) {
        eventRows.push([meterSerial, ist, 201, 'TAMPER_COVER_OPEN', ++seq, ''].join(','));
      }
      if (m === 1 && slot === 210) {
        eventRows.push([meterSerial, ist, 1, 'VOLTAGE_MISSING', ++seq, '0.0'].join(','));
      }
    }
  }

  return {
    intervalCsv: intervalRows.join('\n'),
    eventCsv: eventRows.join('\n'),
    summary: { meters, days, slotsPerMeter: days * 96, totalRows: intervalRows.length - 1, eventCount: eventRows.length - 1, style }
  };
}

function toIstIso(date) {
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  const d = new Date(istMs);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+05:30`;
}

function round3(n) { return Math.round(n * 1000) / 1000; }
function round1(n) { return Math.round(n * 10) / 10; }

if (require.main === module) {
  const outDir = path.join(__dirname, '..', 'sample_data');
  fs.mkdirSync(outDir, { recursive: true });
  const res = generateHesCsv({ meters: 3, days: 3, style: 'genus' });
  fs.writeFileSync(path.join(outDir, 'hes_intervals_genus.csv'), res.intervalCsv, 'utf8');
  fs.writeFileSync(path.join(outDir, 'hes_events_genus.csv'), res.eventCsv, 'utf8');

  const res2 = generateHesCsv({ meters: 2, days: 2, style: 'intellismart' });
  fs.writeFileSync(path.join(outDir, 'hes_intervals_intellismart.csv'), res2.intervalCsv, 'utf8');
  console.log('Generated sample HES CSVs in sample_data/:', res.summary);
}

module.exports = { generateHesCsv };
