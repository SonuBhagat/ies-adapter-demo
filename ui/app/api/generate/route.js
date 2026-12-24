import { NextResponse } from 'next/server';
import { generateHesCsv } from '../../../../generator/generate_hes_csv.js';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const body = await request.json();
    const meters = Math.min(20, Math.max(1, Number(body.meters || 2)));
    const days = Math.min(14, Math.max(1, Number(body.days || 2)));
    const style = ['intellismart', 'unknown_legacy'].includes(body.style) ? body.style : 'genus';
    return NextResponse.json(generateHesCsv({ meters, days, style }));
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
