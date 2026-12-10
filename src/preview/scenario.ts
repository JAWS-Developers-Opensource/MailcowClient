export type Scenario = 'online' | 'offline' | 'error'

export const scenarioDescriptions: Record<Scenario, string> = {
    online: 'Mailbox changes stay in this tab. Nothing is sent.',
    offline: 'Simulated offline: requests will fail until you select Online.',
    error: 'Simulated error: the next request will fail once.',
}

let scenario: Scenario = 'online'
let consumed: (() => void) | undefined

export function selectScenario(value: Scenario, onConsumed: () => void) {
    scenario = value
    consumed = onConsumed
}

export function checkConnection() {
    if (scenario === 'offline') throw new Error('Demo is offline. Select Online and retry.')
    if (scenario === 'error') {
        scenario = 'online'
        consumed?.()
        throw new Error('Simulated demo error. Please retry.')
    }
}

export async function unavailable(): Promise<never> {
    throw new Error('This action is unavailable in the fictional browser demo.')
}
