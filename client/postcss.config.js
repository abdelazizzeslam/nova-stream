import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

/**
 * PostCSS safety pass: converts any CSS Color Level 4 space/slash `rgb(R G B / A)`
 * declarations into standard comma-separated `rgba(R, G, B, A)` so older Smart TV
 * browsers (LG WebOS 4/5/6, Tizen) never drop backgrounds or borders.
 */
const legacyColorSyntaxPlugin = () => ({
  postcssPlugin: 'legacy-color-syntax',
  Declaration(decl) {
    if (!decl.value || !decl.value.includes('/')) return;
    decl.value = decl.value.replace(
      /rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([^)]+)\)/g,
      (_m, r, g, b, alpha) => {
        const cleanAlpha = alpha.trim();
        if (cleanAlpha === '1') return `rgb(${r}, ${g}, ${b})`;
        return `rgba(${r}, ${g}, ${b}, ${cleanAlpha})`;
      },
    );
  },
});
legacyColorSyntaxPlugin.postcss = true;

export default {
  plugins: [tailwindcss(), legacyColorSyntaxPlugin(), autoprefixer()],
};
