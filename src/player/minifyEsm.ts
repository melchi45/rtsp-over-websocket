import { transformWithEsbuild, type Plugin } from 'vite';

/** Vite does not take the white space out of an ES library, so that the program that uses it can still leave out
 * unused parts. Nothing can be left out of this one: it registers a custom element. That was a quarter of the file. */
export const minifyEsm = (mode: string): Plugin => ({
  name: 'minify-esm',
  apply: 'build',
  enforce: 'post',
  renderChunk: {
    order: 'post',
    async handler(code, chunk, { format }) {
      if (format !== 'es' || mode === 'development') return null;
      const result = await transformWithEsbuild(code, chunk.fileName, { minify: true, sourcemap: false, target: 'esnext', loader: 'js' });
      return { code: result.code, map: null };
    }
  }
});
