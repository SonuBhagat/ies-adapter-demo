import { NextResponse } from 'next/server';
import { handleMeterDataRequest } from '../../../../exchange/request_handler.js';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const body = await request.json();
    const result = handleMeterDataRequest({
      allProfiles: body.meterData,
      requesterName: body.requesterName,
      requesterRole: body.requesterRole,
      purpose: body.purpose,
      consentId: body.consentId,
      requestedProfiles: body.requestedProfiles,
      meterSerial: body.meterSerial || null
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
