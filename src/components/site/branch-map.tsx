"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/**
 * Branch map.
 *
 * Renders a real schematic map from verified coordinates only. It deliberately
 * makes no network requests (no tile vendor, no API key, no member data leaving
 * the page) so it stays fast on slow connections and privacy-safe.
 *
 * When coordinates are supplied, a light graticule is drawn and each branch is
 * plotted by projected lat/lng. "Open in maps" hands off to the visitor's own
 * map provider for turn-by-turn directions.
 */
export interface MapPoint {
  id: string;
  name: string;
  city: string | null;
  latitude: number;
  longitude: number;
}

const WIDTH = 900;
const HEIGHT = 460;

export function BranchMap({ points }: { points: MapPoint[] }) {
  const [selected, setSelected] = useState<string | null>(points[0]?.id ?? null);
  const [nonce] = useState(() => Math.random().toString(36).slice(2));

  const projection = useMemo(() => {
    if (points.length === 0) return null;
    const lats = points.map((p) => p.latitude);
    const lngs = points.map((p) => p.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const padLat = Math.max(0.35, (maxLat - minLat) * 0.35);
    const padLng = Math.max(0.35, (maxLng - minLng) * 0.35);
    const bounds = {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    };
    const project = (lat: number, lng: number) => ({
      x: ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * (WIDTH - 120) + 60,
      y: ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * (HEIGHT - 100) + 50,
    });
    return { project, bounds };
  }, [points]);

  const active = points.find((point) => point.id === selected) ?? null;

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-ink">
      <div className="relative">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-[320px] w-full sm:h-[420px]"
          role="img"
          aria-label={
            points.length > 0
              ? `Schematic map showing ${points.length} verified church location${points.length === 1 ? "" : "s"}`
              : "Map awaiting verified church coordinates"
          }
        >
          <defs>
            <radialGradient id={`glow-${nonce}`} cx="50%" cy="0%" r="90%">
              <stop offset="0%" stopColor="#1b2c4d" />
              <stop offset="100%" stopColor="#0b1428" />
            </radialGradient>
            <pattern id={`grid-${nonce}`} width="46" height="46" patternUnits="userSpaceOnUse">
              <path d="M46 0H0v46" fill="none" stroke="#C8A45C" strokeOpacity="0.13" strokeWidth="0.7" />
            </pattern>
          </defs>
          <rect width={WIDTH} height={HEIGHT} fill={`url(#glow-${nonce})`} />
          <rect width={WIDTH} height={HEIGHT} fill={`url(#grid-${nonce})`} />

          {projection && (
            <>
              {points.map((point) => {
                const { x, y } = projection.project(point.latitude, point.longitude);
                const isActive = point.id === selected;
                return (
                  <g
                    key={point.id}
                    transform={`translate(${x} ${y})`}
                    className="cursor-pointer"
                    onClick={() => setSelected(point.id)}
                    role="button"
                    tabIndex={0}
                    aria-label={point.name}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") setSelected(point.id);
                    }}
                  >
                    {isActive && <circle r="24" fill="#C8A45C" opacity="0.16" />}
                    <circle r="11" fill={isActive ? "#C8A45C" : "#E4CE9B"} opacity="0.22" />
                    <circle r="5.5" fill={isActive ? "#C8A45C" : "#E4CE9B"} />
                    <text
                      x="0"
                      y="30"
                      textAnchor="middle"
                      fill={isActive ? "#FFFFFF" : "rgba(255,255,255,0.6)"}
                      fontSize="11"
                      fontFamily="Inter Variable, system-ui, sans-serif"
                    >
                      {point.city ?? point.name}
                    </text>
                  </g>
                );
              })}
            </>
          )}

          {!projection && (
            <g>
              <text
                x={WIDTH / 2}
                y={HEIGHT / 2 - 12}
                textAnchor="middle"
                fill="#E4CE9B"
                fontSize="13"
                letterSpacing="3"
                fontFamily="Inter Variable, system-ui, sans-serif"
              >
                GPS COORDINATES AWAITING CONFIRMATION
              </text>
              <text
                x={WIDTH / 2}
                y={HEIGHT / 2 + 16}
                textAnchor="middle"
                fill="rgba(255,255,255,0.42)"
                fontSize="11.5"
                fontFamily="Inter Variable, system-ui, sans-serif"
              >
                The map activates the moment the church supplies verified locations
              </text>
            </g>
          )}
        </svg>

        {active && (
          <div className="absolute bottom-3 left-3 right-3 rounded-xl border border-white/12 bg-ink/90 p-3 backdrop-blur sm:left-4 sm:right-auto sm:max-w-xs">
            <p className="text-[13px] font-semibold text-white">{active.name}</p>
            <p className="mt-0.5 text-[11.5px] text-white/55">
              {active.latitude.toFixed(4)}, {active.longitude.toFixed(4)}
            </p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${active.latitude},${active.longitude}`}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-semibold text-gold-soft hover:text-white"
            >
              Open in maps
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M7 17 17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
