import { NextResponse } from 'next/server';
import { mapHesToMeterData } from '../../../../mapper/map_to_ies.js';
import { validateMeterData } from '../../../../validator/validate_meterdata.js';
import { analyzeMeterData } from '../../../../analyzer/quality_and_insights.js';
import { signMeterDataCredential } from '../../../../signer/vc_signer.js';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const body = await request.json();
    if (!body.intervalCsv || !body.yamlConfig) {
      return NextResponse.json({ error: 'intervalCsv and yamlConfig are required.' }, { status: 400 });
    }
    const mapped = mapHesToMeterData({
      intervalCsv: body.intervalCsv,
      eventCsv: body.eventCsv || '',
      yamlConfigText: body.yamlConfig,
      meterFilter: body.meterFilter || null
    });
    const validation = validateMeterData(mapped.profiles);
    const analysis = analyzeMeterData(mapped.profiles);
    let credential = null;
    if (validation.valid) {
      credential = signMeterDataCredential({
        profiles: mapped.profiles,
        issuerDid: mapped.configUsed.issuer_did || 'did:web:ies-adapter.example',
        issuerName: mapped.configUsed.issuer_name || 'IES Adapter Demo Platform',
        issuerLicense: mapped.configUsed.issuer_license || 'SERC-AMISP-2026-DEMO'
      });
    }
    return NextResponse.json({
      summary: {
        client: mapped.configUsed.client_name,
        meterCount: mapped.meterCount,
        profileCount: mapped.profileCount
      },
      validation,
      analysis,
      meterData: mapped.profiles,
      credential
    });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
