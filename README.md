# NostrSlide

NostrSlide is a web application that converts Nostr threads into beautiful, presentation-ready slideshows.

## Overview

NostrSlide analyzes reply threads on the decentralized social networking protocol "Nostr", extracts images and text, and instantly displays them as a slideshow. Transform technical explanations, portfolios, or photo shares into presentations without any special preparation.

## Features

- Thread Auto-Analysis: Simply enter an event ID (nevent1... or note1...) to gather images from the entire reply tree.
- Presentation Mode: Fullscreen support with intuitive keyboard shortcuts (Arrow keys, Space).
- Export Options:
  - PDF: Optimized for print layouts.
  - Markdown: Format suitable for blogs or documentation.
  - JSON: Keep raw data as an archive.
- Multi-language: Full support for English and Japanese.
- Responsive Design: Works across desktop browsers and mobile touch devices.

## Setup and Execution

This project uses modern web standards and ES modules, designed to run without complex build processes.

### Running in Development

1. Clone the repository
   ```bash
   git clone [repository-url]
   cd nostr-slide
   ```

2. Install dependencies
   ```bash
   npm install
   ```

3. Open in Browser
   Navigate to http://localhost:3000 (or the port specified by your tool).

### Quality Assurance

- **Formatting**: Run `npm run format` to format code using Biome.
- **Testing**: Run `npm test` to execute unit tests using Vitest.

## How to Use

1. Create a Thread on Nostr:
   - Use a client like Damus or Amethyst to make an initial post.
   - Reply to that post with images and descriptions in order. Only replies by the author of the first post become slides.
2. Get the ID:
   - Copy the "Event ID (nevent1...)" of the first post.
3. Display the Slide:
   - Paste the ID into the NostrSlide input field and click "Launch Slideshow".
4. Controls:
   - Right Arrow / Space: Next slide
   - Left Arrow: Previous slide
   - f: Fullscreen
   - g: Grid view (All slides)
   - e: Export menu

## Creating Slides from a PDF

1. Press "Create from PDF" on the top page and choose a PDF (up to 100 pages). It is converted in the browser.
2. Give it a title, agree that it will be public, and press "Log in and publish".
3. Log in with a browser extension (NIP-07), Nosskey or a remote signer (NIP-46).
4. Send the link that is shown. Anyone can open the slides with it.

- The images and the post are public and cannot be removed completely.
- You are asked for one signature per page, plus one for the post.
- To change the upload server, open "Upload settings", then in eHagaki's settings (the gear at the bottom right) the media section.

Login uses [keytten](https://www.npmjs.com/package/keytten), and uploads use the Web Component of [eHagaki](https://github.com/Lokuyow/ehagaki). Before `npm run dev` and `npm run build`, the eHagaki build of the commit named in `scripts/fetchEhagaki.mjs` is fetched into `public/ehagaki/` (this needs git). To update it, change that commit ID.

## Author

- ocknamo

## License

This project is licensed under the [MIT License](LICENSE).