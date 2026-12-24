/**
 * Analyzes mapped IES MeterData v0.6 profiles for:
 *  1. Data Quality & Theft / AT&C Loss Audit (for DISCOMs & AMISPs)
 *  2. Phase 2 & 3 Value Unlock Insights (Solar Sizing, Green Loan Signal, Forecast Readiness)
 */
function analyzeMeterData(profiles) {
  const intervalProfiles = profiles.filter((p) => p.profileType === 'INTERVAL');
  const dailyProfiles = profiles.filter((p) => p.profileType === 'DAILY');
  const eventProfiles = profiles.filter((p) => p.profileType === 'EVENT');

  const meterAudits = [];
  let totalImpKwh = 0;
  let totalExpKwh = 0;
  let totalDaysObserved = 0;
  let totalRevenueAtRiskInr = 0;

  for (const ip of intervalProfiles) {
    const meterDid = ip.meterRefs?.[0]?.value || 'unknown';
    const meterShort = meterDid.split(':').pop();
    const intervals = ip.intervals || [];
    const flags = [];
    let score = 100;

    let meterImp = 0;
    let meterExp = 0;
    let peakBlockKwh = 0;
    let zeroStreak = 0;
    let maxZeroStreak = 0;

    for (const iv of intervals) {
      const imp = Number(iv.payloads?.[0] || 0);
      const exp = Number(iv.payloads?.[1] || 0);
      meterImp += imp;
      meterExp += exp;
      if (imp > peakBlockKwh) peakBlockKwh = imp;
      if (imp === 0) {
        zeroStreak++;
        if (zeroStreak > maxZeroStreak) maxZeroStreak = zeroStreak;
      } else {
        zeroStreak = 0;
      }
    }

    totalImpKwh += meterImp;
    totalExpKwh += meterExp;
    const daysObserved = Math.max(1, intervals.length / 96);
    totalDaysObserved = Math.max(totalDaysObserved, daysObserved);

    // Check 1: Completeness (expect multiples of 96 intervals/day)
    const expectedSlots = Math.ceil(intervals.length / 96) * 96;
    const missingSlots = Math.max(0, expectedSlots - intervals.length);
    if (missingSlots > 0) {
      score -= Math.min(25, Math.ceil((missingSlots / expectedSlots) * 40));
      flags.push({ severity: 'WARN', code: 'MISSING_INTERVALS', detail: `${missingSlots} missing 15-min blocks` });
    }

    // Check 2: Frozen / stuck meter (8+ consecutive zero blocks = 2+ hours)
    if (maxZeroStreak >= 8) {
      score -= 20;
      flags.push({ severity: 'WARN', code: 'FROZEN_READINGS', detail: `${maxZeroStreak} consecutive zero-kWh blocks` });
    }

    // Check 3: Daily cumulative monotonicity
    const dp = dailyProfiles.find((d) => d.meterRefs?.[0]?.value === meterDid);
    if (dp) {
      for (let i = 1; i < (dp.intervals || []).length; i++) {
        if (dp.intervals[i].payloads[0] < dp.intervals[i - 1].payloads[0]) {
          score -= 30;
          flags.push({ severity: 'HIGH', code: 'CUMULATIVE_ROLLBACK', detail: 'Cumulative kWh decreased between days' });
          break;
        }
      }
    }

    // Check 4: IS 15959 Tamper & Voltage Events
    const ep = eventProfiles.find((e) => e.meterRefs?.[0]?.value === meterDid);
    let revAtRisk = 0;
    if (ep) {
      for (const ev of ep.events || []) {
        if (String(ev.eventName).includes('TAMPER')) {
          score -= 35;
          revAtRisk += Math.round((meterImp / daysObserved) * 30 * 8.5 * 0.35);
          flags.push({ severity: 'HIGH', code: ev.eventName, detail: `Physical tamper detected at ${ev.timestamp}` });
        } else if (ev.eventName === 'VOLTAGE_MISSING') {
          score -= 10;
          revAtRisk += Math.round((meterImp / daysObserved) * 30 * 8.5 * 0.1);
          flags.push({ severity: 'WARN', code: 'VOLTAGE_MISSING', detail: `Potential bypass / PT open at ${ev.timestamp}` });
        }
      }
    }

    totalRevenueAtRiskInr += revAtRisk;
    meterAudits.push({
      meterId: meterShort,
      meterDid,
      intervalsCount: intervals.length,
      importKwh: round2(meterImp),
      exportKwh: round2(meterExp),
      peakKw: round2(peakBlockKwh * 4),
      qualityScore: Math.max(0, score),
      revenueAtRiskInr: revAtRisk,
      flags
    });
  }

  const avgQualityScore = meterAudits.length
    ? Math.round(meterAudits.reduce((s, m) => s + m.qualityScore, 0) / meterAudits.length)
    : 0;

  // Phase 2 & 3 Value Unlock Insights (derived from verified telemetry)
  const avgDailyKwhPerMeter = meterAudits.length ? (totalImpKwh / meterAudits.length) / totalDaysObserved : 0;
  const monthlyKwhPerMeter = avgDailyKwhPerMeter * 30;
  const tariffInrPerKwh = 8.0; // Typical Indian urban residential/commercial blended slab

  // 2C: Solar Sizing (1 kW rooftop solar ~ 4 kWh/day in India)
  const recommendedSolarKw = Math.max(1, Math.round((avgDailyKwhPerMeter / 4.0) * 2) / 2);
  const estMonthlySavingsInr = Math.round(recommendedSolarKw * 4 * 30 * tariffInrPerKwh * 0.85);
  const estSystemCostInr = recommendedSolarKw * 55000;
  const paybackYears = estMonthlySavingsInr > 0 ? round1(estSystemCostInr / (estMonthlySavingsInr * 12)) : 0;

  // 2B: Green Loan Underwriting Signal
  const hasHighTamper = meterAudits.some((m) => m.flags.some((f) => f.severity === 'HIGH'));
  const loanGrade = !hasHighTamper && avgQualityScore >= 85 ? 'A (Prime Verified)' : avgQualityScore >= 70 ? 'B (Standard)' : 'C (Manual Review)';
  const eligibleLoanInr = Math.round(estSystemCostInr * 0.85);

  // 3E: Feeder Forecast & DSM Readiness
  const solarSharePct = totalImpKwh > 0 ? round1((totalExpKwh / (totalImpKwh + totalExpKwh)) * 100) : 0;
  const maxPeakKw = Math.max(0, ...meterAudits.map((m) => m.peakKw));
  const avgLoadKw = totalDaysObserved > 0 ? round2((totalImpKwh / (totalDaysObserved * 24))) : 0;

  return {
    audit: {
      avgQualityScore,
      totalFlags: meterAudits.reduce((s, m) => s + m.flags.length, 0),
      highRiskMeters: meterAudits.filter((m) => m.flags.some((f) => f.severity === 'HIGH')).length,
      totalRevenueAtRiskInr,
      meters: meterAudits
    },
    valueUnlock: {
      solarSizing: {
        avgDailyKwh: round1(avgDailyKwhPerMeter),
        estMonthlyBillInr: Math.round(monthlyKwhPerMeter * tariffInrPerKwh),
        recommendedSolarKw,
        estMonthlySavingsInr,
        paybackYears
      },
      greenFinance: {
        underwritingGrade: loanGrade,
        eligibleLoanInr,
        verifiedDataPoints: intervalProfiles.reduce((s, p) => s + (p.intervals?.length || 0), 0),
        tamperClean: !hasHighTamper
      },
      forecastReadiness: {
        netImportKwh: round2(totalImpKwh),
        rooftopSolarExportKwh: round2(totalExpKwh),
        behindMeterSolarSharePct: solarSharePct,
        aggregatePeakKw: round2(maxPeakKw),
        avgLoadKw
      }
    }
  };
}

function round2(n) { return Math.round(n * 100) / 100; }
function round1(n) { return Math.round(n * 10) / 10; }

module.exports = { analyzeMeterData };
