import React, { useState, useCallback } from 'react';
import { searchEntities, createEntity, createRelationship } from '../services/api';
import type { GraphNode, EntityType, RelationshipInput } from '../types';
import { ENTITY_TYPES, ENTITY_TYPE_LABELS, RELATIONSHIP_TYPES, getEntityColor } from '../types';

interface EntityPanelProps {
    onDataChanged: () => void;
}

const EntityPanel: React.FC<EntityPanelProps> = ({ onDataChanged }) => {
    const [tab, setTab] = useState<'search' | 'create-entity' | 'create-rel'>('search');
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<GraphNode[]>([]);
    const [searching, setSearching] = useState(false);

    // Entity form
    const [entityName, setEntityName] = useState('');
    const [entityType, setEntityType] = useState<EntityType>('PESSOA');
    const [entityProps, setEntityProps] = useState('');
    const [creating, setCreating] = useState(false);

    // Relationship form
    const [relFrom, setRelFrom] = useState('');
    const [relTo, setRelTo] = useState('');
    const [relType, setRelType] = useState(RELATIONSHIP_TYPES[0]);
    const [relProps, setRelProps] = useState('');

    const [message, setMessage] = useState<string | null>(null);

    const handleSearch = useCallback(async () => {
        if (!query.trim()) return;
        setSearching(true);
        try {
            const data = await searchEntities(query);
            setResults(data);
        } catch (err) {
            setMessage(`❌ ${(err as Error).message}`);
        } finally {
            setSearching(false);
        }
    }, [query]);

    const handleCreateEntity = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!entityName.trim()) return;
        setCreating(true);
        setMessage(null);
        try {
            let props: Record<string, unknown> = {};
            if (entityProps.trim()) {
                props = JSON.parse(entityProps);
            }
            await createEntity({ name: entityName, type: entityType, properties: props });
            setMessage(`✅ Entidade "${entityName}" criada com sucesso`);
            setEntityName('');
            setEntityProps('');
            onDataChanged();
        } catch (err) {
            setMessage(`❌ ${(err as Error).message}`);
        } finally {
            setCreating(false);
        }
    };

    const handleCreateRelationship = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!relFrom.trim() || !relTo.trim()) return;
        setCreating(true);
        setMessage(null);
        try {
            let props: Record<string, unknown> = {};
            if (relProps.trim()) {
                props = JSON.parse(relProps);
            }
            const rel: RelationshipInput = { from: relFrom, to: relTo, type: relType, properties: props };
            await createRelationship(rel);
            setMessage(`✅ Relacionamento "${relFrom} → ${relTo}" criado`);
            setRelFrom('');
            setRelTo('');
            setRelProps('');
            onDataChanged();
        } catch (err) {
            setMessage(`❌ ${(err as Error).message}`);
        } finally {
            setCreating(false);
        }
    };

    return (
        <div className="animate-in">
            <div className="tabs" style={{ marginBottom: 20 }}>
                <button className={`tab ${tab === 'search' ? 'active' : ''}`} onClick={() => setTab('search')}>
                    🔍 Buscar
                </button>
                <button className={`tab ${tab === 'create-entity' ? 'active' : ''}`} onClick={() => setTab('create-entity')}>
                    ➕ Nova Entidade
                </button>
                <button className={`tab ${tab === 'create-rel' ? 'active' : ''}`} onClick={() => setTab('create-rel')}>
                    🔗 Novo Relacionamento
                </button>
            </div>

            {message && (
                <div className={`alert ${message.startsWith('✅') ? 'alert-success' : 'alert-danger'}`}>
                    {message}
                </div>
            )}

            {/* Search Tab */}
            {tab === 'search' && (
                <div className="card">
                    <div className="card-header">
                        <span className="card-title">🔍 Buscar Entidades</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                        <input
                            className="form-input"
                            style={{ flex: 1 }}
                            placeholder="Nome da entidade..."
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                        />
                        <button className="btn btn-primary" onClick={handleSearch} disabled={searching}>
                            {searching ? <span className="spinner" /> : 'Buscar'}
                        </button>
                    </div>

                    {results.length > 0 && (
                        <div className="search-results">
                            {results.map((entity) => (
                                <div key={entity.id} className="search-result-item">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                        <span
                                            className={`entity-dot ${entity.type}`}
                                            style={{ background: getEntityColor(entity.type) }}
                                        />
                                        <div>
                                            <div style={{ fontWeight: 600, fontSize: 14 }}>{entity.label}</div>
                                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{entity.type}</div>
                                        </div>
                                    </div>
                                    <span className="badge badge-type">{entity.type}</span>
                                </div>
                            ))}
                        </div>
                    )}

                    {results.length === 0 && query && !searching && (
                        <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)', fontSize: 13 }}>
                            Nenhuma entidade encontrada.
                        </div>
                    )}
                </div>
            )}

            {/* Create Entity Tab */}
            {tab === 'create-entity' && (
                <div className="card">
                    <div className="card-header">
                        <span className="card-title">➕ Nova Entidade</span>
                    </div>
                    <form onSubmit={handleCreateEntity}>
                        <div className="form-group">
                            <label className="form-label">Nome</label>
                            <input
                                className="form-input"
                                placeholder="Ex: João da Silva"
                                value={entityName}
                                onChange={(e) => setEntityName(e.target.value)}
                                required
                            />
                        </div>
                        <div className="form-group">
                            <label className="form-label">Tipo</label>
                            <select
                                className="form-select"
                                value={entityType}
                                onChange={(e) => setEntityType(e.target.value as EntityType)}
                            >
                                {ENTITY_TYPES.map((t) => (
                                    <option key={t} value={t}>
                                        {ENTITY_TYPE_LABELS[t]}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="form-group">
                            <label className="form-label">Propriedades (JSON, opcional)</label>
                            <textarea
                                className="form-textarea"
                                placeholder='{"cargo": "Prefeito", "cidade": "São Paulo"}'
                                value={entityProps}
                                onChange={(e) => setEntityProps(e.target.value)}
                                style={{ minHeight: 80 }}
                            />
                        </div>
                        <button className="btn btn-primary" type="submit" disabled={creating}>
                            {creating ? <><span className="spinner" /> Criando...</> : '✅ Criar Entidade'}
                        </button>
                    </form>
                </div>
            )}

            {/* Create Relationship Tab */}
            {tab === 'create-rel' && (
                <div className="card">
                    <div className="card-header">
                        <span className="card-title">🔗 Novo Relacionamento</span>
                    </div>
                    <form onSubmit={handleCreateRelationship}>
                        <div className="panel-grid">
                            <div className="form-group">
                                <label className="form-label">De (nome exato)</label>
                                <input
                                    className="form-input"
                                    placeholder="Ex: João da Silva"
                                    value={relFrom}
                                    onChange={(e) => setRelFrom(e.target.value)}
                                    required
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label">Para (nome exato)</label>
                                <input
                                    className="form-input"
                                    placeholder="Ex: Prefeitura de São Paulo"
                                    value={relTo}
                                    onChange={(e) => setRelTo(e.target.value)}
                                    required
                                />
                            </div>
                        </div>
                        <div className="form-group">
                            <label className="form-label">Tipo de Relacionamento</label>
                            <select
                                className="form-select"
                                value={relType}
                                onChange={(e) => setRelType(e.target.value)}
                            >
                                {RELATIONSHIP_TYPES.map((t) => (
                                    <option key={t} value={t}>{t}</option>
                                ))}
                            </select>
                        </div>
                        <div className="form-group">
                            <label className="form-label">Propriedades (JSON, opcional)</label>
                            <textarea
                                className="form-textarea"
                                placeholder='{"valor": "R$ 1.000.000"}'
                                value={relProps}
                                onChange={(e) => setRelProps(e.target.value)}
                                style={{ minHeight: 80 }}
                            />
                        </div>
                        <button className="btn btn-primary" type="submit" disabled={creating}>
                            {creating ? <><span className="spinner" /> Criando...</> : '✅ Criar Relacionamento'}
                        </button>
                    </form>
                </div>
            )}
        </div>
    );
};

export default EntityPanel;
