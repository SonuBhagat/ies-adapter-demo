'use client';

import { useState } from 'react';
import Link from 'next/link';

const FLOW_NODES = [
  {
    id: 'hes',
    step: '01',
    title: 'Raw DISCOM / AMISP HES',
    short: 'Genus, IntelliSmart, Legacy CSVs',
    x: 18,
    y: 42,
    tone: 'ink',
    standard: 'DLMS / COSEM · Vendor CSV / API',
    what: 'Indian smart meters (RDSS) produce 96 × 15-minute readings per day, but every AMISP and DISCOM exports different column names and formats.',
    value: 'Zero changes required to existing DISCOM billing, HES, or MDM software.'
  },
  {
    id: 'mapper',
    step: '02',
    title: 'YAML Auto-Mapper',
    short: 'Zero-Code Onboarding',
    x: 204,
    y: 42,
    tone: 'copper',
    standard: 'Config-Driven Field Map (YAML)',
    what: 'Automatically inspects unknown CSV columns and sample values to generate a DISCOM-specific YAML mapping with confidence scores.',
    value: 'Cuts new DISCOM onboarding from 3 months of custom IT integration down to minutes.'
  },
  {
    id: 'validator',
    step: '03',
    title: 'MeterData v0.6 + OBIS',
    short: 'Official IES Schema & Semantics',
    x: 390,
    y: 42,
    tone: 'emerald',
    standard: 'IES MeterData v0.6 · IES codes.json',
    what: 'Compiles INTERVAL, DAILY, and EVENT profiles and validates every OBIS code (e.g., 1.0.1.29.0.255) plus semantic rules like non-decreasing cumulative registers.',
    value: 'Guarantees 100% conformance before data leaves the utility edge.'
  },
  {
    id: 'audit',
    step: '04',
    title: 'Quality & Theft Auditor',
    short: 'AT&C Loss & Anomaly Flags',
    x: 576,
    y: 42,
    tone: 'crimson',
    standard: 'IS 15959 Tamper & VEE Rules',
    what: 'Scores every meter (0–100) and flags missing blocks, frozen readings, voltage bypasses, and TAMPER_COVER_OPEN events with estimated ₹ revenue at risk.',
    value: 'Gives DISCOMs immediate ROI through AT&C loss reduction — not just compliance.'
  },
  {
    id: 'signer',
    step: '05',
    title: 'Ed25519 VC Signer',
    short: 'did:web + MeterDataCredential',
    x: 762,
    y: 42,
    tone: 'emerald',
    standard: 'W3C VC v2 · Ed25519Signature2020',
    what: 'Wraps validated meter data into a W3C MeterDataCredential signed with the issuer private key (public key served at /.well-known/did.json).',
    value: 'Tamper-proof settlement-grade data: editing even 0.001 kWh immediately breaks verification.'
  },
  {
    id: 'exchange',
    step: '06',
    title: 'DPDP Scoped Exchange',
    short: 'MeterDataRequest v0.6',
    x: 204,
    y: 178,
    tone: 'ink',
    standard: 'Beckn / IES Exchange · DPDP Act 2023',
    what: 'Releases only the consented meter and profile slice (e.g., INTERVAL-only for a lender, INTERVAL+EVENT for SERC) and logs every access in an audit trail.',
    value: 'Privacy-by-design data sharing that satisfies regulators and consumers.'
  },
  {
    id: 'unlock',
    step: '07',
    title: 'Value Unlock (P2 & P3)',
    short: 'Solar, Green Loans & Forecast',
    x: 576,
    y: 178,
    tone: 'copper',
    standard: 'Phase 2 Fintech · Phase 3 AI & Markets',
    what: 'Feeds verified interval + rooftop solar data into Solar Sizing quotes, NBFC Green-Loan underwriting, and feeder-level demand/IEX price forecasting.',
    value: 'Turns Phase 1 utility infrastructure into high-margin fintech, AI, and marketplace revenue.'
  }
];

