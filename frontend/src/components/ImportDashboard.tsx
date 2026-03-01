import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
    getImportStatus,
    importIbge,
    importCnpj,
    importTransparencia,
    importTse,
    importLicitacoes,
    importEmendas,
    importSancoes,
    fetchLocalDatasets,
    removeLocalDataset,
} from '../services/api';
import type { JobProgress, LocalDataset } from '../types';

interface ImportDashboardProps {
    onDataChanged: () => void;
}

const DATA_SOURCES = [
    {
        id: 'ibge',
        icon: '🗺️',
        name: 'IBGE',
        description: 'Estados e municípios brasileiros',
        detail: '27 estados + 5.570 cidades',
    },
    {
        id: 'cnpj',
        icon: '🏢',
        name: 'CNPJ (Receita Federal)',
        description: 'Empresas, estabelecimentos e sócios',
        detail: 'dados.receita.fazenda.gov.br',
    },
    {
        id: 'transparencia',
        icon: '🏛️',
        name: 'Portal da Transparência',
        description: 'Servidores públicos e remunerações',
        detail: 'portaldatransparencia.gov.br',
    },
    {
        id: 'tse',
        icon: '🗳️',
        name: 'TSE (Tribunal Superior Eleitoral)',
        description: 'Candidatos, partidos e bens',
        detail: 'dadosabertos.tse.jus.br',
    },
    {
        id: 'licitacao',
        icon: '📝',
        name: 'Licitações e Contratos',
        description: 'Compras públicas e fornecedores',
        detail: 'portaldatransparencia.gov.br (Manual Upload)',
    },
    {
        id: 'emendas',
        icon: '💸',
        name: 'Emendas Parlamentares',
        description: 'Destinação de verbas por políticos',
        detail: 'portaldatransparencia.gov.br (Manual Upload)',
    },
    {
        id: 'sancoes',
        icon: '🚫',
        name: 'Sanções (CEIS / CNEP)',
        description: 'Empresas inidôneas e punidas',
        detail: 'portaldatransparencia.gov.br (Manual Upload)',
    },
];

