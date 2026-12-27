import { buildOpenApiSpec } from '@/lib/openapi';
import { DocsClient } from '@/components/DocsClient';

export const dynamic = 'force-dynamic';

export default function DocsPage() {
  const baseUrl = process.env.APP_BASE_URL || 'http://localhost:3000';
  const spec = buildOpenApiSpec(baseUrl);
  return <DocsClient spec={spec} />;
}