const PHASES = [
  {
    phase: 'Phase 0',
    window: 'Months 0–3',
    title: 'Foundation & Prototype',
    items: ['IES Adapter Demo (this app)', 'did:web + OBIS validation', 'Secretariat sandbox + 20 interviews'],
    status: 'BUILT NOW',
    active: true
  },
  {
    phase: 'Phase 1',
    window: 'Months 3–12',
    title: 'Infrastructure (B2B)',
    items: ['1A Adapter-as-a-Service', '1B Conformance Toolkit', '1C Managed VC + DigiLocker'],
    status: 'NEXT GATE',
    active: false
  },
  {
    phase: 'Phase 2',
    window: 'Months 9–24',
    title: 'Fintech & Consumer',
    items: ['2B Green Loan Underwriting API', '2C Rooftop Solar Sizing SaaS', '2A Consumer Energy Insights'],
    status: 'SEED STAGE',
    active: false
  },
  {
    phase: 'Phase 3 & 4',
    window: 'Months 18–36',
    title: 'AI, Markets & RegTech',
    items: ['3E Feeder Demand & IEX Forecast', '3A P2P Trading & 3B VPP', '4A Tariff Intelligence API'],
    status: 'SCALE',
    active: false
  }
];

const TONE_STYLES = {
  ink: { fill: '#ffffff', stroke: '#161513', badge: '#161513', text: '#ffffff' },
  emerald: { fill: '#ecf7f2', stroke: '#0f6b4b', badge: '#0f6b4b', text: '#ffffff' },
  copper: { fill: '#fdf5eb', stroke: '#a15208', badge: '#a15208', text: '#ffffff' },
  crimson: { fill: '#fef2f2', stroke: '#b42318', badge: '#b42318', text: '#ffffff' }
};

