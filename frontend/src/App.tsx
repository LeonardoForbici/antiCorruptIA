import { useState, useEffect, useCallback } from 'react';
import { getHealth } from './services/api';
import type { HealthStatus } from './types';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import GraphView from './components/GraphView';
import EntityPanel from './components/EntityPanel';
import ImportPanel from './components/ImportPanel';
import ImportDashboard from './components/ImportDashboard';
import SuspiciousEntities from './components/SuspiciousEntities';
import AnalysisPanel from './components/AnalysisPanel';
import SystemStatusWidget from './components/SystemStatusWidget';
import InvestigationWorkspace from './features/workspace/InvestigationWorkspace';

type View = 'dashboard' | 'graph' | 'entities' | 'import' | 'ingestion' | 'suspicious' | 'analysis' | 'investigation';

const VIEW_TITLES: Record<View, { title: string; subtitle: string }> = {
  dashboard: { title: '📊 Dashboard', subtitle: 'Visão geral do sistema' },
  graph: { title: '🔗 Visualização do Grafo', subtitle: 'Mapa de relações entre entidades' },
  entities: { title: '👤 Entidades', subtitle: 'Buscar, criar e gerenciar entidades e relacionamentos' },
  import: { title: '📥 Importar Dados', subtitle: 'Importar dados via JSON, CSV ou dados de exemplo' },
  ingestion: { title: '🇧🇷 Dados Públicos Brasileiros', subtitle: 'Importar dados do IBGE, Receita Federal, Transparência e TSE' },
  suspicious: { title: '🚨 Padrões Suspeitos', subtitle: 'Detecção automática de irregularidades e conflitos de interesse' },
  analysis: { title: '🤖 Análise de Integridade', subtitle: 'Análise de padrões suspeitos com IA local' },
  investigation: { title: '🕵️ Workspace de Investigação', subtitle: 'Análise visual de inteligência — Grafo, Mapa, Timeline' },
};

export default function App() {
  const [activeView, setActiveView] = useState<View>('dashboard');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedEntity, setSelectedEntity] = useState<string | undefined>();

  useEffect(() => {
    checkHealth();
    const interval = setInterval(checkHealth, 30_000);
    return () => clearInterval(interval);
  }, []);

  async function checkHealth() {
    try {
      const data = await getHealth();
      setHealth(data);
    } catch {
      setHealth({ status: 'error', neo4j: false, ollama: false });
    }
  }

  const handleDataChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const handleNavigate = useCallback((view: string) => {
    setActiveView(view as View);
  }, []);

  const handleSelectEntity = useCallback((name: string) => {
    setSelectedEntity(name);
  }, []);

  const handleGoToAnalysis = useCallback((entity: string) => {
    setSelectedEntity(entity);
    setActiveView('analysis');
  }, []);

  const viewMeta = VIEW_TITLES[activeView];
  const isInvestigation = activeView === 'investigation';

  return (
    <div className="app-layout">
      <Sidebar activeView={activeView} onNavigate={handleNavigate} health={health} />

      <main className="main-content">
        {/* Hide header in investigation mode for max space */}
        {!isInvestigation && (
          <header className="content-header">
            <div>
              <h2>{viewMeta.title}</h2>
              <div className="subtitle">{viewMeta.subtitle}</div>
            </div>
            {activeView === 'graph' && (
              <button className="btn btn-primary btn-sm" onClick={() => handleGoToAnalysis(selectedEntity || '')}>
                🤖 Analisar Selecionado
              </button>
            )}
          </header>
        )}

        <div className={`content-body ${isInvestigation ? 'investigation-mode' : ''}`}>
          {activeView === 'dashboard' && (
            <Dashboard onNavigate={handleNavigate} refreshKey={refreshKey} />
          )}
          {activeView === 'graph' && (
            <GraphView refreshKey={refreshKey} onSelectEntity={handleSelectEntity} />
          )}
          {activeView === 'entities' && (
            <EntityPanel onDataChanged={handleDataChanged} />
          )}
          {activeView === 'import' && (
            <ImportPanel onDataChanged={handleDataChanged} />
          )}
          {activeView === 'ingestion' && (
            <ImportDashboard onDataChanged={handleDataChanged} />
          )}
          {activeView === 'suspicious' && (
            <SuspiciousEntities />
          )}
          {activeView === 'analysis' && (
            <AnalysisPanel initialEntity={selectedEntity} />
          )}
          {activeView === 'investigation' && (
            <InvestigationWorkspace />
          )}
        </div>
      </main>
      <SystemStatusWidget />
    </div>
  );
}
