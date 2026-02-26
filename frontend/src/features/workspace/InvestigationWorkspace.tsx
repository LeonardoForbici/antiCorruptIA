import React, { useState, useRef, useCallback, useEffect } from 'react';
import GraphInvestigation from '../investigation/GraphInvestigation';
import TimelineView from '../investigation/TimelineView';
import MapView from '../investigation/MapView';
import EntityPanel from '../investigation/EntityPanel';
import SearchBar from '../investigation/SearchBar';

type CenterTab = 'graph' | 'map';

const InvestigationWorkspace: React.FC = () => {
    const [selectedEntity, setSelectedEntity] = useState<string>('');
    const [selectedNodeId, setSelectedNodeId] = useState<string>('');
    const [expandNodeId, setExpandNodeId] = useState<string>('');
    const [centerTab, setCenterTab] = useState<CenterTab>('graph');
    const [leftWidth, setLeftWidth] = useState(280);
    const [rightWidth, setRightWidth] = useState(320);
    const [bottomHeight, setBottomHeight] = useState(220);
    const [refreshKey] = useState(0);

    // Resizing state
    const dragging = useRef<'left' | 'right' | 'bottom' | null>(null);
    const startPos = useRef(0);
    const startSize = useRef(0);

    const handleSelectEntity = useCallback((name: string, nodeId: string) => {
        setSelectedEntity(name);
        setSelectedNodeId(nodeId);
    }, []);

    const handleExpandGraph = useCallback((nodeId: string) => {
        setExpandNodeId(nodeId);
        setCenterTab('graph');
    }, []);

    // Resize handlers
    const handleMouseDown = useCallback((panel: 'left' | 'right' | 'bottom', e: React.MouseEvent) => {
        e.preventDefault();
        dragging.current = panel;
        if (panel === 'bottom') {
            startPos.current = e.clientY;
            startSize.current = bottomHeight;
        } else if (panel === 'left') {
            startPos.current = e.clientX;
            startSize.current = leftWidth;
        } else {
            startPos.current = e.clientX;
            startSize.current = rightWidth;
        }
    }, [leftWidth, rightWidth, bottomHeight]);

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (!dragging.current) return;
            if (dragging.current === 'left') {
                const delta = e.clientX - startPos.current;
                setLeftWidth(Math.max(200, Math.min(500, startSize.current + delta)));
            } else if (dragging.current === 'right') {
                const delta = startPos.current - e.clientX;
                setRightWidth(Math.max(250, Math.min(500, startSize.current + delta)));
            } else if (dragging.current === 'bottom') {
                const delta = startPos.current - e.clientY;
                setBottomHeight(Math.max(100, Math.min(400, startSize.current + delta)));
            }
        };

        const handleMouseUp = () => { dragging.current = null; };

        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, []);

    return (
        <div className="investigation-workspace">
            {/* LEFT PANEL — Search & Entity List */}
            <div className="inv-panel inv-left" style={{ width: leftWidth }}>
                <div className="inv-panel-header">
                    <span>🔍 Busca</span>
                </div>
                <SearchBar onSelectEntity={handleSelectEntity} />
            </div>

            {/* Left Resize Handle */}
            <div
                className="inv-resize-handle inv-resize-vertical"
                onMouseDown={(e) => handleMouseDown('left', e)}
            />

            {/* CENTER — Graph or Map */}
            <div className="inv-center">
                <div className="inv-center-main" style={{ flex: 1 }}>
                    <div className="inv-panel-header" style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
                        <button
                            className={`inv-tab ${centerTab === 'graph' ? 'active' : ''}`}
                            onClick={() => setCenterTab('graph')}
                        >
                            🔗 Grafo
                        </button>
                        <button
                            className={`inv-tab ${centerTab === 'map' ? 'active' : ''}`}
                            onClick={() => setCenterTab('map')}
                        >
                            🗺️ Mapa
                        </button>
                    </div>
                    <div style={{ flex: 1, position: 'relative' }}>
                        {centerTab === 'graph' && (
                            <GraphInvestigation
                                onSelectEntity={handleSelectEntity}
                                refreshKey={refreshKey}
                                expandNodeId={expandNodeId}
                            />
                        )}
                        {centerTab === 'map' && (
                            <MapView onSelectEntity={(name) => handleSelectEntity(name, '')} />
                        )}
                    </div>
                </div>

                {/* Bottom Resize Handle */}
                <div
                    className="inv-resize-handle inv-resize-horizontal"
                    onMouseDown={(e) => handleMouseDown('bottom', e)}
                />

                {/* BOTTOM PANEL — Timeline */}
                <div className="inv-panel inv-bottom" style={{ height: bottomHeight }}>
                    <div className="inv-panel-header">
                        <span>📅 Timeline</span>
                    </div>
                    <div style={{ flex: 1, overflow: 'hidden' }}>
                        {selectedEntity ? (
                            <TimelineView entityId={selectedEntity} entityName={selectedEntity} />
                        ) : (
                            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                                Selecione uma entidade para ver a timeline
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Right Resize Handle */}
            <div
                className="inv-resize-handle inv-resize-vertical"
                onMouseDown={(e) => handleMouseDown('right', e)}
            />

            {/* RIGHT PANEL — Entity Details */}
            <div className="inv-panel inv-right" style={{ width: rightWidth }}>
                <div className="inv-panel-header">
                    <span>📋 Detalhes</span>
                </div>
                <EntityPanel
                    entityName={selectedEntity}
                    entityId={selectedNodeId}
                    onExpandGraph={handleExpandGraph}
                />
            </div>
        </div>
    );
};

export default InvestigationWorkspace;
