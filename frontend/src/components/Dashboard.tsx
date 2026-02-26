import React, { useEffect, useState } from 'react';
import { getStats, importSampleData } from '../services/api';
import type { StatsData } from '../types';

interface DashboardProps {
    onNavigate: (view: string) => void;
    refreshKey: number;
}

const Dashboard: React.FC<DashboardProps> = ({ onNavigate, refreshKey }) => {
    const [stats, setStats] = useState<StatsData | null>(null);
    const [loading, setLoading] = useState(true);
    const [importing, setImporting] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        loadStats();
    }, [refreshKey]);

    async function loadStats() {
        setLoading(true);
        try {
            const data = await getStats();
            setStats(data);
        } catch {
            setStats({ entities: 0, relationships: 0 });
        } finally {
            setLoading(false);
        }
    }

    async function handleLoadSample() {
        setImporting(true);
        setMessage(null);
        try {
            const result = await importSampleData();
            setMessage(`✅ Importado: ${result.entitiesCreated} entidades, ${result.relationshipsCreated} relacionamentos`);
            await loadStats();
        } catch (err) {
            setMessage(`❌ Erro: ${(err as Error).message}`);
        } finally {
            setImporting(false);
        }
    }

    return (
        <div className="animate-in">
            <div className="stats-grid">
                <div className="stat-card">
                    <div className="stat-value">{loading ? '...' : stats?.entities ?? 0}</div>
                    <div className="stat-label">Entidades</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">{loading ? '...' : stats?.relationships ?? 0}</div>
                    <div className="stat-label">Relacionamentos</div>
                </div>
                <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => onNavigate('analysis')}>
                    <div className="stat-value">🤖</div>
                    <div className="stat-label">Análise IA</div>
                </div>
            </div>

            <div className="panel-grid">
                <div className="card">
                    <div className="card-header">
                        <span className="card-title">⚡ Ações Rápidas</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <button className="btn btn-primary" onClick={() => onNavigate('graph')}>
                            🔗 Visualizar Grafo
                        </button>
                        <button className="btn btn-secondary" onClick={() => onNavigate('entities')}>
                            👤 Gerenciar Entidades
                        </button>
                        <button className="btn btn-secondary" onClick={() => onNavigate('import')}>
                            📥 Importar Dados
                        </button>
                        <button
                            className="btn btn-secondary"
                            onClick={handleLoadSample}
                            disabled={importing}
                        >
                            {importing ? (
                                <><span className="spinner" /> Carregando...</>
                            ) : (
                                '🎲 Carregar Dados de Exemplo'
                            )}
                        </button>
                    </div>
                </div>

                <div className="card">
                    <div className="card-header">
                        <span className="card-title">📋 Sobre o Sistema</span>
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                        <p>
                            <strong>AntiCorruptIA</strong> é uma plataforma de análise de integridade pública
                            que funciona 100% localmente.
                        </p>
                        <br />
                        <p>🔒 Sem APIs externas — dados totalmente privados</p>
                        <p>🧠 IA local com Ollama (LLaMA 3.1)</p>
                        <p>🔗 Banco de grafos Neo4j para relações complexas</p>
                        <p>📊 Visualização interativa com Cytoscape.js</p>
                    </div>
                </div>
            </div>

            {message && (
                <div className={`alert ${message.startsWith('✅') ? 'alert-success' : 'alert-danger'}`} style={{ marginTop: '16px' }}>
                    {message}
                </div>
            )}
        </div>
    );
};

export default Dashboard;
