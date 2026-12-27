import { NextResponse } from 'next/server';
import { buildOpenApiSpec } from '@/lib/openapi';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const baseUrl = process.env.APP_BASE_URL || `${url.protocol}//${url.host}`;
  return NextResponse.json(buildOpenApiSpec(baseUrl));
}
