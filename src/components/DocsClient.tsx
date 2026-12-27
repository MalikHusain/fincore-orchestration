'use client';

import React, { useState } from 'react';
import { Play, ExternalLink, FileCode2 } from 'lucide-react';

interface OpenApiSpec {
  info: { title: string; version: string; description: string };
  paths: Record<
    string,
    Record<
      string,
      {
        tags?: string[];
        summary?: string;
        responses?: Record<string, { description: string }>;
      }
    >
  >;
}

export function DocsClient({ spec }: { spec: OpenApiSpec }) {
  const [selectedEndpoint, setSelectedEndpoint] = useState('/api/v1/health');
  const [responseText, setResponseText] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function tryGetEndpoint(path: string) {
    setSelectedEndpoint(path);
    setBusy(true);
    try {
      const res = await fetch(path, { cache: 'no-store' });
      setStatusCode(res.status);
      const json = await res.json();
      setResponseText(JSON.stringify(json, null, 2));
    } catch (err) {
      setResponseText(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  const entries = Object.entries(spec.paths);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FileCode2 className="w-5 h-5 text-blue-400" />
            <h1 className="text-xl font-semibold tracking-tight text-slate-100">
              API Documentation (OpenAPI 3.1)
            </h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">{spec.info.description}</p>
        </div>

        <a
          href="/api/v1/openapi.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-[#151b24] hover:bg-[#1b2330] text-blue-300 border border-[#242e3d] rounded"
        >
          openapi.json
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-[#151b24] border border-[#242e3d] rounded divide-y divide-[#242e3d]">
          {entries.map(([path, methods]) => (
            <div key={path} className="p-4 space-y-2.5">
              <div className="text-xs font-mono text-slate-200">{path}</div>
              <div className="space-y-2">
                {Object.entries(methods).map(([method, op]) => (
                  <div
                    key={`${path}-${method}`}
                    className="flex flex-wrap items-center justify-between gap-3 p-2.5 rounded bg-[#0f141b] border border-[#242e3d]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-mono uppercase rounded border ${
                          method === 'get'
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : method === 'post'
                              ? 'bg-blue-500/10 text-blue-300 border-blue-500/30'
                              : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {method}
                      </span>
                      <span className="text-xs text-slate-300 truncate">{op.summary}</span>
                    </div>

                    {method === 'get' && !path.includes('{') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void tryGetEndpoint(path)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono bg-[#151b24] hover:bg-[#1b2330] text-blue-300 border border-[#334155] rounded cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        Try GET
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-5 bg-[#151b24] border border-[#242e3d] rounded overflow-hidden flex flex-col h-fit sticky top-[72px]">
          <div className="px-4 py-3 border-b border-[#242e3d] flex items-center justify-between bg-[#0f141b]">
            <span className="text-xs font-mono text-slate-200">{selectedEndpoint}</span>
            {statusCode !== null && (
              <span className="text-[11px] font-mono text-emerald-400">HTTP {statusCode}</span>
            )}
          </div>
          <div className="p-4">
            {responseText ? (
              <pre className="text-[11px] font-mono text-slate-300 max-h-[460px] overflow-auto">
                {responseText}
              </pre>
            ) : (
              <div className="text-xs text-slate-400 py-8 text-center">
                Click <span className="font-mono text-blue-300">Try GET</span> on any GET endpoint to execute a live authenticated request against FINCORE.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
