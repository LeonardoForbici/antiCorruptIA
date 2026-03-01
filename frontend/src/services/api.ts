import axios from 'axios';
import type {
    GraphData,
    AnalysisResult,
    StatsData,
    ImportResult,
    HealthStatus,
    EntityInput,
    RelationshipInput,
    GraphNode,
    JobProgress,
    SuspiciousReport,
    LocalDataset,
} from '../types';

const api = axios.create({
    baseURL: '/api',
    timeout: 300_000, // 5 min for long imports
    headers: { 'Content-Type': 'application/json' },
});

/* ---------- Health ---------- */
export async function getHealth(): Promise<HealthStatus> {
    const { data } = await api.get<HealthStatus>('/health');
    return data;
}

/* ---------- Entities ---------- */
export async function createEntity(entity: EntityInput): Promise<GraphNode> {
    const { data } = await api.post<GraphNode>('/entity', entity);
    return data;
}

export async function searchEntities(query: string): Promise<GraphNode[]> {
    const { data } = await api.get<GraphNode[]>('/search', { params: { q: query } });
    return data;
}

/* ---------- Relationships ---------- */
export async function createRelationship(rel: RelationshipInput): Promise<unknown> {
    const { data } = await api.post('/relationship', rel);
    return data;
}

/* ---------- Graph ---------- */
export async function getGraph(): Promise<GraphData> {
    const { data } = await api.get<GraphData>('/graph');
    return data;
}

/* ---------- Stats ---------- */
export async function getStats(): Promise<StatsData> {
    const { data } = await api.get<StatsData>('/stats');
    return data;
}

/* ---------- Basic Import ---------- */
export async function importJson(payload: object): Promise<ImportResult> {
    const { data } = await api.post<ImportResult>('/import/json', payload);
    return data;
}

export async function importCsv(file: File, type: 'entities' | 'relationships'): Promise<ImportResult> {
    const formData = new FormData();
    formData.append('file', file);
    const { data } = await api.post<ImportResult>(`/import/csv?type=${type}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
}

export async function importSampleData(): Promise<ImportResult> {
    const { data } = await api.post<ImportResult>('/import/sample');
    return data;
}

/* ---------- AI Analysis ---------- */
export async function analyzeEntity(entity: string): Promise<AnalysisResult> {
    const { data } = await api.post<AnalysisResult>('/analyze', { entity });
    return data;
}

/* ---------- Brazilian Data Importers ---------- */
export async function importIbge(): Promise<{ jobId: string; job: JobProgress }> {
    const { data } = await api.post('/import/ibge');
    return data;
}

export async function importCnpj(options?: {
    maxFiles?: number;
    skipDownload?: boolean;
}, file?: File): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/cnpj', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/cnpj', options || {});
    return data;
}

export async function importCnpjLocal(): Promise<{ jobId: string; job: JobProgress }> {
    const { data } = await api.post('/import/cnpj/local');
    return data;
}

export async function importTransparencia(file?: File, options?: {
    year?: number;
    month?: number;
    skipDownload?: boolean;
}): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/transparencia', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/transparencia', options || {});
    return data;
}

export async function importTse(file?: File, options?: {
    year?: number;
    skipDownload?: boolean;
}): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/tse', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/tse', options || {});
    return data;
}

export async function importLicitacoes(file?: File): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/licitacao', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/licitacao');
    return data;
}

export async function importEmendas(file?: File): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/emendas', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/emendas');
    return data;
}

export async function importSancoes(file?: File): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/sancoes', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/sancoes');
    return data;
}

export async function importBeneficios(file?: File): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/beneficios', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/beneficios');
    return data;
}

export async function importPortalTransparencia(file?: File): Promise<{ jobId: string; job: JobProgress }> {
    if (file) {
        const formData = new FormData();
        formData.append('file', file);
        const { data } = await api.post('/import/portal-transparencia', formData, {
            headers: { 'Content-Type': 'multipart/form-data' }
        });
        return data;
    }
    const { data } = await api.post('/import/portal-transparencia');
    return data;
}

/* ---------- Job Status ---------- */
export async function getImportStatus(): Promise<{ jobs: JobProgress[] }> {
    const { data } = await api.get<{ jobs: JobProgress[] }>('/import/status');
    return data;
}

export async function getJobStatus(id: string): Promise<JobProgress> {
    const { data } = await api.get<JobProgress>(`/import/status/${id}`);
    return data;
}

/* ---------- Investigation Map ---------- */
export async function fetchMapEntities(): Promise<any[]> {
    const { data } = await api.get<any[]>('/map/entities');
    return data;
}

/* ---------- City Beneficiaries ---------- */
export async function fetchCityBeneficiaries(city: string, limit = 200): Promise<{
    nodes: any[];
    edges: any[];
    summary: { city: string; totalBeneficiaries: number; totalValue: number };
}> {
    const { data } = await api.get('/search/city-beneficiaries', { params: { city, limit } });
    return data;
}

/* ---------- Local Datasets ---------- */
export async function fetchLocalDatasets(): Promise<LocalDataset[]> {
    const { data } = await api.get<LocalDataset[]>('/datasets');
    return data;
}

export async function removeLocalDataset(id: string): Promise<{ success: boolean; message: string }> {
    const { data } = await api.delete<{ success: boolean; message: string }>(`/datasets/${id}`);
    return data;
}

/* ---------- Suspicious Patterns ---------- */
export async function detectSuspiciousPatterns(): Promise<SuspiciousReport> {
    const { data } = await api.get<SuspiciousReport>('/suspicious');
    return data;
}

export async function getSuspiciousEntities(): Promise<Array<{
    name: string;
    type: string;
    risk_score: number;
    connections: number;
}>> {
    const { data } = await api.get('/suspicious/entities');
    return data;
}

export default api;
