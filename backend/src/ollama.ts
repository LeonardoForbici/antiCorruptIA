import dotenv from "dotenv";
dotenv.config();

const BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const MODEL = process.env.OLLAMA_MODEL || "llama3.1";

interface OllamaResponse {
    model: string;
    response: string;
    done: boolean;
}

/**
 * Sends a prompt to the local Ollama instance and returns the full text response.
 */
export async function queryOllama(prompt: string): Promise<string> {
    try {
        const res = await fetch(`${BASE_URL}/api/generate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                model: MODEL,
                prompt,
                stream: false,
                options: { temperature: 0.3, num_predict: 2048 },
            }),
        });

        if (!res.ok) {
            throw new Error(`Ollama responded with status ${res.status}`);
        }

        const data = (await res.json()) as OllamaResponse;
        return data.response;
    } catch (err) {
        console.error("[Ollama] Error querying model:", (err as Error).message);
        throw err;
    }
}

/**
 * Checks if Ollama is reachable.
 */
export async function checkOllama(): Promise<boolean> {
    try {
        const res = await fetch(`${BASE_URL}/api/tags`);
        return res.ok;
    } catch {
        return false;
    }
}

/**
 * Builds the analysis prompt for corruption risk assessment.
 */
export function buildAnalysisPrompt(
    entityName: string,
    relationships: Array<{ type: string; target: string; details?: string }>
): string {
    const relDesc = relationships
        .map((r) => `- ${r.type} → ${r.target}${r.details ? ` (${r.details})` : ""}`)
        .join("\n");

    return `Você é um analista de integridade pública. Analise a seguinte entidade e suas relações para identificar possíveis padrões de corrupção ou conflito de interesses.

Entidade: ${entityName}

Relações:
${relDesc || "(nenhuma relação encontrada)"}

Responda em JSON com o seguinte formato:
{
  "risk_score": <número de 0 a 100>,
  "risk_level": "<BAIXO | MÉDIO | ALTO | CRÍTICO>",
  "summary": "<resumo em português da análise>",
  "red_flags": ["<lista de pontos suspeitos encontrados>"],
  "recommendations": ["<lista de recomendações>"]
}

Responda APENAS o JSON, sem texto adicional.`;
}
