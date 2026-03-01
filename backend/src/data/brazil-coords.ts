/**
 * Brazilian state capitals and major cities coordinates.
 * Used to geolocate MUNICIPIO/CIDADE/ESTADO entities on the map.
 */

export interface CityCoord {
    lat: number;
    lng: number;
}

/**
 * Lookup: normalized city/state name → coordinates.
 * Keys are UPPERCASE, no accents.
 */
export const BRAZIL_COORDS: Record<string, CityCoord> = {
    // State capitals
    "RIO BRANCO": { lat: -9.9754, lng: -67.8249 },
    "MACEIO": { lat: -9.6658, lng: -35.7353 },
    "MACAPA": { lat: 0.0349, lng: -51.0694 },
    "MANAUS": { lat: -3.1190, lng: -60.0217 },
    "SALVADOR": { lat: -12.9714, lng: -38.5124 },
    "FORTALEZA": { lat: -3.7172, lng: -38.5433 },
    "BRASILIA": { lat: -15.7975, lng: -47.8919 },
    "VITORIA": { lat: -20.3155, lng: -40.3128 },
    "GOIANIA": { lat: -16.6869, lng: -49.2648 },
    "SAO LUIS": { lat: -2.5297, lng: -44.2825 },
    "CUIABA": { lat: -15.6014, lng: -56.0979 },
    "CAMPO GRANDE": { lat: -20.4697, lng: -54.6201 },
    "BELO HORIZONTE": { lat: -19.9167, lng: -43.9345 },
    "BELEM": { lat: -1.4558, lng: -48.5024 },
    "JOAO PESSOA": { lat: -7.1195, lng: -34.8450 },
    "CURITIBA": { lat: -25.4284, lng: -49.2733 },
    "RECIFE": { lat: -8.0476, lng: -34.8770 },
    "TERESINA": { lat: -5.0892, lng: -42.8019 },
    "RIO DE JANEIRO": { lat: -22.9068, lng: -43.1729 },
    "NATAL": { lat: -5.7945, lng: -35.2110 },
    "PORTO ALEGRE": { lat: -30.0346, lng: -51.2177 },
    "PORTO VELHO": { lat: -8.7612, lng: -63.9004 },
    "BOA VISTA": { lat: 2.8195, lng: -60.6714 },
    "FLORIANOPOLIS": { lat: -27.5954, lng: -48.5480 },
    "SAO PAULO": { lat: -23.5505, lng: -46.6333 },
    "ARACAJU": { lat: -10.9091, lng: -37.0677 },
    "PALMAS": { lat: -10.1689, lng: -48.3317 },

    // States (UF names)
    "ACRE": { lat: -9.9754, lng: -67.8249 },
    "ALAGOAS": { lat: -9.6658, lng: -35.7353 },
    "AMAPA": { lat: 0.0349, lng: -51.0694 },
    "AMAZONAS": { lat: -3.1190, lng: -60.0217 },
    "BAHIA": { lat: -12.9714, lng: -38.5124 },
    "CEARA": { lat: -3.7172, lng: -38.5433 },
    "DISTRITO FEDERAL": { lat: -15.7975, lng: -47.8919 },
    "ESPIRITO SANTO": { lat: -20.3155, lng: -40.3128 },
    "GOIAS": { lat: -16.6869, lng: -49.2648 },
    "MARANHAO": { lat: -2.5297, lng: -44.2825 },
    "MATO GROSSO": { lat: -15.6014, lng: -56.0979 },
    "MATO GROSSO DO SUL": { lat: -20.4697, lng: -54.6201 },
    "MINAS GERAIS": { lat: -19.9167, lng: -43.9345 },
    "PARA": { lat: -1.4558, lng: -48.5024 },
    "PARAIBA": { lat: -7.1195, lng: -34.8450 },
    "PARANA": { lat: -25.4284, lng: -49.2733 },
    "PERNAMBUCO": { lat: -8.0476, lng: -34.8770 },
    "PIAUI": { lat: -5.0892, lng: -42.8019 },
    "RIO DE JANEIRO (ESTADO)": { lat: -22.9068, lng: -43.1729 },
    "RIO GRANDE DO NORTE": { lat: -5.7945, lng: -35.2110 },
    "RIO GRANDE DO SUL": { lat: -30.0346, lng: -51.2177 },
    "RONDONIA": { lat: -8.7612, lng: -63.9004 },
    "RORAIMA": { lat: 2.8195, lng: -60.6714 },
    "SANTA CATARINA": { lat: -27.5954, lng: -48.5480 },
    "SAO PAULO (ESTADO)": { lat: -23.5505, lng: -46.6333 },
    "SERGIPE": { lat: -10.9091, lng: -37.0677 },
    "TOCANTINS": { lat: -10.1689, lng: -48.3317 },

    // Major cities (top ~50 by population)
    "GUARULHOS": { lat: -23.4538, lng: -46.5333 },
    "CAMPINAS": { lat: -22.9099, lng: -47.0626 },
    "OSASCO": { lat: -23.5325, lng: -46.7917 },
    "SANTO ANDRE": { lat: -23.6737, lng: -46.5432 },
    "SAO BERNARDO DO CAMPO": { lat: -23.6914, lng: -46.5646 },
    "SANTOS": { lat: -23.9608, lng: -46.3336 },
    "SOROCABA": { lat: -23.5015, lng: -47.4526 },
    "RIBEIRAO PRETO": { lat: -21.1704, lng: -47.8103 },
    "SAO JOSE DOS CAMPOS": { lat: -23.1896, lng: -45.8841 },
    "DUQUE DE CAXIAS": { lat: -22.7856, lng: -43.3117 },
    "NITEROI": { lat: -22.8833, lng: -43.1036 },
    "SAO GONCALO": { lat: -22.8269, lng: -43.0653 },
    "NOVA IGUACU": { lat: -22.7556, lng: -43.4603 },
    "CONTAGEM": { lat: -19.9322, lng: -44.0539 },
    "UBERLANDIA": { lat: -18.9186, lng: -48.2773 },
    "JUIZ DE FORA": { lat: -21.7642, lng: -43.3503 },
    "LONDRINA": { lat: -23.3045, lng: -51.1696 },
    "MARINGA": { lat: -23.4273, lng: -51.9375 },
    "JOINVILLE": { lat: -26.3045, lng: -48.8487 },
    "BLUMENAU": { lat: -26.9194, lng: -49.0661 },
    "APARECIDA DE GOIANIA": { lat: -16.8198, lng: -49.2469 },
    "ANANINDEUA": { lat: -1.3659, lng: -48.3886 },
    "CARUARU": { lat: -8.2833, lng: -35.9761 },
    "JABOATAO DOS GUARARAPES": { lat: -8.1128, lng: -35.0158 },
    "FEIRA DE SANTANA": { lat: -12.2669, lng: -38.9668 },
    "CAUCAIA": { lat: -3.7361, lng: -38.6531 },

    "CAXIAS DO SUL": { lat: -29.1681, lng: -51.1794 },
    "CANOAS": { lat: -29.9178, lng: -51.1836 },
    "PELOTAS": { lat: -31.7649, lng: -52.3371 },
};

/**
 * Try to find coordinates for a given name.
 * Normalizes by removing accents and uppercasing.
 */
export function lookupCoords(name: string): CityCoord | null {
    // Some importers format city names as "CITY - UF". Strip the "- UF" part.
    let baseName = name;
    if (name.includes(" - ")) {
        baseName = name.split(" - ")[0];
    }

    const normalized = baseName
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();

    return BRAZIL_COORDS[normalized] || null;
}
