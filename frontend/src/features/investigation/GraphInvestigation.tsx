import React, { useEffect, useRef, useState, useCallback } from 'react';
import cytoscape, { type Core, type EventObject } from 'cytoscape';
import { getGraph } from '../../services/api';
import { getEntityColor, getRiskColor } from '../../types';

interface GraphInvestigationProps {
    onSelectEntity: (name: string, nodeId: string) => void;
    refreshKey: number;
    expandNodeId?: string;
}

const GraphInvestigation: React.FC<GraphInvestigationProps> = ({ onSelectEntity, refreshKey, expandNodeId }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const cyRef = useRef<Core | null>(null);
    const [loading, setLoading] = useState(true);
    const [nodeCount, setNodeCount] = useState(0);

    const initGraph = useCallback(async () => {
        if (!containerRef.current) return;
        setLoading(true);

        try {
            const data = await getGraph();

            if (cyRef.current) {
                cyRef.current.destroy();
            }

            const elements: cytoscape.ElementDefinition[] = [];

            // Deduplicate nodes
            const seen = new Set<string>();
            for (const node of data.nodes) {
                if (seen.has(node.id)) continue;
                seen.add(node.id);
                const riskScore = (node.properties as Record<string, unknown>).risk_score as number | undefined;
                const borderColor = riskScore != null ? getRiskColor(riskScore) : 'transparent';
                elements.push({
                    data: {
                        id: node.id,
                        label: node.label,
                        type: node.type,
                        riskScore: riskScore ?? 0,
                        color: getEntityColor(node.type),
                        borderColor,
                        ...node.properties,
                    },
                });
            }

            for (const edge of data.edges) {
                elements.push({
                    data: {
                        id: edge.id,
                        source: edge.source,
                        target: edge.target,
                        label: edge.type,
                        ...edge.properties,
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
                            'background-color': 'data(color)',
                            label: 'data(label)',
                            color: '#e5e7eb',
                            'font-size': '10px',
                            'font-family': 'Inter, sans-serif',
                            'text-valign': 'bottom',
                            'text-margin-y': 6,
                            width: 36,
                            height: 36,
                            'border-width': 3,
                            'border-color': 'data(borderColor)',
                            'text-max-width': '100px',
                            'text-wrap': 'ellipsis',
                        },
                    },
                    {
                        selector: 'node:selected',
                        style: {
                            'border-color': '#a855f7',
                            'border-width': 4,
                            width: 48,
                            height: 48,
                            'font-weight': 'bold' as unknown as number,
                        },
                    },
                    {
                        selector: 'edge',
                        style: {
                            width: 1.5,
                            'line-color': 'rgba(99, 102, 241, 0.4)',
                            'target-arrow-color': 'rgba(99, 102, 241, 0.6)',
                            'target-arrow-shape': 'triangle',
                            'curve-style': 'bezier',
                            label: 'data(label)',
                            color: '#6b7280',
                            'font-size': '8px',
                            'text-rotation': 'autorotate',
                            'text-margin-y': -8,
                        },
                    },
                ],
                layout: {
                    name: 'cose',
                    animate: true,
                    animationDuration: 800,
                    nodeRepulsion: () => 8000,
                    idealEdgeLength: () => 120,
                    padding: 40,
                },
                minZoom: 0.1,
                maxZoom: 5,
                wheelSensitivity: 0.3,
            });

            cy.on('tap', 'node', (event: EventObject) => {
                const node = event.target;
                onSelectEntity(node.data('label') || node.data('name'), node.id());
            });

            cyRef.current = cy;
            setNodeCount(data.nodes.length);
        } catch {
            // Graph load failed (likely Neo4j offline)
        } finally {
            setLoading(false);
        }
    }, [onSelectEntity]);

    useEffect(() => { initGraph(); }, [refreshKey, initGraph]);

    // Expand node when expandNodeId changes
    useEffect(() => {
        if (!expandNodeId || !cyRef.current) return;
        const cy = cyRef.current;

        const expandAsync = async () => {
            try {
                const res = await fetch(`/api/graph/expand/${encodeURIComponent(expandNodeId)}`);
                if (!res.ok) return;
                const data = await res.json();

                for (const node of data.nodes || []) {
                    if (cy.getElementById(node.id).length === 0) {
                        cy.add({
                            data: {
                                id: node.id,
                                label: node.label,
                                type: node.type,
                                color: getEntityColor(node.type),
                                borderColor: node.properties?.risk_score != null
                                    ? getRiskColor(node.properties.risk_score as number)
                                    : 'transparent',
                                ...node.properties,
                            },
                        });
                    }
                }

                for (const edge of data.edges || []) {
                    if (cy.getElementById(edge.id).length === 0) {
                        cy.add({
                            data: {
                                id: edge.id,
                                source: edge.source,
                                target: edge.target,
                                label: edge.type,
                                ...edge.properties,
                            },
                        });
                    }
                }

                // Re-layout around expanded node
                cy.layout({
                    name: 'cose',
                    animate: true,
                    animationDuration: 600,
                    nodeRepulsion: () => 6000,
                } as any).run();

                setNodeCount(cy.nodes().length);
            } catch {
                // expand failed
            }
        };

        expandAsync();
    }, [expandNodeId]);

    return (
        <div style={{ position: 'relative', width: '100%', height: '100%' }}>
            {/* Toolbar */}
            <div style={{
                position: 'absolute', top: 8, left: 8, zIndex: 10,
                display: 'flex', gap: 6, alignItems: 'center',
            }}>
                <button className="btn btn-secondary btn-sm" onClick={() => cyRef.current?.fit()}>⊞ Ajustar</button>
                <button className="btn btn-secondary btn-sm" onClick={() => cyRef.current?.center()}>◎ Centrar</button>
                <button className="btn btn-secondary btn-sm" onClick={initGraph}>🔄</button>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8 }}>
                    {nodeCount} nós
                </span>
            </div>

            {/* Legend */}
            <div style={{
                position: 'absolute', bottom: 8, right: 8, zIndex: 10,
                background: 'rgba(10,14,26,0.9)', padding: '8px 12px', borderRadius: 10,
                display: 'flex', gap: 12, fontSize: 10, color: 'var(--text-muted)',
                border: '1px solid var(--border-color)',
            }}>
                <span>🟢 Baixo Risco</span>
                <span>🟡 Médio</span>
                <span>🔴 Alto</span>
                <span style={{ color: '#3b82f6' }}>● Pessoa</span>
                <span style={{ color: '#10b981' }}>● Empresa</span>
                <span style={{ color: '#f59e0b' }}>● Órgão</span>
            </div>

            {loading && (
                <div style={{
                    position: 'absolute', inset: 0, display: 'flex',
                    alignItems: 'center', justifyContent: 'center', zIndex: 5,
                }}>
                    <div className="spinner" style={{ width: 32, height: 32 }} />
                </div>
            )}

            <div ref={containerRef} style={{ width: '100%', height: '100%', background: 'transparent' }} />
        </div>
    );
};

export default GraphInvestigation;
