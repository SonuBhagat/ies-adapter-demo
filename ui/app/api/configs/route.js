import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

const FALLBACK_CONFIGS = [
  {
    id: 'genus_hes',
    filename: 'genus_hes.yaml',
    yaml: `# Client Field-Map Config: Genus-style HES Export -> IES MeterData v0.6
client_name: Demo DISCOM (Genus HES)
discom_domain: discom.example
issuer_did: did:web:ies-adapter.example
issuer_name: IES Adapter Demo Platform
issuer_license: SERC-AMISP-2026-DEMO
interval_duration: PT15M

columns:
  meter_serial: METER_SR_NO
  sdp_id: SDP_ID
  timestamp: RTC
  kwh_imp_block: KWH_IMP
  kwh_exp_block: KWH_EXP
  kwh_imp_cum: CUM_KWH_IMP
  kwh_exp_cum: CUM_KWH_EXP
  md_kw: MAX_DEMAND_KW
  voltage: VOLTAGE
  power_factor: POWER_FACTOR`
  },
  {
    id: 'intellismart',
    filename: 'intellismart.yaml',
    yaml: `# Client Field-Map Config: IntelliSmart-style HES Export -> IES MeterData v0.6
client_name: Demo DISCOM (IntelliSmart HES)
discom_domain: state-discom.example
issuer_did: did:web:ies-adapter.example
issuer_name: IES Adapter Demo Platform
issuer_license: SERC-AMISP-2026-DEMO
interval_duration: PT15M

columns:
  meter_serial: METER_ID
  sdp_id: CONSUMER_NO
  timestamp: TS_IST
  kwh_imp_block: IMP_KWH_BLK
  kwh_exp_block: EXP_KWH_BLK
  kwh_imp_cum: CUM_IMP_KWH
  kwh_exp_cum: CUM_EXP_KWH
  md_kw: MD_KW
  voltage: VOLT_V
  power_factor: PF`
  }
];

export async function GET() {
  try {
    const configDir = path.resolve(process.cwd(), '..', 'mapper', 'configs');
    if (fs.existsSync(configDir)) {
      const files = fs.readdirSync(configDir).filter((f) => f.endsWith('.yaml'));
      if (files.length) {
        const configs = files.map((file) => ({
          id: file.replace(/\.yaml$/, ''),
          filename: file,
          yaml: fs.readFileSync(path.join(configDir, file), 'utf8')
        }));
        return NextResponse.json({ configs });
      }
    }
  } catch {
    // Fall back to bundled configs on Vercel serverless
  }
  return NextResponse.json({ configs: FALLBACK_CONFIGS });
}
