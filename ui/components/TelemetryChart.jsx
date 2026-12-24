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

  const [selectedIdx, setSelectedIdx] = useState(0);
  const activeProfile = intervalProfiles[selectedIdx] || intervalProfiles[0];

  const options = useMemo(() => {
    if (!activeProfile) return null;

    const pts = activeProfile.intervals.slice(0, 96);
    const startIso = activeProfile.intervalPeriod?.start || '';
    const categories = pts.map((p, idx) => formatSlotLabel(startIso, idx));
    const importData = pts.map((p) => Number(p.payloads?.[0] || 0));
    const exportData = pts.map((p) => Number(p.payloads?.[1] || 0));

    let peakIdx = 0;
    importData.forEach((v, i) => {
      if (v > importData[peakIdx]) peakIdx = i;
    });

    return {
      chart: {
        backgroundColor: '#faf9f6',
        height: 290,
        zooming: { type: 'x' },
        spacingTop: 18,
        spacingRight: 16,
        spacingBottom: 12,
        spacingLeft: 10,
        style: { fontFamily: '"Segoe UI", -apple-system, sans-serif' }
      },
      title: { text: null },
      credits: { enabled: false },
      xAxis: {
        categories,
        tickInterval: 8,
        lineColor: '#dcd8ce',
        tickColor: '#dcd8ce',
        crosshair: { width: 1, color: '#bfb9ab', dashStyle: 'Dash' },
        labels: {
          style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' }
        }
      },
      yAxis: {
        title: {
          text: 'kWh / 15-min block',
          style: { color: '#78716c', fontSize: '11px', fontWeight: '600' }
        },
        gridLineColor: '#e6e2d9',
        gridLineDashStyle: 'Dot',
        labels: {
          style: { color: '#78716c', fontSize: '11px', fontFamily: 'Consolas, monospace' }
        },
        plotLines: [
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
      tooltip: {
        shared: true,
        backgroundColor: '#161513',
        borderColor: '#292524',
        borderRadius: 4,
        style: { color: '#f5f3ee', fontSize: '12px', fontFamily: 'Consolas, monospace' },
        valueSuffix: ' kWh',
        valueDecimals: 3
      },
      legend: {
        align: 'right',
        verticalAlign: 'top',
        floating: false,
        itemStyle: { color: '#44403c', fontSize: '12px', fontWeight: '600' },
        itemHoverStyle: { color: '#161513' }
      },
      plotOptions: {
        series: {
          animation: { duration: 300 },
          marker: { enabled: false, states: { hover: { enabled: true, radius: 4 } } }
        }
      },
      series: [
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
      ]
    };
  }, [activeProfile]);

  if (!activeProfile || !options) {
    return (
      <div className="rounded border border-dashed border-line-strong bg-paper-subtle px-5 py-10 text-center text-ink-muted">
        No interval telemetry available yet. Run the pipeline first.
      </div>
    );
  }

  const meterDid = activeProfile.meterRefs?.[0]?.value || 'Meter';

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[13px] font-bold text-ink">24-Hour Block Load Survey (Highcharts · Drag to Zoom)</span>
          <span className="ml-2.5 font-mono text-[11.5px] text-ink-muted">{meterDid}</span>
        </div>
        {intervalProfiles.length > 1 && (
          <select
            value={selectedIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
            aria-label="Select meter"
            className="rounded border border-line-strong bg-paper px-2.5 py-1 font-mono text-xs text-ink focus:outline-2 focus:outline-ink"
          >
            {intervalProfiles.map((p, idx) => (
              <option key={idx} value={idx}>
                {p.meterRefs?.[0]?.value?.split(':').pop() || `Meter ${idx + 1}`}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="overflow-hidden rounded border border-line bg-paper-subtle p-2">
        <HighchartsReact highcharts={Highcharts} options={options} />
      </div>
    </div>
  );
}
