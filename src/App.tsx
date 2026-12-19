import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Database,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Network,
  Rocket,
} from 'lucide-react';
import type {
  AgentCard,
  DashboardSpec,
  FileRecord,
  RoadmapPhase,
  SchemaTableInfo,
  ServiceCatalogItem,
  TraceHop,
  TraceRecord,
  WorkbenchMessage,
} from './shared/types';
import { ArchitectureView } from './components/ArchitectureView';
import { DashboardsView } from './components/DashboardsView';
import { DataFilesView } from './components/DataFilesView';
import { DeployTestingView } from './components/DeployTestingView';
import { TracesView } from './components/TracesView';
import { WorkbenchView } from './components/WorkbenchView';

type NavView = 'workbench' | 'dashboards' | 'architecture' | 'data' | 'traces' | 'deploy';

const NAV_PRIMARY: { id: NavView; label: string; icon: typeof MessageSquare }[] = [
  { id: 'workbench', label: 'Ask Data', icon: MessageSquare },
  { id: 'dashboards', label: 'Dashboards', icon: LayoutDashboard },
  { id: 'data', label: 'Data & files', icon: Database },
];

const NAV_SYSTEM: { id: NavView; label: string; icon: typeof MessageSquare }[] = [
  { id: 'architecture', label: 'Architecture', icon: Network },
  { id: 'traces', label: 'Traces', icon: Activity },
  { id: 'deploy', label: 'Deploy & tests', icon: Rocket },
];

