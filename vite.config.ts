import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  base: './', // relative paths, so the build works from any folder
  build: { target: 'esnext' },
  // browsers only show things in a headset that come over https, so make a certificate for it here
  plugins: mode === 'vr' ? [basicSsl()] : [],
}))
