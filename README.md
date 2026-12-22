# LostKit Lite

A smaller, browser version of [LostKit](https://github.com/Razgals/LostKit). It sits in a side panel next to your game tab and has the tools I use most. Works in Chrome, Opera and Firefox, on both the 2004 and 2005 servers.

## Features
- World switcher for 2004 and 2005, high or low detail
- Highscores lookup with progress to next level
- IRC chat in its own window
- Tools open in a new window or a tab, your choice
- You can play 2004 and 2005 at the same time in separate tabs

## Tools
- Forums
- Clue coordinates
- Clue help
- Puzzle solver
- World map
- Prices
- Quest guides
- Skill guides
- Skills calculator
- Bestiary
- Item database

## Install
Download from the [latest release](https://github.com/Razgals/LostKit-Lite/releases/latest).

**Chrome / Opera:** unzip it, go to `chrome://extensions` (or `opera://extensions`), turn on Developer mode and click Load unpacked. To update, unzip the new one over the old folder and hit reload.

**Firefox:** open the `.xpi` file and Firefox installs it. It updates by itself.

## Preview

<img width="1157" height="568" alt="image" src="https://github.com/user-attachments/assets/59756743-47a2-4960-af98-e3874885b777" />

<img width="1158" height="569" alt="image" src="https://github.com/user-attachments/assets/51bdf1fd-d7e7-4bbf-bb90-409b9354cf71" />

## Building
`build.ps1` makes the Chrome zip and the Firefox `.xpi` in `dist/`. Firefox has its own manifest and background script in `firefox/`, the rest is shared.
