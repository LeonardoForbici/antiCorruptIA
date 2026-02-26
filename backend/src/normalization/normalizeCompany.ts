/**
 * Company name and CNPJ normalization for Brazilian data.
 */

/**
 * Normalizes a CNPJ: strips non-digits, pads to 14 digits.
 */
export function normalizeCnpj(raw: string): string {
    if (!raw) return "";
    const digits = raw.replace(/\D/g, "");
    if (digits.length <= 14) return digits.padStart(14, "0");
    return digits.slice(0, 14);
}

/**
 * Formats CNPJ for display: 00.000.000/0000-00
 */
export function formatCnpj(cnpj: string): string {
    const d = normalizeCnpj(cnpj);
    if (d.length !== 14) return cnpj;
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/**
 * Returns the root CNPJ (first 8 digits) — identifies the same company group.
 */
export function cnpjRoot(cnpj: string): string {
    return normalizeCnpj(cnpj).slice(0, 8);
}

/**
 * Normalizes a company name.
 * - Trims, collapses whitespace
 * - Upper case for consistency (Receita Federal convention)
 * - Removes common suffixes
 */
export function normalizeCompanyName(raw: string): string {
    if (!raw) return "";

    let name = raw.trim().replace(/\s+/g, " ");

    // Upper case for matching
    name = name.toUpperCase();

    // Remove common legal entity suffixes for matching
    name = name
        .replace(/\s*(LTDA\.?|S\.?A\.?|ME\.?|EPP\.?|EIRELI\.?|S\/S|S\/A)\s*$/i, "")
        .trim();

    return name;
}

/**
 * Returns a display-friendly version of the company name (Title Case).
 */
export function companyDisplayName(raw: string): string {
    if (!raw) return "";
    return raw
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase()
        .split(" ")
        .map((word) => {
            const lower = ["de", "da", "do", "dos", "das", "e", "em", "com", "s/a", "ltda"];
            if (lower.includes(word)) return word.toUpperCase() === "S/A" ? "S/A" : word;
            return word.charAt(0).toUpperCase() + word.slice(1);
        })
        .join(" ");
}

/**
 * Maps Receita Federal natureza jurídica codes to readable labels.
 */
export function naturezaJuridicaLabel(code: string): string {
    const map: Record<string, string> = {
        "2011": "Empresa Pública",
        "2038": "Sociedade de Economia Mista",
        "2046": "Sociedade Anônima Aberta",
        "2054": "Sociedade Anônima Fechada",
        "2062": "Sociedade Empresária Limitada",
        "2070": "Sociedade Empresária em Nome Coletivo",
        "2127": "Sociedade Simples Pura",
        "2135": "Sociedade Simples Limitada",
        "2143": "Cooperativa",
        "2232": "EIRELI",
        "2305": "Empresário (Individual)",
        "3999": "Associação Privada",
        "3069": "Fundação Privada",
        "1015": "Órgão Público Fed. Exec.",
        "1023": "Órgão Público Fed. Leg.",
        "1031": "Órgão Público Fed. Jud.",
        "1040": "Órgão Público Est. Exec.",
        "1058": "Órgão Público Est. Leg.",
        "1066": "Órgão Público Est. Jud.",
        "1074": "Órgão Público Mun. Exec.",
        "1082": "Órgão Público Mun. Leg.",
        "1104": "Autarquia Federal",
        "1112": "Autarquia Estadual",
        "1120": "Autarquia Municipal",
        "1139": "Fundação Pública Fed.",
        "1147": "Fundação Pública Est.",
        "1155": "Fundação Pública Mun.",
    };
    return map[code] || `Cod. ${code}`;
}
