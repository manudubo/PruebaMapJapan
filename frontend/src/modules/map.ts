import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Activity, Day, Hotel, CityData } from '@/types';
import { ITINERARY } from '@/data/itinerary';
import { getMapsUrl } from '@/data/maps';
import { createBaseMap, switchBaseMapTheme } from './baseMap';
import { DeclutteredMarker, declutterMarkers } from './declutter';
import { createDirectionsUrl, announceToScreenReader } from './utils';
import DOMPurify from 'dompurify';
import { setText, setStyle } from '@/modules/dom';
import { selectDayAndFocusActivity } from './activityFocus';
import { t } from '@/i18n';
import { demoDayLabel } from './demoLabels';

export { selectDayAndFocusActivity, legendItemFor, type FocusOptions, type FocusResult } from './activityFocus';

let currentTileLayer: L.TileLayer | null = null;

export { centerNavOnActive } from './nav';

export function moveHotelInfo(): void {
  const legend = document.querySelector('.legend');
  const hotelInfo = document.getElementById('hotel-info');
  if (legend && hotelInfo) legend.insertBefore(hotelInfo, legend.firstChild);
}

function createMarkerIcon(label: string | number, color: string, isOptional = false): L.DivIcon {
  const markerClass = isOptional ? 'numbered-marker optional' : 'numbered-marker';
  const div = document.createElement('div');
  div.className = markerClass;
  setStyle(div, 'background', color);
  div.textContent = String(label);
  return L.divIcon({
    className: 'custom-marker',
    html: div,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
}

function createHotelIcon(): L.DivIcon {
  return L.divIcon({
    className: 'custom-marker',
    html: '<div class="hotel-marker">H</div>',
    iconSize: [32, 32],
    iconAnchor: [16, 16]
  });
}

export function createPopupContent(activity: Activity, day: Day, mapsUrl: string | null, dayLabel: string = day.label): string {
  const optionalBadge = activity.optional ? `<span class="optional-badge">${t('demo.option', { label: activity.optional })}</span>` : '';
  let content = `<div class="day-label">${dayLabel}${optionalBadge}</div><h4>${activity.name}</h4>`;
  if (activity.notes) content += `<p>${activity.notes}</p>`;
  if (!activity.isGeneric && mapsUrl && activity.coords) {
    const directionsUrl = createDirectionsUrl(activity.coords);
    content += `<div class="popup-links"><a href="${mapsUrl}" target="_blank" rel="noopener" class="popup-link"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg><span>${t('demo.viewOnMaps')}</span></a><a href="${directionsUrl}" target="_blank" rel="noopener" class="popup-link directions"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg><span>${t('demo.directions')}</span></a></div>`;
  }
  return DOMPurify.sanitize(content);
}

export function createHotelPopup(hotel: Hotel, mapsUrl: string | null): string {
  let content = `<h4>${hotel.name}</h4><p>${t('demo.accommodation')}</p>`;
  if (mapsUrl && hotel.coords) {
    const directionsUrl = createDirectionsUrl(hotel.coords);
    content += `<div class="popup-links"><a href="${mapsUrl}" target="_blank" rel="noopener" class="popup-link"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg><span>${t('demo.viewOnMaps')}</span></a><a href="${directionsUrl}" target="_blank" rel="noopener" class="popup-link directions"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg><span>${t('demo.directions')}</span></a></div>`;
  }
  return DOMPurify.sanitize(content);
}

export function initCityMap(city: string): L.Map | null {
  const data = ITINERARY[city];
  if (!data) return null;

  const { map, tileLayer } = createBaseMap('map', data.center, data.zoom);
  currentTileLayer = tileLayer;
  window.currentMap = map;
  window.currentTileLayer = currentTileLayer;

  const markersByDay: Record<string, L.Marker[]> = {};
  const allMarkers: DeclutteredMarker[] = [];
  const daySelector = document.getElementById('day-selector');

  if (daySelector) {
    daySelector.setAttribute('role', 'tablist');
    daySelector.setAttribute('aria-label', t('city.filterDay'));
    
    Object.entries(data.days).forEach(([dateKey, day]) => {
      const btn = document.createElement('button');
      btn.className = 'day-btn' + (day.hasOptions ? ' has-options' : '');
      btn.textContent = demoDayLabel(dateKey, day.label);
      btn.dataset.day = dateKey;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', 'false');
      if (day.hasOptions) btn.title = t('demo.altOptions');
      daySelector.appendChild(btn);

      markersByDay[dateKey] = [];
      day.activities.forEach((activity, idx) => {
        if (!activity.coords) return;
        const isOptional = !!activity.optional;
        const markerLabel = isOptional ? activity.optional! : (idx + 1);
        const markerColor = isOptional ? '#af52de' : day.color;
        const marker = new DeclutteredMarker(activity.coords, { icon: createMarkerIcon(markerLabel, markerColor, isOptional), alt: activity.name });
        const mapsUrl = getMapsUrl(activity.name);
        marker.bindPopup(createPopupContent(activity, day, mapsUrl, demoDayLabel(dateKey, day.label)));
        markersByDay[dateKey].push(marker);
        allMarkers.push(marker);
      });
    });
  }

  let hotelMarker: DeclutteredMarker | null = null;
  if (data.hotel?.coords) {
    const hotelMapsUrl = getMapsUrl(data.hotel.name);
    hotelMarker = new DeclutteredMarker(data.hotel.coords, { icon: createHotelIcon(), alt: data.hotel.name });
    hotelMarker.bindPopup(createHotelPopup(data.hotel, hotelMapsUrl)).addTo(map);
  }

  allMarkers.forEach(m => m.addTo(map));
  // Overlapping markers are nudged apart (A11Y-04 target-size); redo it when the zoom or the day filter changes.
  const declutter = (): void => { declutterMarkers(map, hotelMarker ? [hotelMarker, ...allMarkers] : allMarkers); };
  declutter();
  map.on('zoomend', declutter);
  setupDayFilter(daySelector, map, data, markersByDay, allMarkers, declutter);

  const hotelBtn = document.getElementById('hotel-btn');
  const hotelCoords = data.hotel?.coords;
  if (hotelBtn && hotelCoords) {
    hotelBtn.setAttribute('aria-label', t('city.centerHotel'));
    hotelBtn.addEventListener('click', () => map.setView(hotelCoords, 15));
  }

  generateLegendByDay(data);
  moveHotelInfo();
  
  // Deep link (?day=...&activity=...[&activityId=...]): select the day and focus the activity.
  // The URL is left as it is, so the link stays shareable and reload/back keep working.
  const urlParams = new URLSearchParams(window.location.search);
  const dayParam = urlParams.get('day');
  const activityParam = urlParams.get('activity');

  if (dayParam && activityParam) {
    // Wait for map to be fully initialized
    setTimeout(() => {
      selectDayAndFocusActivity(dayParam, activityParam, daySelector, map, data, markersByDay, {
        activityId: urlParams.get('activityId'),
      });
    }, 300);
  }

  announceToScreenReader(t('demo.loaded', { city: data.name, n: allMarkers.length }));
  return map;
}

function setupDayFilter(
  daySelector: HTMLElement | null, map: L.Map, data: CityData,
  markersByDay: Record<string, L.Marker[]>, allMarkers: L.Marker[], onMarkersChanged: () => void
): void {
  if (!daySelector) return;
  let activeDay: string | null = null;

  daySelector.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (!target.classList.contains('day-btn')) return;
    const selectedDay = target.dataset.day!;
    
    if (activeDay === selectedDay) {
      activeDay = null;
      document.querySelectorAll('.day-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
      allMarkers.forEach(m => m.addTo(map));
      map.setView(data.center, data.zoom);
      onMarkersChanged();
      document.querySelectorAll('.day-group').forEach(g => { (g as HTMLElement).style.display = 'block'; });
      announceToScreenReader(t('demo.showingAll'));
      return;
    }
    
    activeDay = selectedDay;
    document.querySelectorAll('.day-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    target.classList.add('active');
    target.setAttribute('aria-selected', 'true');
    allMarkers.forEach(m => map.removeLayer(m));
    markersByDay[selectedDay].forEach(m => m.addTo(map));
    onMarkersChanged();
    
    if (markersByDay[selectedDay].length > 0) {
      const bounds = L.featureGroup(markersByDay[selectedDay]).getBounds();
      map.fitBounds(bounds.pad(0.3));
    }
    
    document.querySelectorAll('.day-group').forEach(g => {
      (g as HTMLElement).style.display = (g as HTMLElement).dataset.day === selectedDay ? 'block' : 'none';
    });
    const dayData = data.days[selectedDay];
    announceToScreenReader(t('demo.showingDay', { day: demoDayLabel(selectedDay, dayData.label), n: markersByDay[selectedDay].length }));
  });
}

function generateLegendByDay(data: CityData): void {
  const legendGrid = document.getElementById('legend-grid');
  if (!legendGrid) return;
  legendGrid.innerHTML = '';
  legendGrid.setAttribute('role', 'region');
  legendGrid.setAttribute('aria-label', t('demo.legendList'));

  Object.entries(data.days).forEach(([dateKey, day]) => {
    const dayGroup = document.createElement('div');
    dayGroup.className = 'day-group' + (day.hasOptions ? ' has-options' : '');
    dayGroup.dataset.day = dateKey;
    dayGroup.id = `day-${dateKey}`;
    const header = document.createElement('div');
    header.className = 'day-group-header';
    const colorDot = document.createElement('div');
    colorDot.className = 'day-group-color';
    setStyle(colorDot, 'background', day.color);
    header.appendChild(colorDot);
    const labelSpan = document.createElement('span');
    labelSpan.className = 'day-group-label';
    setText(labelSpan, demoDayLabel(dateKey, day.label));
    header.appendChild(labelSpan);
    if (day.hasOptions) {
      const badge = document.createElement('span');
      badge.className = 'day-group-badge';
      badge.textContent = t('demo.options');
      header.appendChild(badge);
    }
    dayGroup.appendChild(header);
    const activitiesList = document.createElement('ul');
    activitiesList.className = 'day-activities';
    activitiesList.setAttribute('role', 'list');
    day.activities.forEach((activity, idx) => activitiesList.appendChild(createLegendItem(activity, idx, day)));
    dayGroup.appendChild(activitiesList);
    legendGrid.appendChild(dayGroup);
  });
  updateHotelInfo(data.hotel);
}

function createLegendItem(activity: Activity, idx: number, day: Day): HTMLElement {
  const isOptional = !!activity.optional;
  const markerLabel = isOptional ? activity.optional! : (idx + 1);
  const markerColor = isOptional ? '#af52de' : day.color;
  const mapsUrl = getMapsUrl(activity.name);
  const item = document.createElement('li');
  item.className = 'legend-item' + (isOptional ? ' is-optional' : '');
  if (isOptional) item.dataset['optionalLabel'] = t('common.optional');
  item.dataset.activityIndex = String(idx);
  const noteText = activity.notes ? (activity.notes.length > 50 ? activity.notes.substring(0, 50) + '...' : activity.notes) : '';
  const markerDiv = document.createElement('div');
  markerDiv.className = 'legend-marker';
  setStyle(markerDiv, 'background', String(markerColor));
  setText(markerDiv, String(markerLabel));
  item.appendChild(markerDiv);

  const contentDiv = document.createElement('div');
  contentDiv.className = 'legend-content';
  const nameEl = document.createElement('strong');
  setText(nameEl, activity.name);
  contentDiv.appendChild(nameEl);
  if (noteText) {
    const noteEl = document.createElement('small');
    setText(noteEl, noteText);
    contentDiv.appendChild(noteEl);
  }
  item.appendChild(contentDiv);

  if (!activity.isGeneric && mapsUrl && activity.coords) {
    const directionsUrl = createDirectionsUrl(activity.coords);
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'legend-actions';
    const mapsLink = document.createElement('a');
    mapsLink.href = mapsUrl;
    mapsLink.target = '_blank';
    mapsLink.rel = 'noopener';
    mapsLink.className = 'legend-action-btn';
    mapsLink.title = t('demo.viewOnGoogleMaps');
    mapsLink.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>';
    actionsDiv.appendChild(mapsLink);
    const dirLink = document.createElement('a');
    dirLink.href = directionsUrl;
    dirLink.target = '_blank';
    dirLink.rel = 'noopener';
    dirLink.className = 'legend-action-btn directions';
    dirLink.title = t('demo.directions');
    dirLink.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg>';
    actionsDiv.appendChild(dirLink);
    item.appendChild(actionsDiv);
  }

  return item;
}

function updateHotelInfo(hotel: Hotel): void {
  const hotelInfo = document.getElementById('hotel-info');
  if (!hotelInfo || !hotel) return;
  const mapsUrl = getMapsUrl(hotel.name);

  hotelInfo.innerHTML = '';
  const markerDiv = document.createElement('div');
  markerDiv.className = 'marker';
  markerDiv.textContent = 'H';
  hotelInfo.appendChild(markerDiv);

  const nameSpan = document.createElement('span');
  setText(nameSpan, hotel.name);
  hotelInfo.appendChild(nameSpan);

  if (mapsUrl && hotel.coords) {
    const directionsUrl = createDirectionsUrl(hotel.coords);
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'legend-actions';
    const mapsLink = document.createElement('a');
    mapsLink.href = mapsUrl;
    mapsLink.target = '_blank';
    mapsLink.rel = 'noopener';
    mapsLink.className = 'legend-action-btn';
    mapsLink.title = t('demo.viewOnGoogleMaps');
    mapsLink.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>';
    actionsDiv.appendChild(mapsLink);
    const dirLink = document.createElement('a');
    dirLink.href = directionsUrl;
    dirLink.target = '_blank';
    dirLink.rel = 'noopener';
    dirLink.className = 'legend-action-btn directions';
    dirLink.title = t('demo.directions');
    dirLink.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg>';
    actionsDiv.appendChild(dirLink);
    hotelInfo.appendChild(actionsDiv);
  }
}

export function updateMapTheme(): void {
  if (!window.currentMap || !window.currentTileLayer) return;
  window.currentTileLayer = switchBaseMapTheme(window.currentTileLayer);
}
