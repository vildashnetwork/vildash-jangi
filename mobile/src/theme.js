import { createContext, useContext } from 'react';

// Keep the Vildash brand palette centralized here.
export const colors = {
  ink: '#102A43',
  inkSoft: '#243B53',
  surface: '#FFFFFF',
  background: '#F3F7F8',
  line: '#DCE6E8',
  muted: '#627786',
  accent: '#00B88A',
  accentForeground: '#062A25',
  success: '#087F5B',
  warning: '#9A6700',
  danger: '#B42318',
  accentWash: '#E6F7F1',
};

export const darkColors = {
  ink: '#E8F0F5',
  inkSoft: '#C8D6E0',
  surface: '#142533',
  background: '#0B1720',
  line: '#263B49',
  muted: '#9EB0BB',
  accent: '#35D0A2',
  accentForeground: '#062A25',
  success: '#66D2A6',
  warning: '#F2C266',
  danger: '#FF8A80',
  accentWash: '#163B35',
};

export const ThemeContext = createContext(colors);
export const useThemeColors = () => useContext(ThemeContext);
