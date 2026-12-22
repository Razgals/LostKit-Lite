// Maps the hiscores API stat "type" to a display name and skill icon.
// Mirrors the LostKit (Electron) hiscores logic; icons live in skillicons/.
const SKILL_MAP = {
    0: { name: 'Overall', icon: 'stats.webp' },
    1: { name: 'Attack', icon: 'attack.webp' },
    2: { name: 'Defence', icon: 'defence.webp' },
    3: { name: 'Strength', icon: 'strength.webp' },
    4: { name: 'Hitpoints', icon: 'hitpoints.webp' },
    5: { name: 'Ranged', icon: 'ranged.webp' },
    6: { name: 'Prayer', icon: 'prayer.webp' },
    7: { name: 'Magic', icon: 'magic.webp' },
    8: { name: 'Cooking', icon: 'cooking.webp' },
    9: { name: 'Woodcutting', icon: 'woodcutting.webp' },
    10: { name: 'Fletching', icon: 'fletching.webp' },
    11: { name: 'Fishing', icon: 'fishing.webp' },
    12: { name: 'Firemaking', icon: 'firemaking.webp' },
    13: { name: 'Crafting', icon: 'crafting.webp' },
    14: { name: 'Smithing', icon: 'smithing.webp' },
    15: { name: 'Mining', icon: 'mining.webp' },
    16: { name: 'Herblore', icon: 'herblore.webp' },
    17: { name: 'Agility', icon: 'agility.webp' },
    18: { name: 'Thieving', icon: 'thieving.webp' },
    21: { name: 'Runecraft', icon: 'runecraft.webp' }
};

const SKILL_ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 21];
const MAX_LEVEL = 99;

// Cumulative XP required to reach each level (index = level), using the
// standard RuneScape XP formula. XP_TABLE[1] = 0, XP_TABLE[99] = 13,034,431.
const XP_TABLE = (() => {
    const table = [0, 0];
    let points = 0;
    for (let level = 1; level < MAX_LEVEL; level++) {
        points += Math.floor(level + 300 * Math.pow(2, level / 7));
        table[level + 1] = Math.floor(points / 4);
    }
    return table;
})();

// Percent progress from the current level toward the next, for a given xp value.
// Returns 100 at max level. Clamped to [0, 100].
function progressToNextLevel(level, xp) {
    if (level >= MAX_LEVEL) return 100;
    const startXp = XP_TABLE[level];
    const nextXp = XP_TABLE[level + 1];
    if (!(nextXp > startXp)) return 0;
    const percent = ((xp - startXp) / (nextXp - startXp)) * 100;
    return Math.max(0, Math.min(100, percent));
}

// Lost City runs two servers with the same accounts: 2004 and 2005. They differ
// in how a world is addressed, where the world list comes from and where the
// hiscores live. Everything that depends on the server reads it from here.
const ERAS = {
    '2005': {
        id: '2005',
        origin: 'https://2005.lostcity.rs',
        worldUrl: (n, hd) => `https://w${n}-2005.lostcity.rs/rs2.cgi?plugin=0&world=${n}&lowmem=${hd ? 0 : 1}`
    },
    '2004': {
        id: '2004',
        origin: 'https://2004.lostcity.rs',
        worldUrl: (n, hd) => `https://w${n}-2004.lostcity.rs/rs2.cgi?plugin=0&world=${n}&lowmem=${hd ? 0 : 1}`
    }
};
const DEFAULT_ERA = '2005';

// Which server a game tab's URL belongs to, or null if it is not a game world.
// Game worlds are w{N}-{era}.lostcity.rs, or the website's /client page.
function eraOfGameUrl(url) {
    try {
        const u = new URL(url);
        const host = u.hostname.toLowerCase();
        const world = /^w\d+-(2004|2005)\.lostcity\.rs$/.exec(host);
        if (world) return world[1];
        const site = /^(2004|2005)\.lostcity\.rs$/.exec(host);
        if (site && u.pathname.startsWith('/client')) return site[1];
    } catch (e) {
        // not a URL we understand
    }
    return null;
}

