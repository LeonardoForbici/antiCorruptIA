import React, { useEffect, useState } from 'react';
import { getRiskColor } from '../../types';

interface EntityDetail {
    name: string;
    type: string;
    risk_score?: number;
    risk_level?: string;
    risk_explanation?: string;
    cpf?: string;
    cnpj?: string;
    relationships: Array<{
        type: string;
        target: string;
        targetType: string;
        props: Record<string, unknown>;
    }>;
    relationshipCount: number;
    [key: string]: unknown;
}

interface EntityPanelProps {
    entityName: string;
    entityId: string;
    onExpandGraph?: (nodeId: string) => void;
}

const EntityPanel: React.FC<EntityPanelProps> = ({ entityName, entityId, onExpandGraph }) => {
    const [detail, setDetail] = useState<EntityDetail | null>(null);
    const [loading, setLoading] = useState(false);
    const [analyzing, setAnalyzing] = useState(false);

    useEffect(() => {
        const fetchDetail = async () => {
            setLoading(true);
            try {
                const res = await fetch(`/api/entity/${encodeURIComponent(entityName)}/detail`);
                if (res.ok) {
                    setDetail(await res.json());
                }
            } catch {
                // silent
            } finally {
                setLoading(false);
            }
        };
        if (entityName) fetchDetail();
    }, [entityName]);

    const handleAnalyze = async () => {
        setAnalyzing(true);
        try {
            const res = await fetch(`/api/risk/analyze/${encodeURIComponent(entityName)}`, { method: 'POST' });
            if (res.ok) {
                const result = await res.json();
                setDetail((prev) => prev ? { ...prev, risk_score: result.risk_score, risk_level: result.risk_level, risk_explanation: result.risk_explanation } : prev);
            }
        } catch {
            // silent
        } finally {
            setAnalyzing(false);
        }
    };

    if (loading) {
        return (
            <div className="loading-overlay" style={{ padding: 24 }}>
                <div className="spinner" /> Carregando...
            </div>
        );
    }

    if (!detail) {
        return (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                Selecione uma entidade no grafo
            </div>
        );
    }

    const riskColor = detail.risk_score != null ? getRiskColor(detail.risk_score) : 'var(--text-muted)';

    return (
        <div style={{ padding: '16px', overflowY: 'auto', height: '100%' }}>
            {/* Header */}
            <div style={{
                display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16,
                paddingBottom: 12, borderBottom: '1px solid var(--border-color)',
            }}>
                <div style={{
                    width: 48, height: 48, borderRadius: 12,
                    background: `${riskColor}20`, display: 'flex',
                    alignItems: 'center', justifyContent: 'center', fontSize: 24,
                    border: `2px solid ${riskColor}`,
                }}>
                    {detail.type === 'PESSOA' ? '👤' : detail.type === 'EMPRESA' ? '🏢' : detail.type === 'ORGAO_PUBLICO' ? '🏛️' : detail.type === 'PARTIDO' ? '🗳️' : '📍'}
                </div>
                <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{detail.name}</div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                        <span className="badge badge-type">{detail.type}</span>
                        {detail.risk_level && (
                            <span className="badge" style={{
                                background: `${riskColor}20`, color: riskColor,
                            }}>
                                {detail.risk_level}
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {/* Risk Score */}
            {detail.risk_score != null && (
                <div style={{
                    background: 'var(--bg-primary)', borderRadius: 12, padding: 16,
                    marginBottom: 12, border: '1px solid var(--border-color)',
                    textAlign: 'center',
                }}>
                    <div style={{ fontSize: 36, fontWeight: 800, color: riskColor }}>
                        {detail.risk_score}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Risk Score</div>
                    {detail.risk_explanation && (
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 8, textAlign: 'left' }}>
                            {detail.risk_explanation}
                        </div>
                    )}
                </div>
            )}

            {/* Properties */}
            <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>
                    Propriedades
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {detail.cpf && (
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            <strong>CPF:</strong> {detail.cpf}
                        </div>
                    )}
                    {detail.cnpj && (
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            <strong>CNPJ:</strong> {detail.cnpj}
                        </div>
                    )}
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        <strong>Conexões:</strong> {detail.relationshipCount}
                    </div>
                </div>
            </div>

            {/* Relationships */}
            <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>
                    Relacionamentos ({detail.relationships?.length || 0})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
                    {detail.relationships?.slice(0, 20).map((rel, i) => (
                        <div key={i} style={{
                            fontSize: 11, color: 'var(--text-secondary)',
                            padding: '6px 10px', background: 'var(--bg-primary)',
                            borderRadius: 8, border: '1px solid var(--border-color)',
                            display: 'flex', alignItems: 'center', gap: 6,
                        }}>
                            <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>{rel.type}</span>
                            <span>→</span>
                            <span>{rel.target}</span>
                            <span className="badge badge-type" style={{ fontSize: 9, marginLeft: 'auto' }}>
                                {rel.targetType}
                            </span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Actions */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary btn-sm" onClick={handleAnalyze} disabled={analyzing}>
                    {analyzing ? <><span className="spinner" /> Analisando...</> : '🤖 Analisar Risco'}
                </button>
                {onExpandGraph && (
                    <button className="btn btn-secondary btn-sm" onClick={() => onExpandGraph(entityId)}>
                        🔗 Expandir Grafo
                    </button>
                )}
            </div>
        </div>
    );
};

export default EntityPanel;
