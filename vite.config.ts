import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';

// Rayfin connector entities use TC39 (Stage 3) decorators, so SWC must compile them.
// Do not switch to experimentalDecorators.
export default defineConfig({
  plugins: [
    react({
      useAtYourOwnRisk_mutateSwcOptions({ jsc }) {
        if (!jsc?.parser) return;
        jsc.parser.decorators = true;
        jsc.transform = { ...jsc.transform, decoratorVersion: '2022-03' };
      },
    }),
  ],
  server: { port: 5173 },
  build: { target: 'es2022', outDir: 'dist' },
  esbuild: { target: 'es2022' },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
});