export default function App() {
  const [view, setView] = useState<NavView>('workbench');
  const [messages, setMessages] = useState<WorkbenchMessage[]>([]);
  const [dashboards, setDashboards] = useState<DashboardSpec[]>([]);
  const [selectedDashboardId, setSelectedDashboardId] = useState<string | null>(null);
  const [tables, setTables] = useState<SchemaTableInfo[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [traces, setTraces] = useState<TraceRecord[]>([]);
  const [activeHops, setActiveHops] = useState<TraceHop[]>([]);
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);

  const [cards, setCards] = useState<AgentCard[]>([]);
  const [dockerCompose, setDockerCompose] = useState('');
  const [cicdStages, setCicdStages] = useState<{ step: string; title: string; subtitle: string }[]>([]);
  const [serviceCatalog, setServiceCatalog] = useState<ServiceCatalogItem[]>([]);
  const [roadmap, setRoadmap] = useState<RoadmapPhase[]>([]);

  const loadTraces = useCallback(async () => {
    try {
      const res = await fetch('/api/traces');
      if (res.ok) {
        const data = await res.json();
        setTraces(data.traces ?? []);
      }
    } catch {
      // Ignore transient refresh error
    }
  }, []);

  useEffect(() => {
    const bootstrap = async () => {
      const [schemaRes, filesRes, dashRes, archRes, tracesRes] = await Promise.all([
        fetch('/api/schema'),
        fetch('/api/files'),
        fetch('/api/dashboards'),
        fetch('/api/architecture'),
        fetch('/api/traces'),
      ]);
      if (schemaRes.ok) {
        const d = await schemaRes.json();
        setTables(d.tables ?? []);
      }
      if (filesRes.ok) {
        const d = await filesRes.json();
        setFiles(d.files ?? []);
      }
      if (dashRes.ok) {
        const d = await dashRes.json();
        setDashboards(d.dashboards ?? []);
      }
      if (archRes.ok) {
        const d = await archRes.json();
        setCards(d.cards ?? []);
        setDockerCompose(d.dockerCompose ?? '');
        setCicdStages(d.cicdStages ?? []);
        setServiceCatalog(d.serviceCatalog ?? []);
        setRoadmap(d.roadmap ?? []);
      }
      if (tracesRes.ok) {
        const d = await tracesRes.json();
        setTraces(d.traces ?? []);
      }
    };
    bootstrap();
  }, []);

  const handleDeleteDashboard = async (id: string) => {
    const res = await fetch(`/api/dashboards/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setDashboards((prev) => prev.filter((d) => d.id !== id));
      if (selectedDashboardId === id) setSelectedDashboardId(null);
    }
  };

  const handleDeleteFile = async (id: string) => {
    const res = await fetch(`/api/files/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setFiles((prev) => prev.filter((f) => f.id !== id));
    }
  };

  const allNav = [...NAV_PRIMARY, ...NAV_SYSTEM];
  const activeNav = allNav.find((n) => n.id === view);

  const renderNavButton = (item: (typeof allNav)[number]) => {
    const Icon = item.icon;
    const active = view === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setView(item.id);
          if (item.id === 'traces') loadTraces();
        }}
        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap ${
          active
            ? 'bg-blue-50 text-blue-700'
            : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span>{item.label}</span>
        {item.id === 'dashboards' && dashboards.length > 0 && (
          <span className={`ml-auto text-[11px] font-mono tabular-nums ${active ? 'text-blue-600' : 'text-slate-400'}`}>
            {dashboards.length}
          </span>
        )}
        {item.id === 'data' && files.length > 0 && (
          <span className={`ml-auto text-[11px] font-mono tabular-nums ${active ? 'text-blue-600' : 'text-slate-400'}`}>
            {files.length}
          </span>
        )}
        {item.id === 'traces' && traces.length > 0 && (
          <span className={`ml-auto text-[11px] font-mono tabular-nums ${active ? 'text-blue-600' : 'text-slate-400'}`}>
            {traces.length}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#f4f6fa] text-slate-900">
      {/* Left Sidebar Navigation */}
      <aside className="w-[244px] shrink-0 hidden md:flex flex-col border-r border-slate-200/90 bg-white sticky top-0 h-screen">
        <div className="h-[60px] px-5 flex items-center gap-2.5 border-b border-slate-100">
          <div className="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <button
            type="button"
            onClick={() => setView('workbench')}
            className="text-[15px] font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0"
          >
            Data Agent
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-6 overflow-y-auto">
          <div className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-medium text-slate-400">Workspace</div>
            {NAV_PRIMARY.map(renderNavButton)}
          </div>
          <div className="space-y-1">
            <div className="px-3 pb-1 text-[11px] font-medium text-slate-400">System</div>
            {NAV_SYSTEM.map(renderNavButton)}
          </div>
        </nav>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-[60px] bg-white border-b border-slate-200/90 px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="font-semibold text-slate-900 truncate whitespace-nowrap">
              {activeNav?.label ?? 'Ask Data'}
            </span>
          </div>

          <div className="flex md:hidden items-center gap-1 overflow-x-auto">
            {allNav.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  view === item.id ? 'bg-blue-600 text-white' : 'text-slate-600'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectedDashboardId(dashboards[0]?.id ?? null);
              setView('dashboards');
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            Dashboards
          </button>
        </header>

        <main className="flex-1 min-w-0">
          {view === 'workbench' && (
            <WorkbenchView
              messages={messages}
              setMessages={setMessages}
              files={files}
              onFileUploaded={(f) => setFiles((prev) => [f, ...prev.filter((x) => x.id !== f.id)])}
              onDashboardCreated={(d) =>
                setDashboards((prev) => [d, ...prev.filter((x) => x.id !== d.id)])
              }
              onOpenDashboard={(id) => {
                setSelectedDashboardId(id);
                setView('dashboards');
              }}
              onTraceUpdated={() => loadTraces()}
              activeHops={activeHops}
              setActiveHops={setActiveHops}
              activeTraceId={activeTraceId}
              setActiveTraceId={setActiveTraceId}
            />
          )}

          {view === 'dashboards' && (
            <DashboardsView
              dashboards={dashboards}
              selectedId={selectedDashboardId}
              onSelect={setSelectedDashboardId}
              onDelete={handleDeleteDashboard}
              onAskNewDashboard={() => setView('workbench')}
            />
          )}

          {view === 'architecture' && (
            <ArchitectureView cards={cards} latestHops={activeHops} />
          )}

          {view === 'data' && (
            <DataFilesView
              tables={tables}
              files={files}
              onFileUploaded={(f) => setFiles((prev) => [f, ...prev.filter((x) => x.id !== f.id)])}
              onFileDeleted={handleDeleteFile}
            />
          )}

          {view === 'traces' && (
            <TracesView
              traces={traces}
              onRefresh={loadTraces}
              onGoToWorkbench={() => setView('workbench')}
            />
          )}

          {view === 'deploy' && (
            <DeployTestingView
              dockerCompose={dockerCompose}
              cicdStages={cicdStages}
              serviceCatalog={serviceCatalog}
              roadmap={roadmap}
            />
          )}
        </main>
      </div>
    </div>
  );
}
