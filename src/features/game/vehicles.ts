import { readStorage, writeStorage } from '../../shared/utils/storage';

export interface VehicleSpec {
  id: string;
  name: string;
  subtitle: string;
  bodyColor: string;
  stripeColor: string;
  accentColor: string;
  rimColor: string;
  glassColor: string;
  handlingLambda: number;
}

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'rosso-corsa',
    name: 'Rosso Corsa',
    subtitle: 'Racing Crimson',
    bodyColor: '#d90429',
    stripeColor: '#facc15',
    accentColor: '#ff4d1c',
    rimColor: '#e2e8f0',
    glassColor: '#d9e6f2',
    handlingLambda: 14.5,
  },
  {
    id: 'giallo-modena',
    name: 'Giallo Modena',
    subtitle: 'Signal Yellow',
    bodyColor: '#eab308',
    stripeColor: '#18181b',
    accentColor: '#facc15',
    rimColor: '#e2e8f0',
    glassColor: '#d9e6f2',
    handlingLambda: 14.2,
  },
  {
    id: 'blu-corsa',
    name: 'Blu Corsa',
    subtitle: 'Cobalt Metallic',
    bodyColor: '#1d4ed8',
    stripeColor: '#93c5fd',
    accentColor: '#38bdf8',
    rimColor: '#f1f5f9',
    glassColor: '#dbeafe',
    handlingLambda: 14.8,
  },
  {
    id: 'grigio-titanio',
    name: 'Grigio Titanio',
    subtitle: 'Liquid Silver',
    bodyColor: '#94a3b8',
    stripeColor: '#f97316',
    accentColor: '#f97316',
    rimColor: '#f8fafc',
    glassColor: '#cbd5e1',
    handlingLambda: 14.5,
  },
  {
    id: 'verde-british',
    name: 'Verde Corsa',
    subtitle: 'Emerald Metallic',
    bodyColor: '#059669',
    stripeColor: '#fde68a',
    accentColor: '#10b981',
    rimColor: '#e2e8f0',
    glassColor: '#d1fae5',
    handlingLambda: 15.0,
  },
];

const SELECTED_VEHICLE_KEY = 'quiz-drive:selected-vehicle:v3';

export function getSelectedVehicleId(): string {
  const id = readStorage<string>(SELECTED_VEHICLE_KEY, VEHICLES[0].id);
  return VEHICLES.some((v) => v.id === id) ? id : VEHICLES[0].id;
}

export function setSelectedVehicleId(id: string): void {
  if (VEHICLES.some((v) => v.id === id)) {
    writeStorage(SELECTED_VEHICLE_KEY, id);
  }
}

export function getVehicleById(id: string): VehicleSpec {
  return VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];
}
