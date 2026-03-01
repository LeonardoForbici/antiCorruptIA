/* ===== Shared TypeScript Interfaces ===== */

export interface GraphNode {
    id: string;
    label: string;
    type: string;
    properties: Record<string, unknown>;
}

export interface GraphEdge {
    id: string;
    source: string;
    target: string;
    type: string;
    properties: Record<string, unknown>;
}

export interface GraphData {
    nodes: GraphNode[];
    edges: GraphEdge[];
}

export interface AnalysisResult {
    entity: string;
    relationships: Array<{
        type: string;
        target: string;
        details?: string;
    }>;
    analysis: {
        risk_score?: number;
        risk_level?: string;
        summary?: string;
        red_flags?: string[];
        recommendations?: string[];
        raw?: string;
    };
}

export interface StatsData {
    entities: number;
    relationships: number;
}

export interface ImportResult {
    entitiesCreated: number;
    relationshipsCreated: number;
    errors: string[];
}

export interface HealthStatus {
    status: string;
    neo4j: boolean;
    ollama: boolean;
}

export interface EntityInput {
    name: string;
    type: string;
    properties?: Record<string, unknown>;
}

export interface RelationshipInput {
    from: string;
    to: string;
    type: string;
    properties?: Record<string, unknown>;
}

export type EntityType = 'PESSOA' | 'EMPRESA' | 'ORGAO_PUBLICO' | 'CARGO' | 'CANDIDATO' | 'LICITACAO' | 'CONTRATO' | 'EMENDA' | 'SANCAO';

export const ENTITY_TYPES: EntityType[] = ['PESSOA', 'EMPRESA', 'ORGAO_PUBLICO', 'CARGO', 'CANDIDATO', 'LICITACAO', 'CONTRATO', 'EMENDA', 'SANCAO'];

export const RELATIONSHIP_TYPES = [
    'CHEFIA',
    'DIRIGE',
    'CONTRATOU',
    'SOCIA',
    'SOCIO',
    'PARENTE',
    'DOACAO_CAMPANHA',
    'EX_FUNCIONARIO',
    'EX_FUNCIONARIA',
    'SUBORDINADA_A',
    'TRABALHA_EM',
    'OWNS',
    'WORKS_FOR',
    'RELATED_TO',
    'RECEIVES_PAYMENT',
    'CONTRACTED_BY',
    'LOCATED_IN',
    'IN_STATE',
    'MEMBER_OF',
    'PAYS',
    'VENCEU',
    'REALIZOU',
    'ENVIOU',
    'DESTINADA_A',
    'SOFREU',
];

export const ENTITY_TYPE_LABELS: Record<string, string> = {
    PESSOA: 'Pessoa',
    EMPRESA: 'Empresa',
    ORGAO_PUBLICO: 'Órgão Público',
    CARGO: 'Cargo',
    CANDIDATO: 'Candidato',
    LICITACAO: 'Licitação',
    CONTRATO: 'Contrato',
    EMENDA: 'Emenda Parlamentar',
    SANCAO: 'Sanção',
    ESTADO: 'Estado',
    CIDADE: 'Cidade',
    PARTIDO: 'Partido',
};

export function getEntityColor(type: string): string {
    switch (type) {
        case 'PESSOA': return '#3b82f6';
        case 'EMPRESA': return '#10b981';
        case 'ORGAO_PUBLICO': return '#f59e0b';
        case 'CARGO': return '#8b5cf6';
        case 'CANDIDATO': return '#d946ef';
        case 'LICITACAO': return '#6366f1';
        case 'CONTRATO': return '#3f3f46';
        case 'EMENDA': return '#ec4899';
        case 'SANCAO': return '#dc2626';
        case 'ESTADO': return '#ef4444';
        case 'CIDADE': return '#14b8a6';
        case 'PARTIDO': return '#f97316';
        default: return '#6b7280';
    }
}

export function getRiskColor(score: number): string {
    if (score >= 75) return '#ef4444';
    if (score >= 50) return '#f59e0b';
    if (score >= 25) return '#3b82f6';
    return '#10b981';
}

export function getRiskBadgeClass(level?: string): string {
    switch (level?.toUpperCase()) {
        case 'CRÍTICO':
        case 'CRITICAL': return 'badge-critical';
        case 'ALTO':
        case 'HIGH': return 'badge-high';
        case 'MÉDIO':
        case 'MEDIUM': return 'badge-medium';
        default: return 'badge-low';
    }
}

/* ===== Ingestion Job Types ===== */

export interface JobProgress {
    id: string;
    source: string;
    status: 'queued' | 'downloading' | 'extracting' | 'processing' | 'completed' | 'failed';
    totalRecords: number;
    processedRecords: number;
    entitiesCreated: number;
    relationshipsCreated: number;
    errors: string[];
    startedAt: string;
    completedAt?: string;
    currentFile?: string;
    message?: string;
}

export interface LocalDataset {
    id: string;
    name: string;
    exists: boolean;
    sizeBytes: number;
    fileCount: number;
    lastModified: string | null;
}

export interface SuspiciousPattern {
    type: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    description: string;
    entities: string[];
    details: Record<string, unknown>;
}

export interface SuspiciousReport {
    totalPatterns: number;
    patterns: SuspiciousPattern[];
    scannedAt: string;
}

export function getSeverityColor(severity: string): string {
    switch (severity) {
        case 'CRITICAL': return '#ef4444';
        case 'HIGH': return '#f97316';
        case 'MEDIUM': return '#f59e0b';
        case 'LOW': return '#10b981';
        default: return '#6b7280';
    }
}

export function getPatternTypeLabel(type: string): string {
    const map: Record<string, string> = {
        GOV_MONEY_TO_OWNER: '💰 Dinheiro Público → Proprietário',
        CIRCULAR_OWNERSHIP: '🔄 Propriedade Circular',
        SHARED_ADDRESS: '📍 Endereço Compartilhado',
        FAMILY_CONNECTION: '👨‍👩‍👧 Conexão Familiar',
        CONFLICT_OF_INTEREST: '⚠️ Conflito de Interesses',
    };
    return map[type] || type;
}