// 2005 has no JSON world list on LostHQ yet, so read the official server list
// page. If it can't be read, this fixed list still lets you pick a world, just
// without player counts. Same list and parser as LostKit desktop and mobile.
const WORLDS_2005_FALLBACK = [
    { world: '1', location: 'US (East)', p2p: false },
    { world: '2', location: 'US (East)', p2p: true },
    { world: '3', location: 'Finland', p2p: true },
    { world: '5', location: 'Australia', p2p: true },
    { world: '7', location: 'Singapore', p2p: true }
];

function parse2005ServerList(html) {
    const membersAt = html.search(/Members Worlds/i);
    const locations = [...html.matchAll(/gamewin\/[a-z]+\.svg[^>]*>\s*([^<]+?)\s*<\/td>/gi)]
        .map(m => ({ at: m.index, name: m[1].replace(/&nbsp;/g, ' ').trim() }));
    const rows = [...html.matchAll(/<td[^>]*>\s*(?:<a [^>]*href="\/client\?world=(\d+)[^"]*"[^>]*>)?\s*World\s+(\d+)\s*(?:<\/a>)?\s*<\/td>\s*<td[^>]*>\s*([^<]*?)\s*<\/td>/gi)];
    const list = [];
    rows.forEach(m => {
        const status = m[3] || '';
        // A world without a link is offline: leave it out, it can't be joined.
        if (!m[1] || /offline/i.test(status)) return;
        const loc = locations.filter(l => l.at < m.index).pop();
        const count = /(\d+)\s*players?/i.exec(status);
        list.push({
            world: m[2],
            location: loc ? loc.name : '',
            p2p: membersAt !== -1 && m.index > membersAt,
            count: count ? parseInt(count[1], 10) : 0
        });
    });
    return list;
}

// Extension API: Firefox exposes the promise-based `browser` namespace, Chrome
// and Opera expose `chrome`. Using one name lets both builds share this file.
// Escape text before it goes into innerHTML (world names come from a web page).
function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
}

const ext = typeof browser !== 'undefined' ? browser : chrome;

class LostKitLite {
    constructor() {
        this.externalWindows = true;
        this.ircWindowId = null;
        this.windowSettings = {};
        this.currentView = 'tools'; // 'tools', 'worlds' or 'hiscores'
        this.worldsByEra = { '2004': [], '2005': [] };
        this.currentWorldUrl = '';
        this.isHighDetail = true;
        this.lastPlayer = '';
        this.era = DEFAULT_ERA;

        this.initializeEventListeners();
        this.init();
    }

    async init() {
        await this.loadSettings();
        this.applySettings();
        this.checkIRCWindow();
        this.detectCurrentWorld();
    }

    get worldsData() {
        return this.worldsByEra[this.era];
    }

    async loadSettings() {
        try {
            const result = await ext.storage.local.get(['lostkit-settings']);
            const savedSettings = result['lostkit-settings'];
            
            if (savedSettings) {
                const settings = JSON.parse(savedSettings);
                this.externalWindows = settings.externalWindows !== undefined ? settings.externalWindows : true;
                this.windowSettings = settings.windowSettings || {};
                this.ircWindowId = settings.ircWindowId || null;
                this.isHighDetail = settings.isHighDetail !== undefined ? settings.isHighDetail : true;
                this.lastPlayer = settings.lastPlayer || '';
                this.era = ERAS[settings.era] ? settings.era : DEFAULT_ERA;
            } else {
                this.setDefaultSettings();
            }
        } catch (error) {
            console.error('Error loading settings:', error);
            this.setDefaultSettings();
        }
    }

    setDefaultSettings() {
        this.externalWindows = true;
        this.windowSettings = {};
        this.ircWindowId = null;
        this.isHighDetail = true;
        this.lastPlayer = '';
        this.era = DEFAULT_ERA;
    }

    async saveSettings() {
        const settings = {
            externalWindows: this.externalWindows,
            windowSettings: this.windowSettings,
            ircWindowId: this.ircWindowId,
            isHighDetail: this.isHighDetail,
            lastPlayer: this.lastPlayer,
            era: this.era
        };
        
        try {
            await ext.storage.local.set({ 'lostkit-settings': JSON.stringify(settings) });
        } catch (error) {
            console.error('Error saving settings:', error);
        }
    }

    // Find a Lost City game tab, on the given server if `era` is set. In a
    // docked side panel (Chrome) the active tab of the current window is the
    // game tab. In the Opera popup-window fallback it is not, so search all
    // windows as a fallback. Game tabs of the other server are left alone, so
    // 2004 and 2005 can be played side by side in separate tabs.
    async getActiveGameTab(era = null) {
        const matchesEra = (tab) => {
            const tabEra = tab && tab.url ? eraOfGameUrl(tab.url) : null;
            return tabEra !== null && (era === null || tabEra === era);
        };

        try {
            const [active] = await ext.tabs.query({ active: true, currentWindow: true });
            if (matchesEra(active)) {
                return active;
            }
        } catch (error) {
            // ignore and fall through to the cross-window lookup
        }

        try {
            const matches = (await ext.tabs.query({ url: '*://*.lostcity.rs/*' })).filter(matchesEra);
            if (matches.length) {
                return matches.find(tab => tab.active) || matches[0];
            }
        } catch (error) {
            console.error('Error querying game tabs:', error);
        }

        return null;
    }

    // Look at the game tab of the selected server to mark the current world.
    // If the tab in front is a game world, follow its server: that is the one
    // the player is looking at.
    async detectCurrentWorld(followActiveTab = false) {
        try {
            if (followActiveTab) {
                const [active] = await ext.tabs.query({ active: true, currentWindow: true });
                const activeEra = active && active.url ? eraOfGameUrl(active.url) : null;
                if (activeEra && activeEra !== this.era) {
                    this.era = activeEra;
                    this.updateEraButtons();
                    this.saveSettings();
                }
            }

            const tab = await this.getActiveGameTab(this.era);
            this.currentWorldUrl = tab && tab.url ? tab.url : '';
            if (this.currentWorldUrl) {
                this.isHighDetail = this.detectDetailMode(this.currentWorldUrl);
                document.getElementById('detailCheckbox').checked = this.isHighDetail;
            }
        } catch (error) {
            console.error('Error detecting current world:', error);
        }
    }

    detectDetailMode(url) {
        if (!url) return true;
        const urlLower = url.toLowerCase();
        if (urlLower.includes('lowmem=0')) return true;
        if (urlLower.includes('lowmem=1')) return false;
        return true;
    }

    extractWorldNumber(url) {
        if (!url) return null;
        const match = url.match(/world[=:](\d+)/i);
        return match ? match[1] : null;
    }

    async fetchWorldsData(era = this.era) {
        let data = [];
        try {
            data = era === '2005' ? await this.fetch2005Worlds() : await this.fetch2004Worlds();
        } catch (error) {
            console.error(`Error fetching ${era} worlds:`, error);
        }

        // Ensure all worlds have both hd and ld URLs
        data.forEach(world => {
            if (!world.hd) world.hd = ERAS[era].worldUrl(world.world, true);
            if (!world.ld) world.ld = ERAS[era].worldUrl(world.world, false);
        });

        this.worldsByEra[era] = data;
        console.log(`Loaded ${data.length} ${era} worlds`);
    }

    async fetch2004Worlds() {
        const response = await fetch('https://2004.losthq.rs/pages/api/worlds.php');
        if (!response.ok) throw new Error(`worlds ${response.status}`);
        return await response.json();
    }

    async fetch2005Worlds() {
        try {
            const response = await fetch(`${ERAS['2005'].origin}/serverlist?hires.x=100&hires.y=77&method=0`);
            if (response.ok) {
                const parsed = parse2005ServerList(await response.text());
                if (parsed.length) return parsed;
            }
        } catch (error) {
            console.error('Could not read the 2005 server list:', error);
        }
        // count null = unknown, shown without a player count
        return WORLDS_2005_FALLBACK.map(w => ({ ...w, count: null }));
    }

    initializeEventListeners() {
        // External windows checkbox
        document.getElementById('externalWindows').addEventListener('change', (e) => {
            this.externalWindows = e.target.checked;
            this.saveSettings();
        });

        // Tool buttons
        document.querySelectorAll('.tool-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.openTool(e.target.closest('.tool-btn'));
            });
        });

        // IRC toggle button
        document.getElementById('ircToggleBtn').addEventListener('click', () => {
            this.toggleIRCWindow();
        });

        // World switcher button
        document.getElementById('worldSwitcherBtn').addEventListener('click', () => {
            this.toggleWorldSwitcher();
        });

        // Back to tools button (in world switcher view)
        document.getElementById('backToToolsBtn').addEventListener('click', () => {
            this.showToolsPanel();
        });

        // Detail mode checkbox
        document.getElementById('detailCheckbox').addEventListener('change', (e) => {
            this.isHighDetail = e.target.checked;
            this.saveSettings();
            this.displayWorlds();
        });

        // Refresh button
        document.getElementById('refreshWorldsBtn').addEventListener('click', () => {
            this.refreshWorlds();
        });

        // Highscores button
        document.getElementById('hiscoresBtn').addEventListener('click', () => {
            this.showHiscores();
        });

        // Back to tools button (in highscores view)
        document.getElementById('backFromHiscoresBtn').addEventListener('click', () => {
            this.showToolsPanel();
        });

        // Server toggles (one in World Switcher, one in Highscores)
        document.querySelectorAll('.era-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                this.setEra(btn.dataset.era);
            });
        });

        // Lookup button + Enter key in player name input
        document.getElementById('lookupBtn').addEventListener('click', () => {
            this.lookupPlayer();
        });
        document.getElementById('playerName').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.lookupPlayer();
            }
        });
    }

    applySettings() {
        document.getElementById('externalWindows').checked = this.externalWindows;
        document.getElementById('detailCheckbox').checked = this.isHighDetail;
        this.updateEraButtons();
        this.updateIRCButton();
    }

    updateEraButtons() {
        document.querySelectorAll('.era-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.era === this.era);
        });
    }

    // Switch the World Switcher and Highscores to another server.
    async setEra(era) {
        if (!ERAS[era] || era === this.era) return;
        this.era = era;
        this.updateEraButtons();
        this.saveSettings();

        if (this.currentView === 'worlds') {
            await this.loadWorldsView();
        } else if (this.currentView === 'hiscores') {
            // Show the same player on the other server's hiscores.
            if (document.getElementById('playerName').value.trim()) {
                this.lookupPlayer();
            } else {
                document.getElementById('statsGrid').innerHTML = '';
                document.getElementById('hiscoresError').style.display = 'none';
            }
        }
    }

    async toggleWorldSwitcher() {
        if (this.currentView === 'tools') {
            await this.showWorldSwitcher();
        } else {
            this.showToolsPanel();
        }
    }

    async showWorldSwitcher() {
        this.currentView = 'worlds';
        document.getElementById('toolsPanel').style.display = 'none';
        document.getElementById('hiscoresPanel').style.display = 'none';
        document.getElementById('worldsPanel').style.display = 'flex';

        await this.detectCurrentWorld(true);
        await this.loadWorldsView();
    }

    // Fill the world list for the selected server, fetching it the first time.
    async loadWorldsView() {
        const era = this.era;
        if (this.worldsByEra[era].length === 0) {
            document.getElementById('worldsList').innerHTML = '';
            this.showWorldsMessage(`Loading ${era} worlds...`);
            await this.fetchWorldsData(era);
            if (era !== this.era) return; // switched server while loading
        }
        await this.detectCurrentWorld();
        this.displayWorlds();
    }

    showWorldsMessage(text) {
        const msg = document.getElementById('worldsMessage');
        msg.textContent = text || '';
        msg.style.display = text ? 'block' : 'none';
    }

    showToolsPanel() {
        this.currentView = 'tools';
        document.getElementById('worldsPanel').style.display = 'none';
        document.getElementById('hiscoresPanel').style.display = 'none';
        document.getElementById('toolsPanel').style.display = 'flex';
    }

    async showHiscores() {
        this.currentView = 'hiscores';
        document.getElementById('toolsPanel').style.display = 'none';
        document.getElementById('worldsPanel').style.display = 'none';
        document.getElementById('hiscoresPanel').style.display = 'flex';

        // Prefill and focus the input, restoring the last looked-up name.
        const input = document.getElementById('playerName');
        if (this.lastPlayer && !input.value) {
            input.value = this.lastPlayer;
        }
        input.focus();

        // Default to the server of the game tab in front, if there is one.
        await this.detectCurrentWorld(true);
    }

    async lookupPlayer() {
        const input = document.getElementById('playerName');
        const playerName = input.value.trim();

        const loading = document.getElementById('hiscoresLoading');
        const error = document.getElementById('hiscoresError');
        const statsGrid = document.getElementById('statsGrid');

        if (!playerName) {
            return;
        }

        const era = this.era;
        const requestId = (this.hiscoresRequestId = (this.hiscoresRequestId || 0) + 1);

        statsGrid.innerHTML = '';
        error.style.display = 'none';
        loading.textContent = `Loading ${era} hiscores...`;
        loading.style.display = 'block';

        try {
            const response = await fetch(
                `${ERAS[era].origin}/api/hiscores/player/${encodeURIComponent(playerName)}`
            );

            if (!response.ok) {
                throw new Error('Player not found');
            }

            const data = await response.json();
            if (requestId !== this.hiscoresRequestId) return; // a newer lookup took over
            if (!Array.isArray(data) || data.length === 0) {
                throw new Error('Player not found');
            }
            this.lastPlayer = playerName;
            this.saveSettings();
            this.displayPlayerStats(data);
        } catch (err) {
            if (requestId !== this.hiscoresRequestId) return;
            console.error('Error fetching player data:', err);
            error.textContent = `Player not found on the ${era} hiscores.`;
            error.style.display = 'block';
        } finally {
            if (requestId === this.hiscoresRequestId) {
                loading.style.display = 'none';
            }
        }
    }

    displayPlayerStats(statsData) {
        const statsGrid = document.getElementById('statsGrid');
        statsGrid.innerHTML = '';

        // Index the returned stats by their type for quick lookup.
        const statsByType = {};
        statsData.forEach(stat => {
            statsByType[stat.type] = stat;
        });

        SKILL_ORDER.forEach(skillType => {
            const stat = statsByType[skillType];
            const skill = SKILL_MAP[skillType];
            if (!stat || !skill) return;

            const level = stat.level;
            const xp = Math.floor(stat.value / 10);
            const isOverall = skillType === 0;

            const row = document.createElement('div');
            row.className = 'stat-row';

            // Only individual skills get a progress bar; Overall has no "next level".
            let progressHtml = '';
            if (!isOverall) {
                const percent = progressToNextLevel(level, xp);
                const label = level >= MAX_LEVEL
                    ? 'Max level'
                    : `${percent.toFixed(1)}% to ${level + 1}`;
                progressHtml = `
                    <div class="progress-track">
                        <div class="progress-fill" style="width: ${percent}%"></div>
                    </div>
                    <div class="progress-label">${label}</div>
                `;
            }

            row.innerHTML = `
                <img src="skillicons/${skill.icon}" alt="${skill.name}" class="stat-icon">
                <div class="stat-info">
                    <div class="stat-top">
                        <span class="stat-name">${skill.name}</span>
                        <span class="stat-level">Lv ${level.toLocaleString()}</span>
                    </div>
                    <div class="stat-sub">
                        <span class="stat-xp">${xp.toLocaleString()} xp</span>
                        <span class="stat-rank">Rank ${stat.rank.toLocaleString()}</span>
                    </div>
                    ${progressHtml}
                </div>
            `;

            statsGrid.appendChild(row);
        });
    }

    displayWorlds() {
        const container = document.getElementById('worldsList');
        container.innerHTML = '';

        if (this.worldsData.length === 0) {
            this.showWorldsMessage(`Could not load the ${this.era} worlds. Try Refresh.`);
            return;
        }
        this.showWorldsMessage('');

        const currentWorld = this.extractWorldNumber(this.currentWorldUrl);
        const currentDetail = this.detectDetailMode(this.currentWorldUrl);
        
        this.worldsData.forEach(world => {
            const btn = document.createElement('button');
            btn.className = 'world-btn';
            
            const isCurrent = (String(world.world) === currentWorld && this.isHighDetail === currentDetail);
            if (isCurrent) {
                btn.classList.add('current-world');
            }
            
            const detailText = this.isHighDetail ? 'HD' : 'LD';
            const flagFile = this.getFlagFilename(world.location);
            const location = escapeHtml(world.location);
            const worldNumber = escapeHtml(world.world);
            
            btn.innerHTML = `
                <img src="images/${flagFile}" alt="${location}" class="world-flag">
                <span class="world-info">
                    <span class="world-number">World ${worldNumber}${world.p2p === false ? ' <span class="world-free">Free</span>' : ''}</span>
                    <span class="world-details">${world.count == null ? '' : `${escapeHtml(world.count)} players - `}${location} (${detailText})</span>
                </span>
            `;
            
            btn.addEventListener('click', () => {
                this.switchWorld(world);
            });
            
            container.appendChild(btn);
        });
    }

    getFlagFilename(location) {
        const flagMap = {
            'US (Central)': 'us.svg',
            'US (West)': 'us.svg',
            'US (East)': 'us.svg',
            'Finland': 'fin.svg',
            'Australia': 'aus.svg',
            'Japan': 'jp.svg',
            'Singapore': 'sg.svg'
        };
        return flagMap[location] || 'us.svg';
    }

    async switchWorld(world) {
        const currentWorld = this.extractWorldNumber(this.currentWorldUrl);
        const currentDetail = this.detectDetailMode(this.currentWorldUrl);
        
        // Don't switch if same world and same detail mode
        if (String(world.world) === currentWorld && this.isHighDetail === currentDetail) {
            return;
        }
        
        const worldUrl = this.isHighDetail ? world.hd : world.ld;
        
        try {
            // Reuse this server's game tab; a game tab of the other server is
            // left running, so both can be played side by side.
            const tab = await this.getActiveGameTab(this.era);

            if (tab) {
                await ext.tabs.update(tab.id, { url: worldUrl, active: true });
                try {
                    await ext.windows.update(tab.windowId, { focused: true });
                } catch (e) {
                    // focusing is best effort
                }
                console.log(`Switched to ${this.era} World ${world.world} (${this.isHighDetail ? 'HD' : 'LD'})`);
            } else {
                // No game tab for this server yet: open one
                await ext.tabs.create({ url: worldUrl });
            }
            this.currentWorldUrl = worldUrl;
            this.displayWorlds();
        } catch (error) {
            console.error('Error switching world:', error);
        }
    }

    async refreshWorlds() {
        const btn = document.getElementById('refreshWorldsBtn');
        btn.textContent = 'Refreshing...';
        btn.disabled = true;
        
        const era = this.era;
        await this.fetchWorldsData(era);
        if (era === this.era) {
            await this.detectCurrentWorld();
            this.displayWorlds();
        }

        btn.textContent = 'Refresh';
        btn.disabled = false;
    }

    async checkIRCWindow() {
        if (this.ircWindowId) {
            try {
                const window = await ext.windows.get(this.ircWindowId);
                if (!window) {
                    this.ircWindowId = null;
                    this.updateIRCButton();
                    this.saveSettings();
                }
            } catch (error) {
                this.ircWindowId = null;
                this.updateIRCButton();
                this.saveSettings();
            }
        }
    }

    updateIRCButton() {
        const ircBtn = document.getElementById('ircToggleBtn');
        
        if (this.ircWindowId) {
            ircBtn.classList.add('active');
            ircBtn.style.backgroundColor = '#4a6a4a';
        } else {
            ircBtn.classList.remove('active');
            ircBtn.style.backgroundColor = '#8b4a4a';
        }
    }

    async toggleIRCWindow() {
        if (this.ircWindowId) {
            try {
                await ext.windows.remove(this.ircWindowId);
                this.ircWindowId = null;
            } catch (error) {
                console.error('Error closing IRC window:', error);
                this.ircWindowId = null;
            }
        } else {
            const windowSettings = this.windowSettings.irc || {
                width: 800,
                height: 600,
                left: Math.round(screen.width / 2 - 400),
                top: Math.round(screen.height / 2 - 300)
            };

            try {
                const window = await ext.windows.create({
                    url: 'https://irc.losthq.rs',
                    type: 'popup',
                    width: windowSettings.width,
                    height: windowSettings.height,
                    left: windowSettings.left,
                    top: windowSettings.top,
                    focused: true
                });
                
                this.ircWindowId = window.id;
                
                ext.windows.onRemoved.addListener((windowId) => {
                    if (windowId === this.ircWindowId) {
                        this.ircWindowId = null;
                        this.updateIRCButton();
                        this.saveSettings();
                    }
                });

                // Persist size/position where the onBoundsChanged event is available.
                if (ext.windows.onBoundsChanged) {
                    ext.windows.onBoundsChanged.addListener((window) => {
                        if (window.id === this.ircWindowId) {
                            this.windowSettings.irc = {
                                width: window.width,
                                height: window.height,
                                left: window.left,
                                top: window.top
                            };
                            this.saveSettings();
                        }
                    });
                }

            } catch (error) {
                console.error('Error opening IRC window:', error);
            }
        }
        
        this.updateIRCButton();
        this.saveSettings();
    }

    async openTool(button) {
        const url = button.dataset.url;
        const name = button.dataset.name;

        if (this.externalWindows) {
            const windowKey = name.toLowerCase().replace(/\s+/g, '_');
            const windowSettings = this.windowSettings[windowKey] || {
                width: 1000,
                height: 800,
                left: Math.round(screen.width / 2 - 500),
                top: Math.round(screen.height / 2 - 400)
            };

            try {
                const window = await ext.windows.create({
                    url: url,
                    type: 'popup',
                    width: windowSettings.width,
                    height: windowSettings.height,
                    left: windowSettings.left,
                    top: windowSettings.top
                });

                // Persist size/position where the onBoundsChanged event is available.
                if (ext.windows.onBoundsChanged) {
                    ext.windows.onBoundsChanged.addListener((updatedWindow) => {
                        if (updatedWindow.id === window.id) {
                            this.windowSettings[windowKey] = {
                                width: updatedWindow.width,
                                height: updatedWindow.height,
                                left: updatedWindow.left,
                                top: updatedWindow.top
                            };
                            this.saveSettings();
                        }
                    });
                }

            } catch (error) {
                console.error('Error opening window:', error);
                ext.tabs.create({ url: url });
            }
        } else {
            ext.tabs.create({ url: url });
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new LostKitLite();
});