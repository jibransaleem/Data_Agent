import { useState } from 'react';
import type { AgentCard, AgentId, TraceHop } from '../shared/types';

interface ArchitectureViewProps {
  cards: AgentCard[];
  latestHops: TraceHop[];
}

const SEQUENCE_STEPS = [
  { num: 1, from: 'User', to: 'Gateway', label: 'Why did sales drop in September? Build a dashboard', kind: 'request' },
  { num: 2, from: 'Gateway', to: 'Orchestrator', label: 'Request with session_id and trace_id', kind: 'request' },
  { num: 3, from: 'Orchestrator', to: 'Orchestrator', label: 'Router picks insights_agent then dashboard_agent', kind: 'internal' },
  { num: 4, from: 'Orchestrator', to: 'Insights :8004', label: 'A2A message/send (task)', kind: 'a2a' },
  { num: 5, from: 'Insights :8004', to: 'SQL :8001', label: 'A2A task: monthly sales by region', kind: 'a2a' },
  { num: 6, from: 'SQL :8001', to: 'Insights :8004', label: 'Artifact: result table', kind: 'artifact' },
  { num: 7, from: 'Insights :8004', to: 'SQL :8001', label: 'A2A task: drill into worst region (North America)', kind: 'a2a' },
  { num: 8, from: 'SQL :8001', to: 'Insights :8004', label: 'Artifact: result table (products, campaigns, churn)', kind: 'artifact' },
  { num: 9, from: 'Insights :8004', to: 'Orchestrator', label: 'Task completed: ranked explanation and evidence', kind: 'artifact' },
  { num: 10, from: 'Orchestrator', to: 'Dashboard :8003', label: 'A2A task: build dashboard from findings', kind: 'a2a' },
  { num: 11, from: 'Dashboard :8003', to: 'Orchestrator', label: 'Artifact: shareable dashboard URL', kind: 'artifact' },
  { num: 12, from: 'Orchestrator', to: 'Judge', label: 'Verify every claim against SQL query results', kind: 'judge' },
  { num: 13, from: 'Judge', to: 'Orchestrator', label: 'If score < 75: retry with feedback (max 2) · else approved', kind: 'judge' },
  { num: 14, from: 'Orchestrator', to: 'Gateway', label: 'Final answer and dashboard link', kind: 'artifact' },
  { num: 15, from: 'Gateway', to: 'User', label: 'Stream answer, evidence tables, and dashboard link', kind: 'artifact' },
];

