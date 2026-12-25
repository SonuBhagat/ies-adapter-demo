'use client';

import { useMemo, useState } from 'react';
import Highcharts from 'highcharts';
import HighchartsReact from 'highcharts-react-official';

function formatSlotLabel(startIso, slotIdx) {
  const base = Date.parse(startIso);
  if (Number.isNaN(base)) return `#${slotIdx}`;
  const ts = new Date(base + slotIdx * 15 * 60 * 1000 + 5.5 * 60 * 60 * 1000);
  const hh = String(ts.getUTCHours()).padStart(2, '0');
  const mm = String(ts.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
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

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [chartMode, setChartMode] = useState('dual'); // 'dual' | 'net' | 'daily'

  const safeIdx = selectedIdx < intervalProfiles.length ? selectedIdx : 0;
  const activeProfile = intervalProfiles[safeIdx];
  const activeMeterDid = activeProfile?.meterRefs?.[0]?.value || '';
  const activeDaily = dailyProfiles.find((d) => d.meterRefs?.[0]?.value === activeMeterDid) || dailyProfiles[safeIdx];

  const stats = useMemo(() => {
    if (!activeProfile) return null;
    const pts = activeProfile.intervals.slice(0, 96);
    const startIso = activeProfile.intervalPeriod?.start || '';
    let impSum = 0;
    let expSum = 0;
    let peakVal = 0;
    let peakSlot = 0;
    pts.forEach((p, i) => {
      const imp = Number(p.payloads?.[0] || 0);
      const exp = Number(p.payloads?.[1] || 0);
      impSum += imp;
      expSum += exp;
      if (imp > peakVal) {
        peakVal = imp;
        peakSlot = i;
      }
    });
    return {
      impSum: impSum.toFixed(2),
      expSum: expSum.toFixed(2),
      netSum: (impSum - expSum).toFixed(2),
      peakKw: (peakVal * 4).toFixed(2),
      peakTime: formatSlotLabel(startIso, peakSlot)
    };
  }, [activeProfile]);

  const options = useMemo(() => {
    if (!activeProfile) return null;

    const pts = activeProfile.intervals.slice(0, 96);
    const startIso = activeProfile.intervalPeriod?.start || '';
    const categories = pts.map((_, idx) => formatSlotLabel(startIso, idx));
    const importData = pts.map((p) => Number(p.payloads?.[0] || 0));
    const exportData = pts.map((p) => Number(p.payloads?.[1] || 0));
    const netData = importData.map((v, i) => Number((v - exportData[i]).toFixed(3)));

    const baseChart = {
      backgroundColor: '#faf9f6',
      height: 300,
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
      const dCats = activeDaily.intervals.map((iv, idx) => `Day ${idx + 1}`);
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
              name: 'Grid Import (kWh)',
              type: 'spline',
              data: importData,
              color: '#161513',
              lineWidth: 2.2
            },
            {
              name: 'Rooftop Solar Export (kWh)',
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
        crosshair: { width: 1, color: '#bfb9ab', dashStyle: 'Dash' },
        labels: { style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' } }
      },
      yAxis: {
        title: { text: 'kWh / 15-min block', style: { color: '#78716c', fontSize: '11px', fontWeight: '600' } },
        gridLineColor: '#e6e2d9',
        gridLineDashStyle: 'Dot',
        labels: { style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' } },
        plotLines:
          chartMode === 'net'
            ? [{ value: 0, color: '#161513', width: 1.2, dashStyle: 'Solid', label: { text: '0 kWh (Exporting to Grid below)', style: { color: '#0f6b4b', fontSize: '10px', fontFamily: 'Consolas, monospace' } } }]
            : [
                {
                  value: importData[peakIdx],
                  color: '#a15208',
                  width: 1,
                  dashStyle: 'ShortDash',
                  label: {
                    text: `Peak ${importData[peakIdx].toFixed(2)} kWh (${categories[peakIdx]} IST)`,
                    align: 'right',
                    style: { color: '#a15208', fontSize: '10.5px', fontWeight: '700', fontFamily: 'Consolas, monospace' }
                  }
                }
              ]
      },
      tooltip: { ...baseTooltip, valueSuffix: ' kWh' },
      legend: { align: 'right', verticalAlign: 'top', itemStyle: { color: '#44403c', fontSize: '12px', fontWeight: '600' } },
      plotOptions: {
        series: {
          animation: { duration: 250 },
          marker: { enabled: false, states: { hover: { enabled: true, radius: 4 } } }
        }
      },
      series
    };
  }, [activeProfile, activeDaily, chartMode]);

  if (!activeProfile || !options) {
    return (
      <div className="rounded border border-dashed border-line-strong bg-paper-subtle px-5 py-10 text-center text-ink-muted">
        No interval telemetry available yet. Click <strong>Run Full Pipeline</strong> to generate and plot smart-meter data.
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
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {modeBtn('dual', 'Import vs Solar')}
          {modeBtn('net', 'Net Duck Curve')}
          {modeBtn('daily', 'Daily Peak & Register')}
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-ink-muted">Meter:</span>
          <select
            value={safeIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
            aria-label="Select meter"
            className="rounded border border-line-strong bg-paper px-2.5 py-1 font-mono text-xs text-ink focus:outline-2 focus:outline-ink"
          >
            {intervalProfiles.map((p, idx) => (
              <option key={idx} value={idx}>
                {p.meterRefs?.[0]?.value?.split(':').pop() || `Meter ${idx + 1}`} {idx % 2 === 0 ? '(Solar Prosumer)' : '(Grid Consumer)'}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-hidden rounded border border-line bg-paper-subtle p-2">
        <HighchartsReact highcharts={Highcharts} options={options} />
      </div>

      {stats && (
        <div className="mt-3 grid grid-cols-2 gap-2.5 tabular-nums sm:grid-cols-4">
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">24h Grid Import</div>
            <div className="text-sm font-bold text-ink">{stats.impSum} kWh</div>
          </div>
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">24h Solar Export</div>
            <div className="text-sm font-bold text-emerald-grid">{stats.expSum} kWh</div>
          </div>
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">Net Grid Draw</div>
            <div className="text-sm font-bold text-copper">{stats.netSum} kWh</div>
          </div>
          <div className="rounded border border-line bg-paper-subtle px-3 py-2">
            <div className="font-mono text-[10px] uppercase text-ink-muted">Peak Demand</div>
            <div className="text-sm font-bold text-ink">{stats.peakKw} kW <span className="font-mono text-[11px] font-normal text-ink-muted">@ {stats.peakTime}</span></div>
          </div>
        </div>
      )}
    </div>
  );
}
