import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Popup, CircleMarker } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

// Fix Leaflet default marker icon issue with bundlers
// @ts-ignore
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
    iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

interface MapEntity {
    id: string;
    name: string;
    type: string;
    lat: number;
    lng: number;
    risk_score: number | null;
}

interface MapViewProps {
    onSelectEntity?: (name: string) => void;
}

const TYPE_COLORS: Record<string, string> = {
    PESSOA: '#3b82f6',
    EMPRESA: '#10b981',
    ORGAO_PUBLICO: '#f59e0b',
    CIDADE: '#14b8a6',
    ESTADO: '#ef4444',
    PARTIDO: '#f97316',
};

const MapView: React.FC<MapViewProps> = ({ onSelectEntity }) => {
    const [entities, setEntities] = useState<MapEntity[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchEntities = async () => {
            setLoading(true);
            try {
                const res = await fetch('/api/map/entities');
                if (res.ok) {
                    const data = await res.json();
                    setEntities(data);
                }
            } catch {
                // silent
            } finally {
                setLoading(false);
            }
        };
        fetchEntities();
    }, []);

    const getRiskRadius = (score: number | null): number => {
        if (score === null) return 6;
        if (score >= 75) return 14;
        if (score >= 50) return 11;
        if (score >= 25) return 8;
        return 6;
    };

    const getRiskOpacity = (score: number | null): number => {
        if (score === null) return 0.5;
        if (score >= 50) return 0.9;
        return 0.6;
    };

    // Brazil center
    const center: [number, number] = [-15.77972, -47.92972];

    return (
        <div style={{ width: '100%', height: '100%', position: 'relative' }}>
            {loading && (
                <div style={{
                    position: 'absolute', inset: 0, display: 'flex',
                    alignItems: 'center', justifyContent: 'center', zIndex: 1000,
                    background: 'rgba(10,14,26,0.7)',
                }}>
                    <div className="spinner" style={{ width: 32, height: 32 }} />
                </div>
            )}

            <MapContainer
                center={center}
                zoom={4}
                style={{ width: '100%', height: '100%', borderRadius: 12 }}
                attributionControl={false}
            >
                <TileLayer
                    url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                />

                {entities.map((entity) => (
                    <CircleMarker
                        key={entity.id}
                        center={[entity.lat, entity.lng]}
                        radius={getRiskRadius(entity.risk_score)}
                        pathOptions={{
                            color: TYPE_COLORS[entity.type] || '#6b7280',
                            fillColor: entity.risk_score && entity.risk_score >= 50
                                ? '#ef4444'
                                : TYPE_COLORS[entity.type] || '#6b7280',
                            fillOpacity: getRiskOpacity(entity.risk_score),
                            weight: 2,
                        }}
                        eventHandlers={{
                            click: () => onSelectEntity?.(entity.name),
                        }}
                    >
                        <Popup>
                            <div style={{ fontFamily: 'Inter, sans-serif', minWidth: 180 }}>
                                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>
                                    {entity.name}
                                </div>
                                <div style={{ fontSize: 11, color: '#6b7280' }}>
                                    Tipo: {entity.type}
                                </div>
                                {entity.risk_score !== null && (
                                    <div style={{
                                        fontSize: 11, marginTop: 4,
                                        color: entity.risk_score >= 50 ? '#ef4444' : '#10b981',
                                    }}>
                                        Risco: {entity.risk_score}/100
                                    </div>
                                )}
                            </div>
                        </Popup>
                    </CircleMarker>
                ))}
            </MapContainer>

            {/* Map info overlay */}
            <div style={{
                position: 'absolute', bottom: 8, left: 8, zIndex: 1000,
                background: 'rgba(10,14,26,0.9)', padding: '6px 12px', borderRadius: 8,
                fontSize: 11, color: 'var(--text-muted)', border: '1px solid var(--border-color)',
            }}>
                📍 {entities.length} entidades georreferenciadas
            </div>
        </div>
    );
};

export default MapView;
