'use client';

import { useMemo, useState } from 'react';
import Highcharts from 'highcharts';
import HighchartsReact from 'highcharts-react-official';

function getSlotWindow(startIso, absoluteSlotIdx) {
  const base = Date.parse(startIso);
  if (Number.isNaN(base)) return { start: `#${absoluteSlotIdx + 1}`, window: `Slot ${absoluteSlotIdx + 1}`, hour: 0 };
  const sMs = base + absoluteSlotIdx * 15 * 60 * 1000 + 5.5 * 60 * 60 * 1000;
  const eMs = sMs + 15 * 60 * 1000;
  const fmt = (ms) => {
    const d = new Date(ms);
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };
  const dStart = new Date(sMs);
  return {
    start: fmt(sMs),
    window: `${fmt(sMs)}–${fmt(eMs)}`,
    hour: dStart.getUTCHours() + dStart.getUTCMinutes() / 60
  };
}

function getTodSlot(blockNum) {
  // India standard 96-block ToD buckets: B01-B24 Off-Peak, B37-B64 Solar, B73-B88 Peak
  if (blockNum <= 24) return { key: 'OFF_PEAK', label: 'Off-Peak', cls: 'border-line-strong bg-rail text-ink-secondary' };
  if (blockNum >= 37 && blockNum <= 64) return { key: 'SOLAR', label: 'Solar Hrs', cls: 'border-emerald-line bg-emerald-bg text-emerald-grid' };
  if (blockNum >= 73 && blockNum <= 88) return { key: 'PEAK', label: 'Peak Hrs', cls: 'border-copper-line bg-copper-bg text-copper' };
  return { key: 'NORMAL', label: 'Normal', cls: 'border-line bg-paper-subtle text-ink-muted' };
}

