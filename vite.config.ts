import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Rutas relativas: funciona en cualquier subcarpeta de GitHub Pages.
export default defineConfig({ base: './', plugins: [react()] })
