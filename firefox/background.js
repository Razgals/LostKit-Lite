// Background script for LostKit Lite - Firefox (Manifest V2)
browser.runtime.onInstalled.addListener(() => {
    console.log('LostKit Lite extension installed');
});

// Persistent state for the popup-window fallback.
// Kept in its own storage key so it is not clobbered by sidepanel.js, which
// rewrites the 'lostkit-settings' object wholesale.
const PANEL_STORE_KEY = 'lostkit-panel-window';

async function getPanelStore() {
    try {
        const result = await browser.storage.local.get([PANEL_STORE_KEY]);
        if (result[PANEL_STORE_KEY]) {
            return JSON.parse(result[PANEL_STORE_KEY]);
        }
    } catch (e) {
        console.error('Error reading panel window state:', e);
    }
    return {};
}

async function setPanelStore(store) {
    try {
        await browser.storage.local.set({ [PANEL_STORE_KEY]: JSON.stringify(store) });
    } catch (e) {
        console.error('Error saving panel window state:', e);
    }
}

// Open the popup-window fallback, restoring its last size/position and reusing
// an already-open window instead of spawning a duplicate.
async function openPanelPopup() {
    const store = await getPanelStore();

    if (store.id != null) {
        try {
            await browser.windows.get(store.id);
            await browser.windows.update(store.id, { focused: true });
            return;
        } catch (e) {
            // Stored window no longer exists; fall through to create a new one.
        }
    }

    const bounds = store.bounds || {};
    const createOptions = {
        url: browser.runtime.getURL('sidepanel.html'),
        type: 'popup',
        focused: true,
        width: Number.isInteger(bounds.width) ? bounds.width : 400,
        height: Number.isInteger(bounds.height) ? bounds.height : 720
    };
    if (Number.isInteger(bounds.left)) createOptions.left = bounds.left;
    if (Number.isInteger(bounds.top)) createOptions.top = bounds.top;

    try {
        const win = await browser.windows.create(createOptions);
        store.id = win.id;
        await setPanelStore(store);
    } catch (e) {
        console.error('Could not open popup window, opening a tab instead:', e);
        browser.tabs.create({ url: browser.runtime.getURL('sidepanel.html') });
    }
}

// Toggle the sidebar when the toolbar icon is clicked.
// Firefox exposes the sidebar natively via sidebar_action; the toolbar button
// click toggles it. If sidebarAction is somehow unavailable, fall back to a
// standalone popup window.
browser.browserAction.onClicked.addListener(async (tab) => {
    try {
        await browser.sidebarAction.toggle();
    } catch (e) {
        console.error('sidebarAction.toggle failed, falling back to popup:', e);
        await openPanelPopup();
    }
});

// Listen for window closes to update IRC window state
browser.windows.onRemoved.addListener((windowId) => {
    browser.storage.local.get(['lostkit-settings']).then((result) => {
        if (result['lostkit-settings']) {
            const settings = JSON.parse(result['lostkit-settings']);
            if (settings.ircWindowId === windowId) {
                settings.ircWindowId = null;
                browser.storage.local.set({
                    'lostkit-settings': JSON.stringify(settings)
                });
            }
        }
    });
});

// Clear the stored panel window id when it closes (keep its bounds for next time).
browser.windows.onRemoved.addListener(async (windowId) => {
    const store = await getPanelStore();
    if (store.id === windowId) {
        store.id = null;
        await setPanelStore(store);
    }
});
