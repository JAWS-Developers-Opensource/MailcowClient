import { createRoot } from 'react-dom/client'

const root = createRoot(document.getElementById('root')!)

async function start() {
    if (import.meta.env.MODE === 'preview') {
        if (window.electron || /\bElectron\//i.test(navigator.userAgent) || !['https:', 'http:'].includes(location.protocol)) {
            root.render(<main><h1>This demo requires a web browser.</h1></main>)
            return
        }
        const { Preview } = await import('../preview/Preview')
        root.render(<Preview />)
    } else if (window.electron) {
        const { default: App } = await import('./App')
        root.render(<App />)
    } else {
        root.render(<main><h1>Desktop connection unavailable</h1><p>Open Mailcow Client in Electron to continue.</p></main>)
    }
}

void start()
