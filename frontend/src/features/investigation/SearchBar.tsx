import React, { useState, useEffect, useRef, useCallback } from 'react';

interface SearchResult {
    id: string;
    name: string;
    type: string;
    risk_score: number | null;
    risk_level: string | null;
    connections: number;
}

interface SearchBarProps {
    onSelectEntity: (name: string, nodeId: string) => void;
}

const ENTITY_TYPES = [
    { value: '', label: 'Todos' },
    { value: 'PESSOA', label: '👤 Pessoa' },
    { value: 'EMPRESA', label: '🏢 Empresa' },
    { value: 'ORGAO_PUBLICO', label: '🏛️ Órgão Público' },
    { value: 'CANDIDATO', label: '🗳️ Candidato' },
    { value: 'PARTIDO', label: '🏳️ Partido' },
    { value: 'CIDADE', label: '📍 Cidade' },
    { value: 'ESTADO', label: '🗺️ Estado' },
];

const SORT_OPTIONS = [
    { value: 'connections', label: '🔗 Conexões' },
    { value: 'risk', label: '⚠️ Risco' },
    { value: 'name', label: '🔤 Nome' },
];

const SearchBar: React.FC<SearchBarProps> = ({ onSelectEntity }) => {
    const [query, setQuery] = useState('');
    const [typeFilter, setTypeFilter] = useState('');
    const [minRisk, setMinRisk] = useState(0);
    const [sortBy, setSortBy] = useState('connections');
    const [showFilters, setShowFilters] = useState(false);
    const [results, setResults] = useState<SearchResult[]>([]);
    const [total, setTotal] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(false);
    const [searchTime, setSearchTime] = useState<number | null>(null);
    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const search = useCallback(async (q: string, type: string, risk: number, sort: string, offset = 0) => {
        if (q.length < 2) {
            setResults([]);
            setTotal(0);
            setHasMore(false);
            setSearchTime(null);
            return;
        }
        setLoading(true);
        const startTime = performance.now();

        try {
            const params = new URLSearchParams({ q });
            if (type) params.set('type', type);
            if (risk > 0) params.set('minRisk', risk.toString());
            if (sort) params.set('sortBy', sort);
            params.set('sortDir', sort === 'name' ? 'asc' : 'desc');
            if (offset > 0) params.set('offset', offset.toString());

            const res = await fetch(`/api/search?${params.toString()}`);
            if (res.ok) {
                const data = await res.json();
                // Handle both old format (array) and new format ({ results, total, hasMore })
                if (Array.isArray(data)) {
                    setResults(data.map(mapLegacyResult));
                    setTotal(data.length);
                    setHasMore(false);
                } else {
                    setResults((data.results || []).map(mapResult));
                    setTotal(data.total || 0);
                    setHasMore(data.hasMore || false);
                }
            }
        } catch {
            // silent
        } finally {
            setSearchTime(Math.round(performance.now() - startTime));
            setLoading(false);
        }
    }, []);

    // Map new search result format
    const mapResult = (item: any): SearchResult => ({
        id: item.id,
        name: item.label || item.name || item.properties?.name || '',
        type: item.type || item.properties?.type || '',
        risk_score: item.properties?.risk_score ?? null,
        risk_level: item.properties?.risk_level ?? null,
        connections: item.properties?.connections ?? 0,
    });

    // Map old/legacy format
    const mapLegacyResult = (item: any): SearchResult => ({
        id: item.id,
        name: item.name || item.label || '',
        type: item.type || '',
        risk_score: item.risk_score ?? null,
        risk_level: item.risk_level ?? null,
        connections: item.connections ?? 0,
    });

    useEffect(() => {
        if (debounceTimer.current) clearTimeout(debounceTimer.current);
        debounceTimer.current = setTimeout(() => search(query, typeFilter, minRisk, sortBy), 300);
        return () => { if (debounceTimer.current) clearTimeout(debounceTimer.current); };
    }, [query, typeFilter, minRisk, sortBy, search]);

    const getRiskColor = (score: number | null) => {
        if (score === null) return '#6b7280';
        if (score >= 75) return '#ef4444';
        if (score >= 50) return '#f59e0b';
        if (score >= 25) return '#3b82f6';
        return '#10b981';
    };

    const getRiskDot = (score: number | null) => {
        const bg = getRiskColor(score);
        return (
            <div style={{
                width: 8, height: 8, borderRadius: '50%', background: bg,
                flexShrink: 0, boxShadow: `0 0 4px ${bg}`,
            }} />
        );
    };

    const getTypeIcon = (type: string) => {
        const icons: Record<string, string> = {
            PESSOA: '👤', EMPRESA: '🏢', ORGAO_PUBLICO: '🏛️',
            CANDIDATO: '🗳️', PARTIDO: '🏳️', CIDADE: '📍',
            ESTADO: '🗺️', BEM: '💎',
        };
        return icons[type] || '📋';
    };

    return (
        <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column' }}>
            {/* Search input */}
            <div style={{ padding: '12px', borderBottom: '1px solid var(--border-color)' }}>
                <div style={{ position: 'relative', marginBottom: 8 }}>
                    <input
                        className="form-input"
                        type="text"
                        placeholder="🔍 Buscar entidade..."
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        style={{ width: '100%', fontSize: 13, padding: '8px 12px' }}
                    />
                    {loading && (
                        <div className="spinner" style={{
                            width: 14, height: 14, position: 'absolute',
                            right: 10, top: '50%', transform: 'translateY(-50%)',
                        }} />
                    )}
                </div>

                {/* Type filter */}
                <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                    <select
                        className="form-select"
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                        style={{ flex: 1, fontSize: 11, padding: '5px 8px' }}
                    >
                        {ENTITY_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                    </select>
                    <button
                        onClick={() => setShowFilters(!showFilters)}
                        style={{
                            background: showFilters ? 'var(--accent-primary)' : 'var(--bg-card)',
                            border: '1px solid var(--border-color)',
                            borderRadius: 6, padding: '4px 8px', cursor: 'pointer',
                            fontSize: 12, color: showFilters ? '#fff' : 'var(--text-muted)',
                            transition: 'all 0.2s',
                        }}
                        title="Mais filtros"
                    >
                        ⚙️
                    </button>
                </div>

                {/* Advanced filters (collapsible) */}
                {showFilters && (
                    <div style={{
                        padding: '8px', marginBottom: 4, borderRadius: 8,
                        background: 'var(--bg-card)', border: '1px solid var(--border-color)',
                        animation: 'fadeIn 0.2s ease',
                    }}>
                        {/* Risk slider */}
                        <div style={{ marginBottom: 8 }}>
                            <label style={{ fontSize: 10, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                                ⚠️ Risco mínimo: <strong style={{ color: getRiskColor(minRisk) }}>{minRisk}</strong>
                            </label>
                            <input
                                type="range"
                                min={0} max={100}
                                value={minRisk}
                                onChange={(e) => setMinRisk(parseInt(e.target.value))}
                                style={{ width: '100%', height: 4, cursor: 'pointer' }}
                            />
                        </div>

                        {/* Sort */}
                        <div>
                            <label style={{ fontSize: 10, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                                Ordenar por:
                            </label>
                            <div style={{ display: 'flex', gap: 4 }}>
                                {SORT_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.value}
                                        onClick={() => setSortBy(opt.value)}
                                        style={{
                                            flex: 1, fontSize: 10, padding: '4px 6px',
                                            borderRadius: 6, cursor: 'pointer', border: 'none',
                                            background: sortBy === opt.value
                                                ? 'var(--accent-primary)' : 'var(--bg-secondary)',
                                            color: sortBy === opt.value ? '#fff' : 'var(--text-muted)',
                                            transition: 'all 0.2s',
                                        }}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {/* Search stats bar */}
                {query.length >= 2 && (
                    <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        fontSize: 10, color: 'var(--text-muted)', padding: '2px 4px',
                    }}>
                        <span>
                            {loading ? '🔄 Buscando...' : `${total} resultado${total !== 1 ? 's' : ''}`}
                        </span>
                        {searchTime !== null && !loading && (
                            <span style={{ opacity: 0.7 }}>
                                ⚡ {searchTime}ms
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* Results */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '4px 8px' }}>
                {results.length === 0 && query.length >= 2 && !loading && (
                    <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                        Nenhum resultado para "{query}"
                        {typeFilter && <div style={{ fontSize: 10, marginTop: 4 }}>Tipo: {typeFilter}</div>}
                        {minRisk > 0 && <div style={{ fontSize: 10, marginTop: 2 }}>Risco mínimo: {minRisk}</div>}
                    </div>
                )}

                {results.length === 0 && query.length < 2 && (
                    <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                        Digite ao menos 2 caracteres
                    </div>
                )}

                {results.map((item) => (
                    <div
                        key={item.id}
                        onClick={() => onSelectEntity(item.name, item.id)}
                        style={{
                            display: 'flex', alignItems: 'center', gap: 8,
                            padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
                            marginBottom: 2, transition: 'all 0.15s',
                            border: '1px solid transparent',
                        }}
                        onMouseEnter={(e) => {
                            e.currentTarget.style.background = 'var(--bg-card-hover)';
                            e.currentTarget.style.borderColor = 'var(--border-glow)';
                        }}
                        onMouseLeave={(e) => {
                            e.currentTarget.style.background = 'transparent';
                            e.currentTarget.style.borderColor = 'transparent';
                        }}
                    >
                        {getRiskDot(item.risk_score)}
                        <span style={{ fontSize: 14, flexShrink: 0 }}>{getTypeIcon(item.type)}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{
                                fontSize: 12, fontWeight: 600, color: 'var(--text-primary)',
                                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                            }}>
                                {item.name}
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', gap: 8 }}>
                                <span>{item.type}</span>
                                <span>🔗 {item.connections}</span>
                            </div>
                        </div>
                        {item.risk_score !== null && (
                            <span style={{
                                fontSize: 10, fontWeight: 800,
                                color: getRiskColor(item.risk_score),
                                background: `${getRiskColor(item.risk_score)}15`,
                                padding: '2px 6px', borderRadius: 4,
                            }}>
                                {item.risk_score}
                            </span>
                        )}
                    </div>
                ))}

                {/* Load more */}
                {hasMore && (
                    <button
                        onClick={() => search(query, typeFilter, minRisk, sortBy, results.length)}
                        style={{
                            width: '100%', padding: '8px', fontSize: 11,
                            background: 'var(--bg-card)', border: '1px solid var(--border-color)',
                            borderRadius: 8, cursor: 'pointer', color: 'var(--accent-primary)',
                            marginTop: 4, transition: 'all 0.2s',
                        }}
                    >
                        📥 Carregar mais ({total - results.length} restantes)
                    </button>
                )}
            </div>
        </div>
    );
};

export default SearchBar;
