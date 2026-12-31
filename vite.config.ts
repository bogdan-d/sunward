import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  base: './', // relative paths, so the build works from any folder
  worker: { format: 'es' }, // load the lens and galaxy calculations only when visiting those scenes
  build: {
    target: 'esnext',
    // Let browsers keep the renderer across releases and share the core maths with lazy modules.
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'three-core', test: /\/three\/build\/three\.core\.js$/ },
      { name: 'three-renderer', test: /\/three\/build\/three\.module\.js$/ },
      { name: 'flight-instruments', includeDependenciesRecursively: false, test: /\/view\/(scout|orbital-kit|flight-events|visitor|ring-ice|echo-relay|corer)\.ts$/ },
    ] } } },
  },
  // browsers only show things in a headset that come over https, so make a certificate for it here
  plugins: mode === 'vr' ? [basicSsl()] : [],
}))
