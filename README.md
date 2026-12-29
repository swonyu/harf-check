# Harf Check

The English checkout says `Your order arrives on {date}`. Its Arabic translation is missing `{date}`, so the customer never sees when the order will arrive.

Harf Check compares two JSON catalogs, highlights missing placeholders and lets you review one change at a time. The editor supports English and Arabic, including a [right-to-left mobile layout](docs/mobile-ar.png).

![English source with a highlighted date placeholder and an Arabic draft missing that placeholder](docs/review.png)

## Try the sample

Use Node.js 22.18 or newer and npm.

```sh
git clone https://github.com/swonyu/harf-check.git
cd harf-check
npm ci
npm run dev
```

Open the local address printed by Vite. The sample has 16 English strings and six issues. You can try the whole review without an AI account.

1. Open `delivery.estimate` and select **Insert {date}** to repair the string manually.
2. Alternatively, select **Suggest with AI** and then **Try sample fix**. A [prewritten suggestion](docs/sample-fix.png) runs through the SDK and the local checker. Choose **Use in editor** to review the draft.
3. Choose **Save & next**. The count moves from 10 to 11 passing strings. Undo the save or continue reviewing and use **Export JSON** to download the Arabic catalog.

## What gets checked

- Missing and empty values, copied text, potential language mismatches and hidden control characters. Intentional brand names can be marked **Keep as written** for this review.
- Missing, repeated or extra placeholders. Named tokens such as `{date}` and `{{amount}}` can move. Unnumbered printf arguments such as `%s` and `%d` must keep their order. Numbered arguments such as `%1$s` may move.
- Duplicate keys, incompatible object shapes and invalid JSON. A literal key like `"cart.title"` stays distinct from the nested path `cart.title`.

The checks cover simple interpolation syntax. Complex ICU messages, plural rules and translation quality need human review. A passing check only confirms the checks above.

## Use your own files

Choose **Import JSON** and paste or select an English source and an Arabic target. Both files should contain UTF-8 JSON objects with string leaves. Use `{}` to start a new Arabic catalog. Each file can contain up to 5,000 strings, 20 object levels and 256 KiB. The parser also bounds the combined length of expanded paths.

The export preserves Arabic-only keys. Resolve drafts before exporting. The editor keeps up to 20 saves for undo. Edits stay in this tab, so retain a copy before reloading or closing. Only the interface language is saved between visits.

## How AI Connect fits in

[TensorPass AI Connect](https://github.com/tensorpass/aiconnect) runs the [suggestion flow](src/suggestions.ts) through `runConversation`. Its read-only `check_translation` tool can test a proposed edit. Every returned suggestion goes through a local check for Arabic text, placeholder integrity and hidden controls before it can enter the editor. Only the reviewer can save it.

**Try sample fix** uses a [local session](src/example.ts) with prewritten responses for the six sample issues. **Get suggestion** uses a connected AI Wallet. After confirmation, only the current English string, Arabic draft and source placeholders are included as catalog data. Filenames, key paths and sibling strings stay in the browser.

Each string is limited to 4,000 UTF-16 code units for the suggestion flow. A live request can use up to two model calls and times out after 45 seconds. Your provider's limits or fees may apply. Closing the dialog or changing accounts discards pending results. A provider may already have processed a request before cancellation.

## Development

```sh
npm run check
npx playwright install chromium firefox webkit
npm run test:e2e
```

`check` runs the Node tests, TypeScript and the production build. Playwright serves that build locally. The [browser tests](e2e) cover editing, undo, file handling, Arabic navigation, explicit consent and late wallet replies. Wallet tests use a synthetic account with the actual SDK. Live model quality and physical wallet handoff require separate account and device checks.

Use a dedicated origin. The app starts the wallet client when you open its controls and declines to start it if a saved AI Connect web account is detected. A site operator can set an optional public `VITE_TENSORPASS_SITE_KEY` at build time. The default build may show the SDK's site key reminder. Keep private provider credentials out of browser configuration.

Built with React, TypeScript and Vite. Lucide supplies the icons. Fontsource supplies Manrope, IBM Plex Mono and Noto Sans Arabic. See the AI Connect [license](docs/AI-Connect-LICENSE.txt) and [notice](docs/AI-Connect-NOTICE.txt) for the SDK.
