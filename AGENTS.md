# CINEVA IPTV (`nova-stream`) — Engineering & Release Gate Rules

## Mandatory Zero-Regression Gate

**NO commit, `git push`, Render deployment, Android APK release, or LG webOS `.ipk` release is ever allowed until `npm run verify:all` passes 100% cleanly (exit code `0`).**

Run from the repository root:

```bash
npm run verify:all
```

This single gate executes every check in order and stops immediately on the first failure:

1. **`npm run lint`** (`client/eslint.config.mjs`): Enforces `eslint-plugin-react-hooks` with `"react-hooks/rules-of-hooks": "error"` so conditional hooks, hooks inside loops, and hooks placed after early `return` statements (e.g. `Minified React error #310`) fail immediately.
2. **`npm run typecheck`**: Runs `tsc --noEmit` on both `server` and `client`.
3. **`npm test`**: Runs the full Vitest unit and integration suite across `client` and `server`.
4. **`npm run build`**: Builds production bundles for `server` and `client` (and runs `lint` + `tsc --noEmit` inside `client` so Docker/Render, Android CI, and webOS builds are all protected).
5. **`npm run test:e2e`**: Runs `node e2e/verify.mjs` against the **production** build, verifying Login, Dashboard, Live TV playback, Movies detail + playback, Series detail + playback, Search, Settings, QR pairing, mobile layout, TV D-Pad navigation, and Back (`461`) hierarchy with **0 console errors and 0 page errors**.
6. **`npm run build:webos`**: Rebuilds and verifies the LG webOS package `webos/com.cineva.iptv_1.1.0_all.ipk`.

## Strict Rules

- **Never bypass React Hook rules**: Do not add `eslint-disable` comments for `react-hooks/rules-of-hooks`. Always move every hook unconditionally to the top of the component before any conditional `return`, or extract conditional UI into a child component.
- **Keep CI workflows intact**: Do not modify `.github/workflows/build-apk.yml` unless explicitly requested.
- **Keep commits clean**: Never stage or commit untracked release/local artifacts (`*.apk`, `webos/store-assets/`, or local capture scripts).
- **Never skip E2E on UI/player/auth changes**: Any change affecting authentication, proxy routes, modals, screens, or video playback must pass `npm run verify:all` before committing or pushing.
