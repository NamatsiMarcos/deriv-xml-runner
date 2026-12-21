# Deriv XML Runner

A mobile-first web workspace for importing and inspecting Deriv DBot XML files.

## Current implementation

- Mobile-responsive interface.
- XML file import from phone or desktop.
- XML parser validation and basic Blockly workspace inspection.
- Block, top-level block, and variable counts.
- Downloadable JSON inspection report.
- Static deployment configuration for Vercel.

## Important status

**This is not yet a live trading bot.** The current version does not connect to Deriv, authenticate accounts, interpret Blockly strategies, or place trades. Do not use it for live trading or enter account credentials.

## Deployment

1. Import this GitHub repository into Vercel.
2. Use the repository root as the project root and deploy the static site.
3. The site can then be opened on mobile browsers.

## Work required before live trading

The next development phase must integrate the compatible Deriv DBot Blockly runtime and its block definitions, then connect the runtime to Deriv's authenticated WebSocket API. The Deriv OAuth client must be registered for the final deployed domain. The full supported block set must be tested against real exported XML examples before enabling trade execution.

## Disclaimer

Independent project; not affiliated with or endorsed by Deriv. Trading involves risk.
