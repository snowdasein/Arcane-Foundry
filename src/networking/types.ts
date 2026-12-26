/**
 * Phase 1 architectural contract for authoritative real-time multiplayer transport.
 * No simulated or fake multiplayer connections exist in Phase 1.
 */

export type ConnectionPhase = 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface PlayerNetSnapshot {
  entityId: string;
  position: [number, number, number];
  rotationY: number;
  sequence: number;
  timestampMs: number;
}

export interface NetTransportConfig {
  serverUrl: string;
  tickRateHz: number;
  interpolationBufferMs: number;
}
