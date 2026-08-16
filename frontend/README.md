# MedDeck frontend

React provides the interface. Vite runs the development server and forwards `/api` requests to the Node backend on port 5001.

Use Node.js 20.19 or newer. The current Node.js LTS release is recommended. If more than one Node.js version is installed, the start command automatically selects a compatible version. If none is available, it shows a clear upgrade message.

## Start

```bash
npm install
npm start
```

Open the Local URL printed by Vite on this computer. To test on a Redmi phone or tablet connected to the same Wi-Fi, open the Network URL printed by Vite on that device. If port 4173 is already in use, Vite automatically prints another available port.

Start the backend first. Keep both terminal windows open while using the local website.

## Other commands

```bash
npm run build
npm run validate
```

`npm run build` creates a temporary `dist` folder for deployment. Edit files in `src`, not `dist`.

## Question catalogue

The interface is generated from `public/data/questions.json`; adding a subject, collection, chapter, category, or question does not require a React code change. Keep every published question `id` unchanged so saved answers and progress continue to match it. Keep `meta.contentVersion` at `ffbb6aceca82987c` for additive releases that do not change existing question revisions, and use `meta.catalogueRevision` plus `meta.updatedAt` to identify a newer bank.

Optional display metadata can be nested inside a subject or placed in top-level arrays:

- `meta.subjects`: `id`, `title`, `description`, `order`, `short`, colours, and unit labels such as `unitSingular`/`unitPlural`.
- `meta.collections`: `subject`, `id`, `title`, `description`, `order`.
- `meta.chapters`: `subject`, `id`, `collection`, `title`, `description`, `number`, `order`.
- `meta.categories`: `id`, optional `subject`, `title`, `description`, `type`, `order`. Omitting `subject` makes the metadata a default for that category in every subject.

Subject, collection, chapter, and category IDs must use lowercase letters, numbers, and hyphens. Question-row titles remain supported as fallbacks for the original schema; missing display values receive readable generic labels. Run `npm run validate` after every catalogue update. It derives and checks all counts and also protects the original 2,686 published questions from accidental changes.

## Hosting

The app uses hash-based page addresses such as `/#/dashboard`, so static hosts including Vercel can open and refresh every page without a special rewrite file. Set the Vercel root directory to `frontend`, use `npm run build`, and publish `dist`. Set `VITE_API_URL` to the public HTTPS address of the Node backend when frontend and backend are hosted separately.
