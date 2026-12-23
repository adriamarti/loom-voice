import * as stylex from '@stylexjs/stylex';
import { colors } from '@floogic/ui/tokens/colors.stylex';
import { elevation } from '@floogic/ui/tokens/elevation.stylex';
import { shape } from '@floogic/ui/tokens/shape.stylex';
import { fonts } from '@floogic/ui/tokens/typography.stylex';

/**
 * Custom LoomVoice Obsidian Studio theme overriding @floogic/ui StyleX VarGroups.
 * Matches loomvoice.com: deep matte obsidian surfaces (#09090B / #14141A),
 * whisper-thin white hairlines, and solar-gold -> tangerine -> coral-rose accents.
 */
export const loomVoiceColors = stylex.createTheme(colors, {
  textStrong: 'rgba(245, 245, 248, 0.96)',
  textWeak: 'rgba(176, 176, 192, 0.84)',
  textBrand: '#FFD23F',
  textDisabled: 'rgba(245, 245, 248, 0.28)',
  textError: '#F87186',
  textWarning: '#FFD23F',
  textSuccess: '#5CE09B',
  textInformation: '#7CC6FE',

  textInverseStrong: '#09090B',
  textInverseWeak: 'rgba(9, 9, 11, 0.72)',
  textInverseDisabled: 'rgba(9, 9, 11, 0.32)',

  iconNeutral: 'rgba(186, 186, 200, 0.72)',
  iconBrand: '#FF9832',
  iconDisabled: 'rgba(245, 245, 248, 0.24)',
  iconError: '#F87186',
  iconWarning: '#FFD23F',
  iconSuccess: '#5CE09B',
  iconInformation: '#7CC6FE',

  iconInverse: 'rgba(9, 9, 11, 0.72)',
  iconInverseStrong: '#09090B',
  iconInverseDisabled: 'rgba(9, 9, 11, 0.30)',

  strokeStrong: 'rgba(255, 255, 255, 0.22)',
  strokeWeak: 'rgba(255, 255, 255, 0.085)',
  strokeSelected: '#FFD23F',
  strokeFocus: '#FFD23F',
  strokeDisabled: 'rgba(255, 255, 255, 0.06)',

  strokeBrandStrong: 'rgba(255, 152, 50, 0.78)',
  strokeBrandWeak: 'rgba(255, 152, 50, 0.26)',
  strokeErrorStrong: 'rgba(244, 93, 120, 0.80)',
  strokeErrorWeak: 'rgba(244, 93, 120, 0.26)',
  strokeWarningStrong: 'rgba(255, 210, 63, 0.78)',
  strokeWarningWeak: 'rgba(255, 210, 63, 0.26)',
  strokeSuccessStrong: 'rgba(92, 224, 155, 0.78)',
  strokeSuccessWeak: 'rgba(92, 224, 155, 0.26)',
  strokeInformationStrong: 'rgba(124, 198, 254, 0.78)',
  strokeInformationWeak: 'rgba(124, 198, 254, 0.24)',

  strokeInverseStrong: 'rgba(9, 9, 11, 0.42)',
  strokeInverseWeak: 'rgba(9, 9, 11, 0.14)',
  strokeInverseDisabled: 'rgba(9, 9, 11, 0.10)',

  fillStrong: '#F5F5F8',
  fillWeak: 'rgba(255, 255, 255, 0.055)',
  fillWeaker: 'rgba(255, 255, 255, 0.028)',
  fillHover: 'rgba(255, 255, 255, 0.08)',
  fillPress: 'rgba(255, 255, 255, 0.13)',
  fillSelected: '#F5F5F8',
  fillDisabled: 'rgba(255, 255, 255, 0.06)',
  fillOverlay: 'rgba(5, 5, 8, 0.78)',

  fillBrandStrong: '#FF9436',
  fillBrandWeak: 'rgba(255, 148, 54, 0.12)',
  fillErrorStrong: '#F15578',
  fillErrorWeak: 'rgba(241, 85, 120, 0.13)',
  fillWarningStrong: '#FFD23F',
  fillWarningWeak: 'rgba(255, 210, 63, 0.11)',
  fillSuccessStrong: '#4ADE80',
  fillSuccessWeak: 'rgba(74, 222, 128, 0.12)',
  fillInformationStrong: '#7CC6FE',
  fillInformationWeak: 'rgba(124, 198, 254, 0.11)',

  fillInverseStrong: '#09090B',
  fillInverseWeak: 'rgba(9, 9, 11, 0.08)',
  fillInverseHover: 'rgba(9, 9, 11, 0.14)',
  fillInversePress: 'rgba(9, 9, 11, 0.22)',
  fillInverseDisabled: 'rgba(9, 9, 11, 0.10)',

  fillWhite: '#FFFFFF',
  fillYellow: '#FFD23F',

  backgroundBase: '#0E0E12',
  backgroundRaised: '#14141A',
  backgroundOverlay: '#111116',
  backgroundSunken: '#09090B',
  backgroundField: '#0C0C10',
  backgroundAlternate: '#14141A',
  backgroundInput: '#0C0C10',
  backgroundBrand: '#FF9436',
  backgroundInverse: '#F5F5F8',

  accent: '#FF9436',
  focus: '#FFD23F',
});

export const loomVoiceFonts = stylex.createTheme(fonts, {
  sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", sans-serif',
  serif: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif',
  mono: '"SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
});

export const loomVoiceShape = stylex.createTheme(shape, {
  radius0: '0px',
  radiusSm: '8px',
  radiusMd: '12px',
  radiusLg: '16px',
  radiusXl: '20px',
  radiusFull: '9999px',
});

export const loomVoiceElevation = stylex.createTheme(elevation, {
  elev1: '0 1px 2px rgba(0, 0, 0, 0.45)',
  elev2: '0 8px 24px -8px rgba(0, 0, 0, 0.65)',
  elev3: '0 16px 40px -12px rgba(0, 0, 0, 0.78)',
  elev4: '0 24px 64px -16px rgba(0, 0, 0, 0.88)',
});

/**
 * Applies the compiled LoomVoice StyleX theme classes directly onto <html>
 * so Radix UI Portals (Select dropdowns, Tooltips, etc.) inherit every token.
 */
export function applyLoomVoiceTheme(): void {
  const { className } = stylex.props(
    loomVoiceColors,
    loomVoiceFonts,
    loomVoiceShape,
    loomVoiceElevation
  );
  if (!className) return;
  const tokens = className.split(/\s+/).filter(Boolean);
  document.documentElement.classList.add(...tokens);
  document.documentElement.dataset.theme = 'loomvoice-obsidian';
}
