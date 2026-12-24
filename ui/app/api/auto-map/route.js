import { NextResponse } from 'next/server';
import { autoMapCsv } from '../../../../mapper/auto_mapper.js';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const body = await request.json();
    if (!body.csv) return NextResponse.json({ error: 'csv is required.' }, { status: 400 });
    return NextResponse.json(autoMapCsv(body.csv));
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
