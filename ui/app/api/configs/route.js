import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET() {
  const configDir = path.resolve(process.cwd(), '..', 'mapper', 'configs');
  const files = fs.readdirSync(configDir).filter((f) => f.endsWith('.yaml'));
  const configs = files.map((file) => ({
    id: file.replace(/\.yaml$/, ''),
    filename: file,
    yaml: fs.readFileSync(path.join(configDir, file), 'utf8')
  }));
  return NextResponse.json({ configs });
}
