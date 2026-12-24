const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

const bridge: Window['electron'] = {
  auth: {
    discover: input => ipcRenderer.invoke('auth:discover', input),
    openWeb: input => ipcRenderer.invoke('auth:openWeb', input),
    password: input => ipcRenderer.invoke('auth:password', input),
    native: input => ipcRenderer.invoke('auth:native', input),
    restore: () => ipcRenderer.invoke('auth:restore'),
    accounts: () => ipcRenderer.invoke('auth:accounts'),
    switchAccount: input => ipcRenderer.invoke('auth:switchAccount', input),
    remove: input => ipcRenderer.invoke('auth:remove', input),
    logout: () => ipcRenderer.invoke('auth:logout'),
    cancel: () => ipcRenderer.invoke('auth:cancel'),
  },
  mail: {
    folders: input => ipcRenderer.invoke('mail:folders', input),
    list: input => ipcRenderer.invoke('mail:list', input),
    body: input => ipcRenderer.invoke('mail:body', input),
    setFlag: input => ipcRenderer.invoke('mail:setFlag', input),
    move: input => ipcRenderer.invoke('mail:move', input),
    trash: input => ipcRenderer.invoke('mail:trash', input),
    chooseAttachments: input => ipcRenderer.invoke('mail:chooseAttachments', input),
    saveAttachment: input => ipcRenderer.invoke('mail:saveAttachment', input),
    draftList: input => ipcRenderer.invoke('mail:draftList', input),
    draftGet: input => ipcRenderer.invoke('mail:draftGet', input),
    draftSave: input => ipcRenderer.invoke('mail:draftSave', input),
    draftDelete: input => ipcRenderer.invoke('mail:draftDelete', input),
    send: input => ipcRenderer.invoke('mail:send', input),
  },
  desktop: {
    getPreferences: () => ipcRenderer.invoke('desktop:getPreferences'),
    updatePreferences: patch => ipcRenderer.invoke('desktop:updatePreferences', patch),
    testNotification: () => ipcRenderer.invoke('desktop:testNotification'),
    forgetLegacyApiKey: () => ipcRenderer.invoke('desktop:forgetLegacyApiKey'),
    history: () => ipcRenderer.invoke('desktop:history'),
  },
  sieve: {
    load: () => ipcRenderer.invoke('sieve:load'),
    apply: input => ipcRenderer.invoke('sieve:apply', input),
  },
  onNotificationOpen: listener => {
    const handler = (_event: import('electron').IpcRendererEvent, destination: DesktopDestination) => listener(destination);
    ipcRenderer.on('desktop:open', handler);
    return () => { ipcRenderer.removeListener('desktop:open', handler); };
  },
  davCalendars: () => ipcRenderer.invoke('davCalendars'),
  davCalendarRange: input => ipcRenderer.invoke('davCalendarRange', input),
  davEventAction: input => ipcRenderer.invoke('davEventAction', input),
  davCreateCalendar: input => ipcRenderer.invoke('davCreateCalendar', input),
  davAddressBooks: () => ipcRenderer.invoke('davAddressBooks'),
  davImportCard: input => ipcRenderer.invoke('davImportCard', input),
  cardFetchContacts: addressBook => ipcRenderer.invoke('cardFetchContacts', { addressBook }),
  cardCreateContact: params => ipcRenderer.invoke('cardCreateContact', params),
  cardUpdateContact: params => ipcRenderer.invoke('cardUpdateContact', params),
  cardDeleteContact: vCard => ipcRenderer.invoke('cardDeleteContact', { vCard }),
  checkForUpdates: () => ipcRenderer.invoke('checkForUpdates'),
  installUpdate: () => ipcRenderer.invoke('installUpdate'),
  getAppVersion: () => ipcRenderer.invoke('getAppVersion'),
};

contextBridge.exposeInMainWorld('electron', bridge);
