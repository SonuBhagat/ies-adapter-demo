const { parseCsv } = require('./map_to_ies');

/**
 * Infers an IES Adapter YAML field-map from any unknown HES CSV by scoring
 * both column names and sample cell values.
 */
function autoMapCsv(csvText) {
  const rows = parseCsv(csvText);
  if (!rows.length) throw new Error('CSV must contain a header row and at least one data row.');

  const headers = Object.keys(rows[0]);
  const sample = rows.slice(0, 25);

  const rules = [
    {
      field: 'meter_serial',
      namePatterns: [/meter|mtr|sr_?no|serial/i],
      valueTest: (vals) => vals.every((v) => /[A-Za-z0-9_-]{4,}/.test(v) && !/^\d{4}-\d{2}-\d{2}/.test(v))
    },
    {
      field: 'sdp_id',
      namePatterns: [/sdp|consumer|acct|conn|ca_?no|rr_?no/i],
      valueTest: (vals) => vals.every((v) => /[A-Za-z0-9_-]{3,}/.test(v))
    },
    {
      field: 'timestamp',
      namePatterns: [/^(rtc|ts|dt|date|time)/i, /timestamp|ts_ist|dt_time|datetime/i],
      valueTest: (vals) => vals.every((v) => !Number.isNaN(Date.parse(v)))
    },
    {
      field: 'kwh_imp_cum',
      namePatterns: [/cum.*imp|tot.*imp|imp.*cum|imp.*tot/i],
      valueTest: (vals) => numericRange(vals, 50, 1e8)
    },
    {
      field: 'kwh_exp_cum',
      namePatterns: [/cum.*exp|tot.*exp|exp.*cum|exp.*tot/i],
      valueTest: (vals) => numericRange(vals, 0, 1e8)
    },
    {
      field: 'kwh_imp_block',
      namePatterns: [/kwh_?imp|imp_?kwh|imp_?eng|import/i],
      valueTest: (vals) => numericRange(vals, 0, 500)
    },
    {
      field: 'kwh_exp_block',
      namePatterns: [/kwh_?exp|exp_?kwh|exp_?eng|export/i],
      valueTest: (vals) => numericRange(vals, 0, 500)
    },
    {
      field: 'md_kw',
      namePatterns: [/md_?kw|max_?demand|peak_?kw|demand/i],
      valueTest: (vals) => numericRange(vals, 0, 1000)
    },
    {
      field: 'voltage',
      namePatterns: [/volt|v_?rms/i],
      valueTest: (vals) => numericRange(vals, 150, 290)
    },
    {
      field: 'power_factor',
      namePatterns: [/^pf$|pf_?val|power_?factor/i],
      valueTest: (vals) => numericRange(vals, 0, 1.05)
    }
  ];

  const usedHeaders = new Set();
  const mappings = [];
  const columns = {};

  for (const rule of rules) {
    let best = null;
    for (const h of headers) {
      if (usedHeaders.has(h)) continue;
      const vals = sample.map((r) => r[h]).filter((v) => v !== '');
      if (!vals.length) continue;

      let score = 0;
      const nameHit = rule.namePatterns.some((re) => re.test(h));
      const valHit = rule.valueTest(vals);

      if (nameHit) score += 62;
      if (valHit) score += 34;
      if (nameHit && valHit) score = Math.min(99, score + 2);

      if (score >= 60 && (!best || score > best.score)) {
        best = { header: h, score, sampleValue: vals[0] };
      }
    }

    if (best) {
      usedHeaders.add(best.header);
      columns[rule.field] = best.header;
      mappings.push({
        iesField: rule.field,
        csvColumn: best.header,
        confidence: best.score,
        sampleValue: best.sampleValue
      });
    }
  }

  const yamlLines = [
    '# Auto-detected Client Field-Map Config -> IES MeterData v0.6',
    'client_name: Auto-Detected DISCOM HES',
    'discom_domain: discom-auto.example',
    'issuer_did: did:web:ies-adapter.example',
    'issuer_name: IES Adapter Demo Platform',
    'issuer_license: SERC-AMISP-2026-DEMO',
    'interval_duration: PT15M',
    '',
    'columns:',
    ...Object.entries(columns).map(([k, v]) => `  ${k}: ${v}`)
  ];

  const avgConfidence = mappings.length
    ? Math.round(mappings.reduce((s, m) => s + m.confidence, 0) / mappings.length)
    : 0;

  return {
    yaml: yamlLines.join('\n'),
    mappings,
    unmappedHeaders: headers.filter((h) => !usedHeaders.has(h)),
    avgConfidence
  };
}

function numericRange(vals, min, max) {
  return vals.every((v) => {
    const n = Number(v);
    return !Number.isNaN(n) && n >= min && n <= max;
  });
}

module.exports = { autoMapCsv };
