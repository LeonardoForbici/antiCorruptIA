import { join } from "path";
import { existsSync, readdirSync, statSync, rmSync } from "fs";

const DATA_BASE_DIR = process.env.DATA_DIR || join(process.cwd(), "data");

export interface LocalDataset {
    id: string;
    name: string;
    exists: boolean;
    sizeBytes: number;
    fileCount: number;
    lastModified: string | null;
}

const SOURCES = [
    { id: "ibge", name: "IBGE", folder: "ibge" },
    { id: "cnpj", name: "CNPJ", folder: "cnpj" },
    { id: "transparencia", name: "Portal da Transparência", folder: "transparencia" },
    { id: "tse", name: "TSE", folder: "tse" },
];

function getFolderStats(dirPath: string): { size: number; count: number; lastMod: Date | null } {
    if (!existsSync(dirPath)) return { size: 0, count: 0, lastMod: null };

    let size = 0;
    let count = 0;
    let lastMod: Date | null = null;

    const files = readdirSync(dirPath);
    for (const file of files) {
        const filePath = join(dirPath, file);
        const stats = statSync(filePath);
        if (stats.isFile()) {
            size += stats.size;
            count += 1;
            if (!lastMod || stats.mtime > lastMod) {
                lastMod = stats.mtime;
            }
        } else if (stats.isDirectory()) {
            const nested = getFolderStats(filePath);
            size += nested.size;
            count += nested.count;
            if (nested.lastMod && (!lastMod || nested.lastMod > lastMod)) {
                lastMod = nested.lastMod;
            }
        }
    }

    return { size, count, lastMod };
}

export function getLocalDatasets(): LocalDataset[] {
    return SOURCES.map((src) => {
        const dirPath = join(DATA_BASE_DIR, src.folder);
        const stats = getFolderStats(dirPath);
        return {
            id: src.id,
            name: src.name,
            exists: stats.count > 0,
            sizeBytes: stats.size,
            fileCount: stats.count,
            lastModified: stats.lastMod ? stats.lastMod.toISOString() : null,
        };
    });
}

export function deleteLocalDataset(id: string): { success: boolean; message: string } {
    const src = SOURCES.find((s) => s.id === id);
    if (!src) throw new Error("Dataset não encontrado");

    const dirPath = join(DATA_BASE_DIR, src.folder);
    if (existsSync(dirPath)) {
        try {
            rmSync(dirPath, { recursive: true, force: true });
            return { success: true, message: `Dados do ${src.name} excluídos com sucesso.` };
        } catch (err) {
            throw new Error(`Erro ao excluir pasta: ${(err as Error).message}`);
        }
    }
    return { success: true, message: "Pasta não existia." };
}
