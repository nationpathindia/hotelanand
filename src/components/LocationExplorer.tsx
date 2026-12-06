import React, { useCallback, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  APILoadingStatus,
} from '@vis.gl/react-google-maps';
import { Compass, ExternalLink, Layers, MapPin, Navigation, RotateCcw } from 'lucide-react';
import type { HotelSettings, LanguageCode } from '../types/hospitality';
import { LocationCampus3D } from './LocationCampus3D';

interface LocationExplorerProps {
  lang: LanguageCode;
  hotel: HotelSettings | null;
}

interface LatLngLiteral {
  lat: number;
  lng: number;
}

const HOTEL_COORDS: LatLngLiteral = {
  lat: 27.7076,
  lng: 85.3496,
};

interface MapViewportInnerProps {
  lang: LanguageCode;
  hotel: HotelSettings | null;
  mapTypeId: 'roadmap' | 'hybrid';
}

const HotelGoogleMapCanvas: React.FC<MapViewportInnerProps> = ({ lang, hotel, mapTypeId }) => {
  const status = useApiLoadingStatus();
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(true);
  const [mapCenter, setMapCenter] = useState<LatLngLiteral>(HOTEL_COORDS);
  const [mapZoom, setMapZoom] = useState<number>(16);

  const handleRecenter = useCallback(() => {
    setMapCenter({ ...HOTEL_COORDS });
    setMapZoom(16);
    setInfoOpen(true);
  }, []);

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-[320px] sm:h-[440px] w-full rounded-xl border border-[#E2E0D6] bg-[#FAFAF7] p-5 sm:p-6 flex flex-col items-center justify-center text-center space-y-3">
        <MapPin className="w-8 h-8 text-[#EA580C]" />
        <h3 className="text-base font-semibold text-[#18201B]">
          Hotel Ananda Pashupati — Tilganga-08, Kathmandu
        </h3>
        <p className="text-xs text-[#525C56] max-w-md">
          Interactive Google Map preview is temporarily unavailable. Open turn-by-turn navigation directly in Google Maps below.
        </p>
        <a
          href="https://www.google.com/maps/dir/?api=1&destination=Hotel+Ananda+Pashupati+Tilganga+Kathmandu"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-semibold hover:bg-[#257521]"
        >
          <Navigation className="w-3.5 h-3.5" /> Open Google Maps Directions
        </a>
      </div>
    );
  }

  return (
    <div className="relative w-full h-[320px] sm:h-[440px] rounded-xl overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA]">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        center={mapCenter}
        zoom={mapZoom}
        mapTypeId={mapTypeId}
        gestureHandling="greedy"
        onCameraChanged={(ev) => {
          setMapCenter(ev.detail.center);
          setMapZoom(ev.detail.zoom);
        }}
        className="w-full h-full"
      >
        <AdvancedMarker
          ref={markerRef}
          position={HOTEL_COORDS}
          title="Hotel Ananda Pashupati — Pure Veg Hotel near Pashupatinath Temple"
          onClick={() => setInfoOpen(true)}
        >
          <Pin background="#38A333" borderColor="#1E5E1A" glyphColor="#FFFFFF" scale={1.25} />
        </AdvancedMarker>

        {infoOpen && marker && (
          <InfoWindow anchor={marker} maxWidth={270} onCloseClick={() => setInfoOpen(false)}>
            <div className="text-xs space-y-1.5 p-0.5 text-[#18201B]">
              <div className="font-bold text-sm text-[#1E5E1A]">
                {hotel?.name || 'Hotel Ananda Pashupati'}
              </div>
              <div className="text-[#525C56]">
                {hotel?.address || 'Tilganga-08, Pashupatinath Area, Kathmandu'}
              </div>
              <div className="font-mono text-[11px] text-[#1B6BB0]">
                {hotel?.pashupatinath_distance_m || 450}m to Pashupatinath · {hotel?.airport_distance_km || 1}km to KTM Airport
              </div>
              <div className="pt-1 flex items-center gap-2">
                <a
                  href="https://www.google.com/maps/dir/?api=1&destination=Hotel+Ananda+Pashupati+Tilganga+Kathmandu"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#EA580C] text-white font-semibold hover:bg-[#C2410C]"
                >
                  <Navigation className="w-3 h-3" />
                  {lang === 'ne' ? 'दिशा खोल्नुहोस्' : lang === 'hi' ? 'दिशा देखें' : 'Directions'}
                </a>
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      <button
        type="button"
        onClick={handleRecenter}
        className="absolute bottom-4 left-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-[#E2E0D6] shadow-md text-xs font-medium text-[#18201B] hover:bg-[#FAFAF7] cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5 text-[#38A333]" />
        {lang === 'ne' ? 'होटल केन्द्रमा फर्काउनुहोस्' : lang === 'hi' ? 'होटल पर केंद्रित करें' : 'Center on Hotel'}
      </button>
    </div>
  );
};

export const LocationExplorer: React.FC<LocationExplorerProps> = ({ lang, hotel }) => {
  const [viewMode, setViewMode] = useState<'split' | 'map' | '3d'>('split');
  const [mapTypeId, setMapTypeId] = useState<'roadmap' | 'hybrid'>('roadmap');
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim();

  const quickDirections = [
    {
      label:
        lang === 'ne'
          ? 'पशुपतिनाथ मन्दिर → होटल पैदल मार्ग'
          : lang === 'hi'
            ? 'पशुपतिनाथ मंदिर → होटल पैदल मार्ग'
            : 'From Pashupatinath Temple (450m Walk)',
      href: 'https://www.google.com/maps/dir/?api=1&origin=Pashupatinath+Temple+Kathmandu&destination=Hotel+Ananda+Pashupati+Tilganga+Kathmandu&travelmode=walking',
    },
    {
      label:
        lang === 'ne'
          ? 'त्रिभुवन विमानस्थल → होटल (५ मिनेट)'
          : lang === 'hi'
            ? 'त्रिभुवन एयरपोर्ट → होटल (5 मिनट)'
            : 'From Tribhuvan Int’l Airport (KTM · 1 km)',
      href: 'https://www.google.com/maps/dir/?api=1&origin=Tribhuvan+International+Airport+Kathmandu&destination=Hotel+Ananda+Pashupati+Tilganga+Kathmandu&travelmode=driving',
    },
  ];

  return (
    <div className="bg-white border border-[#E2E0D6] rounded-xl overflow-hidden">
      <div className="p-5 border-b border-[#E2E0D6] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1B6BB0]">
            <Compass className="w-3.5 h-3.5" />
            <span>
              {lang === 'ne'
                ? 'गुगल म्याप्स र ३डी क्याम्पस दृश्य'
                : lang === 'hi'
                  ? 'गूगल मैप्स एवं 3D कैंपस दृश्य'
                  : 'Google Maps Platform & Interactive 3D Campus'}
            </span>
          </div>
          <h2 className="text-xl font-semibold text-[#18201B] mt-0.5">
            {lang === 'ne'
              ? 'स्थान, मार्गनिर्देशन र आसपासका स्थलहरू'
              : lang === 'hi'
                ? 'स्थान, दिशा-निर्देश एवं आस-पास के प्रमुख स्थल'
                : 'Location, Turn-by-Turn Directions & 3D Surroundings'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex border border-[#E2E0D6] rounded-md overflow-hidden bg-[#FAFAF7]">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`px-3 py-1.5 font-medium cursor-pointer ${viewMode === 'split' ? 'bg-[#18201B] text-white' : 'text-[#525C56] hover:text-[#18201B]'}`}
            >
              Split View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`px-3 py-1.5 font-medium cursor-pointer inline-flex items-center gap-1 ${viewMode === 'map' ? 'bg-[#1B6BB0] text-white' : 'text-[#525C56] hover:text-[#18201B]'}`}
            >
              <MapPin className="w-3 h-3" /> Google Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`px-3 py-1.5 font-medium cursor-pointer inline-flex items-center gap-1 ${viewMode === '3d' ? 'bg-[#38A333] text-white' : 'text-[#525C56] hover:text-[#18201B]'}`}
            >
              <Layers className="w-3 h-3" /> 3D Campus
            </button>
          </div>

          {viewMode !== '3d' && apiKey && (
            <button
              type="button"
              onClick={() => setMapTypeId((prev) => (prev === 'roadmap' ? 'hybrid' : 'roadmap'))}
              className="px-3 py-1.5 rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] font-medium text-[#18201B] cursor-pointer"
            >
              {mapTypeId === 'roadmap' ? 'Satellite' : 'Map'}
            </button>
          )}

          <a
            href="https://www.google.com/maps/dir/?api=1&destination=Hotel+Ananda+Pashupati+Tilganga+Kathmandu"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#C2410C] text-white font-semibold inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open in Google Maps
          </a>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        <div className={`grid gap-4 ${viewMode === 'split' ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
          {viewMode !== '3d' && (
            <div>
              {apiKey ? (
                <APIProvider
                  apiKey={apiKey}
                  libraries={['marker']}
                  language={lang}
                  region="NP"
                >
                  <HotelGoogleMapCanvas lang={lang} hotel={hotel} mapTypeId={mapTypeId} />
                </APIProvider>
              ) : (
                <div className="h-[320px] sm:h-[440px] w-full rounded-xl border border-[#E2E0D6] bg-[#FAFAF7] p-5 sm:p-6 flex flex-col items-center justify-center text-center space-y-3">
                  <MapPin className="w-8 h-8 text-[#38A333]" />
                  <h3 className="text-base font-semibold text-[#18201B]">
                    Hotel Ananda Pashupati — Tilganga-08, Kathmandu
                  </h3>
                  <p className="text-xs text-[#525C56] max-w-md">
                    Interactive Google Map preview is unavailable in this environment. Open direct Google Maps navigation below for live turn-by-turn routes.
                  </p>
                  <a
                    href="https://www.google.com/maps/dir/?api=1&destination=Hotel+Ananda+Pashupati+Tilganga+Kathmandu"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-semibold hover:bg-[#257521]"
                  >
                    <Navigation className="w-3.5 h-3.5" /> Open Turn-by-Turn Directions
                  </a>
                </div>
              )}
            </div>
          )}

          {viewMode !== 'map' && (
            <div>
              <LocationCampus3D
                lang={lang}
                pashupatiMeters={hotel?.pashupatinath_distance_m || 450}
                airportKm={hotel?.airport_distance_km || 1}
              />
            </div>
          )}
        </div>

        {/* Turn-by-turn route shortcut strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap gap-2">
            {quickDirections.map((d) => (
              <a
                key={d.label}
                href={d.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#FAFAF7] border border-[#E2E0D6] text-[#18201B] hover:border-[#38A333] hover:text-[#257521] font-medium"
              >
                <Navigation className="w-3.5 h-3.5 text-[#38A333]" />
                {d.label}
              </a>
            ))}
          </div>
          <span className="text-[11px] text-[#525C56]">
            {viewMode !== 'map'
              ? 'Drag to orbit · Scroll to zoom · Click any 3D landmark to focus'
              : 'Interactive Google Map · Click marker pin for directions'}
          </span>
        </div>
      </div>
    </div>
  );
};
