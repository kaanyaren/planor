import type * as THREE from 'three';
import type { FlightState, Input } from './flightModel';

export interface WorldHandle {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  terrainAt(x: number, z: number): { y: number; slopeDeg: number };
  syncGlider(state: FlightState, input: Input, dt: number): void; // konum + YXZ euler + yüzeyler + blob gölge
  setSize(width: number, height: number): void; // renderer + kamera oranı + DPR kırpma
}

export function createWorld(container: HTMLElement): WorldHandle {
  void container;
  throw new Error('not implemented');
}