const ImportDashboard: React.FC<ImportDashboardProps> = ({ onDataChanged }) => {
    const [jobs, setJobs] = useState<JobProgress[]>([]);
    const [datasets, setDatasets] = useState<LocalDataset[]>([]);
    const [loading, setLoading] = useState<Record<string, boolean>>({});
    const [deleting, setDeleting] = useState<Record<string, boolean>>({});
    const [message, setMessage] = useState<string | null>(null);

    const refreshJobsAndDatasets = useCallback(async () => {
        try {
            const [statusData, datasetsData] = await Promise.all([
                getImportStatus(),
                fetchLocalDatasets(),
            ]);
            setJobs(statusData.jobs || []);
            setDatasets(datasetsData || []);
        } catch {
            // Silent fail
        }
    }, []);

    useEffect(() => {
        refreshJobsAndDatasets();
        const interval = setInterval(refreshJobsAndDatasets, 3000);
        return () => clearInterval(interval);
    }, [refreshJobsAndDatasets]);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploadSource, setUploadSource] = useState<string | null>(null);

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !uploadSource) return;

        e.target.value = ''; // Reset for consecutive uploads

        setLoading((prev) => ({ ...prev, [uploadSource]: true }));
        setMessage(null);
        try {
            let result;
            if (uploadSource === 'licitacao') result = await importLicitacoes(file);
            else if (uploadSource === 'emendas') result = await importEmendas(file);
            else if (uploadSource === 'sancoes') result = await importSancoes(file);

            setMessage(`✅ Upload ${uploadSource.toUpperCase()} iniciado (Job: ${result?.jobId})`);
            onDataChanged();
            await refreshJobsAndDatasets();
        } catch (err) {
            setMessage(`❌ Erro no upload: ${(err as Error).message}`);
        } finally {
            setLoading((prev) => ({ ...prev, [uploadSource]: false }));
            setUploadSource(null);
        }
    };

    const handleImport = async (sourceId: string) => {
        if (['licitacao', 'emendas', 'sancoes'].includes(sourceId)) {
            setUploadSource(sourceId);
            fileInputRef.current?.click();
            return;
        }

        setLoading((prev) => ({ ...prev, [sourceId]: true }));
        setMessage(null);
        try {
            let result;
            switch (sourceId) {
                case 'ibge': result = await importIbge(); break;
                case 'cnpj': result = await importCnpj({ maxFiles: 1 }); break;
                case 'transparencia': result = await importTransparencia(); break;
                case 'tse': result = await importTse(); break;
            }
            setMessage(`✅ Importação ${sourceId.toUpperCase()} iniciada (Job: ${result?.jobId})`);
            onDataChanged();
            await refreshJobsAndDatasets();
        } catch (err) {
            setMessage(`❌ Erro: ${(err as Error).message}`);
        } finally {
            setLoading((prev) => ({ ...prev, [sourceId]: false }));
        }
    };

    const handleDeleteDataset = async (sourceId: string, name: string) => {
        if (!window.confirm(`Tem certeza que deseja apagar todos os dados brutos de ${name}? Isso não apagará o grafo, apenas os arquivos locais baixados.`)) return;

        setDeleting((prev) => ({ ...prev, [sourceId]: true }));
        try {
            const res = await removeLocalDataset(sourceId);
            setMessage(`✅ ${res.message}`);
            await refreshJobsAndDatasets();
        } catch (err) {
            setMessage(`❌ Erro ao apagar: ${(err as Error).message}`);
        } finally {
            setDeleting((prev) => ({ ...prev, [sourceId]: false }));
        }
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'completed': return <span className="badge badge-low">✅ Completo</span>;
            case 'failed': return <span className="badge badge-high">❌ Falhou</span>;
            case 'processing': return <span className="badge badge-medium">⚙️ Processando</span>;
            case 'downloading': return <span className="badge badge-medium">📥 Baixando</span>;
            case 'extracting': return <span className="badge badge-medium">📦 Extraindo</span>;
            case 'queued': return <span className="badge badge-type">⏳ Na fila</span>;
            default: return <span className="badge badge-type">{status}</span>;
        }
    };

    const getProgress = (job: JobProgress) => {
        if (job.totalRecords === 0) return 0;
        return Math.round((job.processedRecords / job.totalRecords) * 100);
    };

    const formatBytes = (bytes: number) => {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    };

    return (
        <div className="animate-in">
            <input type="file" ref={fileInputRef} style={{ display: 'none' }} onChange={handleFileChange} accept=".csv,.zip" />

            {message && (
                <div className={`alert ${message.startsWith('✅') ? 'alert-success' : 'alert-danger'}`} style={{ marginBottom: 16 }}>
                    {message}
                </div>
            )}

            {/* Data Sources */}
            <div className="card" style={{ marginBottom: 24 }}>
                <div className="card-header">
                    <span className="card-title">🇧🇷 Fontes de Dados Públicos</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
                    {DATA_SOURCES.map((source) => (
                        <div
                            key={source.id}
                            style={{
                                background: 'var(--bg-primary)',
                                border: '1px solid var(--border-color)',
                                borderRadius: 12,
                                padding: 16,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 8,
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <span style={{ fontSize: 24 }}>{source.icon}</span>
                                <div>
                                    <div style={{ fontWeight: 700, fontSize: 14 }}>{source.name}</div>
                                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{source.description}</div>
                                </div>
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{source.detail}</div>
                            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                                <button
                                    className="btn btn-primary btn-sm"
                                    onClick={() => handleImport(source.id)}
                                    disabled={loading[source.id]}
                                    style={{ flex: 1 }}
                                >
                                    {loading[source.id] || uploadSource === source.id ? (
                                        <><span className="spinner" /> Processando...</>
                                    ) : (
                                        ['licitacao', 'emendas', 'sancoes'].includes(source.id) ? `📂 Selecionar Arquivo` : `📥 Importar`
                                    )}
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Local Storage */}
            {datasets.length > 0 && datasets.some(d => d.exists) && (
                <div className="card" style={{ marginBottom: 24 }}>
                    <div className="card-header">
                        <span className="card-title">📁 Dados Armazenados Localmente (Originais baixados)</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {datasets.filter(d => d.exists).map((ds) => (
                            <div key={ds.id} style={{
                                background: 'var(--bg-primary)', padding: 12, borderRadius: 8,
                                border: '1px solid var(--border-color)', display: 'flex',
                                justifyContent: 'space-between', alignItems: 'center'
                            }}>
                                <div>
                                    <div style={{ fontWeight: 600, fontSize: 13 }}>{ds.name}</div>
                                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                        {formatBytes(ds.sizeBytes)} · {ds.fileCount} arquivos
                                        {ds.lastModified && ` · Modificado em ${new Date(ds.lastModified).toLocaleString('pt-BR')}`}
                                    </div>
                                </div>
                                <button
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => handleDeleteDataset(ds.id, ds.name)}
                                    disabled={deleting[ds.id]}
                                    style={{ color: 'var(--danger)', borderColor: 'var(--danger-border)' }}
                                >
                                    {deleting[ds.id] ? '⏳ Apagando...' : '🗑️ Apagar Dados'}
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Active Jobs */}
            <div className="card">
                <div className="card-header">
                    <span className="card-title">📋 Importações ({jobs.length})</span>
                    <button className="btn btn-secondary btn-sm" onClick={refreshJobsAndDatasets}>🔄 Atualizar</button>
                </div>

                {jobs.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)', fontSize: 13 }}>
                        Nenhuma importação realizada ainda. Selecione uma fonte acima para começar.
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {jobs.map((job) => (
                            <div
                                key={job.id}
                                style={{
                                    background: 'var(--bg-primary)',
                                    border: '1px solid var(--border-color)',
                                    borderRadius: 10,
                                    padding: 14,
                                }}
                            >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                    <div style={{ fontWeight: 600, fontSize: 14 }}>{job.source}</div>
                                    {getStatusBadge(job.status)}
                                </div>

                                {job.message && (
                                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                                        {job.message}
                                    </div>
                                )}

                                {job.currentFile && job.status !== 'completed' && (
                                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
                                        📄 {job.currentFile}
                                    </div>
                                )}

                                {/* Progress bar */}
                                {job.totalRecords > 0 && (
                                    <div style={{
                                        height: 6,
                                        background: 'var(--border-color)',
                                        borderRadius: 3,
                                        marginBottom: 8,
                                        overflow: 'hidden',
                                    }}>
                                        <div
                                            style={{
                                                height: '100%',
                                                width: `${getProgress(job)}%`,
                                                background: job.status === 'failed' ? 'var(--danger)' : 'var(--accent-primary)',
                                                borderRadius: 3,
                                                transition: 'width 0.3s ease',
                                            }}
                                        />
                                    </div>
                                )}

                                <div style={{ display: 'flex', gap: 16, fontSize: 11, color: 'var(--text-muted)' }}>
                                    <span>📊 {job.processedRecords.toLocaleString()} registros</span>
                                    <span>🔹 {job.entitiesCreated.toLocaleString()} entidades</span>
                                    <span>🔗 {job.relationshipsCreated.toLocaleString()} relações</span>
                                    {job.errors.length > 0 && (
                                        <span style={{ color: 'var(--danger)' }}>⚠️ {job.errors.length} erros</span>
                                    )}
                                </div>

                                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>
                                    Início: {new Date(job.startedAt).toLocaleString('pt-BR')}
                                    {job.completedAt && ` · Fim: ${new Date(job.completedAt).toLocaleString('pt-BR')}`}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default ImportDashboard;
