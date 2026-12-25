'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import TelemetryChart from './TelemetryChart';

const SECTIONS = [
  {
    id: 'ingest',
    num: '01',
    label: 'Ingest & YAML Map',
    explainer: 'Start with any raw DISCOM smart-meter CSV. Map its messy columns to the official India Energy Stack (IES) MeterData v0.6 standard using a simple YAML config — or click Auto-Detect YAML for unknown formats.'
  },
  {
    id: 'telemetry',
    num: '02',
    label: 'Telemetry & Events',
    explainer: 'Inspect the standardized 15-minute load survey (Grid Import vs. Rooftop Solar Export) and IS 15959 meter events. Drag across the Highcharts plot to zoom into any time window.'
  },
  {
    id: 'audit',
    num: '03',
    label: 'Quality & Theft Audit',
    explainer: 'Before data hits billing or DSM settlement, the adapter scores every meter (0–100) and flags missing blocks, frozen readings, cumulative rollbacks, and physical tamper events with estimated ₹ revenue at risk.'
  },
  {
    id: 'unlock',
    num: '04',
    label: 'Value Unlock (P2/P3)',
    explainer: 'See how one verified IES data pipe unlocks downstream products: interactive rooftop solar sizing, instant green-loan underwriting for NBFCs, and behind-the-meter solar visibility for demand forecasting.'
  },
  {
    id: 'exchange',
    num: '05',
    label: 'IES DPDP Exchange',
    explainer: 'Simulate a live MeterDataRequest v0.6 from a regulator, lender, or forecaster. The adapter enforces DPDP Act data minimization — releasing only the consented profile slice as a freshly signed credential.'
  },
  {
    id: 'verify',
    num: '06',
    label: 'Verify & Certificate',
    explainer: 'Independently verify the Ed25519 cryptographic signature against the issuer did:web key. Try simulating a tiny +0.001 kWh tamper to watch instant fraud detection, or export a printable Conformance Certificate.'
  }
];

const OBIS_HINTS = {
  kwh_imp_block: '1.0.1.29.0.255 (Import kWh / 15m)',
  kwh_exp_block: '1.0.2.29.0.255 (Solar Export / 15m)',
  kwh_imp_cum: '1.0.1.8.0.255 (Cumulative Import)',
  kwh_exp_cum: '1.0.2.8.0.255 (Cumulative Export)',
  md_kw: '1.0.1.6.0.255 (Max Demand kW)',
  meter_serial: 'did:web Asset Identifier',
  sdp_id: 'Service Delivery Point DID',
  timestamp: 'ISO-8601 IST Block Start'
};

const REQUESTER_PRESETS = {
  GREEN_LENDER: {
    label: 'Ecofy Green NBFC — Solar Loan Underwriting (INTERVAL only)',
    requesterName: 'Ecofy Green NBFC',
    requesterRole: 'GREEN_LENDER',
    purpose: 'Rooftop Solar Loan Underwriting',
    requestedProfiles: ['INTERVAL']
  },
  SERC_REGULATOR: {
    label: 'State Electricity Regulator (SERC) — DSM & Tamper Audit (INTERVAL + EVENT)',
    requesterName: 'State Electricity Regulatory Commission',
    requesterRole: 'SERC_REGULATOR',
    purpose: 'DSM & Tamper Compliance Audit',
    requestedProfiles: ['INTERVAL', 'EVENT']
  },
  FORECASTER: {
    label: 'Feeder Demand Forecaster — Day-Ahead Scheduling (INTERVAL + DAILY)',
    requesterName: 'Grid Demand Forecaster',
    requesterRole: 'FORECASTER',
    purpose: 'Feeder-Level Day-Ahead Load Forecast',
    requestedProfiles: ['INTERVAL', 'DAILY']
  }
};

const btnBase =
  'inline-flex items-center justify-center gap-1.5 rounded-[5px] border px-3.5 py-2 text-[12.5px] font-semibold transition duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
const btnDefault = `${btnBase} border-line-strong bg-paper text-ink hover:bg-paper-subtle hover:border-ink`;
const btnPrimary = `${btnBase} border-ink bg-ink text-white hover:bg-[#292524]`;
const btnEmerald = `${btnBase} border-emerald-grid bg-emerald-grid text-white hover:bg-[#0c583d]`;
const btnDanger = `${btnBase} border-crimson bg-crimson text-white hover:bg-[#961b12]`;
const inputCls = 'rounded-[5px] border border-line-strong bg-paper px-2.5 py-1.5 text-[13px] text-ink focus:outline-2 focus:outline-ink';
const editorCls =
  'w-full min-h-[220px] resize-y rounded-[5px] border border-[#292524] bg-code-bg px-3.5 py-3 font-mono text-xs leading-relaxed text-code-fg focus:outline-2 focus:outline-ink';

function parsePreviewRows(csvText) {
  const lines = (csvText || '').trim().split('\n').filter(Boolean);
  if (lines.length < 2) return { headers: [], rows: [] };
  const headers = lines[0].split(',').map((h) => h.trim());
  const rows = lines.slice(1, 7).map((l) => l.split(',').map((v) => v.trim()));
  return { headers, rows };
}

