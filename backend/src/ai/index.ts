/**
 * AI module entry point.
 * Exports a singleton OllamaService and re-exports client utilities.
 */

import { OllamaService } from "./ollama.service";

// Re-export service and types
export { OllamaService } from "./ollama.service";
export type {
    EntityAnalysisInput,
    RelationshipInput,
    EntityAnalysisResult,
    EntityMatchResult,
    CypherQueryResult,
    NormalizedEntity,
    RelationshipAnalysisResult,
} from "./ollama.service";

// Re-export client utilities
export {
    ollamaGenerate,
    ollamaHealthCheck,
    isOllamaOnline,
    listModels,
    extractJson,
} from "./ollama.client";

/**
 * Singleton service instance for use across the application.
 */
export const aiService = new OllamaService();
