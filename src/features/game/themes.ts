import { IconName } from '../../shared/ui/icons';
import { readStorage, writeStorage } from '../../shared/utils/storage';

export type HighwayThemeId = 'sunset' | 'midnight' | 'canyon';

export interface HighwayTheme {
  id: HighwayThemeId;
  name: string;
  shortName: string;
  icon: IconName;
  skyZenith: string;
  skyMid: string;
  skyCoral: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number;
  sceneBg: string;
  groundColor: string;
  mesaNearColor: string;
  mesaFarColor: string;
  trunkColor: string;
  frondColor: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyLightColor: string;
  keyLightIntensity: number;
  rimLightColor: string;
  rimLightIntensity: number;
  reflectorColor: string;
  reflectorEmissive: string;
  lampEmissive: string;
  starOpacity: number;
  sunTint: string;
  bloomStrength: number;
  asphaltEdge: string;
  asphaltCenter: string;
  shoulderColor: string;
}

export const HIGHWAY_THEMES: HighwayTheme[] = [
  {
    id: 'sunset',
    name: 'Sunset Coast',
    shortName: 'Sunset',
    icon: 'sun',
    skyZenith: '#13142e',
    skyMid: '#4a2057',
    skyCoral: '#d9534f',
    skyHorizon: '#ffae42',
    fogColor: '#3d1f47',
    fogDensity: 0.005,
    sceneBg: '#211534',
    groundColor: '#251733',
    mesaNearColor: '#3a204a',
    mesaFarColor: '#52254e',
    trunkColor: '#2e1d36',
    frondColor: '#1b1429',
    hemiSky: '#ffc078',
    hemiGround: '#2a1c42',
    hemiIntensity: 1.25,
    keyLightColor: '#ffe3ba',
    keyLightIntensity: 1.85,
    rimLightColor: '#ff7b54',
    rimLightIntensity: 1.15,
    reflectorColor: '#ffd43b',
    reflectorEmissive: '#f59f00',
    lampEmissive: '#ffb703',
    starOpacity: 0.7,
    sunTint: '#ffffff',
    bloomStrength: 0.16,
    asphaltEdge: '#1e1d2b',
    asphaltCenter: '#2b2a3e',
    shoulderColor: '#f59f00',
  },
  {
    id: 'midnight',
    name: 'Midnight Neon',
    shortName: 'Midnight',
    icon: 'moon',
    skyZenith: '#060818',
    skyMid: '#0e1738',
    skyCoral: '#1f2b66',
    skyHorizon: '#3f3d8a',
    fogColor: '#0e1535',
    fogDensity: 0.0056,
    sceneBg: '#090d22',
    groundColor: '#0d1124',
    mesaNearColor: '#171f42',
    mesaFarColor: '#232758',
    trunkColor: '#131936',
    frondColor: '#0c1026',
    hemiSky: '#74c0fc',
    hemiGround: '#14122b',
    hemiIntensity: 1.05,
    keyLightColor: '#d0ebff',
    keyLightIntensity: 1.5,
    rimLightColor: '#38d9a9',
    rimLightIntensity: 1.25,
    reflectorColor: '#66d9e8',
    reflectorEmissive: '#15aabf',
    lampEmissive: '#74c0fc',
    starOpacity: 0.95,
    sunTint: '#a5d8ff',
    bloomStrength: 0.22,
    asphaltEdge: '#121524',
    asphaltCenter: '#1b2036',
    shoulderColor: '#3bc9db',
  },
  {
    id: 'canyon',
    name: 'Canyon Day',
    shortName: 'Canyon',
    icon: 'mountain',
    skyZenith: '#1c7ed6',
    skyMid: '#4dabf7',
    skyCoral: '#a5d8ff',
    skyHorizon: '#ffe8cc',
    fogColor: '#d9b99b',
    fogDensity: 0.0038,
    sceneBg: '#8ecae6',
    groundColor: '#b57b52',
    mesaNearColor: '#a65438',
    mesaFarColor: '#c46c49',
    trunkColor: '#5c4033',
    frondColor: '#2b593f',
    hemiSky: '#fff4e6',
    hemiGround: '#8c5332',
    hemiIntensity: 1.55,
    keyLightColor: '#fff9db',
    keyLightIntensity: 2.1,
    rimLightColor: '#ffd8a8',
    rimLightIntensity: 0.8,
    reflectorColor: '#ffe066',
    reflectorEmissive: '#fab005',
    lampEmissive: '#fff3bf',
    starOpacity: 0.0,
    sunTint: '#fff9db',
    bloomStrength: 0.09,
    asphaltEdge: '#2c2e38',
    asphaltCenter: '#3a3d4a',
    shoulderColor: '#fcc419',
  },
];

const THEME_STORAGE_KEY = 'quiz-drive:highway-theme:v1';

export function getSelectedThemeId(): HighwayThemeId {
  const saved = readStorage<string>(THEME_STORAGE_KEY, 'sunset');
  if (saved === 'sunset' || saved === 'midnight' || saved === 'canyon') {
    return saved;
  }
  return 'sunset';
}

export function setSelectedThemeId(id: HighwayThemeId): void {
  writeStorage(THEME_STORAGE_KEY, id);
}

export function getThemeById(id: HighwayThemeId): HighwayTheme {
  return HIGHWAY_THEMES.find((t) => t.id === id) ?? HIGHWAY_THEMES[0];
}
