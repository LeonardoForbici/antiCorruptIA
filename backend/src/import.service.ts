import { parse } from "csv-parse/sync";
import { createEntity, createRelationship, EntityInput, RelationshipInput } from "./graph.service";

/* ---------- Types ---------- */
export interface ImportResult {
    entitiesCreated: number;
    relationshipsCreated: number;
    errors: string[];
}

interface JsonImportData {
    entities?: EntityInput[];
    relationships?: RelationshipInput[];
}

/* ---------- JSON Import ---------- */

export async function importJson(data: JsonImportData): Promise<ImportResult> {
    const result: ImportResult = { entitiesCreated: 0, relationshipsCreated: 0, errors: [] };

    // Create entities first
    if (data.entities) {
        for (const entity of data.entities) {
            try {
                await createEntity(entity);
                result.entitiesCreated++;
            } catch (err) {
                result.errors.push(`Entity "${entity.name}": ${(err as Error).message}`);
            }
        }
    }

    // Then relationships
    if (data.relationships) {
        for (const rel of data.relationships) {
            try {
                await createRelationship(rel);
                result.relationshipsCreated++;
            } catch (err) {
                result.errors.push(`Relationship "${rel.from}→${rel.to}": ${(err as Error).message}`);
            }
        }
    }

    return result;
}

/* ---------- CSV Import ---------- */

export async function importCsv(
    csvContent: string,
    type: "entities" | "relationships"
): Promise<ImportResult> {
    const result: ImportResult = { entitiesCreated: 0, relationshipsCreated: 0, errors: [] };

    const records = parse(csvContent, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
    }) as Record<string, string>[];

    if (type === "entities") {
        for (const row of records) {
            try {
                await createEntity({
                    name: row.name || row.nome,
                    type: row.type || row.tipo || "PESSOA",
                    properties: row,
                });
                result.entitiesCreated++;
            } catch (err) {
                result.errors.push(`Row "${row.name || row.nome}": ${(err as Error).message}`);
            }
        }
    } else {
        for (const row of records) {
            try {
                await createRelationship({
                    from: row.from || row.de || row.origem,
                    to: row.to || row.para || row.destino,
                    type: row.type || row.tipo || "RELACIONADO",
                    properties: row,
                });
                result.relationshipsCreated++;
            } catch (err) {
                result.errors.push(`Row: ${(err as Error).message}`);
            }
        }
    }

    return result;
}

/* ---------- Sample Data ---------- */

export async function importSampleData(): Promise<ImportResult> {
    const sampleData: JsonImportData = {
        entities: [
            { name: "João da Silva", type: "PESSOA", properties: { cargo: "Prefeito", cidade: "Cidade Exemplo" } },
            { name: "Maria Santos", type: "PESSOA", properties: { cargo: "Secretária de Obras" } },
            { name: "Construtora ABC", type: "EMPRESA", properties: { cnpj: "12.345.678/0001-90", setor: "Construção Civil" } },
            { name: "Consultoria XYZ", type: "EMPRESA", properties: { cnpj: "98.765.432/0001-10", setor: "Consultoria" } },
            { name: "Prefeitura de Cidade Exemplo", type: "ORGAO_PUBLICO", properties: { uf: "SP" } },
            { name: "Carlos Oliveira", type: "PESSOA", properties: { cargo: "Diretor da Construtora ABC" } },
            { name: "Ana Pereira", type: "PESSOA", properties: { cargo: "Sócia da Consultoria XYZ", parentesco: "Esposa de João da Silva" } },
            { name: "Secretaria de Obras", type: "ORGAO_PUBLICO", properties: {} },
            { name: "Empresa de Engenharia DEF", type: "EMPRESA", properties: { cnpj: "11.222.333/0001-44" } },
            { name: "Pedro Mendes", type: "PESSOA", properties: { cargo: "Vereador" } },
        ],
        relationships: [
            { from: "João da Silva", to: "Prefeitura de Cidade Exemplo", type: "CHEFIA", properties: { desde: "2021" } },
            { from: "Maria Santos", to: "Secretaria de Obras", type: "DIRIGE", properties: { desde: "2021" } },
            { from: "Secretaria de Obras", to: "Prefeitura de Cidade Exemplo", type: "SUBORDINADA_A" },
            { from: "Prefeitura de Cidade Exemplo", to: "Construtora ABC", type: "CONTRATOU", properties: { valor: "R$ 15.000.000", licitação: "Dispensa nº 42/2023" } },
            { from: "Prefeitura de Cidade Exemplo", to: "Consultoria XYZ", type: "CONTRATOU", properties: { valor: "R$ 3.500.000", licitação: "Pregão nº 18/2023" } },
            { from: "Carlos Oliveira", to: "Construtora ABC", type: "DIRIGE" },
            { from: "Ana Pereira", to: "Consultoria XYZ", type: "SOCIA", properties: { participação: "60%" } },
            { from: "João da Silva", to: "Ana Pereira", type: "PARENTE", properties: { grau: "Cônjuge" } },
            { from: "João da Silva", to: "Carlos Oliveira", type: "DOACAO_CAMPANHA", properties: { valor: "R$ 50.000", eleição: "2020" } },
            { from: "Maria Santos", to: "Construtora ABC", type: "EX_FUNCIONARIA", properties: { período: "2015-2020" } },
            { from: "Pedro Mendes", to: "Empresa de Engenharia DEF", type: "SOCIO", properties: { participação: "30%" } },
            { from: "Prefeitura de Cidade Exemplo", to: "Empresa de Engenharia DEF", type: "CONTRATOU", properties: { valor: "R$ 8.000.000", licitação: "Tomada de Preços nº 7/2023" } },
        ],
    };

    return importJson(sampleData);
}
