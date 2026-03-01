/**
 * Global string normalization for Portal da Transparência data.
 *
 * Handles Windows-1252 / ANSI encoding artifacts commonly found
 * in Brazilian government CSV exports, plus general cleanup.
 */

/**
 * Mapping of common Windows-1252 mojibake sequences to correct UTF-8 characters.
 * These appear when Win-1252 bytes are mis-decoded as UTF-8.
 */
const WIN1252_FIXES: Array<[RegExp, string]> = [
    [/Ã£/g, "ã"], [/Ã¡/g, "á"], [/Ã¢/g, "â"], [/Ã /g, "à"],
    [/Ã©/g, "é"], [/Ãª/g, "ê"], [/Ã­/g, "í"], [/Ã³/g, "ó"],
    [/Ã´/g, "ô"], [/Ãº/g, "ú"], [/Ã§/g, "ç"], [/Ã±/g, "ñ"],
    [/Ã£o/g, "ão"], [/Ã§Ã£o/g, "ção"], [/Ãµ/g, "õ"],
    [/Ã‰/g, "É"], [/Ã"/g, "Ó"], [/Ãš/g, "Ú"], [/Ã/g, "Á"],
    [/Ã‡/g, "Ç"], [/Ã‚/g, "Â"], [/Ãƒ/g, "Ã"],
    [/\u0000/g, ""],  // Null bytes
    [/\uFFFD/g, ""],  // Unicode replacement character
];

/**
 * Clean a string from Portal da Transparência CSV data.
 *
 * - Fixes Windows-1252 mojibake artifacts
 * - Strips null bytes and Unicode replacement characters
 * - Collapses multiple whitespace to single space
 * - Trims leading/trailing whitespace
 * - Removes non-printable control characters
 *
 * @param raw - The raw string from the CSV
 * @returns Cleaned UTF-8 string
 */
export function cleanPortalString(raw: string): string {
    if (!raw) return "";

    let s = raw;

    // Fix mojibake
    for (const [pattern, replacement] of WIN1252_FIXES) {
        s = s.replace(pattern, replacement);
    }

    // Remove control characters (except newline/tab)
    s = s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");

    // Collapse whitespace and trim
    s = s.replace(/\s+/g, " ").trim();

    return s;
}

/**
 * Normalize an organ name for consistent matching.
 * Government organ names in the Portal come in many formats:
 * "MINISTERIO DA SAUDE", "Ministério da Saúde", "MIN. DA SAUDE", etc.
 *
 * This function:
 * - Cleans Win-1252 artifacts
 * - Uppercases for matching
 * - Normalizes common abbreviations
 */
export function normalizeOrgaoName(raw: string): string {
    if (!raw) return "";

    let name = cleanPortalString(raw).toUpperCase();

    // Expand common abbreviations
    name = name
        .replace(/\bMIN\.\s*/g, "MINISTERIO ")
        .replace(/\bSEC\.\s*/g, "SECRETARIA ")
        .replace(/\bDEP\.\s*/g, "DEPARTAMENTO ")
        .replace(/\bSUP\.\s*/g, "SUPERINTENDENCIA ")
        .replace(/\bCOORD\.\s*/g, "COORDENACAO ")
        .replace(/\bGER\.\s*/g, "GERENCIA ")
        .replace(/\bFUND\.\s*/g, "FUNDACAO ")
        .replace(/\bINST\.\s*/g, "INSTITUTO ")
        .replace(/\bUNIV\.\s*/g, "UNIVERSIDADE ");

    // Remove accents for matching (keep original for display)
    name = name
        .replace(/[ÁÀÂÃ]/g, "A")
        .replace(/[ÉÊ]/g, "E")
        .replace(/[ÍÎ]/g, "I")
        .replace(/[ÓÔÕ]/g, "O")
        .replace(/[ÚÛ]/g, "U")
        .replace(/Ç/g, "C")
        .replace(/Ñ/g, "N");

    return name.replace(/\s+/g, " ").trim();
}

/**
 * Parse a Brazilian currency string to a number.
 * Handles formats like: "1.234.567,89" → 1234567.89
 */
export function parseBRL(raw: string): number {
    if (!raw) return 0;
    const cleaned = raw.replace(/\./g, "").replace(",", ".").trim();
    const n = parseFloat(cleaned);
    return isNaN(n) ? 0 : n;
}
