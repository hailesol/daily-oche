# The Daily Oche: putting it online

There are two ways. Use one of them.

## From GitHub (no installs, works from a phone)

1. Create a free account at https://dash.cloudflare.com/sign-up
2. Go to Workers & Pages, Create application, Import a repository, and connect your GitHub account.
3. Pick this repository. Keep the project name `daily-oche`, leave the build command empty and the deploy command as `npx wrangler deploy`. Press Save and Deploy.
4. When it finishes, it shows the game's address, ending in `.workers.dev`. Every later change pushed to GitHub goes live by itself.

## From your computer

You need a computer (not a phone), a free Cloudflare account and Node.js.

1. Create an account at https://dash.cloudflare.com/sign-up
2. Install Node.js (the LTS version) from https://nodejs.org
3. Unzip this folder. Open Terminal (Mac) or PowerShell (Windows) in it. On both, type `cd `, drag the folder into the window and press Enter.
4. Run these one at a time:

       npm install
       npm run login
       npm run deploy

   `login` opens your browser to approve access. `deploy` creates the database, puts the game online and prints its address, ending in `.workers.dev`. If this is your first Cloudflare project, it asks you to choose the first part of that address.
5. Open the address on your phone and play. Day 1 is the day the site is first opened.

Keep this folder. To change the game, edit the files and run `npm run deploy` again. Scores are kept.

Already online with an earlier version? Copy the new files over the old ones, but keep your own `wrangler.jsonc`: it holds your database's id. Delete the old `public` folder first so nothing stale is left. Then run `npm install` and `npm run deploy`.

## Your own web address

In the Cloudflare dashboard, buy a domain or add one you own. Then open Workers & Pages, daily-oche, Settings, Domains & Routes, and add it there. Do this before you share the game widely: players are remembered per address.

## Running it

- Try changes on your own computer first: `npm run dev`
- Hide someone from the public leaderboard:

      npx wrangler d1 execute daily-oche --remote --command "UPDATE players SET banned = 1 WHERE fold = 'their name in lower case'"

- Settings such as the 20-second undo and how long photos are kept are at the top of `src/worker.js`.

## Auto-score

A phone, tablet or USB webcam that stays put can read every dart: Play, Auto-score. A second phone can be linked as the camera by scanning a code. The code works once within ten minutes, and the linked phone can only score for that player, for twelve hours. Video never leaves the phone; only the photo of a hit is uploaded.

## What is stored

Nicknames, scores, leagues and hit photos. Passwords are never stored or sent: the player's browser turns them into a long key, and only a salted hash of that is kept. There are no email addresses, so a forgotten password needs the recovery code shown at sign-up. One cookie keeps players logged in. Darts are spotted on the player's own phone; only photos they confirm are uploaded. Photos are visible only to league mates and are cleared after three days. Connection addresses are scrambled, used only to limit new accounts, and cleared daily. The notice for players is `public/privacy.html`. Keep it true: if you change what is stored or for how long, change it too. Before opening to the public, put your name and email in it, at the comment marked CONTACT.

Photos are the main use of space, roughly half a megabyte per player per day. If the game takes off, move them to Cloudflare R2 storage.

Credits and licences for the dart-spotting model and fonts are in THIRD-PARTY.md. Keep that file and the credit in the You tab.