function parseYamlColumns(yamlText) {
  const cols = [];
  let inCols = false;
  for (const raw of (yamlText || '').split('\n')) {
    const line = raw.replace(/#.*$/, '');
    if (!line.trim()) continue;
    if (/^columns\s*:/.test(line)) {
      inCols = true;
      continue;
    }
    if (inCols) {
      if (!/^\s+/.test(line)) {
        inCols = false;
        continue;
      }
      const idx = line.indexOf(':');
      if (idx > 0) {
        cols.push({ iesField: line.slice(0, idx).trim(), csvColumn: line.slice(idx + 1).trim() });
      }
    }
  }
  return cols;
}

export default function AdapterConsole() {
  const [activeSection, setActiveSection] = useState('ingest');
  const [configs, setConfigs] = useState([]);
  const [selectedConfigId, setSelectedConfigId] = useState('genus_hes');
  const [hesStyle, setHesStyle] = useState('genus');
  const [meters, setMeters] = useState(2);
  const [days, setDays] = useState(2);

  const [csvViewMode, setCsvViewMode] = useState('table'); // 'table' | 'raw'
  const [yamlViewMode, setYamlViewMode] = useState('visual'); // 'visual' | 'raw'
  const [csvText, setCsvText] = useState('');
  const [eventCsv, setEventCsv] = useState('');
  const [genSummary, setGenSummary] = useState('');
  const [yamlText, setYamlText] = useState('');
  const [autoMapData, setAutoMapData] = useState(null);

  const [busy, setBusy] = useState(false);
  const [conversion, setConversion] = useState(null);
  const [vcText, setVcText] = useState('');
  const [authenticVc, setAuthenticVc] = useState(null);
  const [tamperDiff, setTamperDiff] = useState(null);
  const [verification, setVerification] = useState(null);

  // Interactive Solar & Tariff Simulator controls (Stage 04)
  const [tariffRate, setTariffRate] = useState(8.0);
  const [customSolarKw, setCustomSolarKw] = useState(null);

  const [presetKey, setPresetKey] = useState('GREEN_LENDER');
  const [exchangeData, setExchangeData] = useState(null);
  const [didDoc, setDidDoc] = useState(null);
  const [toast, setToast] = useState('');

  function notify(msg) {
    setToast(msg);
    clearTimeout(notify._t);
    notify._t = setTimeout(() => setToast(''), 2600);
  }

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/configs');
      const data = await res.json();
      const list = data.configs || [];
      setConfigs(list);
      if (list.length) {
        const first = list.find((c) => c.id === 'genus_hes') || list[0];
        setSelectedConfigId(first.id);
        setYamlText(first.yaml);
      }
      await handleGenerate('genus', 2, 2, list);
    })();
  }, []);

  async function handleGenerate(style = hesStyle, m = meters, d = days, cfgList = configs) {
    setHesStyle(style);
    setMeters(Number(m));
    setDays(Number(d));
    setAutoMapData(null);

    if (style !== 'unknown_legacy') {
      const matchId = style === 'intellismart' ? 'intellismart' : 'genus_hes';
      const found = cfgList.find((c) => c.id === matchId);
      if (found) {
        setSelectedConfigId(found.id);
        setYamlText(found.yaml);
      }
    }

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meters: Number(m), days: Number(d), style })
    });
    const data = await res.json();
    setCsvText(data.intervalCsv || '');
    setEventCsv(data.eventCsv || '');
    setGenSummary(`${data.summary.totalRows} 15-min rows (${m} meters × ${d} days) + ${data.summary.eventCount} IS 15959 events`);
    return data;
  }

  async function loadScenario(kind) {
    if (kind === 'genus') {
      await handleGenerate('genus', 2, 2, configs);
      notify('Loaded Scenario A: Genus DISCOM HES');
    } else if (kind === 'unknown') {
      const gen = await handleGenerate('unknown_legacy', 2, 2, configs);
      await handleAutoMap(gen.intervalCsv);
      notify('Loaded Scenario B: Unknown Legacy DISCOM + Auto-Mapped!');
    } else if (kind === 'fleet') {
      const gen = await handleGenerate('intellismart', 4, 3, configs);
      const found = configs.find((c) => c.id === 'intellismart');
      await handleConvert(gen.intervalCsv, gen.eventCsv, found ? found.yaml : yamlText);
      setActiveSection('telemetry');
      notify('Loaded Scenario C: 4-Meter Solar Prosumer Fleet');
    }
  }

  function handleCsvFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setCsvText(text);
      setEventCsv('');
      setAutoMapData(null);
      const count = Math.max(0, text.trim().split('\n').length - 1);
      setGenSummary(`Uploaded ${file.name} (${count} rows)`);
      notify(`Loaded ${file.name} — click Auto-Detect YAML if columns are custom`);
    };
    reader.readAsText(file);
  }

  async function handleAutoMap(sourceCsv = csvText) {
    if (!sourceCsv.trim()) return notify('Load or generate a CSV first.');
    const res = await fetch('/api/auto-map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv: sourceCsv })
    });
    const data = await res.json();
    if (data.error) return notify(data.error);
    setYamlText(data.yaml);
    setAutoMapData(data);
    notify(`Auto-mapped ${data.mappings.length} columns (${data.avgConfidence}% avg confidence)`);
    return data.yaml;
  }

  async function handleConvert(overrideCsv = csvText, overrideEvents = eventCsv, overrideYaml = yamlText) {
    setBusy(true);
    try {
      const res = await fetch('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ intervalCsv: overrideCsv, eventCsv: overrideEvents, yamlConfig: overrideYaml })
      });
      const data = await res.json();
      if (data.error) {
        notify(data.error);
        return;
      }
      setConversion(data);
      setCustomSolarKw(data.analysis?.valueUnlock?.solarSizing?.recommendedSolarKw || 3);
      if (data.credential) {
        setAuthenticVc(data.credential);
        setTamperDiff(null);
        setVcText(JSON.stringify(data.credential, null, 2));
        await handleVerify(data.credential);
        notify('Converted, validated against OBIS registry, and signed');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRunFullPipeline() {
    setBusy(true);
    try {
      const gen = await handleGenerate(hesStyle, meters, days, configs);
      let activeYaml = yamlText;
      if (hesStyle === 'unknown_legacy') {
        activeYaml = (await handleAutoMap(gen.intervalCsv)) || yamlText;
      }
      await handleConvert(gen.intervalCsv, gen.eventCsv, activeYaml);
      setActiveSection('telemetry');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(credObj = null) {
    let parsed = credObj;
    if (!parsed) {
      try {
        parsed = JSON.parse(vcText);
      } catch (err) {
        setVerification({ verified: false, checks: {}, errors: [`Malformed JSON: ${err.message}`] });
        return;
      }
    }
    const res = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: parsed })
    });
    setVerification(await res.json());
  }

  async function handleTamper() {
    if (!vcText.trim()) return;
    try {
      const vc = JSON.parse(vcText);
      const iv = vc.credentialSubject.meterData.find((p) => p.profileType === 'INTERVAL');
      if (iv?.intervals?.[0]) {
        const before = Number(iv.intervals[0].payloads[0]);
        const after = Number((before + 0.001).toFixed(3));
        iv.intervals[0].payloads[0] = after;
        setVcText(JSON.stringify(vc, null, 2));
        setTamperDiff({ meter: iv.meterRefs?.[0]?.value?.split(':').pop() || 'Meter', before, after });
        await handleVerify(vc);
        notify('Tampered 1 reading (+0.001 kWh) — signature invalidated');
      }
    } catch {
      notify('Convert and sign a credential first.');
    }
  }

  async function handleRestore() {
    if (!authenticVc) return;
    setVcText(JSON.stringify(authenticVc, null, 2));
    setTamperDiff(null);
    await handleVerify(authenticVc);
    notify('Restored authentic signed credential');
  }

  async function handleExchange() {
    if (!conversion?.meterData) return notify('Run conversion first.');
    const preset = REQUESTER_PRESETS[presetKey];
    const res = await fetch('/api/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meterData: conversion.meterData, ...preset })
    });
    setExchangeData(await res.json());
    notify(`Released scoped VC to ${preset.requesterName}`);
  }

  async function openDidModal() {
    const res = await fetch('/api/verify');
    setDidDoc(await res.json());
  }

  function exportCertificate() {
    if (!authenticVc || !conversion || !verification) return;
    const v = conversion.validation;
    const c = verification.checks || {};
    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html><head><title>IES Conformance Certificate</title><style>
      body{font-family:"Segoe UI",sans-serif;color:#161513;max-width:760px;margin:32px auto;padding:28px;border:1px solid #161513;}
      h1{margin:0 0 4px 0;font-size:21px;} .sub{color:#78716c;font-size:12.5px;margin-bottom:20px;}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0;}
      .box{background:#faf9f6;border:1px solid #dcd8ce;padding:12px;}
      .ok{color:#0f6b4b;font-weight:700;} .fail{color:#b42318;font-weight:700;}
      table{width:100%;border-collapse:collapse;margin-top:14px;font-size:13px;}
      th,td{border-bottom:1px solid #dcd8ce;padding:8px;text-align:left;} th{background:#f5f3ee;}
      @media print{.no-print{display:none;}}
    </style></head><body>
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div><h1>India Energy Stack (IES) — Conformance Certificate</h1><div class="sub">Generated ${new Date().toISOString()}</div></div>
        <button class="no-print" onclick="window.print()" style="padding:8px 14px;background:#161513;color:#fff;border:0;cursor:pointer;">Print / Save PDF</button>
      </div>
      <div class="grid">
        <div class="box"><strong>Issuer DID</strong><br/><code>${authenticVc.issuer?.id}</code></div>
        <div class="box"><strong>Credential ID</strong><br/><code>${authenticVc.id}</code></div>
        <div class="box"><strong>Overall Result</strong><br/><span class="${verification.verified ? 'ok' : 'fail'}">${verification.verified ? 'CONFORMANT — PASS' : 'NON-CONFORMANT — FAIL'}</span></div>
        <div class="box"><strong>Data Quality Score</strong><br/><strong>${conversion.analysis.audit.avgQualityScore} / 100</strong></div>
      </div>
      <table>
        <thead><tr><th>Conformance Gate</th><th>Specification</th><th>Status</th></tr></thead>
        <tbody>
          <tr><td>MeterData v0.6 Schema &amp; Semantics</td><td>IES codes.json (${v.stats.obisRegistryCount} OBIS codes)</td><td class="${v.valid ? 'ok' : 'fail'}">${v.valid ? 'PASS' : 'FAIL'}</td></tr>
          <tr><td>W3C Verifiable Credential</td><td>MeterDataCredential v0.6</td><td class="${c.structureValid ? 'ok' : 'fail'}">${c.structureValid ? 'PASS' : 'FAIL'}</td></tr>
          <tr><td>Issuer Identity Resolution</td><td>W3C did:web</td><td class="${c.issuerResolved ? 'ok' : 'fail'}">${c.issuerResolved ? 'PASS' : 'FAIL'}</td></tr>
          <tr><td>Cryptographic Proof</td><td>Ed25519Signature2020</td><td class="${c.signatureValid ? 'ok' : 'fail'}">${c.signatureValid ? 'PASS' : 'FAIL'}</td></tr>
        </tbody>
      </table>
    </body></html>`);
    win.document.close();
  }

  const csvPreview = useMemo(() => parsePreviewRows(csvText), [csvText]);
  const yamlMappings = useMemo(() => {
    if (autoMapData?.mappings?.length) return autoMapData.mappings;
    return parseYamlColumns(yamlText).map((c) => ({ ...c, confidence: 100 }));
  }, [autoMapData, yamlText]);

  const allEvents = (conversion?.meterData || [])
    .filter((p) => p.profileType === 'EVENT')
    .flatMap((ep) => {
      const meter = ep.meterRefs?.[0]?.value?.split(':').pop() || 'Meter';
      return (ep.events || []).map((ev) => ({ meter, ...ev }));
    });

  // Live interactive solar simulation derived from sliders
  const simSolar = useMemo(() => {
    const base = conversion?.analysis?.valueUnlock?.solarSizing;
    if (!base) return null;
    const kw = customSolarKw ?? base.recommendedSolarKw;
    const monthlyBill = Math.round(base.avgDailyKwh * 30 * tariffRate);
    const monthlySavings = Math.round(kw * 4 * 30 * tariffRate * 0.85);
    const systemCost = kw * 55000;
    const payback = monthlySavings > 0 ? (systemCost / (monthlySavings * 12)).toFixed(1) : '—';
    const loan85 = Math.round(systemCost * 0.85);
    return { kw, monthlyBill, monthlySavings, systemCost, payback, loan85 };
  }, [conversion, customSolarKw, tariffRate]);

  const activeIdx = SECTIONS.findIndex((s) => s.id === activeSection);
  const activeMeta = SECTIONS[activeIdx];
  const prevSec = activeIdx > 0 ? SECTIONS[activeIdx - 1] : null;
  const nextSec = activeIdx < SECTIONS.length - 1 ? SECTIONS[activeIdx + 1] : null;

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[260px_1fr]">
      {/* Left Command Rail */}
      <aside className="flex flex-col gap-5 border-b border-line bg-rail px-4 py-5 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="border-b border-line pb-4">
          <div className="font-mono text-[10.5px] font-semibold tracking-[0.08em] uppercase text-copper">PowerTurn · IES v0.6</div>
          <div className="mt-0.5 text-[17px] font-bold tracking-tight text-ink">Adapter Console</div>
          <p className="mt-1 text-xs leading-snug text-ink-muted">
            Interactive walkthrough: raw smart-meter CSV → verified India Energy Stack data.
          </p>
        </div>

        <div>
          <div className="mb-2 pl-2 font-mono text-[10px] tracking-[0.08em] uppercase text-ink-muted">Guided Stages</div>
          <nav className="flex flex-col gap-0.5">
            {SECTIONS.map((sec) => {
              let dotCls = 'bg-line-strong';
              if (sec.id === 'ingest' && csvText) dotCls = 'bg-emerald-grid';
              if (sec.id === 'telemetry' && conversion?.validation?.valid) dotCls = 'bg-emerald-grid';
              if (sec.id === 'audit' && conversion?.analysis) dotCls = conversion.analysis.audit.highRiskMeters ? 'bg-copper' : 'bg-emerald-grid';
              if (sec.id === 'unlock' && conversion?.analysis) dotCls = 'bg-emerald-grid';
              if (sec.id === 'exchange' && exchangeData) dotCls = 'bg-emerald-grid';
              if (sec.id === 'verify' && verification) dotCls = verification.verified ? 'bg-emerald-grid' : 'bg-crimson';

              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  onClick={() => setActiveSection(sec.id)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[5px] border px-2.5 py-2 text-left text-[13px] transition ${
                    isActive
                      ? 'border-line bg-paper font-semibold text-ink shadow-[0_1px_2px_rgba(22,21,19,0.04)]'
                      : 'border-transparent bg-transparent font-medium text-ink-secondary hover:bg-white/60 hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <span className="font-mono text-[11px] text-ink-muted">{sec.num}</span>
                    <span>{sec.label}</span>
                  </span>
                  <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${dotCls}`} />
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto flex flex-col gap-2 border-t border-line pt-3.5 pb-12 lg:pb-10">
          <button className={btnPrimary} onClick={handleRunFullPipeline} disabled={busy}>
            {busy ? 'Running Pipeline...' : 'Run Full Pipeline →'}
          </button>
          <Link href="/about" className={`${btnDefault} no-underline`}>
            About &amp; Flow Map
          </Link>
          <button className={btnDefault} onClick={openDidModal}>Inspect Issuer did.json</button>
        </div>
      </aside>

      {/* Main Engineering Workspace */}
      <main className="mx-auto w-full max-w-[1280px] px-4 py-5 pb-14 lg:px-10 lg:py-7">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
          <div>
            <div className="font-mono text-[11px] tracking-[0.06em] uppercase text-ink-muted">India Energy Stack · Interactive Reference Adapter</div>
            <h1 className="mt-1 text-[22px] font-bold tracking-tight text-ink">
              {activeMeta?.num} — {activeMeta?.label}
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={btnEmerald} onClick={() => handleConvert()} disabled={busy || !csvText}>
              {busy ? 'Processing...' : 'Convert, Validate & Sign'}
            </button>
          </div>
        </header>

        {/* Plain-English Stage Explainer */}
        <div className="mb-5 rounded-[6px] border border-line bg-paper px-4 py-3 text-[13px] text-ink-secondary">
          <span className="mr-2 font-mono text-[11px] font-bold uppercase text-copper">What&apos;s happening:</span>
          {activeMeta?.explainer}
        </div>

        {/* Live Telemetry Metric Strip */}
        {conversion && (
          <div className="mb-5 grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-paper tabular-nums md:grid-cols-5">
            <div className="border-r border-b border-line px-4 py-3 md:border-b-0">
              <div className="font-mono text-[10px] tracking-[0.06em] uppercase text-ink-muted">Schema Status</div>
              <div className={`mt-0.5 text-lg font-bold tracking-tight ${conversion.validation.valid ? 'text-emerald-grid' : 'text-crimson'}`}>
                {conversion.validation.valid ? 'VALID v0.6' : 'INVALID'}
              </div>
            </div>
            <div className="border-b border-line px-4 py-3 md:border-r md:border-b-0">
              <div className="font-mono text-[10px] tracking-[0.06em] uppercase text-ink-muted">OBIS Codes</div>
              <div className="mt-0.5 text-lg font-bold tracking-tight text-ink">{conversion.validation.stats.obisRegistryCount}</div>
            </div>
            <div className="border-r border-b border-line px-4 py-3 md:border-b-0">
              <div className="font-mono text-[10px] tracking-[0.06em] uppercase text-ink-muted">15-Min Blocks</div>
              <div className="mt-0.5 text-lg font-bold tracking-tight text-ink">{conversion.validation.stats.totalIntervals}</div>
            </div>
            <div className="border-b border-line px-4 py-3 md:border-r md:border-b-0">
              <div className="font-mono text-[10px] tracking-[0.06em] uppercase text-ink-muted">Quality Score</div>
              <div className={`mt-0.5 text-lg font-bold tracking-tight ${conversion.analysis.audit.avgQualityScore >= 80 ? 'text-emerald-grid' : 'text-copper'}`}>
                {conversion.analysis.audit.avgQualityScore}/100
              </div>
            </div>
            <div className="col-span-2 px-4 py-3 md:col-span-1">
              <div className="font-mono text-[10px] tracking-[0.06em] uppercase text-ink-muted">Signature Proof</div>
              <div className={`mt-0.5 text-lg font-bold tracking-tight ${verification?.verified ? 'text-emerald-grid' : 'text-crimson'}`}>
                {verification?.verified ? 'VERIFIED' : 'TAMPERED'}
              </div>
            </div>
          </div>
        )}

        {/* 01. Ingest & YAML Map */}
        {activeSection === 'ingest' && (
          <div className="space-y-4">
            {/* Quick Interactive Demo Scenarios */}
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-paper px-4 py-3">
              <span className="mr-1 font-mono text-[11px] font-bold uppercase text-ink-muted">Try a Demo Scenario:</span>
              <button className={btnDefault} onClick={() => loadScenario('genus')}>A · Genus DISCOM</button>
              <button className={btnDefault} onClick={() => loadScenario('unknown')}>B · Unknown Legacy DISCOM (Auto-Map)</button>
              <button className={btnDefault} onClick={() => loadScenario('fleet')}>C · 4-Meter Solar Fleet (Instant Chart)</button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-lg border border-line bg-paper">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div>
                    <div className="text-sm font-bold text-ink">1A. Raw Smart-Meter CSV</div>
                    <div className="text-xs text-ink-muted">How a DISCOM / AMISP exports meter data today</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setCsvViewMode(csvViewMode === 'table' ? 'raw' : 'table')}
                      className="cursor-pointer rounded border border-line-strong px-2 py-1 font-mono text-[11px] text-ink-secondary hover:border-ink"
                    >
                      {csvViewMode === 'table' ? 'Raw CSV' : 'Table View'}
                    </button>
                    <label className={btnDefault}>
                      Upload CSV
                      <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleCsvFile} />
                    </label>
                  </div>
                </div>
                <div className="p-4">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <select className={inputCls} value={hesStyle} onChange={(e) => handleGenerate(e.target.value, meters, days)}>
                      <option value="genus">Genus HES Format</option>
                      <option value="intellismart">IntelliSmart HES Format</option>
                      <option value="unknown_legacy">Unknown Legacy DISCOM</option>
                    </select>
                    <label className="inline-flex items-center gap-1 text-xs text-ink-secondary">
                      Meters <input type="number" min={1} max={10} value={meters} onChange={(e) => setMeters(Number(e.target.value))} className={`${inputCls} w-14`} />
                    </label>
                    <label className="inline-flex items-center gap-1 text-xs text-ink-secondary">
                      Days <input type="number" min={1} max={7} value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${inputCls} w-14`} />
                    </label>
                    <button className={btnDefault} onClick={() => handleGenerate(hesStyle, meters, days)}>Regenerate</button>
                  </div>

                  {csvViewMode === 'table' && csvPreview.headers.length > 0 ? (
                    <div className="overflow-x-auto rounded border border-line">
                      <table className="w-full border-collapse font-mono text-[11px] tabular-nums">
                        <thead>
                          <tr className="border-b border-line-strong bg-paper-subtle text-left text-ink-muted">
                            {csvPreview.headers.slice(0, 5).map((h) => (
                              <th key={h} className="whitespace-nowrap px-2.5 py-2">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {csvPreview.rows.map((r, i) => (
                            <tr key={i} className="border-b border-line last:border-b-0">
                              {r.slice(0, 5).map((cell, j) => (
                                <td key={j} className="whitespace-nowrap px-2.5 py-2 text-ink-secondary">{cell}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="border-t border-line bg-paper-subtle px-2.5 py-1.5 text-[11px] text-ink-muted">
                        Showing first 6 rows × 5 columns · Switch to <strong>Raw CSV</strong> to inspect all {csvPreview.headers.length} columns.
                      </div>
                    </div>
                  ) : (
                    <textarea className={editorCls} spellCheck={false} value={csvText} onChange={(e) => setCsvText(e.target.value)} />
                  )}
                  <div className="mt-2 text-xs text-ink-muted tabular-nums">{genSummary}</div>
                </div>
              </section>

              <section className="rounded-lg border border-line bg-paper">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div>
                    <div className="text-sm font-bold text-ink">1B. Zero-Code Column Mapping</div>
                    <div className="text-xs text-ink-muted">Translates vendor columns → canonical IES OBIS codes</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setYamlViewMode(yamlViewMode === 'visual' ? 'raw' : 'visual')}
                      className="cursor-pointer rounded border border-line-strong px-2 py-1 font-mono text-[11px] text-ink-secondary hover:border-ink"
                    >
                      {yamlViewMode === 'visual' ? 'Edit YAML' : 'Visual Map'}
                    </button>
                    <button
                      className={hesStyle === 'unknown_legacy' && !autoMapData ? btnPrimary : btnDefault}
                      onClick={() => handleAutoMap()}
                    >
                      Auto-Detect YAML
                    </button>
                  </div>
                </div>
                <div className="p-4">
                  {yamlViewMode === 'visual' ? (
                    <div className="overflow-x-auto rounded border border-line">
                      <table className="w-full border-collapse text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-line-strong bg-paper-subtle text-left font-mono text-[10px] uppercase text-ink-muted">
                            <th className="px-2.5 py-1.5">CSV Column</th>
                            <th className="px-2.5 py-1.5">IES Standard Field</th>
                            <th className="px-2.5 py-1.5">Confidence</th>
                          </tr>
                        </thead>
                        <tbody>
                          {yamlMappings.slice(0, 8).map((m) => (
                            <tr key={m.iesField} className="border-b border-line last:border-b-0">
                              <td className="px-2.5 py-1.5 font-mono font-semibold text-ink">{m.csvColumn}</td>
                              <td className="px-2.5 py-1.5 text-ink-secondary">
                                <span className="font-mono">{m.iesField}</span>
                                {OBIS_HINTS[m.iesField] && (
                                  <div className="text-[10.5px] text-ink-muted">{OBIS_HINTS[m.iesField]}</div>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5">
                                <span className="inline-block rounded-[3px] border border-emerald-line bg-emerald-bg px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-grid">
                                  {m.confidence}%
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <textarea className={`${editorCls} min-h-[260px]`} spellCheck={false} value={yamlText} onChange={(e) => setYamlText(e.target.value)} />
                  )}

                  {hesStyle === 'unknown_legacy' && !autoMapData && (
                    <div className="mt-2.5 rounded-[5px] border border-copper-line bg-copper-bg px-3 py-2 text-xs text-[#7c3d06]">
                      Unknown columns loaded — click <strong>Auto-Detect YAML</strong> above to map them automatically.
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* 02. Telemetry & Events (Highcharts) */}
        {activeSection === 'telemetry' && (
          <section className="rounded-lg border border-line bg-paper">
            <div className="border-b border-line px-4.5 py-3.5">
              <div className="text-sm font-bold text-ink">Validated MeterData v0.6 Telemetry &amp; IS 15959 Events</div>
              <div className="mt-0.5 text-xs text-ink-muted">Switch views (Import vs Solar, Net Duck Curve, Daily Peaks) or drag on the chart to zoom</div>
            </div>
            <div className="p-4.5">
              <TelemetryChart profiles={conversion?.meterData} />
              {allEvents.length > 0 && (
                <div className="mt-5">
                  <div className="mb-2.5 text-sm font-bold text-ink">IS 15959 Meter Event Log</div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[12.5px] tabular-nums">
                      <thead>
                        <tr className="border-b border-line-strong bg-paper-subtle text-left font-mono text-[10.5px] tracking-wider uppercase text-ink-muted">
                          <th className="px-2.5 py-2">Meter</th>
                          <th className="px-2.5 py-2">Timestamp (IST)</th>
                          <th className="px-2.5 py-2">Code</th>
                          <th className="px-2.5 py-2">Event</th>
                          <th className="px-2.5 py-2">Seq</th>
                        </tr>
                      </thead>
                      <tbody>
                        {allEvents.map((ev, idx) => (
                          <tr key={idx} className="border-b border-line last:border-b-0">
                            <td className="px-2.5 py-2 font-mono text-ink-secondary">{ev.meter}</td>
                            <td className="px-2.5 py-2 text-ink-secondary">{ev.timestamp}</td>
                            <td className="px-2.5 py-2 font-mono text-ink-secondary">{ev.eventId}</td>
                            <td className="px-2.5 py-2">
                              <span
                                className={`inline-block rounded-[3px] border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                                  ev.eventName.includes('TAMPER')
                                    ? 'border-crimson-line bg-crimson-bg text-crimson'
                                    : ev.eventName.includes('FAIL') || ev.eventName.includes('MISSING')
                                      ? 'border-copper-line bg-copper-bg text-copper'
                                      : 'border-emerald-line bg-emerald-bg text-emerald-grid'
                                }`}
                              >
                                {ev.eventName}
                              </span>
                            </td>
                            <td className="px-2.5 py-2 font-mono text-ink-secondary">#{ev.sequence}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* 03. Quality & Theft Audit */}
        {activeSection === 'audit' && (
          <section className="rounded-lg border border-line bg-paper">
            <div className="border-b border-line px-4.5 py-3.5">
              <div className="text-sm font-bold text-ink">Data Quality &amp; Revenue-Leakage (AT&amp;C) Audit</div>
              <div className="mt-0.5 text-xs text-ink-muted">Flags missing blocks, frozen meters, cumulative rollbacks, and physical tamper events</div>
            </div>
            <div className="p-4.5">
              {!conversion ? (
                <div className="rounded border border-dashed border-line-strong bg-paper-subtle px-5 py-10 text-center text-ink-muted">
                  Click <strong>Convert, Validate &amp; Sign</strong> first to audit meter quality and revenue at risk.
                </div>
              ) : (
                <>
                  <div className="mb-4 rounded-[5px] border border-copper-line bg-copper-bg px-3.5 py-3 text-[13px] text-[#7c3d06] tabular-nums">
                    <strong>Audit Summary:</strong> Fleet Quality Score <strong>{conversion.analysis.audit.avgQualityScore}/100</strong> ·{' '}
                    <strong>{conversion.analysis.audit.highRiskMeters}</strong> high-risk meter(s) · Estimated revenue at risk:{' '}
                    <strong>₹{conversion.analysis.audit.totalRevenueAtRiskInr.toLocaleString('en-IN')}/month</strong>.
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[12.5px] tabular-nums">
                      <thead>
                        <tr className="border-b border-line-strong bg-paper-subtle text-left font-mono text-[10.5px] tracking-wider uppercase text-ink-muted">
                          <th className="px-2.5 py-2">Meter ID</th>
                          <th className="px-2.5 py-2">Quality Score</th>
                          <th className="px-2.5 py-2">Import (kWh)</th>
                          <th className="px-2.5 py-2">Peak (kW)</th>
                          <th className="px-2.5 py-2">Est. Risk (₹/mo)</th>
                          <th className="px-2.5 py-2">Flags</th>
                        </tr>
                      </thead>
                      <tbody>
                        {conversion.analysis.audit.meters.map((m) => (
                          <tr key={m.meterId} className="border-b border-line last:border-b-0">
                            <td className="px-2.5 py-2 font-mono text-ink-secondary">{m.meterId}</td>
                            <td className="px-2.5 py-2">
                              <div className="flex items-center gap-2">
                                <div className="h-2 w-16 overflow-hidden rounded-full bg-rail">
                                  <div
                                    className={`h-full ${m.qualityScore >= 80 ? 'bg-emerald-grid' : m.qualityScore >= 60 ? 'bg-copper' : 'bg-crimson'}`}
                                    style={{ width: `${m.qualityScore}%` }}
                                  />
                                </div>
                                <strong className="text-ink">{m.qualityScore}</strong>
                              </div>
                            </td>
                            <td className="px-2.5 py-2 text-ink-secondary">{m.importKwh}</td>
                            <td className="px-2.5 py-2 text-ink-secondary">{m.peakKw}</td>
                            <td className="px-2.5 py-2 text-ink-secondary">₹{m.revenueAtRiskInr.toLocaleString('en-IN')}</td>
                            <td className="px-2.5 py-2">
                              {m.flags.length ? (
                                m.flags.map((f, i) => (
                                  <span
                                    key={i}
                                    title={f.detail}
                                    className={`mr-1 inline-block rounded-[3px] border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                                      f.severity === 'HIGH'
                                        ? 'border-crimson-line bg-crimson-bg text-crimson'
                                        : 'border-copper-line bg-copper-bg text-copper'
                                    }`}
                                  >
                                    {f.code}
                                  </span>
                                ))
                              ) : (
                                <span className="inline-block rounded-[3px] border border-emerald-line bg-emerald-bg px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-grid">
                                  CLEAN
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* 04. Value Unlock (Interactive Solar & Loan Simulator) */}
        {activeSection === 'unlock' && (
          <section className="rounded-lg border border-line bg-paper">
            <div className="border-b border-line px-4.5 py-3.5">
              <div className="text-sm font-bold text-ink">Downstream Value Unlock — Interactive Simulator</div>
              <div className="mt-0.5 text-xs text-ink-muted">Adjust state tariff or rooftop solar size to see real-time ROI, loan eligibility &amp; feeder forecast impact</div>
            </div>
            <div className="p-4.5">
              {!conversion || !simSolar ? (
                <div className="rounded border border-dashed border-line-strong bg-paper-subtle px-5 py-10 text-center text-ink-muted">
                  Run conversion first to unlock interactive Solar Sizing, Green Loan Underwriting, and Forecast Readiness.
                </div>
              ) : (
                <>
                  {/* Interactive What-If Sliders */}
                  <div className="mb-5 grid grid-cols-1 gap-4 rounded-[6px] border border-line bg-paper-subtle p-4 sm:grid-cols-2 tabular-nums">
                    <label className="block">
                      <div className="mb-1 flex justify-between text-xs font-semibold text-ink">
                        <span>DISCOM Electricity Tariff</span>
                        <span className="font-mono text-copper">₹{tariffRate.toFixed(1)} / kWh</span>
                      </div>
                      <input
                        type="range"
                        min="4"
                        max="14"
                        step="0.5"
                        value={tariffRate}
                        onChange={(e) => setTariffRate(Number(e.target.value))}
                        className="w-full accent-ink cursor-pointer"
                      />
                    </label>
                    <label className="block">
                      <div className="mb-1 flex justify-between text-xs font-semibold text-ink">
                        <span>Rooftop Solar Capacity</span>
                        <span className="font-mono text-emerald-grid">{simSolar.kw} kW</span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="15"
                        step="0.5"
                        value={simSolar.kw}
                        onChange={(e) => setCustomSolarKw(Number(e.target.value))}
                        className="w-full accent-emerald-grid cursor-pointer"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-4 tabular-nums md:grid-cols-3">
                    <div className="rounded-[5px] border border-line border-t-[3px] border-t-copper bg-paper p-4.5">
                      <div className="font-mono text-[10.5px] tracking-wider uppercase text-ink-muted">Phase 2C · Solar Sizing Engine</div>
                      <div className="my-2 text-[21px] font-bold tracking-tight text-ink">{simSolar.kw} kW Rooftop</div>
                      <ul className="list-disc space-y-1 pl-4 text-[12.5px] text-ink-secondary">
                        <li>Est. monthly bill: <strong>₹{simSolar.monthlyBill.toLocaleString('en-IN')}</strong></li>
                        <li>Est. monthly savings: <strong className="text-emerald-grid">₹{simSolar.monthlySavings.toLocaleString('en-IN')}/mo</strong></li>
                        <li>System cost: <strong>₹{simSolar.systemCost.toLocaleString('en-IN')}</strong></li>
                        <li>Simple payback: <strong>~{simSolar.payback} years</strong></li>
                      </ul>
                    </div>

                    <div className="rounded-[5px] border border-line border-t-[3px] border-t-emerald-grid bg-paper p-4.5">
                      <div className="font-mono text-[10.5px] tracking-wider uppercase text-ink-muted">Phase 2B · Green Loan Underwriting</div>
                      <div className="my-2 text-[21px] font-bold tracking-tight text-ink">
                        {conversion.analysis.valueUnlock.greenFinance.underwritingGrade}
                      </div>
                      <ul className="list-disc space-y-1 pl-4 text-[12.5px] text-ink-secondary">
                        <li>Eligible loan (85% LTV): <strong>₹{simSolar.loan85.toLocaleString('en-IN')}</strong></li>
                        <li>Verified intervals: <strong>{conversion.analysis.valueUnlock.greenFinance.verifiedDataPoints}</strong></li>
                        <li>Tamper status: <strong>{conversion.analysis.valueUnlock.greenFinance.tamperClean ? 'Clean' : 'Manual Review'}</strong></li>
                      </ul>
                    </div>

                    <div className="rounded-[5px] border border-line border-t-[3px] border-t-ink bg-paper p-4.5">
                      <div className="font-mono text-[10.5px] tracking-wider uppercase text-ink-muted">Phase 3E · Feeder Forecast &amp; DSM</div>
                      <div className="my-2 text-[21px] font-bold tracking-tight text-ink">
                        {conversion.analysis.valueUnlock.forecastReadiness.behindMeterSolarSharePct}% Solar Share
                      </div>
                      <ul className="list-disc space-y-1 pl-4 text-[12.5px] text-ink-secondary">
                        <li>Grid import: <strong>{conversion.analysis.valueUnlock.forecastReadiness.netImportKwh} kWh</strong></li>
                        <li>Solar export: <strong>{conversion.analysis.valueUnlock.forecastReadiness.rooftopSolarExportKwh} kWh</strong></li>
                        <li>Aggregate peak: <strong>{conversion.analysis.valueUnlock.forecastReadiness.aggregatePeakKw} kW</strong></li>
                      </ul>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* 05. Scoped IES Exchange & DPDP Log */}
        {activeSection === 'exchange' && (
          <section className="rounded-lg border border-line bg-paper">
            <div className="border-b border-line px-4.5 py-3.5">
              <div className="text-sm font-bold text-ink">Scoped IES MeterDataRequest v0.6 &amp; DPDP Consent Audit Log</div>
              <div className="mt-0.5 text-xs text-ink-muted">Enforces data minimization — releases only consented profile slices as signed VCs</div>
            </div>
            <div className="p-4.5">
              <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
                <select value={presetKey} onChange={(e) => setPresetKey(e.target.value)} className={`${inputCls} min-w-[260px] flex-1`}>
                  {Object.entries(REQUESTER_PRESETS).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <button className={btnPrimary} onClick={handleExchange} disabled={!conversion}>
                  Send Scoped MeterDataRequest
                </button>
              </div>

              {!exchangeData ? (
                <div className="rounded border border-dashed border-line-strong bg-paper-subtle px-5 py-10 text-center text-ink-muted">
                  Pick a counterparty above and click <strong>Send Scoped MeterDataRequest</strong> to simulate a consent-enforced IES exchange.
                </div>
              ) : (
                <>
                  <div className="mb-3.5 rounded-[5px] border border-emerald-line bg-emerald-bg px-3.5 py-2.5 text-[13px] text-[#0a4c35]">
                    <strong>Released ({exchangeData.requestEnvelope.requestId}):</strong> Granted{' '}
                    <span className="font-mono">{exchangeData.requestEnvelope.scope.profileTypes.join(', ')}</span> to{' '}
                    <strong>{exchangeData.requestEnvelope.requester.name}</strong> under consent{' '}
                    <span className="font-mono">{exchangeData.requestEnvelope.consent.consentId}</span>.
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[12.5px] tabular-nums">
                      <thead>
                        <tr className="border-b border-line-strong bg-paper-subtle text-left font-mono text-[10.5px] tracking-wider uppercase text-ink-muted">
                          <th className="px-2.5 py-2">Request ID</th>
                          <th className="px-2.5 py-2">Counterparty</th>
                          <th className="px-2.5 py-2">Consent ID</th>
                          <th className="px-2.5 py-2">Profiles Released</th>
                          <th className="px-2.5 py-2">Signed VC</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exchangeData.auditLog.map((l) => (
                          <tr key={l.requestId} className="border-b border-line last:border-b-0">
                            <td className="px-2.5 py-2 font-mono text-ink-secondary">{l.requestId}</td>
                            <td className="px-2.5 py-2 text-ink-secondary">{l.requesterName}</td>
                            <td className="px-2.5 py-2 font-mono text-ink-secondary">{l.consentId}</td>
                            <td className="px-2.5 py-2">
                              <span className="inline-block rounded-[3px] border border-emerald-line bg-emerald-bg px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-grid">
                                {[...new Set(l.profilesReturned)].join(', ')} ({l.profileCount})
                              </span>
                            </td>
                            <td className="px-2.5 py-2 font-mono text-ink-secondary">{l.credentialId.slice(0, 26)}…</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* 06. Verify, Tamper Lab & Conformance Certificate */}
        {activeSection === 'verify' && (
          <section className="rounded-lg border border-line bg-paper">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4.5 py-3.5">
              <div>
                <div className="text-sm font-bold text-ink">Independent Verifier, Tamper Lab &amp; Conformance Certificate</div>
                <div className="mt-0.5 text-xs text-ink-muted">Checks W3C structure, did:web resolution, MeterData v0.6 OBIS semantics, and Ed25519 signature</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className={btnDefault} onClick={exportCertificate} disabled={!authenticVc}>Export Certificate</button>
                {tamperDiff && <button className={btnDefault} onClick={handleRestore}>Restore Authentic VC</button>}
                <button className={btnDanger} onClick={handleTamper} disabled={!vcText}>Simulate Tamper (+0.001 kWh)</button>
                <button className={btnEmerald} onClick={() => handleVerify()} disabled={!vcText}>Verify Credential</button>
              </div>
            </div>
            <div className="p-4.5">
              <div className="mb-3.5 grid grid-cols-2 gap-3 md:grid-cols-4">
                {[
                  { key: 'structureValid', label: 'VC Structure' },
                  { key: 'issuerResolved', label: 'Issuer did:web' },
                  { key: 'schemaValid', label: 'MeterData v0.6 Schema' },
                  { key: 'signatureValid', label: 'Ed25519 Signature' }
                ].map((item) => {
                  const ok = verification ? Boolean(verification.checks?.[item.key]) : null;
                  return (
                    <div
                      key={item.key}
                      className={`rounded-[5px] border px-3.5 py-3 ${
                        ok === true
                          ? 'border-emerald-line bg-emerald-bg'
                          : ok === false
                            ? 'border-crimson-line bg-crimson-bg'
                            : 'border-line bg-paper-subtle'
                      }`}
                    >
                      <div className={`font-mono text-[10.5px] font-bold tracking-wider ${ok === true ? 'text-emerald-grid' : ok === false ? 'text-crimson' : 'text-ink-muted'}`}>
                        {ok === true ? 'PASS' : ok === false ? 'FAIL' : 'PENDING'}
                      </div>
                      <div className="mt-0.5 text-[13px] font-semibold text-ink">{item.label}</div>
                    </div>
                  );
                })}
              </div>

              {tamperDiff && (
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-[5px] border border-crimson-line bg-crimson-bg px-3.5 py-2.5 font-mono text-xs text-crimson">
                  <span>
                    TAMPER DIFF ({tamperDiff.meter}, slot #0): <strong>{tamperDiff.before} kWh</strong> → <strong>{tamperDiff.after} kWh</strong> (+0.001 kWh)
                  </span>
                  <span>Ed25519 Proof: INVALIDATED</span>
                </div>
              )}

              {verification && (
                <div
                  className={`mb-3.5 rounded-[5px] border px-3.5 py-2.5 text-[13px] ${
                    verification.verified
                      ? 'border-emerald-line bg-emerald-bg text-[#0a4c35]'
                      : 'border-crimson-line bg-crimson-bg text-[#8c1b13]'
                  }`}
                >
                  {verification.verified ? (
                    <><strong>VERIFIED AUTHENTIC:</strong> Ed25519 signature and IES MeterData v0.6 semantics verified with zero tampering.</>
                  ) : (
                    <><strong>VERIFICATION FAILED:</strong> {(verification.errors || []).join(' · ')}</>
                  )}
                </div>
              )}

              <div className="mb-1.5 text-xs text-ink-muted">
                Editable <span className="font-mono">MeterDataCredential v0.6</span> JSON (change any digit and click Verify):
              </div>
              <textarea className={`${editorCls} min-h-[260px]`} spellCheck={false} value={vcText} onChange={(e) => setVcText(e.target.value)} />
            </div>
          </section>
        )}

        {/* Guided Stage Footer Navigation */}
        <div className="mt-6 flex items-center justify-between border-t border-line pt-4">
          {prevSec ? (
            <button className={btnDefault} onClick={() => setActiveSection(prevSec.id)}>
              ← {prevSec.num} {prevSec.label}
            </button>
          ) : (
            <span />
          )}
          {nextSec ? (
            <button className={btnPrimary} onClick={() => setActiveSection(nextSec.id)}>
              Next: {nextSec.num} {nextSec.label} →
            </button>
          ) : (
            <button className={btnEmerald} onClick={exportCertificate} disabled={!authenticVc}>
              Finish &amp; Export Certificate
            </button>
          )}
        </div>
      </main>

      {/* Live did.json Modal */}
      {didDoc && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-5" onClick={() => setDidDoc(null)}>
          <div className="w-full max-w-[640px] overflow-hidden rounded-lg border border-line-strong bg-paper shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-line px-4.5 py-3.5">
              <div>
                <div className="text-sm font-bold text-ink">Live Issuer DID Document</div>
                <div className="font-mono text-xs text-ink-muted">/.well-known/did.json · Ed25519 Public Key JWK</div>
              </div>
              <button className={btnDefault} onClick={() => setDidDoc(null)}>Close</button>
            </div>
            <div className="p-4.5">
              <textarea className={`${editorCls} min-h-[280px]`} readOnly value={JSON.stringify(didDoc, null, 2)} />
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed right-5 bottom-5 z-60 rounded-[5px] bg-ink px-4 py-2.5 text-[12.5px] font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
