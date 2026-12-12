// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import LanguageProvider from '../src/ui/src/contexts/LanguageProvider';
import MailPage from '../src/ui/src/pages/Mail/MailPage';
import type { MailBody, MailListResult, MailMessage } from '../src/electron/core/mail';

const account = {email:'one@example.test',host:'imap.example.test',id:'first'};
vi.mock('../src/ui/src/contexts/AuthContext', () => ({useAuth:() => ({account})}));
// Exercise the mailbox as a consumer of the reader, without depending on iframe rendering in jsdom.
vi.mock('../src/ui/src/components/email/SelectedEmailComponent', () => ({
    default:({email}:{email:MailBody}) => <section data-testid="reader">{email.subject}<output>{email.bodyHtml}</output></section>,
}));
const message = (uid:number, subject:string, folder='INBOX'):MailMessage => ({
    uid,subject,folder,flags:[],uidValidity:'14',from:'Alex <alex@example.test>',to:account.email,date:'2026-03-10T09:30:00Z',
});
const result = (emails: MailMessage[], nextBeforeUid?:number): MailListResult => ({
    success:true,emails,hasMore:!!nextBeforeUid, nextBeforeUid,total:100,uidValidity:'14',
});
const api = {
    folders:vi.fn(async () => ({success:true, folders:['INBOX','Corbeille'],details:[
        {name:'INBOX',path:'INBOX',delimiter:'/',role:'inbox'}, {name:'Corbeille',path:'Corbeille',delimiter:'/',role:'trash'},
    ]})),
    list:vi.fn<(request:Record<string,unknown>)=>Promise<MailListResult>>(),
    body:vi.fn<(request:Record<string,unknown>)=>Promise<MailBody>>(),
    trash:vi.fn(async () => ({success:true})), saveAttachment:vi.fn(async () => ({success:true})),
};
beforeEach(() => {
    vi.stubGlobal('localStorage',{getItem:()=>null,setItem:vi.fn()});
    Object.defineProperty(window,'electron',{configurable:true,value:{mail:api}});
    api.list.mockReset(); api.body.mockReset();
});
afterEach(() => {cleanup(); vi.unstubAllGlobals();});
const renderMail = () => render(<MemoryRouter><LanguageProvider><MailPage /></LanguageProvider></MemoryRouter>);

describe('mailbox',() => {
    it('sends search criteria to IMAP and can page through an empty result window',async () => {
        api.list.mockImplementation(async ({search,beforeUid}) => !search ? result([]) : beforeUid ? result([message(8,'Report from March')]) : result([],40));
        renderMail();
        await screen.findByText('No messages in this folder.');
        fireEvent.change(screen.getByRole('searchbox'),{target:{value:'report'}});
        fireEvent.click(screen.getByRole('button',{name:'Search filters'}));
        fireEvent.change(screen.getByLabelText('From',{exact:true}),{target:{value:'alex@example.test'}});
        fireEvent.click(screen.getByRole('button',{name:'Apply filters'}));
        fireEvent.click(await screen.findByRole('button',{name:'Load more'}));
        await screen.findByText('Report from March');
        expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({account:{email:account.email,host:account.host},folder:'INBOX',beforeUid:40,uidValidity:'14',search:{text:'report',from:'alex@example.test'}}));
        fireEvent.click(screen.getByRole('button',{name:'Clear search'}));
        await screen.findByText('No messages in this folder.');
    });

    it('ignores a stale body after folder navigation and confirms deletion only in the mapped trash',async () => {
        let finish!:(value:MailBody)=>void;
        api.list.mockImplementation(async ({folder}) => result([folder === 'INBOX' ? message(7,'Original message') : message(7,'Discarded message','Corbeille')]));
        api.body.mockImplementationOnce(() => new Promise(resolve => {finish=resolve;}));
        renderMail();
        fireEvent.click(await screen.findByRole('button',{name:/Original message/}));
        fireEvent.click(await screen.findByRole('button',{name:'Trash'}));
        await screen.findByRole('button',{name:/Discarded message/});
        await act(async () => finish({success:true,uid:7,subject:'Stale body'}));
        expect(screen.queryByTestId('reader')).toBeNull();
        fireEvent.click(screen.getByRole('button',{name:'Delete',exact:true}));
        expect(screen.getByRole('dialog',{name:'Delete permanently?'})).toBeTruthy();
        expect(api.trash).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
        expect(screen.getByText('Discarded message')).toBeTruthy();
        fireEvent.click(screen.getByRole('button',{name:'Delete',exact:true}));
        fireEvent.click(screen.getByRole('dialog').querySelector('.mc-danger')!);
        await waitFor(() => expect(api.trash).toHaveBeenCalledWith({account:{email:account.email,host:account.host},folder:'Corbeille',uids:[7],uidValidity:'14',permanent:true,confirmed:true}));
        await screen.findByText('No messages in this folder.');
    });

    it('offers retry on reading errors, blocks remote resources and saves attachments by opaque ID',async () => {
        api.list.mockResolvedValue(result([message(2,'Reading test')]));
        api.body.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({
            success:true,uid:2,subject:'Opened message',from:'Alex',bodyHtml:'<p>Text</p><img src="https://tracking.example.test/pixel">',
            attachments:[{id:'opaque-token',filename:'notes.txt',contentType:'text/plain',size:1024}],
        });
        renderMail();
        fireEvent.click(await screen.findByRole('button',{name:/Reading test/}));
        await screen.findByRole('alert');
        fireEvent.click(screen.getByRole('button',{name:'Try again'}));
        const reader=await screen.findByTestId('reader');
        expect(reader.textContent).toContain('<p>Text</p>');
        expect(reader.textContent).not.toContain('tracking.example.test');
        fireEvent.click(screen.getByRole('button',{name:/notes\.txt/}));
        expect(api.saveAttachment).toHaveBeenCalledWith({id:'opaque-token',account:{email:account.email,host:account.host}});
    });
});
