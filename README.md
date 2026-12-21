# Deriv XML Runner

A branded deployment of Deriv's official Trading Bot Template.

- Import and edit DBot XML/Blockly strategies.
- Authenticate with Deriv OAuth 2.0 PKCE.
- Use Deriv's authenticated WebSocket trading runtime.
- Responsive bot builder for mobile and desktop.

## Deployment

Vercel runs `npm run build`. The build script downloads the official public Deriv trading-bot-template, applies this site's branding and registered OAuth client identifier, then builds the full application into `dist/`.

The Deriv OAuth application is registered for `https://deriv-xml-runner.vercel.app/`.

## Safety

Always import and test a strategy on a Deriv demo account before considering real funds. Trading involves risk. Never share your Deriv password or API token.
