const en = {
    title: 'Connect to Mailcow', intro: 'Enter the address of the Mailcow server you trust. No administrator key is needed.',
    email: 'Mailbox email', host: 'Mailcow server', discover: 'Discover services', services: 'Service discovery',
    signIn: 'Connect mailbox', password: 'Mailbox or app password', guided: 'Use browser sign-in and an app password',
    help: 'Sign in to your Mailcow user portal in the system browser, complete any MFA, and create an app password with IMAP access. Enable SMTP and DAV if needed. Return here and enter that password.',
    native: 'Sign in with the configured provider', nativeHelp: 'A registered desktop provider is available. You will sign in in your system browser; mailbox access must still be verified.',
    noNative: 'Browser sign-in alone does not grant mailbox access.', trust: 'I trust these additional mail servers to receive my credentials:',
    passwordHelp: 'Use your regular password if your server allows it, or use an app password. Do not append a one-time code.',
    back: 'Change server', cancel: 'Cancel', working: 'Checking…', opened: 'Browser opened. Create an app password, then return here.',
    done: 'Mailbox verified', continue: 'Open mailbox', verified: 'Verified', unverified: 'Not verified',
    discovered: 'Discovered', default: 'Standard setting; not yet verified', unavailable: 'Unavailable',
    'configuration-required': 'Configuration required', 'temporarily-failing': 'Discovery failed; not yet verified',
    imap: 'Incoming mail', smtp: 'Outgoing mail', caldav: 'Calendar', carddav: 'Contacts', sieve: 'Filters',
    invalid: 'Check the mailbox address and server name.', network: 'Could not connect securely. Check the server, certificate and network.',
    discovery: 'Discovery expired or returned invalid settings. Discover services again.', mailbox: 'Mailbox verification failed. Check your password and IMAP permissions.',
    identity: 'The provider did not verify this mailbox address.', reauth: 'Sign in again for this account.', denied: 'Browser sign-in was declined.',
    cancelled: 'Connection cancelled.', provider: 'This provider is not compatible. Use an app password instead.', trustError: 'The credential destination is not trusted.',
    vault: 'Could not access the OS credential vault. Unlock the keychain and try again.', timeout: 'The connection timed out. Try again.',
    vaultNote: 'Credentials stay in the operating system’s credential vault.', tls: 'TLS', starttls: 'Required STARTTLS',
};
type Copy = typeof en;
const it: Copy = {
    title: 'Collega Mailcow', intro: 'Inserisci il server Mailcow di cui ti fidi. Non serve una chiave amministrativa.',
    email: 'Indirizzo della casella', host: 'Server Mailcow', discover: 'Rileva servizi', services: 'Servizi rilevati',
    signIn: 'Collega casella', password: 'Password della casella o per app', guided: 'Accedi dal browser e usa una password per app',
    help: 'Accedi al portale utenti Mailcow nel browser di sistema, completa la verifica MFA e crea una password per app con accesso IMAP. Abilita SMTP e DAV se necessari. Torna qui e inserisci la password.',
    native: 'Accedi con il fornitore configurato', nativeHelp: 'È disponibile un fornitore registrato. Accedi con il browser di sistema; l’accesso alla casella deve essere verificato.',
    noNative: 'L’accesso dal browser da solo non consente l’accesso alla casella.', trust: 'Autorizzo questi altri server a ricevere le mie credenziali:',
    passwordHelp: 'Usa la password normale se consentita dal server, oppure una password per app. Non aggiungere un codice monouso.',
    back: 'Cambia server', cancel: 'Annulla', working: 'Verifica…', opened: 'Browser aperto. Crea una password per app e torna qui.',
    done: 'Casella verificata', continue: 'Apri casella', verified: 'Verificato', unverified: 'Non verificato',
    discovered: 'Rilevato', default: 'Impostazione standard; da verificare', unavailable: 'Non disponibile',
    'configuration-required': 'Configurazione richiesta', 'temporarily-failing': 'Rilevamento non riuscito; da verificare',
    imap: 'Posta in arrivo', smtp: 'Posta in uscita', caldav: 'Calendario', carddav: 'Contatti', sieve: 'Filtri',
    invalid: 'Controlla indirizzo e server.', network: 'Connessione sicura non riuscita. Controlla server, certificato e rete.',
    discovery: 'Rilevamento scaduto o non valido. Rileva nuovamente i servizi.', mailbox: 'Verifica non riuscita. Controlla password e permessi IMAP.',
    identity: 'Il fornitore non ha verificato questo indirizzo.', reauth: 'Accedi di nuovo a questo account.', denied: 'Accesso dal browser rifiutato.',
    cancelled: 'Connessione annullata.', provider: 'Fornitore non compatibile. Usa una password per app.', trustError: 'Destinazione delle credenziali non attendibile.',
    vault: 'Portachiavi non disponibile. Sbloccalo e riprova.', timeout: 'Tempo scaduto. Riprova.',
    vaultNote: 'Le credenziali rimangono nel portachiavi del sistema operativo.', tls: 'TLS', starttls: 'STARTTLS obbligatorio',
};
const de: Copy = {
    title: 'Mit Mailcow verbinden', intro: 'Gib den vertrauenswürdigen Mailcow-Server ein. Ein Administratorschlüssel wird nicht benötigt.',
    email: 'E-Mail-Adresse', host: 'Mailcow-Server', discover: 'Dienste ermitteln', services: 'Diensterkennung',
    signIn: 'Postfach verbinden', password: 'Postfach- oder App-Passwort', guided: 'Browser-Anmeldung und App-Passwort verwenden',
    help: 'Melde dich im Mailcow-Benutzerportal im Systembrowser an, schließe die MFA ab und erstelle ein App-Passwort mit IMAP-Zugriff. Aktiviere bei Bedarf SMTP und DAV. Gib das Passwort danach hier ein.',
    native: 'Mit dem eingerichteten Anbieter anmelden', nativeHelp: 'Ein registrierter Anbieter ist vorhanden. Die Anmeldung erfolgt im Systembrowser; der Postfachzugriff wird separat geprüft.',
    noNative: 'Eine Browser-Anmeldung allein erlaubt keinen Postfachzugriff.', trust: 'Diese weiteren Mailserver dürfen meine Zugangsdaten erhalten:',
    passwordHelp: 'Verwende dein normales Passwort, wenn der Server es erlaubt, oder ein App-Passwort. Hänge keinen Einmalcode an.',
    back: 'Server ändern', cancel: 'Abbrechen', working: 'Wird geprüft…', opened: 'Browser geöffnet. Erstelle ein App-Passwort und kehre dann hierher zurück.',
    done: 'Postfach geprüft', continue: 'Postfach öffnen', verified: 'Geprüft', unverified: 'Nicht geprüft',
    discovered: 'Erkannt', default: 'Standardeinstellung; noch nicht geprüft', unavailable: 'Nicht verfügbar',
    'configuration-required': 'Einrichtung erforderlich', 'temporarily-failing': 'Erkennung fehlgeschlagen; noch nicht geprüft',
    imap: 'Posteingang', smtp: 'Postausgang', caldav: 'Kalender', carddav: 'Kontakte', sieve: 'Filter',
    invalid: 'Prüfe E-Mail-Adresse und Servernamen.', network: 'Sichere Verbindung fehlgeschlagen. Prüfe Server, Zertifikat und Netzwerk.',
    discovery: 'Erkennung abgelaufen oder ungültig. Ermittle die Dienste erneut.', mailbox: 'Postfachprüfung fehlgeschlagen. Prüfe Passwort und IMAP-Berechtigung.',
    identity: 'Der Anbieter hat diese Postfachadresse nicht bestätigt.', reauth: 'Melde dich erneut bei diesem Konto an.', denied: 'Browser-Anmeldung abgelehnt.',
    cancelled: 'Verbindung abgebrochen.', provider: 'Anbieter nicht kompatibel. Verwende ein App-Passwort.', trustError: 'Das Ziel für Zugangsdaten ist nicht vertrauenswürdig.',
    vault: 'Der Zugangsspeicher ist nicht verfügbar. Entsperre den Schlüsselbund und versuche es erneut.', timeout: 'Zeitüberschreitung. Versuche es erneut.',
    vaultNote: 'Zugangsdaten bleiben im Zugangsspeicher des Betriebssystems.', tls: 'TLS', starttls: 'STARTTLS erforderlich',
};
export const onboarding = { en, it, de };
export function errorCopy(e: unknown, copy: Copy): string {
    const code = e instanceof Error ? /auth\/([a-z]+)/.exec(e.message)?.[1] : undefined;
    if (code === 'trust') return copy.trustError;
    const known = ['invalid', 'network', 'discovery', 'mailbox', 'identity', 'reauth', 'denied', 'cancelled', 'provider', 'vault', 'timeout'] as const;
    return copy[known.find(k => k === code) ?? 'network'];
}
