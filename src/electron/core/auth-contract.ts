export type Protocol = 'imap' | 'smtp' | 'caldav' | 'carddav' | 'sieve';
export type ServiceState = 'discovered' | 'default' | 'unavailable' | 'configuration-required' | 'temporarily-failing';
export type MailEndpoint = { host: string; port: number; secure: boolean };
export type AccountPublic = {
    id: string;
    email: string;
    host: string;
    method: 'password' | 'native';
    verified: Record<Protocol, boolean>;
    label?: string;
};
export type Discovery = {
    ticket: string;
    email: string;
    host: string;
    imap: MailEndpoint;
    smtp: MailEndpoint;
    services: Record<Protocol, ServiceState>;
    trustHosts: string[];
    native: boolean;
    issuer?: string;
};
export type AccountAddress = Pick<AccountPublic, 'email' | 'host'>;
export type LoginInput = { ticket: string; trustHosts: string[] };
export interface AuthBridge {
    discover(input: AccountAddress): Promise<Discovery>;
    openWeb(input: { ticket: string }): Promise<void>;
    password(input: LoginInput & { password: string }): Promise<AccountPublic>;
    native(input: LoginInput): Promise<AccountPublic>;
    restore(): Promise<AccountPublic | null>;
    accounts(): Promise<AccountPublic[]>;
    switchAccount(input: { id: string }): Promise<AccountPublic>;
    remove(input: { id: string }): Promise<void>;
    logout(): Promise<void>;
    cancel(): Promise<void>;
}
