import { NextResponse } from 'next/server';
import { verifyMeterDataCredential, getDidDocument } from '../../../../signer/vc_signer.js';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const body = await request.json();
    return NextResponse.json(verifyMeterDataCredential(body.credential));
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const did = searchParams.get('did') || 'did:web:ies-adapter.example';
  return NextResponse.json(getDidDocument(did));
}
