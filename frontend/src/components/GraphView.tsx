import React, { useEffect, useRef, useState, useCallback } from 'react';
import cytoscape, { type Core } from 'cytoscape';
import type { GraphData } from '../types';
import { getEntityColor } from '../types';

interface GraphViewProps {
    refreshKey: number;
    onSelectEntity?: (name: string) => void;
}

interface GraphSummary {
    types: Array<{ type: string; count: number }>;
    totalNodes: number;
    totalEdges: number;
}

const TYPE_ICONS: Record<string, string> = {
    PESSOA: '👤', EMPRESA: '🏢', ORGAO_PUBLICO: '🏛️',
    CANDIDATO: '🗳️', PARTIDO: '🏳️', CIDADE: '📍',
    ESTADO: '🗺️', BEM: '💎',
};

const STATES = [
    '', 'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
    'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ',
    'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

const GraphView: React.FC<GraphViewProps> = ({ refreshKey, onSelectEntity }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const cyRef = useRef<Core | null>(null);

    const [loading, setLoading] = useState(false);
    const [graphData, setGraphData] = useState<GraphData | null>(null);
    const [summary, setSummary] = useState<GraphSummary | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [selectedNode, setSelectedNode] = useState<string | null>(null);

    // Filters
    const [typeFilter, setTypeFilter] = useState('');
    const [stateFilter, setStateFilter] = useState('');
    const [nodeLimit, setNodeLimit] = useState(100);
    const [loadTime, setLoadTime] = useState<number | null>(null);

    // Load summary (cheap) on mount
    const loadSummary = useCallback(async () => {
        try {
            const res = await fetch('/api/graph/summary');
            if (res.ok) setSummary(await res.json());
        } catch { /* silent */ }
    }, []);

    useEffect(() => { loadSummary(); }, [refreshKey, loadSummary]);

    // Load filtered graph
    const loadGraph = useCallback(async () => {
        setLoading(true);
        setError(null);
        setLoadTime(null);
        const start = performance.now();

        try {
            const params = new URLSearchParams();
            if (typeFilter) params.set('type', typeFilter);
            if (stateFilter) params.set('state', stateFilter);
            params.set('limit', nodeLimit.toString());

            const res = await fetch(`/api/graph?${params.toString()}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            setGraphData(data);
            setLoadTime(Math.round(performance.now() - start));
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    }, [typeFilter, stateFilter, nodeLimit]);

    // Render Cytoscape
    useEffect(() => {
        if (!containerRef.current || !graphData) return;
        if (cyRef.current) cyRef.current.destroy();

        const elements: cytoscape.ElementDefinition[] = [];
        for (const node of graphData.nodes) {
            elements.push({
                data: {
                    id: node.id, label: node.label, type: node.type,
                    color: getEntityColor(node.type), ...node.properties,
                },
            });
        }
        for (const edge of graphData.edges) {
            elements.push({
                data: {
                    id: edge.id, source: edge.source, target: edge.target,
                    label: edge.type, ...edge.properties,
                },
            });
        }

        const cy = cytoscape({
            container: containerRef.current,
            elements,
            style: [
                {
                    selector: 'node',
                    style: {
                        label: 'data(label)',
                        'text-valign': 'bottom', 'text-halign': 'center',
                        'text-margin-y': 8, 'font-size': '11px',
                        'font-family': 'Inter, sans-serif', 'font-weight': 500,
                        color: '#d1d5db', 'text-outline-color': '#0a0e1a', 'text-outline-width': 2,
                        'background-color': 'data(color)', width: 40, height: 40,
                        'border-width': 2, 'border-color': '#1f2937',
                        'transition-property': 'background-color, border-color, width, height',
                        'transition-duration': 200,
                    } as cytoscape.Css.Node,
                },
                {
                    selector: 'node:selected',
                    style: { 'border-width': 3, 'border-color': '#6366f1', width: 50, height: 50 } as cytoscape.Css.Node,
                },
                {
                    selector: 'edge',
                    style: {
                        label: 'data(label)', 'font-size': '9px',
                        'font-family': 'Inter, sans-serif', color: '#6b7280',
                        'text-rotation': 'autorotate', 'text-outline-color': '#0a0e1a',
                        'text-outline-width': 1.5, width: 1.5, 'line-color': '#374151',
                        'target-arrow-color': '#374151', 'target-arrow-shape': 'triangle',
                        'curve-style': 'bezier', 'arrow-scale': 0.8, opacity: 0.7,
                    } as cytoscape.Css.Edge,
                },
                {
                    selector: 'edge:selected',
                    style: { 'line-color': '#6366f1', 'target-arrow-color': '#6366f1', width: 2.5, opacity: 1 } as cytoscape.Css.Edge,
                },
            ],
            layout: {
                name: 'cose', animate: true, animationDuration: 800,
                nodeRepulsion: () => 8000, idealEdgeLength: () => 120,
                gravity: 0.3, randomize: false, padding: 50,
            } as cytoscape.CoseLayoutOptions,
            minZoom: 0.2, maxZoom: 3, wheelSensitivity: 0.3,
        });

        cy.on('tap', 'node', (evt) => {
            const name = evt.target.data('label') || evt.target.data('name');
            setSelectedNode(name);
            onSelectEntity?.(name);
        });
        cy.on('tap', (evt) => { if (evt.target === cy) setSelectedNode(null); });
        cyRef.current = cy;

        return () => { cy.destroy(); cyRef.current = null; };
    }, [graphData, onSelectEntity]);

    const handleFit = () => cyRef.current?.fit(undefined, 50);
    const handleCenter = () => cyRef.current?.center();
    const handleRelayout = () => {
        cyRef.current?.layout({
            name: 'cose', animate: true, animationDuration: 600,
            nodeRepulsion: () => 8000, idealEdgeLength: () => 120, gravity: 0.3,
        } as cytoscape.CoseLayoutOptions).run();
    };

    const handleRemoveSelected = () => {
        if (!cyRef.current) return;
        const selected = cyRef.current.$(':selected');
        if (selected.length > 0) cyRef.current.remove(selected);
        setSelectedNode(null);
    };

    const handleClearGraph = () => {
        setGraphData(null);
        setSelectedNode(null);
        setTypeFilter('');
        setStateFilter('');
    };

    return (
        <div className="animate-in" style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* Filter Bar */}
            <div style={{
                display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center',
                padding: '8px 12px', background: 'var(--bg-card)', borderRadius: 10,
                border: '1px solid var(--border-color)',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Tipo:</label>
                    <select
                        className="form-select"
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                        style={{ fontSize: 11, padding: '4px 8px', minWidth: 130 }}
                    >
                        <option value="">Todos os tipos</option>
                        {(summary?.types || []).map((t) => (
                            <option key={t.type} value={t.type}>
                                {TYPE_ICONS[t.type] || '📋'} {t.type} ({t.count})
                            </option>
                        ))}
                    </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Estado:</label>
                    <select
                        className="form-select"
                        value={stateFilter}
                        onChange={(e) => setStateFilter(e.target.value)}
                        style={{ fontSize: 11, padding: '4px 8px', minWidth: 80 }}
                    >
                        <option value="">Todos</option>
                        {STATES.filter(Boolean).map((s) => (
                            <option key={s} value={s}>{s}</option>
                        ))}
                    </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <label style={{ fontSize: 11, color: 'var(--text-muted)' }}>Limite:</label>
                    <select
                        className="form-select"
                        value={nodeLimit}
                        onChange={(e) => setNodeLimit(parseInt(e.target.value))}
                        style={{ fontSize: 11, padding: '4px 8px', minWidth: 80 }}
                    >
                        <option value={50}>50 nós</option>
                        <option value={100}>100 nós</option>
                        <option value={200}>200 nós</option>
                        <option value={300}>300 nós</option>
                        <option value={500}>500 nós</option>
                    </select>
                </div>

                <button className="btn btn-primary btn-sm" onClick={loadGraph}
                    disabled={loading}
                    style={{ marginLeft: 'auto' }}
                >
                    {loading ? '⏳ Carregando...' : '🔍 Carregar Grafo'}
                </button>
            </div>

            {/* Summary bar */}
            <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                fontSize: 11, color: 'var(--text-muted)', padding: '0 4px',
            }}>
                <div style={{ display: 'flex', gap: 12 }}>
                    {summary && (
                        <span>
                            📊 Total: {summary.totalNodes.toLocaleString()} nós · {summary.totalEdges.toLocaleString()} arestas
                        </span>
                    )}
                    {graphData && (
                        <span style={{ color: 'var(--text-primary)' }}>
                            🔗 Mostrando: {graphData.nodes.length} nós · {graphData.edges.length} arestas
                        </span>
                    )}
                    {loadTime !== null && (
                        <span style={{ color: '#10b981' }}>⚡ {loadTime}ms</span>
                    )}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                    {selectedNode && (
                        <button className="btn btn-secondary btn-sm" onClick={handleRemoveSelected} style={{ color: 'var(--danger)', borderColor: 'var(--danger-border)' }}>
                            🗑️ Remover Nó
                        </button>
                    )}
                    <button className="btn btn-secondary btn-sm" onClick={handleFit}>📐 Ajustar</button>
                    <button className="btn btn-secondary btn-sm" onClick={handleCenter}>🎯 Centro</button>
                    <button className="btn btn-secondary btn-sm" onClick={handleRelayout}>🔄 Reorganizar</button>
                    <button className="btn btn-secondary btn-sm" onClick={handleClearGraph} style={{ color: '#f59e0b', borderColor: '#f59e0b' }}>🧹 Limpar Tela</button>
                </div>
            </div>

            {/* Legend */}
            <div style={{ display: 'flex', gap: 12, fontSize: 11, color: 'var(--text-muted)', padding: '0 4px' }}>
                <span><span className="entity-dot PESSOA" style={{ display: 'inline-block', marginRight: 4 }} /> Pessoa</span>
                <span><span className="entity-dot EMPRESA" style={{ display: 'inline-block', marginRight: 4 }} /> Empresa</span>
                <span><span className="entity-dot ORGAO_PUBLICO" style={{ display: 'inline-block', marginRight: 4 }} /> Órgão Público</span>
                <span><span className="entity-dot CIDADE" style={{ display: 'inline-block', marginRight: 4 }} /> Cidade</span>
                <span><span className="entity-dot ESTADO" style={{ display: 'inline-block', marginRight: 4 }} /> Estado</span>
                {selectedNode && <span style={{ marginLeft: 'auto', color: 'var(--accent-primary)' }}>Selecionado: {selectedNode}</span>}
            </div>

            {/* Graph container */}
            {error && (
                <div className="alert alert-danger">❌ Erro: {error}</div>
            )}

            {!graphData && !loading && !error && (
                <div style={{
                    flex: 1, display: 'flex', flexDirection: 'column',
                    alignItems: 'center', justifyContent: 'center', gap: 12,
                    color: 'var(--text-muted)',
                }}>
                    <span style={{ fontSize: 48 }}>🔗</span>
                    <p style={{ fontSize: 14 }}>Selecione os filtros acima e clique <strong>"Carregar Grafo"</strong></p>
                    <p style={{ fontSize: 12, opacity: 0.7 }}>
                        Filtre por tipo, estado, ou limite o número de nós para evitar sobrecarga
                    </p>
                    {summary && summary.totalNodes > 0 && (
                        <div style={{
                            display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center',
                            marginTop: 8,
                        }}>
                            {summary.types.slice(0, 6).map((t) => (
                                <button
                                    key={t.type}
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => { setTypeFilter(t.type); setNodeLimit(Math.min(t.count, 200)); }}
                                    style={{ fontSize: 11 }}
                                >
                                    {TYPE_ICONS[t.type] || '📋'} {t.type} ({t.count})
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {loading && (
                <div className="loading-overlay" style={{ flex: 1 }}>
                    <div className="spinner" style={{ width: 32, height: 32 }} />
                    <p>Carregando grafo filtrado...</p>
                    <p style={{ fontSize: 11, opacity: 0.6 }}>
                        {typeFilter ? `Tipo: ${typeFilter}` : 'Todos os tipos'}
                        {stateFilter ? ` · Estado: ${stateFilter}` : ''}
                        {` · Limite: ${nodeLimit} nós`}
                    </p>
                </div>
            )}

            <div
                ref={containerRef}
                className="graph-container"
                style={{
                    flex: 1,
                    display: graphData && !loading ? 'block' : 'none',
                }}
            />
        </div>
    );
};

export default GraphView;