export default function TelemetryChart({ profiles }) {
  const intervalProfiles = useMemo(
    () => (profiles || []).filter((p) => p.profileType === 'INTERVAL' && p.intervals?.length),
    [profiles]
  );
  const dailyProfiles = useMemo(
    () => (profiles || []).filter((p) => p.profileType === 'DAILY' && p.intervals?.length),
    [profiles]
  );
  const eventProfiles = useMemo(
    () => (profiles || []).filter((p) => p.profileType === 'EVENT' && p.events?.length),
    [profiles]
  );
  const descriptorProfile = useMemo(
    () => (profiles || []).find((p) => p.profileType === 'DESCRIPTOR'),
    [profiles]
  );

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [selectedDay, setSelectedDay] = useState(0);
  const [chartMode, setChartMode] = useState('dual'); // 'dual' | 'net' | 'daily'
  const [showTodBands, setShowTodBands] = useState(true);
  const [showDecoder, setShowDecoder] = useState(true);
  const [blockFilter, setBlockFilter] = useState('ALL'); // 'ALL' | 'PEAK' | 'SOLAR' | 'EVENTS'

  const safeIdx = selectedIdx < intervalProfiles.length ? selectedIdx : 0;
  const activeProfile = intervalProfiles[safeIdx];
  const activeMeterDid = activeProfile?.meterRefs?.[0]?.value || '';
  const activeDaily = dailyProfiles.find((d) => d.meterRefs?.[0]?.value === activeMeterDid) || dailyProfiles[safeIdx];
  const activeEvents = useMemo(() => {
    const ep = eventProfiles.find((e) => e.meterRefs?.[0]?.value === activeMeterDid);
    return ep?.events || [];
  }, [eventProfiles, activeMeterDid]);

  // Decode OBIS metadata directly from PayloadDescriptorProfile
  const decodedObis = useMemo(() => {
    const ds = descriptorProfile?.payloadDescriptorSets?.find((s) => s.name === activeProfile?.payloadDescriptorSetRef);
    const descs = ds?.payloadDescriptors || [];
    return {
      impObis: descs[0]?.obis || '1.0.1.29.0.255',
      impLabel: descs[0]?.readingType || 'kWh imp block',
      expObis: descs[1]?.obis || '1.0.2.29.0.255',
      expLabel: descs[1]?.readingType || 'kWh exp block'
    };
  }, [descriptorProfile, activeProfile]);

  const totalDays = activeProfile ? Math.max(1, Math.ceil(activeProfile.intervals.length / 96)) : 1;
  const safeDay = selectedDay < totalDays ? selectedDay : 0;

  // Decode all 96 blocks for the selected day (mapping events onto their exact 15-min block!)
  const decodedBlocks = useMemo(() => {
    if (!activeProfile) return [];
    const startIso = activeProfile.intervalPeriod?.start || '';
    const baseMs = Date.parse(startIso);
    const dayOffset = safeDay * 96;
    const slice = activeProfile.intervals.slice(dayOffset, dayOffset + 96);

    // Map meter events to their exact block index within this day
    const eventsBySlot = new Map();
    if (!Number.isNaN(baseMs)) {
      for (const ev of activeEvents) {
        const evMs = Date.parse(ev.timestamp);
        if (Number.isNaN(evMs)) continue;
        const absSlot = Math.floor((evMs - baseMs) / (15 * 60 * 1000));
        const localSlot = absSlot - dayOffset;
        if (localSlot >= 0 && localSlot < 96) {
          if (!eventsBySlot.has(localSlot)) eventsBySlot.set(localSlot, []);
          eventsBySlot.get(localSlot).push(ev);
        }
      }
    }

    return slice.map((iv, idx) => {
      const blockNum = idx + 1;
      const win = getSlotWindow(startIso, dayOffset + idx);
      const imp = Number(iv.payloads?.[0] || 0);
      const exp = Number(iv.payloads?.[1] || 0);
      const net = Number((imp - exp).toFixed(3));
      const kw = Number((imp * 4).toFixed(2));
      const tod = getTodSlot(blockNum);
      const evs = eventsBySlot.get(idx) || [];
      return {
        idx,
        blockNum,
        blockCode: `B${String(blockNum).padStart(2, '0')}`,
        startLabel: win.start,
        window: win.window,
        rawPayloads: iv.payloads,
        imp,
        exp,
        net,
        kw,
        tod,
        events: evs
      };
    });
  }, [activeProfile, activeEvents, safeDay]);

  const stats = useMemo(() => {
    if (!decodedBlocks.length) return null;
    let impSum = 0;
    let expSum = 0;
    let peak = decodedBlocks[0];
    let eventBlocks = 0;
    for (const b of decodedBlocks) {
      impSum += b.imp;
      expSum += b.exp;
      if (b.imp > peak.imp) peak = b;
      if (b.events.length) eventBlocks++;
    }
    return {
      impSum: impSum.toFixed(2),
      expSum: expSum.toFixed(2),
      netSum: (impSum - expSum).toFixed(2),
      peakKw: peak.kw.toFixed(2),
      peakBlock: `${peak.blockCode} (${peak.startLabel})`,
      eventBlocks
    };
  }, [decodedBlocks]);

  const filteredBlocks = useMemo(() => {
    if (blockFilter === 'PEAK') return decodedBlocks.filter((b) => b.tod.key === 'PEAK');
    if (blockFilter === 'SOLAR') return decodedBlocks.filter((b) => b.tod.key === 'SOLAR');
    if (blockFilter === 'EVENTS') return decodedBlocks.filter((b) => b.events.length > 0);
    return decodedBlocks;
  }, [decodedBlocks, blockFilter]);

  const options = useMemo(() => {
    if (!decodedBlocks.length) return null;

    const categories = decodedBlocks.map((b) => `${b.blockCode} ${b.startLabel}`);
    const importData = decodedBlocks.map((b) => b.imp);
    const exportData = decodedBlocks.map((b) => b.exp);
    const netData = decodedBlocks.map((b) => b.net);

    const baseChart = {
      backgroundColor: '#faf9f6',
      height: 310,
      zooming: { type: 'x' },
      spacingTop: 18,
      spacingRight: 16,
      spacingBottom: 12,
      spacingLeft: 10,
      style: { fontFamily: '"Segoe UI", -apple-system, sans-serif' }
    };

    const baseTooltip = {
      shared: true,
      backgroundColor: '#161513',
      borderColor: '#292524',
      borderRadius: 4,
      style: { color: '#f5f3ee', fontSize: '12px', fontFamily: 'Consolas, monospace' },
      valueDecimals: 3
    };

    if (chartMode === 'daily' && activeDaily) {
      const dCats = activeDaily.intervals.map((_, idx) => `Day ${idx + 1}`);
      const dMd = activeDaily.intervals.map((iv) => Number(iv.payloads?.[2] || 0));
      const dCumImp = activeDaily.intervals.map((iv) => Number(iv.payloads?.[0] || 0));
      return {
        chart: { ...baseChart, type: 'column' },
        title: { text: null },
        credits: { enabled: false },
        xAxis: {
          categories: dCats,
          lineColor: '#dcd8ce',
          labels: { style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' } }
        },
        yAxis: [
          {
            title: { text: 'Peak Demand (kW)', style: { color: '#a15208', fontSize: '11px', fontWeight: '600' } },
            gridLineColor: '#e6e2d9',
            gridLineDashStyle: 'Dot',
            labels: { style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' } }
          },
          {
            opposite: true,
            title: { text: 'Cumulative Import (kWh)', style: { color: '#161513', fontSize: '11px', fontWeight: '600' } },
            gridLineWidth: 0,
            labels: { style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' } }
          }
        ],
        tooltip: baseTooltip,
        legend: { align: 'right', verticalAlign: 'top', itemStyle: { color: '#44403c', fontSize: '12px', fontWeight: '600' } },
        series: [
          { name: 'Daily Peak Demand (kW)', type: 'column', yAxis: 0, data: dMd, color: '#a15208', borderRadius: 2, tooltip: { valueSuffix: ' kW' } },
          { name: 'Cumulative Register (kWh)', type: 'spline', yAxis: 1, data: dCumImp, color: '#161513', lineWidth: 2.2, tooltip: { valueSuffix: ' kWh' } }
        ]
      };
    }

    // ToD plotBands across B01-B96
    const xPlotBands = showTodBands
      ? [
          { from: 0, to: 23.5, color: 'rgba(120, 113, 108, 0.06)', label: { text: 'Off-Peak (B01–B24)', style: { color: '#78716c', fontSize: '9.5px', fontFamily: 'Consolas, monospace' }, y: 12 } },
          { from: 36, to: 63.5, color: 'rgba(15, 107, 75, 0.06)', label: { text: 'Solar Hours (B37–B64)', style: { color: '#0f6b4b', fontSize: '9.5px', fontFamily: 'Consolas, monospace' }, y: 12 } },
          { from: 72, to: 87.5, color: 'rgba(161, 82, 8, 0.07)', label: { text: 'Evening Peak (B73–B88)', style: { color: '#a15208', fontSize: '9.5px', fontFamily: 'Consolas, monospace' }, y: 12 } }
        ]
      : [];

    // IS 15959 event markers overlaid on their exact 15-min block
    const xPlotLines = decodedBlocks
      .filter((b) => b.events.length > 0)
      .map((b) => {
        const primaryEv = b.events[0];
        const isTamper = String(primaryEv.eventName).includes('TAMPER');
        return {
          value: b.idx,
          color: isTamper ? '#b42318' : '#a15208',
          width: 1.5,
          dashStyle: 'ShortDot',
          zIndex: 4,
          label: {
            text: `${b.blockCode}: ${primaryEv.eventName}`,
            rotation: 0,
            y: 26,
            style: {
              color: isTamper ? '#b42318' : '#a15208',
              fontSize: '9.5px',
              fontWeight: '700',
              fontFamily: 'Consolas, monospace'
            }
          }
        };
      });

    let peakIdx = 0;
    importData.forEach((v, i) => {
      if (v > importData[peakIdx]) peakIdx = i;
    });

    const series =
      chartMode === 'net'
        ? [
            {
              name: 'Net Grid Draw (Import − Solar)',
              type: 'areaspline',
              data: netData,
              color: '#a15208',
              fillColor: 'rgba(161, 82, 8, 0.12)',
              negativeColor: '#0f6b4b',
              negativeFillColor: 'rgba(15, 107, 75, 0.16)',
              lineWidth: 2.2
            }
          ]
        : [
            {
              name: `Grid Import (${decodedObis.impObis})`,
              type: 'spline',
              data: importData,
              color: '#161513',
              lineWidth: 2.2
            },
            {
              name: `Solar Export (${decodedObis.expObis})`,
              type: 'areaspline',
              data: exportData,
              color: '#0f6b4b',
              fillColor: 'rgba(15, 107, 75, 0.14)',
              lineWidth: 2
            }
          ];

    return {
      chart: baseChart,
      title: { text: null },
      credits: { enabled: false },
      xAxis: {
        categories,
        tickInterval: 8,
        lineColor: '#dcd8ce',
        tickColor: '#dcd8ce',
        plotBands: xPlotBands,
        plotLines: xPlotLines,
        crosshair: { width: 1, color: '#bfb9ab', dashStyle: 'Dash' },
        labels: { style: { color: '#78716c', fontSize: '10.5px', fontFamily: 'Consolas, monospace' } }
      },
      yAxis: {
        title: { text: 'kWh / 15-min block', style: { color: '#78716c', fontSize: '11px', fontWeight: '600' } },
        gridLineColor: '#e6e2d9',
        gridLineDashStyle: 'Dot',
        labels: { style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' } },
        plotLines:
          chartMode === 'net'
            ? [{ value: 0, color: '#161513', width: 1.2, dashStyle: 'Solid', label: { text: '0 kWh (Exporting below)', style: { color: '#0f6b4b', fontSize: '10px', fontFamily: 'Consolas, monospace' } } }]
            : [
                {
                  value: importData[peakIdx],
                  color: '#a15208',
                  width: 1,
                  dashStyle: 'ShortDash',
                  label: {
                    text: `Peak ${importData[peakIdx].toFixed(2)} kWh (${decodedBlocks[peakIdx].blockCode})`,
                    align: 'right',
                    style: { color: '#a15208', fontSize: '10px', fontWeight: '700', fontFamily: 'Consolas, monospace' }
                  }
                }
              ]
      },
      tooltip: { ...baseTooltip, valueSuffix: ' kWh' },
      legend: { align: 'right', verticalAlign: 'top', itemStyle: { color: '#44403c', fontSize: '11.5px', fontWeight: '600' } },
      plotOptions: {
        series: {
          animation: { duration: 250 },
          marker: { enabled: false, states: { hover: { enabled: true, radius: 4 } } }
        }
      },
      series
    };
  }, [decodedBlocks, activeDaily, chartMode, showTodBands, decodedObis]);

  function exportDecodedCsv() {
    if (!decodedBlocks.length) return;
    const header = 'Block,Window_IST,ToD_Slot,Import_kWh,Export_kWh,Net_kWh,Avg_kW,Events';
    const lines = decodedBlocks.map((b) =>
      [b.blockCode, b.window, b.tod.label, b.imp, b.exp, b.net, b.kw, b.events.map((e) => e.eventName).join('|')].join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `decoded-96-blocks-day${safeDay + 1}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!activeProfile || !options) {
    return (
      <div className="rounded border border-dashed border-line-strong bg-paper-subtle px-5 py-10 text-center text-ink-muted">
        No interval telemetry available yet. Click <strong>Run Full Pipeline</strong> to generate and decode 96-block smart-meter data.
      </div>
    );
  }

  const modeBtn = (id, label) => (
    <button
      key={id}
      onClick={() => setChartMode(id)}
      className={`cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-semibold transition ${
        chartMode === id
          ? 'border-ink bg-ink text-white'
          : 'border-line-strong bg-paper text-ink-secondary hover:border-ink hover:text-ink'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4">
      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {modeBtn('dual', 'Import vs Solar')}
          {modeBtn('net', 'Net Duck Curve')}
          {modeBtn('daily', 'Daily Peak & Register')}
          {chartMode !== 'daily' && (
            <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 text-xs text-ink-secondary">
              <input type="checkbox" checked={showTodBands} onChange={(e) => setShowTodBands(e.target.checked)} className="accent-ink" />
              ToD Bands
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {totalDays > 1 && (
            <select
              value={safeDay}
              onChange={(e) => setSelectedDay(Number(e.target.value))}
              aria-label="Select day"
              className="rounded border border-line-strong bg-paper px-2.5 py-1 font-mono text-xs text-ink"
            >
              {Array.from({ length: totalDays }, (_, d) => (
                <option key={d} value={d}>Day {d + 1} (B01–B96)</option>
              ))}
            </select>
          )}
          <select
            value={safeIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
            aria-label="Select meter"
            className="rounded border border-line-strong bg-paper px-2.5 py-1 font-mono text-xs text-ink"
          >
            {intervalProfiles.map((p, idx) => (
              <option key={idx} value={idx}>
                {p.meterRefs?.[0]?.value?.split(':').pop() || `Meter ${idx + 1}`} {idx % 2 === 0 ? '(Solar Prosumer)' : '(Grid Consumer)'}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Highcharts 96-Block Plot */}
      <div className="overflow-hidden rounded border border-line bg-paper-subtle p-2">
        <HighchartsReact highcharts={Highcharts} options={options} />
      </div>

      {/* Live 96-Block Summary Strip */}
      {stats && (
        <div className="grid grid-cols-2 gap-2.5 tabular-nums sm:grid-cols-4">
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">Day {safeDay + 1} Grid Import</div>
            <div className="text-sm font-bold text-ink">{stats.impSum} kWh</div>
          </div>
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">Day {safeDay + 1} Solar Export</div>
            <div className="text-sm font-bold text-emerald-grid">{stats.expSum} kWh</div>
          </div>
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">Net Grid Draw</div>
            <div className="text-sm font-bold text-copper">{stats.netSum} kWh</div>
          </div>
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">Peak Block</div>
            <div className="text-sm font-bold text-ink">
              {stats.peakKw} kW <span className="font-mono text-[11px] font-normal text-ink-muted">@ {stats.peakBlock}</span>
            </div>
          </div>
        </div>
      )}

      {/* 96-Block Compact Payload Decoder & Inspector */}
      <div className="rounded-lg border border-line bg-paper">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper-subtle px-4 py-3">
          <div>
            <div className="text-[13px] font-bold text-ink">
              96-Block Compact IES Payload Decoder (Day {safeDay + 1})
            </div>
            <div className="font-mono text-[11px] text-ink-muted">
              Decoding compactSequence [0] → {decodedObis.impLabel} ({decodedObis.impObis}) · [1] → {decodedObis.expLabel} ({decodedObis.expObis})
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {['ALL', 'PEAK', 'SOLAR', 'EVENTS'].map((f) => (
              <button
                key={f}
                onClick={() => setBlockFilter(f)}
                className={`cursor-pointer rounded border px-2 py-1 font-mono text-[10.5px] font-semibold ${
                  blockFilter === f
                    ? 'border-ink bg-ink text-white'
                    : 'border-line-strong bg-paper text-ink-secondary hover:border-ink'
                }`}
              >
                {f === 'ALL' ? `All (${decodedBlocks.length})` : f === 'PEAK' ? 'Peak (B73–88)' : f === 'SOLAR' ? 'Solar (B37–64)' : `Events (${stats?.eventBlocks || 0})`}
              </button>
            ))}
            <button
              onClick={exportDecodedCsv}
              className="cursor-pointer rounded border border-line-strong bg-paper px-2.5 py-1 font-mono text-[10.5px] font-semibold text-ink hover:border-ink"
            >
              Export CSV
            </button>
            <button
              onClick={() => setShowDecoder(!showDecoder)}
              className="cursor-pointer rounded border border-line-strong bg-paper px-2.5 py-1 font-mono text-[10.5px] font-semibold text-ink-secondary hover:border-ink"
            >
              {showDecoder ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {showDecoder && (
          <div className="max-h-[340px] overflow-auto">
            <table className="w-full border-collapse font-mono text-[11.5px] tabular-nums">
              <thead className="sticky top-0 z-10 bg-paper-subtle">
                <tr className="border-b border-line-strong text-left text-[10px] uppercase text-ink-muted">
                  <th className="whitespace-nowrap px-3 py-2">Block</th>
                  <th className="whitespace-nowrap px-3 py-2">IST Window</th>
                  <th className="whitespace-nowrap px-3 py-2">ToD Slot</th>
                  <th className="whitespace-nowrap px-3 py-2">Compact Raw</th>
                  <th className="whitespace-nowrap px-3 py-2">Import (kWh)</th>
                  <th className="whitespace-nowrap px-3 py-2">Export (kWh)</th>
                  <th className="whitespace-nowrap px-3 py-2">Avg kW</th>
                  <th className="whitespace-nowrap px-3 py-2">Event / Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredBlocks.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-6 text-center font-sans text-xs text-ink-muted">
                      No blocks match this filter on Day {safeDay + 1}.
                    </td>
                  </tr>
                ) : (
                  filteredBlocks.map((b) => (
                    <tr
                      key={b.blockCode}
                      className={`border-b border-line last:border-b-0 ${b.events.length ? 'bg-crimson-bg/40' : ''}`}
                    >
                      <td className="whitespace-nowrap px-3 py-1.5 font-bold text-ink">{b.blockCode}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-ink-secondary">{b.window}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        <span className={`inline-block rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold ${b.tod.cls}`}>
                          {b.tod.label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-ink-muted">[{b.rawPayloads?.join(', ')}]</td>
                      <td className="whitespace-nowrap px-3 py-1.5 font-semibold text-ink">{b.imp.toFixed(3)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 font-semibold text-emerald-grid">{b.exp.toFixed(3)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-ink-secondary">{b.kw.toFixed(2)}</td>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        {b.events.length ? (
                          b.events.map((e, i) => (
                            <span
                              key={i}
                              className={`mr-1 inline-block rounded-[3px] border px-1.5 py-0.5 text-[10px] font-bold ${
                                String(e.eventName).includes('TAMPER')
                                  ? 'border-crimson-line bg-crimson-bg text-crimson'
                                  : 'border-copper-line bg-copper-bg text-copper'
                              }`}
                            >
                              {e.eventName}
                            </span>
                          ))
                        ) : (
                          <span className="text-[10.5px] text-ink-muted">OK</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
