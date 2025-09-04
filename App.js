import React, { useEffect, useRef, useState } from 'react';
import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import WKT from 'ol/format/WKT';
import { Style, Fill, Stroke, Circle, Text } from 'ol/style';
import { Overlay } from 'ol';
import Draw from 'ol/interaction/Draw';
import Modify from 'ol/interaction/Modify';
import Translate from 'ol/interaction/Translate';
import Collection from 'ol/Collection';
import Point from 'ol/geom/Point';
import Feature from 'ol/Feature';
import { getLength, getArea } from 'ol/sphere';
import { unByKey } from 'ol/Observable';
import './App.css';

const API_BASE_URL = "https://localhost:7265/api/Point";

function App() {
    const mapRef = useRef();
    const popupRef = useRef();
    const [map, setMap] = useState(null);
    const [vectorSource, setVectorSource] = useState(null);
    const [featuresList, setFeaturesList] = useState([]);
    const [filterText, setFilterText] = useState('');
    const [filterType, setFilterType] = useState('all');
    const [popupContent, setPopupContent] = useState(null);
    const [activeInteraction, setActiveInteraction] = useState(null);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [newFeatureData, setNewFeatureData] = useState({ name: '', wkt: '', id: null });
    const [hoveredFeatureId, setHoveredFeatureId] = useState(null);
    const [selectedPointType, setSelectedPointType] = useState('B');
    const [isListVisible, setIsListVisible] = useState(true);

    const contextMenuRef = useRef();
    const [contextMenuVisible, setContextMenuVisible] = useState(false);
    const [contextMenuPosition, setContextMenuPosition] = useState([0, 0]);
    const [selectedLineString, setSelectedLineString] = useState(null);

    const handleSave = async () => {
        if (!newFeatureData.name) {
            alert('Lütfen bir ad girin.');
            return;
        }
        try {
            const endpoint = newFeatureData.id ? 'Update' : 'Add';
            const method = newFeatureData.id ? 'PUT' : 'POST';
            await fetch(`${API_BASE_URL}/${endpoint}`, {
                method: method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newFeatureData),
            });
            fetchFeatures();
            setIsModalOpen(false);
            setNewFeatureData({ name: '', wkt: '', id: null });
        } catch (error) {
            console.error("Veri kaydedilirken bir hata oluştu:", error);
        }
    };

    const handleDeleteFeature = async (id) => {
        try {
            const response = await fetch(`${API_BASE_URL}/Delete/${id}`, {
                method: 'DELETE',
            });
            if (response.ok) {
                fetchFeatures();
            } else {
                console.error("Silme işlemi başarısız oldu:", response.statusText);
            }
        } catch (error) {
            console.error("Veri silinirken bir hata oluştu:", error);
        }
    };

    const fetchFeatures = async () => {
        try {
            const response = await fetch(`${API_BASE_URL}/GetAll`);
            const data = await response.json();
            const format = new WKT();
            const features = data.map(item => {
                const feature = format.readFeature(item.wkt, {
                    dataProjection: 'EPSG:4326',
                    featureProjection: 'EPSG:3857',
                });
                feature.setProperties({
                    id: item.id,
                    ad: item.name,
                    wkt: item.wkt,
                    type: feature.getGeometry().getType(),
                });
                return feature;
            });
            if (vectorSource) {
                vectorSource.clear();
                vectorSource.addFeatures(features);
            }
            setFeaturesList(data);
        } catch (error) {
            console.error("Veriler çekilirken bir hata oluştu:", error);
        }
    };

    useEffect(() => {
        const source = new VectorSource();
        const vectorLayer = new VectorLayer({
            source: source,
            style: (feature) => {
                const geometryType = feature.getGeometry().getType();
                const isHovered = feature.getProperties().id === hoveredFeatureId;
                const isPoint = geometryType === 'Point';
                const isLineString = geometryType === 'LineString';
                const isPolygon = geometryType === 'Polygon';

                if (feature.get('isMeasure')) {
                    return new Style({
                        fill: new Fill({ color: 'rgba(255, 255, 255, 0.2)' }),
                        stroke: new Stroke({ color: '#ffcc33', width: 2 }),
                        image: new Circle({ radius: 7, fill: new Fill({ color: '#ffcc33' }) }),
                        text: new Text({
                            text: feature.get('measureText'),
                            font: '14px Calibri,sans-serif',
                            fill: new Fill({ color: '#000' }),
                            stroke: new Stroke({ color: '#fff', width: 3 }),
                            offsetY: -15
                        })
                    });
                }

                if (isPoint) {
                    return new Style({
                        image: new Circle({
                            radius: isHovered ? 12 : 8,
                            fill: new Fill({ color: isHovered ? 'rgb(255, 255, 0)' : 'rgb(52, 152, 219)' }),
                            stroke: new Stroke({ color: 'white', width: 2 })
                        }),
                    });
                }
                if (isLineString) {
                    return new Style({ stroke: new Stroke({ color: isHovered ? 'rgb(255, 255, 0)' : 'rgb(46, 204, 113)', width: isHovered ? 6 : 4 }) });
                }
                if (isPolygon) {
                    return new Style({
                        fill: new Fill({ color: isHovered ? 'rgba(255, 255, 0, 0.4)' : 'rgba(231, 76, 60, 0.4)' }),
                        stroke: new Stroke({ color: isHovered ? 'rgb(255, 255, 0)' : 'rgb(192, 57, 43)', width: isHovered ? 4 : 3 })
                    });
                }
                return new Style({});
            }
        });

        const olMap = new Map({
            target: mapRef.current,
            layers: [new TileLayer({ source: new OSM() }), vectorLayer],
            view: new View({ center: [3900000, 4720000], zoom: 6 }),
        });
        setMap(olMap);
        setVectorSource(source);

        const popupOverlay = new Overlay({ element: popupRef.current, autoPan: true, autoPanAnimation: { duration: 250 } });
        olMap.addOverlay(popupOverlay);

        const clickHandler = olMap.on('click', (event) => {
            setContextMenuVisible(false);
            const feature = olMap.getFeaturesAtPixel(event.pixel)[0];
            if (feature) {
                const properties = feature.getProperties();
                let pointCount = null;
                if (properties.type === 'Polygon') {
                    const coords = feature.getGeometry().getCoordinates();
                    pointCount = coords[0].length;
                }
                setPopupContent({ ...properties, pointCount });
                popupOverlay.setPosition(event.coordinate);
            } else {
                setPopupContent(null);
                popupOverlay.setPosition(undefined);
            }
        });

        const contextMenuHandler = olMap.on('contextmenu', (event) => {
            event.preventDefault();
            const features = olMap.getFeaturesAtPixel(event.pixel);
            setContextMenuVisible(false);

            if (features && features.length > 0) {
                const lineStringFeature = features.find(f => f.getGeometry().getType() === 'LineString');
                if (lineStringFeature) {
                    setContextMenuVisible(true);
                    setContextMenuPosition([event.pixel[0], event.pixel[1]]);
                    setSelectedLineString(lineStringFeature);
                }
            }
        });

        fetchFeatures();

        return () => {
            olMap.dispose();
            unByKey(clickHandler);
            unByKey(contextMenuHandler);
        };
    }, []);

    const handleFeatureClick = (item) => {
        if (map && vectorSource) {
            const features = vectorSource.getFeatures();
            const clickedFeature = features.find(f => f.getProperties().id === item.id);
            if (clickedFeature) {
                const geometryType = clickedFeature.getGeometry().getType();
                const view = map.getView();
                if (geometryType === 'Point') {
                    view.animate({
                        center: clickedFeature.getGeometry().getCoordinates(),
                        zoom: 15,
                        duration: 1500
                    });
                } else {
                    view.fit(clickedFeature.getGeometry().getExtent(), {
                        duration: 1500,
                        padding: [50, 50, 50, 50]
                    });
                }
            }
        }
    };

    const handleEditClick = (item) => {
        if (!map || !vectorSource) return;
        if (activeInteraction) {
            if (activeInteraction.modify && activeInteraction.translate) {
                map.removeInteraction(activeInteraction.modify);
                map.removeInteraction(activeInteraction.translate);
            } else {
                map.removeInteraction(activeInteraction);
            }
        }

        const features = vectorSource.getFeatures();
        const featureToModify = features.find(f => f.getProperties().id === item.id);

        if (featureToModify) {
            const featureCollection = new Collection([featureToModify]);

            const modify = new Modify({ features: featureCollection });
            const translate = new Translate({ features: featureCollection });

            map.addInteraction(modify);
            map.addInteraction(translate);

            const saveChanges = (event) => {
                const format = new WKT();
                const updatedFeature = event.features.getArray()[0];
                const updatedWKT = format.writeFeature(updatedFeature, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });

                setNewFeatureData({
                    name: item.name,
                    wkt: updatedWKT,
                    id: item.id
                });

                setIsModalOpen(true);
                map.removeInteraction(modify);
                map.removeInteraction(translate);
                setActiveInteraction(null);
            };

            modify.on('modifyend', saveChanges);
            translate.on('translateend', saveChanges);

            setActiveInteraction({ modify, translate });
        }
    };

    const startNewDrawing = (type) => {
        if (!map) return;
        if (activeInteraction) {
            if (activeInteraction.modify && activeInteraction.translate) {
                map.removeInteraction(activeInteraction.modify);
                map.removeInteraction(activeInteraction.translate);
            } else {
                map.removeInteraction(activeInteraction);
            }
        }

        const newDrawInteraction = new Draw({ source: vectorSource, type: type });

        newDrawInteraction.on('drawend', (event) => {
            const feature = event.feature;
            const format = new WKT();
            const wktValue = format.writeFeature(feature, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });

            if (type === 'Point' && selectedPointType === 'A') {
                alert('A tipi noktalar kaydedilemez.');
                vectorSource.removeFeature(feature);
                map.removeInteraction(newDrawInteraction);
                setActiveInteraction(null);
                return;
            }

            setNewFeatureData({ name: '', wkt: wktValue, id: null });
            setIsModalOpen(true);
            map.removeInteraction(newDrawInteraction);
            setActiveInteraction(null);
        });
        map.addInteraction(newDrawInteraction);
        setActiveInteraction(newDrawInteraction);
    };

    const handleAddPoint = (position) => {
        if (!selectedLineString || !map) return;

        if (selectedPointType === 'A') {
            alert('A tipi noktalar LineString’e eklenemez ve kaydedilemez.');
            setContextMenuVisible(false);
            return;
        }

        const coords = selectedLineString.getGeometry().getCoordinates();
        let newPointCoords;
        if (position === 'start') {
            newPointCoords = coords[0];
        } else {
            newPointCoords = coords[coords.length - 1];
        }

        const newPointFeature = new Feature({
            geometry: new Point(newPointCoords),
            ad: "Yeni Nokta",
        });

        const format = new WKT();
        const newWKT = format.writeFeature(newPointFeature, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' });

        setNewFeatureData({ name: '', wkt: newWKT, id: null });
        setIsModalOpen(true);
        setContextMenuVisible(false);
    };

    const toggleListVisibility = () => {
        setIsListVisible(!isListVisible);
    };

    const filteredFeatures = featuresList.filter(item => {
        const nameMatches = item.name.toLowerCase().includes(filterText.toLowerCase());
        const typeMatches = filterType === 'all' || item.wkt.startsWith(filterType.toUpperCase());
        return nameMatches && typeMatches;
    });

    const startMeasure = (type) => {
        if (!map) return;
        if (activeInteraction) {
            if (activeInteraction.modify && activeInteraction.translate) {
                map.removeInteraction(activeInteraction.modify);
                map.removeInteraction(activeInteraction.translate);
            } else {
                map.removeInteraction(activeInteraction);
            }
        }

        const draw = new Draw({
            source: vectorSource,
            type: type,
        });

        draw.on('drawstart', () => {
            const measureFeatures = vectorSource.getFeatures().filter(f => f.get('isMeasure'));
            measureFeatures.forEach(f => vectorSource.removeFeature(f));
        });

        draw.on('drawend', (event) => {
            const feature = event.feature;
            const geom = feature.getGeometry();
            let output;

            if (type === 'LineString') {
                const length = getLength(geom, { projection: 'EPSG:3857' });
                let uom = 'm';
                let roundedLength = Math.round(length);
                if (length > 1000) {
                    roundedLength = (length / 1000).toFixed(2);
                    uom = 'km';
                }
                output = `Mesafe: ${roundedLength} ${uom}`;
            } else if (type === 'Polygon') {
                const area = getArea(geom, { projection: 'EPSG:3857' });
                let uom = 'm²';
                let roundedArea = Math.round(area);
                if (area > 1000000) {
                    roundedArea = (area / 1000000).toFixed(2);
                    uom = 'km²';
                }
                output = `Alan: ${roundedArea} ${uom}`;
            }

            feature.setProperties({
                isMeasure: true,
                measureText: output
            });

            map.removeInteraction(draw);
            setActiveInteraction(null);
        });

        map.addInteraction(draw);
        setActiveInteraction(draw);
    };

    return (
        <div className="App">
            <nav className="navbar">
                <h1>Harita Uygulaması</h1>
                <button className="toggle-list-btn" onClick={toggleListVisibility}>
                    {isListVisible ? 'Listeyi Gizle' : 'Listeyi Göster'}
                </button>
            </nav>

            <div className="main-content">
                <div className="map-column">
                    <div className="controls-panel">
                        <div className="point-type-selector">
                            <select value={selectedPointType} onChange={(e) => setSelectedPointType(e.target.value)}>
                                <option value="A">Nokta Tipi A</option>
                                <option value="B">Nokta Tipi B</option>
                            </select>
                        </div>
                        <div className="draw-buttons">
                            <button className="btn" onClick={() => startNewDrawing('Point')}>Nokta Çiz</button>
                            <button className="btn" onClick={() => startNewDrawing('LineString')}>Çizgi Çiz</button>
                            <button className="btn" onClick={() => startNewDrawing('Polygon')}>Alan Çiz</button>
                            <button className="btn" onClick={() => startMeasure('LineString')}>Mesafe Ölçümü</button>
                            <button className="btn" onClick={() => startMeasure('Polygon')}>Alan Ölçümü</button>
                        </div>
                    </div>

                    <div className="map-container" ref={mapRef}>
                    </div>

                    <div id="popup" className="ol-popup" ref={popupRef} style={{ display: popupContent ? 'block' : 'none' }}>
                        <a href="#" id="popup-closer" className="ol-popup-closer" onClick={() => setPopupContent(null)}>&times;</a>
                        {popupContent && (
                            <div id="popup-content">
                                <h4>Geometri Bilgileri</h4>
                                <p><strong>Ad:</strong> {popupContent.ad}</p>
                                <p><strong>WKT:</strong> {popupContent.wkt}</p>
                                <p><strong>Tür:</strong> {popupContent.type}</p>
                                {popupContent.pointCount !== null && (<p><strong>Nokta Sayısı:</strong> {popupContent.pointCount}</p>)}
                            </div>
                        )}
                    </div>

                    {contextMenuVisible && (
                        <div className="context-menu" ref={contextMenuRef} style={{ top: contextMenuPosition[1], left: contextMenuPosition[0] }}>
                            <div className="menu-item" onClick={() => handleAddPoint('start')}>Başına Nokta Ekle</div>
                            <div className="menu-item" onClick={() => handleAddPoint('end')}>Sonuna Nokta Ekle</div>
                        </div>
                    )}
                </div>

                <div className={`feature-list-column ${!isListVisible ? 'hidden' : ''}`}>
                    {isListVisible && (
                        <div className="feature-list-content">
                            <h2>Geometri Listesi</h2>
                            <div className="feature-list-filters">
                                <input
                                    type="text"
                                    placeholder="Ada göre filtrele..."
                                    value={filterText}
                                    onChange={(e) => setFilterText(e.target.value)}
                                />
                                <select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
                                    <option value="all">Tüm Geometriler</option>
                                    <option value="point">Noktalar</option>
                                    <option value="linestring">Çizgiler</option>
                                    <option value="polygon">Alanlar</option>
                                </select>
                            </div>
                            <ul className="feature-list">
                                {filteredFeatures.map(item => (
                                    <li
                                        key={item.id}
                                        onClick={() => handleFeatureClick(item)}
                                        onMouseEnter={() => setHoveredFeatureId(item.id)}
                                        onMouseLeave={() => setHoveredFeatureId(null)}
                                    >
                                        <div className="feature-info">
                                            <span className="feature-item-name">{item.name}</span>
                                            <span className="feature-item-type">({item.wkt.split('(')[0].replace('R', '').replace('MULTIPLE', '')})</span>
                                        </div>
                                        <div className="feature-actions">
                                            <button className="edit-btn" onClick={(e) => { e.stopPropagation(); handleEditClick(item); }}>Düzenle</button>
                                            <button className="delete-btn" onClick={(e) => { e.stopPropagation(); handleDeleteFeature(item.id); }}>Sil</button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            </div>

            {isModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h3>Geometriyi Kaydet</h3>
                        <input
                            type="text"
                            placeholder="Ad girin..."
                            value={newFeatureData.name}
                            onChange={(e) => setNewFeatureData({ ...newFeatureData, name: e.target.value })}
                        />
                        <div className="modal-actions">
                            <button className="btn" onClick={handleSave}>Kaydet</button>
                            <button className="btn" onClick={() => setIsModalOpen(false)}>İptal</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default App;