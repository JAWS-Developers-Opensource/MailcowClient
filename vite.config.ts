import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ mode }) => {
    const preview = mode === 'preview'
    return {
        plugins: [
            react(),
            {
                name: 'enforce-renderer-build-boundaries',
                apply: 'build',
                generateBundle(_options, bundle) {
                    for (const output of Object.values(bundle)) {
                        if (output.type !== 'chunk') continue
                        for (const module of Object.keys(output.modules)) {
                            const id = module.replaceAll('\\', '/')
                            if (!preview && id.includes('/src/preview/')) this.error(`Preview module in desktop build: ${id}`)
                            if (preview && (/\/node_modules\/(?:electron|keytar|tsdav|nodemailer|imapflow)\//.test(id) ||
                                /\/src\/electron\/(?!core\/(?:calendar|desktop|external-url|sieve|vcard)\.ts$)/.test(id) ||
                                /\/pages\/Auth\/LoginPage\.tsx$/.test(id))) {
                                this.error(`Native, transport or login module in preview build: ${id}`)
                            }
                        }
                    }
                },
            },
            preview && {
                name: 'fictional-preview-html',
                transformIndexHtml: {
                    order: 'pre',
                    handler(html) {
                        return {
                            html: html.replace(/<link\b[^>]*(?:https?:\/\/|\/vite\.svg)[^>]*>/gi, ''),
                            tags: [{
                                tag: 'meta',
                                attrs: {
                                    'http-equiv': 'Content-Security-Policy',
                                    content: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'",
                                },
                                injectTo: 'head-prepend',
                            }],
                        }
                    },
                },
            },
        ],
        resolve: {
            alias: preview ? [{
                // Never include the real onboarding form in the public build.
                find: /^.*\/pages\/Auth\/LoginPage(?:\.tsx)?$/,
                replacement: fileURLToPath(new URL('./src/preview/DisabledLogin.tsx', import.meta.url)),
            }] : [],
        },
        base: './',
        build: { outDir: preview ? 'dist-preview' : 'dist-react' },
        server: { port: 6969, strictPort: true },
    }
})
    