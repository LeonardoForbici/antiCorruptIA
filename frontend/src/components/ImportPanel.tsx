import React, { useState, useRef } from 'react';
import { importJson, importCsv, importSampleData } from '../services/api';
import type { ImportResult } from '../types';

interface ImportPanelProps {
    onDataChanged: () => void;
}

const ImportPanel: React.FC<ImportPanelProps> = ({ onDataChanged }) => {
    const [tab, setTab] = useState<'json' | 'csv' | 'sample'>('json');
    const [jsonText, setJsonText] = useState('');
    const [csvType, setCsvType] = useState<'entities' | 'relationships'>('entities');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<ImportResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleJsonImport = async () => {
        if (!jsonText.trim()) return;
        setLoading(true);
        setError(null);
        setResult(null);
        try {
            const parsed = JSON.parse(jsonText);
            const data = await importJson(parsed);
            setResult(data);
            onDataChanged();
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    };

    const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setLoading(true);
        setError(null);
        setResult(null);
        try {
            const data = await importCsv(file, csvType);
            setResult(data);
            onDataChanged();
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleSampleImport = async () => {
        setLoading(true);
        setError(null);
        setResult(null);
        try {
            const data = await importSampleData();
            setResult(data);
            onDataChanged();
        } catch (err) {
            setError((err as Error).message);
        } finally {
            setLoading(false);
        }
    };

    const sampleJson = `{
  "entities": [
    { "name": "João da Silva", "type": "PESSOA", "properties": { "cargo": "Prefeito" } },
    { "name": "Construtora ABC", "type": "EMPRESA", "properties": { "cnpj": "12.345.678/0001-90" } }
  ],
  "relationships": [
    { "from": "João da Silva", "to": "Construtora ABC", "type": "CONTRATOU", "properties": { "valor": "R$ 1.000.000" } }
  ]
}`;

    return (
        <div className="animate-in">
            <div className="tabs" style={{ marginBottom: 20 }}>
                <button className={`tab ${tab === 'json' ? 'active' : ''}`} onClick={() => setTab('json')}>
                    📄 JSON
                </button>
                <button className={`tab ${tab === 'csv' ? 'active' : ''}`} onClick={() => setTab('csv')}>
                    📊 CSV
                </button>
                <button className={`tab ${tab === 'sample' ? 'active' : ''}`} onClick={() => setTab('sample')}>
                    🎲 Dados Exemplo
                </button>
            </div>

            {/* Result / Error */}
            {result && (
                <div className="alert alert-success" style={{ marginBottom: 16 }}>
                    ✅ Importação concluída: {result.entitiesCreated} entidades, {result.relationshipsCreated} relacionamentos
                    {result.errors.length > 0 && (
                        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--warning)' }}>
                            ⚠️ {result.errors.length} erro(s): {result.errors.slice(0, 3).join('; ')}
                        </div>
                    )}
                </div>
            )}
            {error && (
                <div className="alert alert-danger" style={{ marginBottom: 16 }}>
                    ❌ Erro: {error}
                </div>
            )}

            {/* JSON Tab */}
            {tab === 'json' && (
                <div className="card">
                    <div className="card-header">
                        <span className="card-title">📄 Importar JSON</span>
                        <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setJsonText(sampleJson)}
                        >
                            Inserir Exemplo
                        </button>
                    </div>
                    <div className="form-group">
                        <label className="form-label">Cole o JSON abaixo</label>
                        <textarea
                            className="form-textarea"
                            style={{ minHeight: 200, fontFamily: 'monospace', fontSize: 12 }}
                            placeholder={sampleJson}
                            value={jsonText}
                            onChange={(e) => setJsonText(e.target.value)}
                        />
                    </div>
                    <button
                        className="btn btn-primary"
                        onClick={handleJsonImport}
                        disabled={loading || !jsonText.trim()}
                    >
                        {loading ? <><span className="spinner" /> Importando...</> : '📥 Importar JSON'}
                    </button>
                </div>
            )}

            {/* CSV Tab */}
            {tab === 'csv' && (
                <div className="card">
                    <div className="card-header">
                        <span className="card-title">📊 Importar CSV</span>
                    </div>
                    <div className="form-group">
                        <label className="form-label">Tipo de dados</label>
                        <select
                            className="form-select"
                            value={csvType}
                            onChange={(e) => setCsvType(e.target.value as 'entities' | 'relationships')}
                        >
                            <option value="entities">Entidades (colunas: name, type)</option>
                            <option value="relationships">Relacionamentos (colunas: from, to, type)</option>
                        </select>
                    </div>
                    <div
                        className={`drop-zone ${loading ? 'active' : ''}`}
                        onClick={() => fileInputRef.current?.click()}
                    >
                        <span className="drop-icon">📁</span>
                        <p style={{ fontWeight: 600 }}>Clique para selecionar arquivo CSV</p>
                        <p style={{ fontSize: 12 }}>Formatos aceitos: .csv</p>
                    </div>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv"
                        onChange={handleCsvImport}
                        style={{ display: 'none' }}
                    />
                </div>
            )}

            {/* Sample Tab */}
            {tab === 'sample' && (
                <div className="card">
                    <div className="card-header">
                        <span className="card-title">🎲 Dados de Exemplo</span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.7, marginBottom: 20 }}>
                        <p>Carrega um conjunto de dados de exemplo com cenários simulados de corrupção:</p>
                        <br />
                        <ul style={{ paddingLeft: 20 }}>
                            <li>👤 <strong>10 entidades</strong> — pessoas, empresas, órgãos públicos</li>
                            <li>🔗 <strong>12 relacionamentos</strong> — contratos, parentesco, doações de campanha</li>
                            <li>⚠️ <strong>Padrões suspeitos</strong> — conflito de interesses, nepotismo, licitações direcionadas</li>
                        </ul>
                    </div>
                    <button
                        className="btn btn-primary"
                        onClick={handleSampleImport}
                        disabled={loading}
                    >
                        {loading ? <><span className="spinner" /> Carregando...</> : '🎲 Carregar Dados de Exemplo'}
                    </button>
                </div>
            )}
        </div>
    );
};

export default ImportPanel;
