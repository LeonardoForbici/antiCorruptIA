import React, { useState, useEffect, useCallback, useRef } from 'react';

/**
 * SystemStatusWidget — Floating widget in the corner of the screen
 * Shows: Neo4j/Ollama status, current processing tasks, response times.
 */

interface TaskStatus {
    id: string;
    label: string;
    startTime: number;
    status: 'running' | 'done' | 'error';
    elapsed?: number;
}

interface HealthStatus {
    neo4j: boolean;
    ollama: boolean;
    ollamaModels: string[];
    riskWorker: { running: boolean; analyzed: number };
}

const SystemStatusWidget: React.FC = () => {
    const [health, setHealth] = useState<HealthStatus | null>(null);
    const [tasks, setTasks] = useState<TaskStatus[]>([]);
    const [expanded, setExpanded] = useState(false);
    const [lastPing, setLastPing] = useState<number | null>(null);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // Poll health every 10 seconds
    const checkHealth = useCallback(async () => {
        const start = performance.now();
        try {
            const res = await fetch('/api/health');
            const ping = Math.round(performance.now() - start);
            setLastPing(ping);
            if (res.ok) {
                const data = await res.json();
                setHealth({
                    neo4j: data.neo4j,
                    ollama: data.ollama,
                    ollamaModels: data.ollamaModels || [],
                    riskWorker: data.riskWorker || { running: false, analyzed: 0 },
                });
            }
        } catch {
            setLastPing(null);
            setHealth(null);
        }
    }, []);

    useEffect(() => {
        checkHealth();
        intervalRef.current = setInterval(checkHealth, 10_000);
        return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
    }, [checkHealth]);

    // Update elapsed time for running tasks
    useEffect(() => {
        const timer = setInterval(() => {
            setTasks(prev => prev.map(t =>
                t.status === 'running'
                    ? { ...t, elapsed: Math.round((Date.now() - t.startTime) / 1000) }
                    : t
            ));
        }, 1000);
        return () => clearInterval(timer);
    }, []);

    // Expose addTask/removeTask globally so other components can use it
    useEffect(() => {
        (window as any).__systemStatus = {
            addTask: (id: string, label: string) => {
                setTasks(prev => [...prev.filter(t => t.id !== id), {
                    id, label, startTime: Date.now(), status: 'running',
                }]);
            },
            completeTask: (id: string) => {
                setTasks(prev => prev.map(t =>
                    t.id === id
                        ? { ...t, status: 'done' as const, elapsed: Math.round((Date.now() - t.startTime) / 1000) }
                        : t
                ));
                // Auto-remove after 5 seconds
                setTimeout(() => {
                    setTasks(prev => prev.filter(t => t.id !== id));
                }, 5000);
            },
            failTask: (id: string) => {
                setTasks(prev => prev.map(t =>
                    t.id === id ? { ...t, status: 'error' as const } : t
                ));
            },
        };
        return () => { delete (window as any).__systemStatus; };
    }, []);

    const runningTasks = tasks.filter(t => t.status === 'running');
    const isProcessing = runningTasks.length > 0;

    const formatElapsed = (s: number) => {
        if (s < 60) return `${s}s`;
        return `${Math.floor(s / 60)}m ${s % 60}s`;
    };

    // Determine overall status
    const getStatusColor = () => {
        if (!health) return '#ef4444';
        if (isProcessing) return '#f59e0b';
        if (health.neo4j && health.ollama) return '#10b981';
        if (health.neo4j) return '#3b82f6';
        return '#ef4444';
    };

    const getStatusText = () => {
        if (!health) return 'Sem conexão';
        if (isProcessing) return 'Processando...';
        if (health.neo4j && health.ollama) return 'Operacional';
        if (health.neo4j) return 'IA offline';
        return 'Serviços offline';
    };

    return (
        <div style={{
            position: 'fixed', bottom: 16, right: 16, zIndex: 9999,
            fontFamily: 'Inter, system-ui, sans-serif',
        }}>
            {/* Expanded panel */}
            {expanded && (
                <div style={{
                    background: 'rgba(15, 23, 42, 0.95)',
                    backdropFilter: 'blur(12px)',
                    border: '1px solid rgba(99, 102, 241, 0.3)',
                    borderRadius: 12, padding: 16, marginBottom: 8,
                    width: 280, boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
                    animation: 'fadeIn 0.2s ease',
                }}>
                    <div style={{
                        fontSize: 11, fontWeight: 700, color: '#94a3b8',
                        textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12,
                    }}>
                        Status do Sistema
                    </div>

                    {/* Services */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                        <StatusRow
                            label="Neo4j"
                            online={health?.neo4j ?? false}
                            detail={health?.neo4j ? 'Conectado' : 'Offline'}
                        />
                        <StatusRow
                            label="Ollama (IA)"
                            online={health?.ollama ?? false}
                            detail={health?.ollama
                                ? `${health.ollamaModels.length} modelo(s)`
                                : 'Offline'}
                        />
                        <StatusRow
                            label="Worker de Risco"
                            online={health?.riskWorker?.running ?? false}
                            detail={health?.riskWorker?.running
                                ? `${health.riskWorker.analyzed} analisados`
                                : 'Parado'}
                        />
                    </div>

                    {/* Latency */}
                    {lastPing !== null && (
                        <div style={{
                            fontSize: 10, color: '#64748b', marginBottom: 8,
                            display: 'flex', justifyContent: 'space-between',
                        }}>
                            <span>Latência API</span>
                            <span style={{
                                color: lastPing < 100 ? '#10b981' : lastPing < 500 ? '#f59e0b' : '#ef4444',
                                fontWeight: 600,
                            }}>
                                {lastPing}ms
                            </span>
                        </div>
                    )}

                    {/* Active tasks */}
                    {tasks.length > 0 && (
                        <div style={{ borderTop: '1px solid rgba(99,102,241,0.2)', paddingTop: 8 }}>
                            <div style={{
                                fontSize: 10, fontWeight: 700, color: '#94a3b8',
                                textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6,
                            }}>
                                Atividade
                            </div>
                            {tasks.map((task) => (
                                <div key={task.id} style={{
                                    display: 'flex', alignItems: 'center', gap: 8,
                                    padding: '6px 0', fontSize: 11,
                                }}>
                                    {task.status === 'running' && (
                                        <div className="spinner" style={{ width: 10, height: 10, flexShrink: 0 }} />
                                    )}
                                    {task.status === 'done' && <span>✅</span>}
                                    {task.status === 'error' && <span>❌</span>}
                                    <span style={{
                                        color: 'var(--text-primary)', flex: 1,
                                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                                    }}>
                                        {task.label}
                                    </span>
                                    {task.elapsed !== undefined && (
                                        <span style={{
                                            fontSize: 10, color: '#64748b', fontVariantNumeric: 'tabular-nums',
                                        }}>
                                            {formatElapsed(task.elapsed)}
                                        </span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    {tasks.length === 0 && (
                        <div style={{
                            fontSize: 10, color: '#64748b', textAlign: 'center',
                            padding: '4px 0', fontStyle: 'italic',
                        }}>
                            Nenhuma tarefa ativa
                        </div>
                    )}
                </div>
            )}

            {/* Floating button */}
            <button
                onClick={() => setExpanded(!expanded)}
                style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    background: 'rgba(15, 23, 42, 0.9)',
                    backdropFilter: 'blur(12px)',
                    border: `1px solid ${getStatusColor()}40`,
                    borderRadius: 24, padding: '8px 14px',
                    cursor: 'pointer', color: '#e2e8f0',
                    fontSize: 11, fontWeight: 600,
                    boxShadow: `0 4px 16px rgba(0,0,0,0.3), 0 0 12px ${getStatusColor()}30`,
                    transition: 'all 0.3s ease',
                }}
            >
                {/* Pulsing dot */}
                <div style={{
                    width: 8, height: 8, borderRadius: '50%',
                    background: getStatusColor(),
                    boxShadow: `0 0 8px ${getStatusColor()}`,
                    animation: isProcessing ? 'pulse 1.5s infinite' : 'none',
                }} />

                <span>{getStatusText()}</span>

                {isProcessing && runningTasks[0]?.elapsed !== undefined && (
                    <span style={{
                        fontSize: 10, color: '#94a3b8',
                        fontVariantNumeric: 'tabular-nums',
                    }}>
                        {formatElapsed(runningTasks[0].elapsed!)}
                    </span>
                )}

                {lastPing !== null && !isProcessing && (
                    <span style={{ fontSize: 10, color: '#64748b' }}>
                        {lastPing}ms
                    </span>
                )}
            </button>

            {/* CSS for animations */}
            <style>{`
                @keyframes pulse {
                    0%, 100% { opacity: 1; transform: scale(1); }
                    50% { opacity: 0.5; transform: scale(1.3); }
                }
                @keyframes fadeIn {
                    from { opacity: 0; transform: translateY(8px); }
                    to { opacity: 1; transform: translateY(0); }
                }
            `}</style>
        </div>
    );
};

/* ---------- Sub-component ---------- */

const StatusRow: React.FC<{ label: string; online: boolean; detail: string }> = ({ label, online, detail }) => (
    <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '4px 8px', borderRadius: 6,
        background: online ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
    }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div style={{
                width: 6, height: 6, borderRadius: '50%',
                background: online ? '#10b981' : '#ef4444',
                boxShadow: `0 0 4px ${online ? '#10b981' : '#ef4444'}`,
            }} />
            <span style={{ fontSize: 11, color: '#e2e8f0', fontWeight: 500 }}>{label}</span>
        </div>
        <span style={{ fontSize: 10, color: online ? '#10b981' : '#ef4444' }}>
            {detail}
        </span>
    </div>
);

export default SystemStatusWidget;
