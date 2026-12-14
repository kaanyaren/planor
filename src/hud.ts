import type { FlightState } from './flightModel';

export type CameraMode = 'chase' | 'orbit';

export interface HudHandle {
  update(state: FlightState, dt: number, cameraMode: CameraMode): void; // vario yumuşatması dt ile; değişmeyen metni yazmaz
  reset(): void; // vario tamponu + kart durumu sıfırlanır; yardım kartının açıklığı DEĞİŞMEZ
  dismissHelpOnFlightInput(): void; // ilk uçuş girdisinde yardım kartını kapatır (kapalıysa hiçbir şey yapmaz)
}

export function createHud(root: HTMLElement): HudHandle {
  void root;
  throw new Error('not implemented');
}
