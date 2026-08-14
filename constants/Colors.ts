/** Diet Detective brand palette */
export const Palette = {
  primary: '#346800',
  secondary: '#869677',
  tertiary: '#619b99',
  error: '#ff5449',
  neutral: '#90918B',
  /** Near-black for high-contrast body text */
  ink: '#1C2A0E',
  /** Soft page background */
  canvas: '#F3F4F0',
  /** Card / surface */
  surface: '#FFFFFF',
  /** Subtle borders */
  border: '#D8DCD4',
  /** Light primary wash */
  primarySoft: '#E8F0DC',
  /** Light tertiary wash */
  tertiarySoft: '#E4F1F0',
  /** Light error wash */
  errorSoft: '#FFECEB',
  white: '#FFFFFF',
} as const;

const tintColorLight = Palette.primary;
const tintColorDark = '#A8D47A';

export default {
  light: {
    text: Palette.ink,
    background: Palette.canvas,
    tint: tintColorLight,
    tabIconDefault: Palette.neutral,
    tabIconSelected: tintColorLight,
    primary: Palette.primary,
    secondary: Palette.secondary,
    tertiary: Palette.tertiary,
    error: Palette.error,
    neutral: Palette.neutral,
  },
  dark: {
    text: '#F3F4F0',
    background: '#12180E',
    tint: tintColorDark,
    tabIconDefault: Palette.neutral,
    tabIconSelected: tintColorDark,
    primary: Palette.primary,
    secondary: Palette.secondary,
    tertiary: Palette.tertiary,
    error: Palette.error,
    neutral: Palette.neutral,
  },
  palette: Palette,
};
