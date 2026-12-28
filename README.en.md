# Lite Translator

[中文](./README.md) ｜ English

<img width="3200" height="1920" alt="Lite Translator interface preview" src="./docs/preview.png" />

Lite Translator (氢翻译) is an immersive bilingual web translation extension for Chromium browsers. It is open source, bring-your-own-key, has no backend and collects no telemetry.

## Features

- Page Translation that inserts translations next to paragraphs, in Bilingual or Translation Only mode; paragraphs are translated as they enter the viewport and new content is picked up automatically
- Selection Translation with a floating button and streamed results
- Quick Translation in the popup or side panel with side-by-side engine comparison; Translation History stays on this device
- Built-in engine (Chrome Translator API), free machine translation (Microsoft / Google), official machine translation (Azure / Google Cloud), and AI engines speaking the OpenAI-compatible, Anthropic or Gemini protocol with your own endpoint and models
- AI batch streaming, page context, Term List, and Custom Prompt
- Auto-translate rules: always or never translate a site, always translate a language
- Light and dark themes, English and Simplified Chinese interface

## Stack

- WXT, React, and TypeScript
- Tailwind CSS, shadcn/ui, and Base UI
- Vercel AI SDK, Dexie, Valibot, and TanStack Form
- Bun workspaces, Bun test, and Playwright

## Privacy

- No data is collected. Translation requests go straight from the browser to the engine you choose.
- API keys are kept in the extension's storage and synced with your browser account; content scripts cannot read them.
