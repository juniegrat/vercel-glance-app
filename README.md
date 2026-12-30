# Vercel Glance

Check a deployment from an iPhone, follow a build from the Lock Screen, or inspect a failure from the Mac menu bar. This independent project includes a standalone Cloudflare Worker for push alerts. It is not affiliated with Vercel.

## Start with the tests

Use Node.js 24 and pnpm. These checks use sample payloads and require no account or deployment.

```sh
cd worker
pnpm install --frozen-lockfile --ignore-scripts
pnpm check
cd ../app
pnpm install --frozen-lockfile --ignore-scripts
pnpm check
```

On macOS 15 or later with Swift 6.1 or later, run the Mac client tests from the repository root.

```sh
cd macos
swift test
swift run VercelGlanceMac
```

## How it works

| Component | Responsibility | Start reading |
| --- | --- | --- |
| Expo app | Tracks deployment phases, build logs, project activity and billing | [API client and billing aggregation](app/src/lib/vercel-api.ts) |
| WidgetKit | Shares deployment snapshots with the app and offers deployment actions | [Widget extension](app/targets/widget) and [Expo module](app/modules/widget-sync) |
| Cloudflare Worker | Verifies webhook signatures, filters events and forwards notifications to ntfy or Expo Push | [Handler](worker/src/index.ts) and [event tests](worker/src/index.test.ts) |
| macOS | Fetches deployment status for the menu bar | [Swift client](macos/Sources/VercelCore/VercelClient.swift) |

A build that fails immediately can make an average duration look better. The [trend calculation](app/src/lib/build-trend.ts) compares successful builds so failures cannot produce that result. The billing view aggregates usage over one complete period because splitting it into smaller requests can change prorated fees.

## Run the iOS app

Use a Mac with Xcode and CocoaPods. In `app/`, install the dependencies and run `cd ios && pod install`. Open `VercelGlance.xcworkspace` and start Metro from `app/` with `pnpm start`. Keep the checked-in Xcode project when working on the widget.

For device builds, replace `com.example.vercelglance` consistently across the Expo configuration, native project and Swift sources. Set your team for both targets in Xcode. Register the corresponding bundle identifiers, shared App Group and Keychain group. Enter your Vercel token in Settings. Use a disposable project when testing actions such as redeploy or cancel.

## Optional webhook alerts

The Worker runs independently of the apps. For local development, copy `worker/.dev.vars.example` to `worker/.dev.vars`, set a webhook secret and configure at least one notification destination. Run `pnpm dev` in `worker/`. The handler accepts signed requests at `POST /webhook`. The health route reports delivery configuration.

Before deploying, configure your own Worker name and notification server in `wrangler.jsonc`. Use Wrangler secrets for `VERCEL_WEBHOOK_SECRET`, `NTFY_TOPIC`, `NTFY_TOKEN` and `EXPO_PUSH_TOKENS` as applicable. Notifications may include project and deployment information. Choose a destination with appropriate access controls before connecting real projects.