export function ArchitectureView({ cards, latestHops }: ArchitectureViewProps) {
  const [subTab, setSubTab] = useState<'system' | 'sequence' | 'langgraph'>('system');
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId>('orchestrator');

  const cardMap = new Map(cards.map((c) => [c.id, c]));
  const selectedCard = cardMap.get(selectedAgentId) ?? cards[0];

  const touchedAgents = new Set<AgentId>();
  latestHops.forEach((h) => {
    touchedAgents.add(h.from);
    touchedAgents.add(h.to);
  });

  const nodeStyle = (id: AgentId, baseFill: string, baseStroke: string) => {
    const isSelected = selectedAgentId === id;
    const isTouched = touchedAgents.has(id);
    return {
      fill: isSelected ? '#EFF6FF' : baseFill,
      stroke: isSelected ? '#2563EB' : isTouched ? '#16A34A' : baseStroke,
      strokeWidth: isSelected ? 2.5 : isTouched ? 2 : 1.25,
    };
  };

  return (
    <div className="p-6 max-w-[1360px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Architecture and flows
          </h1>
          <p className="text-sm text-slate-600">
            Interactive blueprint from the Data Agent Miro board. Click any service to inspect its live A2A Agent Card and credential scope.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              ['system', '1. System architecture'],
              ['sequence', '2. A2A request flow'],
              ['langgraph', '3. Insights LangGraph'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'system' && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <span>LangGraph runs inside each agent. A2A connects the agents. Only nginx is public.</span>
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-indigo-50 border border-indigo-400" />
                  Agent service
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-50 border border-slate-400" />
                  Entry & control
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-teal-50 border border-teal-400" />
                  Data store
                </span>
              </div>
            </div>

            <svg viewBox="0 0 1020 560" className="w-full min-w-[780px] h-auto select-none">
              <defs>
                <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748B" />
                </marker>
                <marker id="arrow-dashed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#2563EB" />
                </marker>
              </defs>

              {/* Edges */}
              <line x1="165" y1="250" x2="210" y2="250" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />
              <line x1="360" y1="250" x2="405" y2="250" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />
              <line x1="485" y1="205" x2="485" y2="128" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" markerStart="url(#arrow)" />
              <line x1="485" y1="295" x2="485" y2="362" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" markerStart="url(#arrow)" />

              {/* Orchestrator -> A2A agents (dashed A2A) */}
              <path d="M 565 235 L 595 235 L 595 92 L 620 92" fill="none" stroke="#2563EB" strokeWidth="1.5" strokeDasharray="5 4" markerEnd="url(#arrow-dashed)" />
              <path d="M 565 245 L 595 245 L 595 198 L 620 198" fill="none" stroke="#2563EB" strokeWidth="1.5" strokeDasharray="5 4" markerEnd="url(#arrow-dashed)" />
              <path d="M 565 255 L 595 255 L 595 304 L 620 304" fill="none" stroke="#2563EB" strokeWidth="1.5" strokeDasharray="5 4" markerEnd="url(#arrow-dashed)" />
              <path d="M 565 265 L 595 265 L 595 410 L 620 410" fill="none" stroke="#2563EB" strokeWidth="1.5" strokeDasharray="5 4" markerEnd="url(#arrow-dashed)" />

              {/* Insights -> SQL and Dashboard */}
              <line x1="710" y1="162" x2="710" y2="132" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />
              <line x1="710" y1="234" x2="710" y2="266" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />

              {/* Agents -> Data stores */}
              <line x1="800" y1="92" x2="845" y2="92" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />
              <line x1="800" y1="304" x2="845" y2="304" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />
              <line x1="800" y1="410" x2="845" y2="410" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />
              <line x1="925" y1="266" x2="925" y2="134" stroke="#64748B" strokeWidth="1.5" markerEnd="url(#arrow)" />

              {/* Chat UI */}
              <g>
                <rect x="20" y="206" width="145" height="88" rx="8" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.25" />
                <text x="92" y="236" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Workbench UI</text>
                <text x="92" y="254" textAnchor="middle" fontSize="10" fill="#475569">Chat, CSV upload,</text>
                <text x="92" y="269" textAnchor="middle" fontSize="10" fill="#475569">tables & dashboards</text>
              </g>

              {/* Gateway */}
              <g className="cursor-pointer" onClick={() => setSelectedAgentId('gateway')}>
                <rect x="212" y="206" width="148" height="88" rx="8" {...nodeStyle('gateway', '#F8FAFC', '#94A3B8')} />
                <text x="286" y="236" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">nginx + Gateway</text>
                <text x="286" y="254" textAnchor="middle" fontSize="10" fill="#475569">Public edge :443</text>
                <text x="286" y="269" textAnchor="middle" fontSize="10" fill="#475569">session & trace ID</text>
              </g>

              {/* LLM Provider */}
              <g>
                <rect x="405" y="54" width="160" height="72" rx="8" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.25" />
                <text x="485" y="84" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">LLM Provider API</text>
                <text x="485" y="102" textAnchor="middle" fontSize="10" fill="#475569">Server-side Gemini</text>
                <text x="485" y="116" textAnchor="middle" fontSize="9.5" fill="#64748B">Interactions API</text>
              </g>

              {/* Orchestrator */}
              <g className="cursor-pointer" onClick={() => setSelectedAgentId('orchestrator')}>
                <rect x="405" y="206" width="160" height="88" rx="8" {...nodeStyle('orchestrator', '#F8FAFC', '#64748B')} />
                <text x="485" y="236" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Orchestrator :8000</text>
                <text x="485" y="254" textAnchor="middle" fontSize="10" fill="#475569">A2A client router</text>
                <text x="485" y="269" textAnchor="middle" fontSize="10" fill="#475569">merges & retries</text>
              </g>

              {/* Judge */}
              <g className="cursor-pointer" onClick={() => setSelectedAgentId('judge')}>
                <rect x="405" y="364" width="160" height="76" rx="8" {...nodeStyle('judge', '#FEFCE8', '#CA8A04')} />
                <text x="485" y="394" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Judge (LLM-as-judge)</text>
                <text x="485" y="412" textAnchor="middle" fontSize="10" fill="#475569">Correctness · Safety</text>
                <text x="485" y="426" textAnchor="middle" fontSize="10" fill="#475569">Grounding (max 2 retries)</text>
              </g>

              {/* Agent Services Column */}
              <g className="cursor-pointer" onClick={() => setSelectedAgentId('sql_analyst')}>
                <rect x="622" y="56" width="178" height="74" rx="8" {...nodeStyle('sql_analyst', '#EEF2FF', '#6366F1')} />
                <text x="711" y="85" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">SQL Analyst :8001</text>
                <text x="711" y="103" textAnchor="middle" fontSize="10" fill="#475569">Schema → SQL → Validate</text>
                <text x="711" y="117" textAnchor="middle" fontSize="9.5" fill="#64748B">(SELECT only) → Run</text>
              </g>

              <g className="cursor-pointer" onClick={() => setSelectedAgentId('insights_agent')}>
                <rect x="622" y="162" width="178" height="74" rx="8" {...nodeStyle('insights_agent', '#EEF2FF', '#6366F1')} />
                <text x="711" y="191" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Insights agent :8004</text>
                <text x="711" y="209" textAnchor="middle" fontSize="10" fill="#475569">ReAct loop · step limit 10</text>
                <text x="711" y="223" textAnchor="middle" fontSize="9.5" fill="#64748B">Plan → Query → Conclude</text>
              </g>

              <g className="cursor-pointer" onClick={() => setSelectedAgentId('dashboard_agent')}>
                <rect x="622" y="268" width="178" height="74" rx="8" {...nodeStyle('dashboard_agent', '#EEF2FF', '#6366F1')} />
                <text x="711" y="297" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Dashboard agent :8003</text>
                <text x="711" y="315" textAnchor="middle" fontSize="10" fill="#475569">Chart spec → Validate</text>
                <text x="711" y="329" textAnchor="middle" fontSize="9.5" fill="#64748B">Return shareable URL</text>
              </g>

              <g className="cursor-pointer" onClick={() => setSelectedAgentId('excel_agent')}>
                <rect x="622" y="374" width="178" height="74" rx="8" {...nodeStyle('excel_agent', '#EEF2FF', '#6366F1')} />
                <text x="711" y="403" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Excel agent :8002</text>
                <text x="711" y="421" textAnchor="middle" fontSize="10" fill="#475569">Profile · Clean · Stats</text>
                <text x="711" y="435" textAnchor="middle" fontSize="9.5" fill="#64748B">Read-only URL input</text>
              </g>

              {/* Data Stores Column */}
              <g>
                <rect x="847" y="56" width="152" height="74" rx="8" fill="#F0FDFA" stroke="#14B8A6" strokeWidth="1.25" />
                <text x="923" y="86" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">PostgreSQL DB</text>
                <text x="923" y="104" textAnchor="middle" fontSize="10" fill="#475569">6 business tables</text>
                <text x="923" y="118" textAnchor="middle" fontSize="9.5" fill="#64748B">Read-only SQL role</text>
              </g>

              <g>
                <rect x="847" y="268" width="152" height="74" rx="8" fill="#F0FDFA" stroke="#14B8A6" strokeWidth="1.25" />
                <text x="923" y="298" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Metabase Studio</text>
                <text x="923" y="316" textAnchor="middle" fontSize="10" fill="#475569">Dashboards & links</text>
                <text x="923" y="330" textAnchor="middle" fontSize="9.5" fill="#64748B">Own metadata store</text>
              </g>

              <g>
                <rect x="847" y="374" width="152" height="74" rx="8" fill="#F0FDFA" stroke="#14B8A6" strokeWidth="1.25" />
                <text x="923" y="404" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">File Store (S3)</text>
                <text x="923" y="422" textAnchor="middle" fontSize="10" fill="#475569">Uploads & cleaned CSV</text>
                <text x="923" y="436" textAnchor="middle" fontSize="9.5" fill="#64748B">URLs only, not bytes</text>
              </g>

              {/* Cross-cutting Footer Boxes */}
              <rect x="20" y="482" width="480" height="58" rx="8" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.25" />
              <text x="260" y="506" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Observability</text>
              <text x="260" y="524" textAnchor="middle" fontSize="10.5" fill="#475569">Trace ID on every A2A hop · Error, latency, and Judge score tracking</text>

              <rect x="520" y="482" width="479" height="58" rx="8" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.25" />
              <text x="760" y="506" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F172A">Security and config</text>
              <text x="760" y="524" textAnchor="middle" fontSize="10.5" fill="#475569">Secrets in server env only · Least-privilege per-agent credentials · Internal network</text>
            </svg>
          </div>

          {/* Live Agent Card Inspector */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="space-y-1">
              <div className="text-xs text-slate-500 font-mono">
                {selectedCard.port ? `port :${selectedCard.port}` : 'internal'} · {selectedCard.status}
              </div>
              <h2 className="text-lg font-semibold text-slate-900">{selectedCard.name}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{selectedCard.description}</p>
            </div>

            <div className="border-t border-slate-200 pt-3 space-y-2.5 text-xs">
              <div>
                <span className="text-slate-500 block">Framework</span>
                <span className="font-medium text-slate-900">{selectedCard.framework}</span>
              </div>
              <div>
                <span className="text-slate-500 block">A2A Endpoint</span>
                <span className="font-mono text-slate-800">{selectedCard.endpoint}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Owner</span>
                <span className="font-medium text-slate-900">{selectedCard.owner}</span>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Capabilities</span>
                <ul className="space-y-1 text-slate-700 list-disc pl-4">
                  {selectedCard.capabilities.map((cap) => (
                    <li key={cap}>{cap}</li>
                  ))}
                </ul>
              </div>
              <div>
                <span className="text-slate-500 block mb-1">Scoped Credentials</span>
                <div className="font-mono text-[11px] text-slate-700">
                  {selectedCard.credentials.join(' · ')}
                </div>
              </div>
              <div>
                <span className="text-slate-500 block">Health & Card</span>
                <span className="font-mono text-[11px] text-blue-600">{selectedCard.healthEndpoint}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'sequence' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">
              A2A request flow: why did sales drop, and build a dashboard
            </h2>
            <p className="text-xs text-slate-600">
              Every hop carries the same trace ID. Agents exchange structured tasks and artifacts, never raw database credentials.
            </p>
          </div>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-md overflow-hidden">
            {SEQUENCE_STEPS.map((s) => (
              <div key={s.num} className="grid grid-cols-[40px_140px_140px_minmax(0,1fr)] gap-3 px-4 py-2.5 items-center text-xs hover:bg-slate-50/70">
                <span className="font-mono tabular-nums text-slate-400">{String(s.num).padStart(2, '0')}</span>
                <span className="font-medium text-slate-900 truncate">{s.from}</span>
                <span className="font-mono text-blue-700 truncate">→ {s.to}</span>
                <span className="text-slate-700">{s.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'langgraph' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">Insights agent: LangGraph loop</h2>
            <p className="text-xs text-slate-600">
              Numbers come strictly from the SQL agent. The LLM only plans and explains. Hard step limit of 10, max 2 verification retries.
            </p>
          </div>
          <div className="overflow-x-auto py-2">
            <svg viewBox="0 0 920 340" className="w-full min-w-[760px] h-auto select-none">
              <defs>
                <marker id="lg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#475569" />
                </marker>
              </defs>

              {/* Main linear spine */}
              <line x1="125" y1="150" x2="155" y2="150" stroke="#475569" strokeWidth="1.5" markerEnd="url(#lg-arrow)" />
              <line x1="275" y1="150" x2="305" y2="150" stroke="#475569" strokeWidth="1.5" markerEnd="url(#lg-arrow)" />
              <line x1="445" y1="150" x2="475" y2="150" stroke="#475569" strokeWidth="1.5" markerEnd="url(#lg-arrow)" />
              <line x1="595" y1="150" x2="625" y2="150" stroke="#475569" strokeWidth="1.5" markerEnd="url(#lg-arrow)" />
              <line x1="755" y1="150" x2="785" y2="150" stroke="#475569" strokeWidth="1.5" markerEnd="url(#lg-arrow)" />

              {/* Loopback: Enough evidence? -> No */}
              <path d="M 535 110 L 535 60 L 375 60 L 375 114" fill="none" stroke="#2563EB" strokeWidth="1.5" strokeDasharray="4 3" markerEnd="url(#lg-arrow)" />
              <text x="455" y="50" textAnchor="middle" fontSize="10.5" fontWeight="500" fill="#2563EB">No &amp; steps &lt; 10</text>

              {/* Loopback: Claims backed? -> No retry max 2 */}
              <path d="M 845 190 L 845 268 L 375 268 L 375 188" fill="none" stroke="#D97706" strokeWidth="1.5" strokeDasharray="4 3" markerEnd="url(#lg-arrow)" />
              <text x="610" y="258" textAnchor="middle" fontSize="10.5" fontWeight="500" fill="#B45309">No — retry max 2 with feedback</text>

              {/* Nodes */}
              <rect x="18" y="122" width="107" height="56" rx="28" fill="#ECFDF5" stroke="#16A34A" strokeWidth="1.5" />
              <text x="71" y="147" textAnchor="middle" fontSize="11" fontWeight="600" fill="#14532D">Question</text>
              <text x="71" y="162" textAnchor="middle" fontSize="9.5" fill="#166534">from orchestrator</text>

              <rect x="157" y="116" width="118" height="68" rx="8" fill="#EEF2FF" stroke="#6366F1" strokeWidth="1.5" />
              <text x="216" y="146" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#1E1B4B">Plan</text>
              <text x="216" y="162" textAnchor="middle" fontSize="9.5" fill="#4338CA">list hypotheses</text>

              <rect x="307" y="116" width="138" height="68" rx="8" fill="#EEF2FF" stroke="#6366F1" strokeWidth="1.5" />
              <text x="376" y="146" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#1E1B4B">Investigate</text>
              <text x="376" y="162" textAnchor="middle" fontSize="9.5" fill="#4338CA">ask SQL agent (A2A)</text>

              <rect x="477" y="112" width="118" height="76" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.5" />
              <text x="536" y="146" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0C4A6E">Enough</text>
              <text x="536" y="162" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0C4A6E">evidence?</text>

              <rect x="627" y="116" width="128" height="68" rx="8" fill="#EEF2FF" stroke="#6366F1" strokeWidth="1.5" />
              <text x="691" y="146" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="#1E1B4B">Conclude</text>
              <text x="691" y="162" textAnchor="middle" fontSize="9.5" fill="#4338CA">rank causes + #s</text>

              <rect x="787" y="112" width="116" height="76" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.5" />
              <text x="845" y="146" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0C4A6E">Claims backed</text>
              <text x="845" y="162" textAnchor="middle" fontSize="11" fontWeight="600" fill="#0C4A6E">by data?</text>

              <text x="610" y="140" textAnchor="middle" fontSize="9.5" fill="#475569">Yes / limit</text>
              <text x="845" y="96" textAnchor="middle" fontSize="10" fontWeight="500" fill="#15803D">Yes → Report → Optional Dashboard → Answer returned</text>
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}
