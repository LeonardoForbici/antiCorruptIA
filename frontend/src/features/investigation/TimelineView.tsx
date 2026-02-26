import React, { useEffect, useState } from 'react';

interface TimelineEvent {
    type: string;
    entity: string;
    entityType: string;
    date: string;
    direction: string;
    details: Record<string, unknown>;
}

interface TimelineViewProps {
    entityId: string;
    entityName: string;
}

const TYPE_ICONS: Record<string, string> = {
    OWNS: '🏢', SOCIA: '🤝', SOCIO: '🤝',
    WORKS_FOR: '💼', CHEFIA: '👔', DIRIGE: '🎯',
    PAYS: '💰', CONTRATOU: '📄',
    MEMBER_OF: '🗳️', LOCATED_IN: '📍', IN_STATE: '🗺️',
    PARENTE: '👨‍👩‍👧', DOACAO_CAMPANHA: '💸',
    EX_FUNCIONARIO: '📋', EX_FUNCIONARIA: '📋',
};

const TimelineView: React.FC<TimelineViewProps> = ({ entityId, entityName }) => {
    const [events, setEvents] = useState<TimelineEvent[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchTimeline = async () => {
            setLoading(true);
            try {
                const res = await fetch(`/api/entity/${encodeURIComponent(entityId)}/timeline`);
                if (res.ok) {
                    setEvents(await res.json());
                }
            } catch {
                // silent
            } finally {
                setLoading(false);
            }
        };
        if (entityId) fetchTimeline();
    }, [entityId]);

    if (loading) {
        return (
            <div className="loading-overlay" style={{ padding: 24 }}>
                <div className="spinner" /> Carregando timeline...
            </div>
        );
    }

    if (events.length === 0) {
        return (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                Nenhum evento encontrado para {entityName}
            </div>
        );
    }

    return (
        <div style={{ padding: '12px 16px', overflowY: 'auto', height: '100%' }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 12, color: 'var(--text-secondary)' }}>
                📅 Timeline — {entityName}
            </div>
            <div style={{ position: 'relative', paddingLeft: 24 }}>
                {/* Vertical line */}
                <div style={{
                    position: 'absolute', left: 7, top: 0, bottom: 0, width: 2,
                    background: 'var(--border-color)',
                }} />

                {events.map((event, i) => (
                    <div key={i} style={{
                        position: 'relative', marginBottom: 16, paddingBottom: 4,
                    }}>
                        {/* Dot */}
                        <div style={{
                            position: 'absolute', left: -21, top: 4, width: 12, height: 12,
                            borderRadius: '50%', background: 'var(--accent-primary)',
                            border: '2px solid var(--bg-primary)',
                        }} />

                        <div style={{
                            background: 'var(--bg-card)', border: '1px solid var(--border-color)',
                            borderRadius: 10, padding: '10px 14px',
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                                <span style={{ fontSize: 16 }}>
                                    {TYPE_ICONS[event.type] || '🔗'}
                                </span>
                                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                                    {event.type}
                                </span>
                                <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 'auto' }}>
                                    {event.date !== 'N/A' ? event.date : ''}
                                </span>
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                                {event.direction === 'outgoing' ? '→' : '←'} {event.entity}
                                <span className="badge badge-type" style={{ marginLeft: 8, fontSize: 9 }}>
                                    {event.entityType}
                                </span>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default TimelineView;