export default function FlowMapAbout() {
  const [selectedId, setSelectedId] = useState('mapper');
  const [editingMeta, setEditingMeta] = useState(false);
  const [projectName, setProjectName] = useState('PowerTurn — India Energy Stack Adapter');
  const [tagline, setTagline] = useState('Connect any Indian DISCOM or AMISP to the India Energy Stack in minutes — with built-in OBIS validation, theft auditing, and tamper-proof Ed25519 credentials.');
  const [founderNote, setFounderNote] = useState('Built as an open, zero-code edge adapter on IES MeterData v0.6 & MeterDataCredential v0.6 — unlocking green finance, solar sizing, and feeder-level demand forecasting.');

  const activeNode = FLOW_NODES.find((n) => n.id === selectedId) || FLOW_NODES[0];

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-line bg-rail/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px] font-bold tracking-[0.08em] uppercase text-copper">PowerTurn · IES v0.6</span>
            <span className="text-line-strong">/</span>
            <span className="text-sm font-bold text-ink">Project Overview &amp; Interactive Flow Map</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setEditingMeta(!editingMeta)}
              className="cursor-pointer rounded-[5px] border border-line-strong bg-paper px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink"
            >
              {editingMeta ? 'Done Editing Pitch Info' : 'Customize Pitch Header'}
            </button>
            <button
              onClick={() => window.print()}
              className="cursor-pointer rounded-[5px] border border-line-strong bg-paper px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink"
            >
              Print / Save PDF
            </button>
            <Link
              href="/"
              className="rounded-[5px] border border-ink bg-ink px-3.5 py-1.5 text-xs font-semibold text-white no-underline hover:bg-[#292524]"
            >
              Open Live Adapter Console →
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1180px] space-y-6 px-5 py-8 pb-16">
        {/* Editorial Hero / Project Brief */}
        <section className="rounded-lg border border-line bg-paper p-6 md:p-8">
          <div className="font-mono text-[11px] font-semibold tracking-[0.08em] uppercase text-copper">
            UPI for Electricity Data · Technical &amp; Business Architecture
          </div>

          {editingMeta ? (
            <div className="mt-3 space-y-3">
              <input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                className="w-full rounded border border-line-strong bg-paper-subtle px-3 py-2 text-xl font-bold text-ink"
              />
              <textarea
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                rows={2}
                className="w-full rounded border border-line-strong bg-paper-subtle px-3 py-2 text-sm text-ink-secondary"
              />
              <textarea
                value={founderNote}
                onChange={(e) => setFounderNote(e.target.value)}
                rows={2}
                className="w-full rounded border border-line-strong bg-paper-subtle px-3 py-2 text-xs text-ink-muted"
              />
            </div>
          ) : (
            <>
              <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink md:text-3xl">{projectName}</h1>
              <p className="mt-2.5 max-w-3xl text-[15px] leading-relaxed text-ink-secondary">{tagline}</p>
              <p className="mt-2 max-w-3xl text-xs text-ink-muted">{founderNote}</p>
            </>
          )}

          {/* 3-Step IES Spine */}
          <div className="mt-6 grid grid-cols-1 gap-3 border-t border-line pt-5 md:grid-cols-3">
            <div className="rounded-[5px] border border-line bg-paper-subtle p-3.5">
              <div className="font-mono text-[10.5px] font-bold uppercase text-ink-muted">1. Register</div>
              <div className="mt-1 text-sm font-bold text-ink">W3C did:web + DeDi Directory</div>
              <p className="mt-1 text-xs text-ink-secondary">Every DISCOM, AMISP, and app gets a verifiable cryptographic identity — no bilateral trust contracts.</p>
            </div>
            <div className="rounded-[5px] border border-line bg-paper-subtle p-3.5">
              <div className="font-mono text-[10.5px] font-bold uppercase text-ink-muted">2. Discover</div>
              <div className="mt-1 text-sm font-bold text-ink">Beckn Protocol v2 / ONIX</div>
              <p className="mt-1 text-xs text-ink-secondary">Counterparties discover each other and negotiate consented MeterDataRequest scopes over open rails.</p>
            </div>
            <div className="rounded-[5px] border border-line bg-paper-subtle p-3.5">
              <div className="font-mono text-[10.5px] font-bold uppercase text-ink-muted">3. Exchange</div>
              <div className="mt-1 text-sm font-bold text-ink">MeterData v0.6 + Ed25519 VCs</div>
              <p className="mt-1 text-xs text-ink-secondary">OBIS-validated telemetry sealed in tamper-proof W3C Verifiable Credentials ready for DigiLocker, lenders &amp; SERCs.</p>
            </div>
          </div>
        </section>

        {/* Interactive End-to-End Architecture Flow Map */}
        <section className="rounded-lg border border-line bg-paper">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-6 py-4">
            <div>
              <h2 className="m-0 text-base font-bold text-ink">Interactive End-to-End System Flow Map</h2>
              <div className="mt-0.5 text-xs text-ink-muted">Click any stage below to inspect the IES standard, technical role, and business impact</div>
            </div>
            <span className="font-mono text-[11px] text-ink-muted">Selected: Step {activeNode.step}</span>
          </div>

          <div className="p-6">
            <div className="overflow-x-auto rounded border border-line bg-paper-subtle p-3">
              <svg viewBox="0 0 946 276" className="w-full min-w-[760px] h-auto block">
                <defs>
                  <marker id="flowArr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#44403c" />
                  </marker>
                </defs>

                {/* Row 1 Connections */}
                <line x1="184" y1="78" x2="202" y2="78" stroke="#44403c" strokeWidth="1.7" markerEnd="url(#flowArr)" />
                <line x1="370" y1="78" x2="388" y2="78" stroke="#44403c" strokeWidth="1.7" markerEnd="url(#flowArr)" />
                <line x1="556" y1="78" x2="574" y2="78" stroke="#44403c" strokeWidth="1.7" markerEnd="url(#flowArr)" />
                <line x1="742" y1="78" x2="760" y2="78" stroke="#44403c" strokeWidth="1.7" markerEnd="url(#flowArr)" />

                {/* Return / Downstream Connections to Row 2 */}
                <path d="M 845 114 L 845 148 L 287 148 L 287 176" fill="none" stroke="#0f6b4b" strokeWidth="1.7" strokeDasharray="5,3" markerEnd="url(#flowArr)" />
                <line x1="370" y1="214" x2="574" y2="214" stroke="#a15208" strokeWidth="1.8" markerEnd="url(#flowArr)" />
                <path d="M 659 114 L 659 176" fill="none" stroke="#b42318" strokeWidth="1.4" strokeDasharray="4,3" markerEnd="url(#flowArr)" />

                <text x="472" y="206" textAnchor="middle" fontSize="10" fontFamily="Consolas, monospace" fill="#a15208" fontWeight="700">
                  Consented Signed VC Feed
                </text>

                {/* Interactive Clickable Nodes */}
                {FLOW_NODES.map((n) => {
                  const st = TONE_STYLES[n.tone];
                  const isSel = n.id === selectedId;
                  return (
                    <g
                      key={n.id}
                      transform={`translate(${n.x}, ${n.y})`}
                      onClick={() => setSelectedId(n.id)}
                      style={{ cursor: 'pointer' }}
                    >
                      <rect
                        width="166"
                        height="72"
                        rx="6"
                        fill={st.fill}
                        stroke={st.stroke}
                        strokeWidth={isSel ? '2.6' : '1.3'}
                      />
                      <rect x="8" y="8" width="24" height="16" rx="3" fill={st.badge} />
                      <text x="20" y="19.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="Consolas, monospace" fill={st.text}>
                        {n.step}
                      </text>
                      <text x="38" y="20" fontSize="11" fontWeight="700" fill="#161513">
                        {n.title}
                      </text>
                      <text x="10" y="42" fontSize="10" fill="#57534e">
                        {n.short}
                      </text>
                      <text x="10" y="60" fontSize="9" fontFamily="Consolas, monospace" fill={st.stroke} fontWeight="600">
                        {isSel ? '● INSPECTING' : 'Click for details →'}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Selected Node Detail Card */}
            <div className="mt-4 grid grid-cols-1 gap-4 rounded-[6px] border border-line-strong bg-paper p-5 md:grid-cols-3">
              <div>
                <div className="font-mono text-[10.5px] font-bold uppercase text-copper">Stage {activeNode.step} · Standard</div>
                <div className="mt-1 text-base font-bold text-ink">{activeNode.title}</div>
                <div className="mt-1 font-mono text-xs text-emerald-grid">{activeNode.standard}</div>
              </div>
              <div>
                <div className="font-mono text-[10.5px] font-bold uppercase text-ink-muted">What Happens Here</div>
                <p className="mt-1 text-[13px] text-ink-secondary">{activeNode.what}</p>
              </div>
              <div className="flex flex-col justify-between">
                <div>
                  <div className="font-mono text-[10.5px] font-bold uppercase text-ink-muted">Business Impact</div>
                  <p className="mt-1 text-[13px] font-medium text-ink">{activeNode.value}</p>
                </div>
                <div className="mt-3">
                  <Link href="/" className="font-mono text-xs font-bold text-emerald-grid no-underline hover:underline">
                    Try this live in the Adapter Console →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Startup Roadmap Phase-Gate Flow */}
        <section className="rounded-lg border border-line bg-paper">
          <div className="border-b border-line px-6 py-4">
            <h2 className="m-0 text-base font-bold text-ink">Startup Execution Roadmap (Phases 0 → 4)</h2>
            <div className="mt-0.5 text-xs text-ink-muted">One company unlocking layered product lines — each phase funds and feeds the next</div>
          </div>
          <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-4">
            {PHASES.map((p) => (
              <div
                key={p.phase}
                className={`rounded-[6px] border p-4 ${
                  p.active ? 'border-emerald-line border-t-[3px] border-t-emerald-grid bg-emerald-bg/45' : 'border-line border-t-[3px] border-t-ink bg-paper-subtle'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold uppercase text-ink">{p.phase}</span>
                  <span className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${p.active ? 'bg-emerald-grid text-white' : 'bg-rail text-ink-secondary'}`}>
                    {p.status}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-ink-muted">{p.window}</div>
                <div className="mt-2 text-sm font-bold text-ink">{p.title}</div>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                  {p.items.map((it) => (
                    <li key={it}>{it}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Stakeholder Value Matrix */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-line bg-paper p-5">
            <div className="font-mono text-[10.5px] font-bold uppercase text-copper">For DISCOMs &amp; AMISPs</div>
            <div className="mt-1 text-sm font-bold text-ink">Fast IES Onboarding + AT&amp;C Loss Detection</div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
              Connect legacy HES/MDM systems to IES without touching core billing software, while automatically catching tamper events, frozen meters, and revenue leakage.
            </p>
          </div>
          <div className="rounded-lg border border-line bg-paper p-5">
            <div className="font-mono text-[10.5px] font-bold uppercase text-emerald-grid">For Regulators &amp; IES Secretariat</div>
            <div className="mt-1 text-sm font-bold text-ink">100% Spec Conformance + DPDP Consent</div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
              Validates against official IES OBIS codes, enforces profile-level consent minimization, seals data with Ed25519 signatures, and generates printable conformance certificates.
            </p>
          </div>
          <div className="rounded-lg border border-line bg-paper p-5">
            <div className="font-mono text-[10.5px] font-bold uppercase text-ink-muted">For Lenders, Solar &amp; Forecasters</div>
            <div className="mt-1 text-sm font-bold text-ink">Verified Energy Data Pipe</div>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
              One standardized API across utilities — powering instant rooftop-solar quotes, verified green-loan underwriting, and behind-the-meter feeder demand forecasting.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
