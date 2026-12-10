import { useEffect, useState } from 'react'
import App from '../ui/App'
import { createDemoBridge } from './bridge'
import { scenarioDescriptions, selectScenario, type Scenario } from './scenario'
import './preview.css'

// This module is reachable only from the explicit preview build.
Object.defineProperty(window, 'electron', { value: createDemoBridge() })
document.documentElement.classList.add('fictional-preview')

export function Preview() {
    const [scenario, setScenario] = useState<Scenario>('online')
    const [blockedLink, setBlockedLink] = useState(false)
    useEffect(() => {
        function limitNavigation(event: Event) {
            const anchor = event.target instanceof Element && event.target.closest('a[href]')
            if (!(anchor instanceof HTMLAnchorElement)) return
            const url = new URL(anchor.href)
            const inApp = url.origin === location.origin && url.pathname === location.pathname &&
                url.search === location.search && ['http:', 'https:'].includes(url.protocol)
            const localExport = anchor.hasAttribute('download') && url.protocol === 'blob:' && url.origin === location.origin
            if (!inApp && !localExport) {
                event.preventDefault()
                event.stopPropagation()
                setBlockedLink(true)
            }
        }
        for (const name of ['click', 'auxclick', 'contextmenu', 'dragstart']) document.addEventListener(name, limitNavigation, true)
        return () => {
            for (const name of ['click', 'auxclick', 'contextmenu', 'dragstart']) document.removeEventListener(name, limitNavigation, true)
        }
    }, [])
    return <>
        <aside className="preview-banner" aria-label="Demo controls">
            <strong>Demo - fictional data</strong>
            <span role="status">{blockedLink ? 'External links are disabled in this demo.' : scenarioDescriptions[scenario]}</span>
            <label>Simulation
                <select value={scenario} onChange={(event) => {
                    const value = event.currentTarget.value
                    if (value !== 'online' && value !== 'offline' && value !== 'error') return
                    selectScenario(value, () => setScenario('online'))
                    setBlockedLink(false)
                    setScenario(value)
                }}>
                    <option value="online">Online</option>
                    <option value="offline">Offline</option>
                    <option value="error">Fail next request</option>
                </select>
            </label>
        </aside>
        <div className="preview-app"><App /></div>
    </>
}
