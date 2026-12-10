import { Link } from 'react-router-dom'

export default function DisabledLogin() {
    return <main className="preview-account-notice">
        <h1>Account setup is unavailable in this demo</h1>
        <p>No credentials are collected. Use the fictional mailbox to explore the app.</p>
        <Link to="/mail">Return to mail</Link>
    </main>
}
