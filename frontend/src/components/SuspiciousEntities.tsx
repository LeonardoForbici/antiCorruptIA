import React, { useEffect, useState, useCallback } from 'react';
import { detectSuspiciousPatterns } from '../services/api';
import type { SuspiciousReport, SuspiciousPattern } from '../types';
import { getSeverityColor, getPatternTypeLabel } from '../types';

const SuspiciousEntities: React.FC = () => {
    const [report, setReport] = useState<SuspiciousReport | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [filterSeverity, setFilterSeverity] = useState<string>('ALL');

    const runDetection = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await detectSuspiciousPatterns();
            setReport(data);
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        runDetection();
    }, [runDetection]);

    const filteredPatterns: SuspiciousPattern[] = report
        ? filterSeverity === 'ALL'
            ? report.patterns
            : report.patterns.filter((p) => p.severity === filterSeverity)
        : [];

    const countBySeverity = (s: string) => report?.patterns.filter((p) => p.severity === s).length || 0;

    return (
        <div className="animate-in">
            {/* Summary Cards */}
            <div className="stats-grid" style={{ marginBottom: 20 }}>
                <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setFilterSeverity('CRITICAL')}>
                    <div className="stat-value" style={{ color: '#ef4444' }}>
                        {loading ? '...' : countBySeverity('CRITICAL')}
                    </div>
                    <div className="stat-label">Crítico</div>
                </div>
                <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setFilterSeverity('HIGH')}>
                    <div className="stat-value" style={{ color: '#f97316' }}>
                        {loading ? '...' : countBySeverity('HIGH')}
                    </div>
                    <div className="stat-label">Alto</div>
                </div>
                <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setFilterSeverity('MEDIUM')}>
                    <div className="stat-value" style={{ color: '#f59e0b' }}>
                        {loading ? '...' : countBySeverity('MEDIUM')}
                    </div>
                    <div className="stat-label">Médio</div>
                </div>
                <div className="stat-card" style={{ cursor: 'pointer' }} onClick={() => setFilterSeverity('ALL')}>
                    <div className="stat-value">
                        {loading ? '...' : report?.totalPatterns || 0}
                    </div>
                    <div className="stat-label">Total</div>
                </div>
            </div>

            {/* Controls */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center' }}>
                <button className="btn btn-primary btn-sm" onClick={runDetection} disabled={loading}>
                    {loading ? <><span className="spinner" /> Analisando...</> : '🔍 Executar Detecção'}
                </button>
                <div className="tabs" style={{ marginLeft: 'auto' }}>
                    {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((s) => (
                        <button
                            key={s}
                            className={`tab ${filterSeverity === s ? 'active' : ''}`}
                            onClick={() => setFilterSeverity(s)}
                        >
                            {s === 'ALL' ? 'Todos' : s}
                        </button>
                    ))}
                </div>
            </div>

            {error && (
                <div className="alert alert-danger">❌ {error}</div>
            )}

            {loading && (
                <div className="loading-overlay">
                    <div className="spinner" style={{ width: 32, height: 32 }} />
                    Analisando padrões suspeitos no grafo...
                </div>
            )}

            {/* Pattern List */}
            {!loading && filteredPatterns.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {filteredPatterns.map((pattern, i) => (
                        <PatternCard key={i} pattern={pattern} />
                    ))}
                </div>
            )}

            {!loading && report && filteredPatterns.length === 0 && (
                <div className="card" style={{ textAlign: 'center', padding: 40 }}>
                    <span style={{ fontSize: 48 }}>✅</span>
                    <p style={{ marginTop: 12, color: 'var(--text-muted)' }}>
                        {filterSeverity === 'ALL'
                            ? 'Nenhum padrão suspeito detectado.'
                            : `Nenhum padrão de nível ${filterSeverity} encontrado.`}
                    </p>
                </div>
            )}

            {report && (
                <div style={{ marginTop: 16, fontSize: 11, color: 'var(--text-muted)', textAlign: 'right' }}>
                    Última análise: {new Date(report.scannedAt).toLocaleString('pt-BR')}
                </div>
            )}
        </div>
    );
};

/* --- Pattern Card Sub-component --- */

const PatternCard: React.FC<{ pattern: SuspiciousPattern }> = ({ pattern }) => {
    const [expanded, setExpanded] = useState(false);
    const color = getSeverityColor(pattern.severity);

    return (
        <div
            className="card"
            style={{
                borderLeft: `4px solid ${color}`,
                cursor: 'pointer',
                padding: '16px 20px',
            }}
            onClick={() => setExpanded(!expanded)}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                        <span
                            className="badge"
                            style={{
                                background: `${color}20`,
                                color,
                                fontWeight: 800,
                            }}
                        >
                            {pattern.severity}
                        </span>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>
                            {getPatternTypeLabel(pattern.type)}
                        </span>
                    </div>
                    <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                        {pattern.description}
                    </p>
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 12 }}>
                    {expanded ? '▲' : '▼'}
                </span>
            </div>

            {expanded && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-color)' }}>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: 'var(--text-muted)' }}>
                        Entidades Envolvidas:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {pattern.entities.map((entity, i) => (
                            <span
                                key={i}
                                className="badge badge-type"
                                style={{ fontSize: 11 }}
                            >
                                {entity}
                            </span>
                        ))}
                    </div>

                    {Object.keys(pattern.details).length > 0 && (
                        <div style={{ marginTop: 10 }}>
                            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: 'var(--text-muted)' }}>
                                Detalhes:
                            </div>
                            <pre style={{
                                fontSize: 11,
                                color: 'var(--text-secondary)',
                                background: 'var(--bg-primary)',
                                padding: 10,
                                borderRadius: 8,
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                            }}>
                                {JSON.stringify(pattern.details, null, 2)}
                            </pre>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default SuspiciousEntities;
