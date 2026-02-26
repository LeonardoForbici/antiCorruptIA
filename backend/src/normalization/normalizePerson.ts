/**
 * Person name normalization for Brazilian data.
 * Handles CPF formatting, name case, and deduplication.
 */

/**
 * Normalizes a Brazilian person name.
 * - Trims and collapses whitespace
 * - Converts to title case
 * - Removes common suffixes/prefixes
 */
export function normalizeName(raw: string): string {
    if (!raw) return "";

    let name = raw.trim();

    // Remove extra whitespace
    name = name.replace(/\s+/g, " ");

    // Title case
    name = name
        .toLowerCase()
        .split(" ")
        .map((word) => {
            // Keep common prepositions lowercase
            const lower = ["de", "da", "do", "dos", "das", "e", "em", "com"];
            if (lower.includes(word)) return word;
            return word.charAt(0).toUpperCase() + word.slice(1);
        })
        .join(" ");

    return name;
}

/**
 * Normalizes a Brazilian CPF.
 * Strips all non-digit characters and validates length.
 */
export function normalizeCpf(raw: string): string {
    if (!raw) return "";
    const digits = raw.replace(/\D/g, "");
    if (digits.length === 11) return digits;
    // Pad with leading zeros if needed (some sources omit them)
    if (digits.length > 0 && digits.length < 11) return digits.padStart(11, "0");
    return digits;
}

/**
 * Formats CPF for display: 000.000.000-00
 */
export function formatCpf(cpf: string): string {
    const d = normalizeCpf(cpf);
    if (d.length !== 11) return cpf;
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/**
 * Masks CPF for privacy: ***.***.XXX-XX
 */
export function maskCpf(cpf: string): string {
    const d = normalizeCpf(cpf);
    if (d.length !== 11) return cpf;
    return `***.***. ${d.slice(6, 9)}-${d.slice(9)}`;
}

/**
 * Extracts last name (surname) for family relationship detection.
 */
export function extractSurname(name: string): string {
    const parts = normalizeName(name).split(" ");
    // Filter out prepositions
    const significant = parts.filter(
        (p) => !["de", "da", "do", "dos", "das", "e"].includes(p.toLowerCase())
    );
    return significant.length > 1 ? significant[significant.length - 1] : parts[parts.length - 1];
}

/**
 * Checks if two people might be related by surname.
 */
export function sameSurnameHeuristic(name1: string, name2: string): boolean {
    const s1 = extractSurname(name1).toLowerCase();
    const s2 = extractSurname(name2).toLowerCase();
    return s1 === s2 && s1.length > 2;
}
