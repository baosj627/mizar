import type { MapNavigationWire } from '../../core/src/map.ts';
export function snapshotMapNavigationWire(input: unknown): MapNavigationWire;
export function mapNavigationURL(input: Omit<MapNavigationWire, 'signal'>): string;
