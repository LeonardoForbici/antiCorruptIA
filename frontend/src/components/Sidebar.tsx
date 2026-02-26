import React from 'react';
import type { HealthStatus } from '../types';

interface SidebarProps {
    activeView: string;
    onNavigate: (view: string) => void;
    health: HealthStatus | null;
}

const NAV_ITEMS = [
    { id: 'dashboard', icon: '📊', label: 'Dashboard' },
    { id: 'investigation', icon: '🕵️', label: 'Investigação' },
    { id: 'graph', icon: '🔗', label: 'Grafo' },
    { id: 'entities', icon: '👤', label: 'Entidades' },
    { id: 'import', icon: '📥', label: 'Importar' },
    { id: 'ingestion', icon: '🇧🇷', label: 'Dados Públicos' },
    { id: 'suspicious', icon: '🚨', label: 'Suspeitos' },
    { id: 'analysis', icon: '🤖', label: 'Análise IA' },
];

const Sidebar: React.FC<SidebarProps> = ({ activeView, onNavigate, health }) => {
    return (
        <aside className="sidebar">
            <div className="sidebar-logo">
                <div className="sidebar-logo-icon">🛡️</div>
                <div>
                    <h1>AntiCorruptIA</h1>
                    <span>Intelligence Platform</span>
                </div>
            </div>

            <nav className="sidebar-nav">
                {NAV_ITEMS.map((item) => (
                    <div
                        key={item.id}
                        className={`nav-item ${activeView === item.id ? 'active' : ''}`}
                        onClick={() => onNavigate(item.id)}
                    >
                        <span className="nav-icon">{item.icon}</span>
                        {item.label}
                    </div>
                ))}
            </nav>

            <div className="sidebar-status">
                <div className="status-item">
                    <span className={`status-dot ${health?.neo4j ? 'online' : 'offline'}`} />
                    Neo4j {health?.neo4j ? 'Conectado' : 'Offline'}
                </div>
                <div className="status-item">
                    <span className={`status-dot ${health?.ollama ? 'online' : 'offline'}`} />
                    Ollama {health?.ollama ? 'Conectado' : 'Offline'}
                </div>
            </div>
        </aside>
    );
};

export default Sidebar;
