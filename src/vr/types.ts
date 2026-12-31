export type MediaKind = 'tv' | 'movie';

export interface VRAnimeItem {
  id: string;
  tmdbId?: string;
  mediaType: MediaKind;
  title: string;
  year: string;
  rating: string;
  overview: string;
  posterUrl: string;
  backdropUrl: string;
  category: 'featured' | 'trending' | 'movies' | 'continue';
  season?: number;
  episode?: number;
  trailerKey?: string;
}

export interface VRSeatDef {
  index: number;
  row: number;
  col: number;
  label: string;
  x: number;
  floorY: number;
  z: number;
  yaw: number;
}

export type LightingPreset = 'cinema' | 'dim' | 'house';

export type CatalogCategory = 'featured' | 'trending' | 'movies' | 'continue';

export interface CinemaSettings {
  accent: string;
  idProvider: 'tmdb' | 'liteanime';
}

export interface ControllerButtonRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  action: 'tab' | 'select' | 'prev' | 'next' | 'zoom' | 'trailer' | 'player' | 'lights' | 'stand';
  value?: string;
}
