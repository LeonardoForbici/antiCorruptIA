import React, { useState, useCallback } from 'react';
import { analyzeEntity, searchEntities } from '../services/api';
import type { AnalysisResult, GraphNode } from '../types';
import { getRiskColor, getRiskBadgeClass } from '../types';

interface AnalysisPanelProps {
    initialEntity?: string;
}

const AnalysisPanel: React.FC<AnalysisPanelProps> = ({ initialEntity }) => {
    const [entityName, setEntityName] = useState(initialEntity || '');
    const [suggestions, setSuggestions] = useState<GraphNode[]>([]);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<AnalysisResult | null>(null);
    const [error, setError] = useState<string | null>(null);

    const handleSearch = useCallback(async (q: string) => {
        setEntityName(q);
        if (q.length < 2) {
            setSuggestions([]);
            return;
        }
        try {
            const data = await searchEntities(q);
            setSuggestions(data.slice(0, 5));
        } catch {
            setSuggestions([]);
        }
    }, []);

    const handleAnalyze = async () => {
        if (!entityName.trim()) return;
        setLoading(true);
        setError(null);
        setResult(null);
        setSuggestions([]);
        try {
            const data = await analyzeEntity(entityName.trim());
            setResult(data);
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    };

    const selectSuggestion = (name: string) => {
        setEntityName(name);
        setSuggestions([]);
    };

    const analysis = result?.analysis;
    const riskScore = analysis?.risk_score ?? 0;
    const riskColor = getRiskColor(riskScore);

    return (
        <div className="animate-in">
            {/* Input */}
            <div className="card" style={{ marginBottom: 20 }}>
                <div className="card-header">
                    <span className="card-title">🤖 Análise de Integridade com IA</span>
                </div>
                <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>
                    Selecione uma entidade para analisar seus relacionamentos e detectar padrões suspeitos usando IA local (Ollama / LLaMA 3.1).
                </p>
                <div style={{ display: 'flex', gap: 8, position: 'relative' }}>
                    <div style={{ flex: 1, position: 'relative' }}>
                        <input
                            className="form-input"
                            style={{ width: '100%' }}
                            placeholder="Nome da entidade..."
                            value={entityName}
                            onChange={(e) => handleSearch(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleAnalyze()}
                        />
                        {suggestions.length > 0 && (
                            <div style={{
                                position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 10,
                                background: 'var(--bg-secondary)', border: '1px solid var(--border-color)',
                                borderRadius: 10, marginTop: 4, overflow: 'hidden'
                            }}>
                                {suggestions.map((s) => (
                                    <div
                                        key={s.id}
                                        style={{
                                            padding: '10px 14px', cursor: 'pointer', fontSize: 13,
                                            borderBottom: '1px solid var(--border-color)',
                                            display: 'flex', alignItems: 'center', gap: 8
                                        }}
                                        onClick={() => selectSuggestion(s.label)}
                                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-card-hover)')}
                                        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                                    >
                                        <span className={`entity-dot ${s.type}`} />
                                        <span style={{ fontWeight: 500 }}>{s.label}</span>
                                        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 'auto' }}>{s.type}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                    <button
                        className="btn btn-primary"
                        onClick={handleAnalyze}
                        disabled={loading || !entityName.trim()}
                    >
                        {loading ? <><span className="spinner" /> Analisando...</> : '🔍 Analisar'}
                    </button>
                </div>
            </div>

            {/* Loading */}
            {loading && (
                <div className="loading-overlay">
                    <div className="spinner" style={{ width: 40, height: 40 }} />
                    <p>Analisando com IA local...</p>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Isso pode levar alguns segundos dependendo do modelo.</p>
                </div>
            )}

            {/* Error */}
            {error && (
                <div className="alert alert-danger">
                    ❌ Erro na análise: {error}
                </div>
            )}

            {/* Results */}
            {result && analysis && !loading && (
                <div>
                    {/* Risk Score */}
                    <div className="card" style={{ marginBottom: 20, textAlign: 'center' }}>
                        <div className="risk-gauge">
                            <div
                                className="risk-circle"
                                style={{
                                    '--risk-color': riskColor,
                                    '--risk-pct': riskScore,
                                    color: riskColor,
                                    border: `3px solid ${riskColor}20`,
                                } as React.CSSProperties}
                            >
                                {riskScore}
                            </div>
                            <span className={`badge ${getRiskBadgeClass(analysis.risk_level)}`}>
                                {analysis.risk_level || 'N/A'}
                            </span>
                            <span className="risk-label" style={{ color: riskColor }}>
                                Risco de Integridade
                            </span>
                        </div>
                    </div>

                    <div className="panel-grid">
                        {/* Summary */}
                        {analysis.summary && (
                            <div className="card panel-full">
                                <div className="card-header">
                                    <span className="card-title">📝 Resumo da Análise</span>
                                </div>
                                <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.8 }}>
                                    {analysis.summary}
                                </p>
                            </div>
                        )}

                        {/* Red Flags */}
                        {analysis.red_flags && analysis.red_flags.length > 0 && (
                            <div className="card">
                                <div className="card-header">
                                    <span className="card-title">🚩 Alertas ({analysis.red_flags.length})</span>
                                </div>
                                <ul className="red-flags-list">
                                    {analysis.red_flags.map((flag, i) => (
                                        <li key={i} className="red-flag-item">{flag}</li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {/* Recommendations */}
                        {analysis.recommendations && analysis.recommendations.length > 0 && (
                            <div className="card">
                                <div className="card-header">
                                    <span className="card-title">💡 Recomendações ({analysis.recommendations.length})</span>
                                </div>
                                <ul className="red-flags-list">
                                    {analysis.recommendations.map((rec, i) => (
                                        <li key={i} className="recommendation-item">{rec}</li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {/* Relationships used */}
                        {result.relationships && result.relationships.length > 0 && (
                            <div className="card panel-full">
                                <div className="card-header">
                                    <span className="card-title">🔗 Relacionamentos Analisados ({result.relationships.length})</span>
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                    {result.relationships.map((rel, i) => (
                                        <div key={i} style={{
                                            display: 'flex', alignItems: 'center', gap: 10,
                                            padding: '8px 12px', background: 'var(--bg-primary)',
                                            borderRadius: 8, fontSize: 13
                                        }}>
                                            <span style={{ fontWeight: 600, color: 'var(--accent-primary)' }}>{rel.type}</span>
                                            <span style={{ color: 'var(--text-muted)' }}>→</span>
                                            <span>{rel.target}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Raw response fallback */}
                    {analysis.raw && !analysis.summary && (
                        <div className="card" style={{ marginTop: 20 }}>
                            <div className="card-header">
                                <span className="card-title">📋 Resposta da IA (bruta)</span>
                            </div>
                            <pre style={{
                                fontSize: 12, color: 'var(--text-secondary)',
                                whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                                background: 'var(--bg-primary)', padding: 16, borderRadius: 10
                            }}>
                                {analysis.raw}
                            </pre>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default AnalysisPanel;
